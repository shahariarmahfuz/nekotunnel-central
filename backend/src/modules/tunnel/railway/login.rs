use serde_json::Value;
use sqlx::PgPool;
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::RwLock;
use tokio::time::timeout;
use uuid::Uuid;

use crate::core::{
    audit::record_audit, config::Config, security::encrypt_secret, state::RailwayLoginJob,
};
use super::cli::{run_railway_cmd, tail_chars, write_cli_config, RailwayAuth};

fn strip_ansi(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\x1b' {
            if chars.peek() == Some(&'[') {
                chars.next();
                for ch in chars.by_ref() {
                    if ('@'..='~').contains(&ch) {
                        break;
                    }
                }
            }
        } else {
            out.push(c);
        }
    }
    out
}

pub(super) fn parse_activation_line(line: &str) -> (Option<String>, Option<String>) {
    let clean = strip_ansi(line);
    let mut url: Option<String> = None;
    let mut code: Option<String> = None;

    for word in clean.split_whitespace() {
        let trimmed = word.trim_matches(|c: char| matches!(c, '"' | '\'' | ',' | ')'));
        if trimmed.starts_with("https://railway.com/activate")
            || trimmed.starts_with("https://railway.app/activate")
        {
            url = Some(trimmed.to_string());
            if let Some(pos) = trimmed.find("user_code=") {
                let c = &trimmed[pos + "user_code=".len()..];
                let code_part = c.split('&').next().unwrap_or("");
                if !code_part.is_empty() {
                    code = Some(code_part.to_string());
                }
            }
        } else if trimmed.len() == 9
            && trimmed.as_bytes().get(4) == Some(&b'-')
            && trimmed
                .chars()
                .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '-')
        {
            code = Some(trimmed.to_string());
        }
    }

    (url, code)
}

fn parse_whoami_user(output: &str) -> Option<String> {
    let clean = strip_ansi(output).trim().to_string();
    if let Ok(val) = serde_json::from_str::<Value>(&clean) {
        if let Some(email) = val.get("email").and_then(|v| v.as_str()) {
            return Some(email.to_string());
        }
        if let Some(name) = val.get("name").and_then(|v| v.as_str()) {
            return Some(name.to_string());
        }
        if let Some(user) = val.get("user") {
            if let Some(email) = user.get("email").and_then(|v| v.as_str()) {
                return Some(email.to_string());
            }
            if let Some(name) = user.get("name").and_then(|v| v.as_str()) {
                return Some(name.to_string());
            }
        }
    }
    let first_line = clean.lines().next()?.trim();
    if first_line.is_empty() {
        None
    } else {
        Some(tail_chars(first_line, 180))
    }
}

pub async fn fetch_whoami(cli_path: &str, auth: &RailwayAuth) -> Result<String, String> {
    match run_railway_cmd(cli_path, &["whoami", "--json"], auth, None, 20).await {
        Ok(out) => Ok(parse_whoami_user(&out).unwrap_or_else(|| "railway-user".to_string())),
        Err(_) => {
            let out = run_railway_cmd(cli_path, &["whoami"], auth, None, 20).await?;
            Ok(parse_whoami_user(&out).unwrap_or_else(|| "railway-user".to_string()))
        }
    }
}

pub fn spawn_railway_cli_login(
    pool: PgPool,
    config: Config,
    login_jobs: Arc<RwLock<HashMap<String, RailwayLoginJob>>>,
    label: String,
    workspace: String,
) -> String {
    let job_id = Uuid::new_v4().to_string();
    let initial = RailwayLoginJob {
        job_id: job_id.clone(),
        label: label.clone(),
        workspace: workspace.clone(),
        status: "starting".to_string(),
        activation_url: None,
        user_code: None,
        railway_user: None,
        account_id: None,
        error: None,
    };

    let jid = job_id.clone();
    tokio::spawn(async move {
        {
            let mut map = login_jobs.write().await;
            map.insert(jid.clone(), initial);
        }

        let login_home = PathBuf::from(&config.slot_work_root)
            .join("_login_homes")
            .join(&jid);
        if let Err(e) = std::fs::create_dir_all(&login_home) {
            let mut map = login_jobs.write().await;
            if let Some(job) = map.get_mut(&jid) {
                job.status = "failed".to_string();
                job.error = Some(format!("failed to create login dir: {e}"));
            }
            return;
        }

        let mut cmd = Command::new(&config.railway_cli_path);
        cmd.args(["login", "--browserless"])
            .env("HOME", &login_home)
            .env_remove("RAILWAY_TOKEN")
            .env_remove("RAILWAY_API_TOKEN")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                let mut map = login_jobs.write().await;
                if let Some(job) = map.get_mut(&jid) {
                    job.status = "failed".to_string();
                    job.error = Some(format!("failed to spawn railway CLI: {e}"));
                }
                return;
            }
        };

        let jobs_stdout = login_jobs.clone();
        let jid_out = jid.clone();
        let stdout_task = child.stdout.take().map(|out| {
            tokio::spawn(async move {
                let mut lines = BufReader::new(out).lines();
                let mut collected = String::new();
                while let Ok(Some(line)) = lines.next_line().await {
                    let clean = strip_ansi(&line);
                    collected.push_str(&clean);
                    collected.push('\n');
                    let (url, code) = parse_activation_line(&clean);
                    if url.is_some() || code.is_some() {
                        let mut map = jobs_stdout.write().await;
                        if let Some(job) = map.get_mut(&jid_out) {
                            if let Some(u) = url {
                                job.activation_url = Some(u);
                            }
                            if let Some(c) = code {
                                job.user_code = Some(c);
                            }
                            if job.status == "starting" {
                                job.status = "awaiting_user".to_string();
                            }
                        }
                    }
                }
                collected
            })
        });

        let jobs_stderr = login_jobs.clone();
        let jid_err = jid.clone();
        let stderr_task = child.stderr.take().map(|err| {
            tokio::spawn(async move {
                let mut lines = BufReader::new(err).lines();
                let mut collected = String::new();
                while let Ok(Some(line)) = lines.next_line().await {
                    let clean = strip_ansi(&line);
                    collected.push_str(&clean);
                    collected.push('\n');
                    let (url, code) = parse_activation_line(&clean);
                    if url.is_some() || code.is_some() {
                        let mut map = jobs_stderr.write().await;
                        if let Some(job) = map.get_mut(&jid_err) {
                            if let Some(u) = url {
                                job.activation_url = Some(u);
                            }
                            if let Some(c) = code {
                                job.user_code = Some(c);
                            }
                            if job.status == "starting" {
                                job.status = "awaiting_user".to_string();
                            }
                        }
                    }
                }
                collected
            })
        });

        let wait_res = timeout(Duration::from_secs(300), child.wait()).await;
        let out_text = match stdout_task {
            Some(t) => t.await.unwrap_or_default(),
            None => String::new(),
        };
        let err_text = match stderr_task {
            Some(t) => t.await.unwrap_or_default(),
            None => String::new(),
        };

        let exit_ok = match wait_res {
            Ok(Ok(status)) => status.success(),
            Ok(Err(e)) => {
                let mut map = login_jobs.write().await;
                if let Some(job) = map.get_mut(&jid) {
                    job.status = "failed".to_string();
                    job.error = Some(format!("railway login wait error: {e}"));
                }
                let _ = std::fs::remove_dir_all(&login_home);
                return;
            }
            Err(_) => {
                let _ = child.kill().await;
                let mut map = login_jobs.write().await;
                if let Some(job) = map.get_mut(&jid) {
                    job.status = "failed".to_string();
                    job.error = Some("Railway CLI login timed out (5 minutes).".to_string());
                }
                let _ = std::fs::remove_dir_all(&login_home);
                return;
            }
        };

        if !exit_ok {
            let combined = format!("{out_text}\n{err_text}");
            let mut map = login_jobs.write().await;
            if let Some(job) = map.get_mut(&jid) {
                job.status = "failed".to_string();
                job.error = Some(tail_chars(combined.trim(), 1000));
            }
            let _ = std::fs::remove_dir_all(&login_home);
            return;
        }

        let cfg_path = login_home.join(".railway").join("config.json");
        let cfg_json = match std::fs::read_to_string(&cfg_path) {
            Ok(c) if !c.trim().is_empty() => c,
            Ok(_) | Err(_) => {
                let mut map = login_jobs.write().await;
                if let Some(job) = map.get_mut(&jid) {
                    job.status = "failed".to_string();
                    job.error = Some("Login succeeded but ~/.railway/config.json was not found.".to_string());
                }
                let _ = std::fs::remove_dir_all(&login_home);
                return;
            }
        };

        let railway_user = fetch_whoami(&config.railway_cli_path, &RailwayAuth::CliHome(login_home.clone()))
            .await
            .ok();

        let cipher = match encrypt_secret(&config.encryption_key, &cfg_json) {
            Ok(c) => c,
            Err(e) => {
                let mut map = login_jobs.write().await;
                if let Some(job) = map.get_mut(&jid) {
                    job.status = "failed".to_string();
                    job.error = Some(e);
                }
                let _ = std::fs::remove_dir_all(&login_home);
                return;
            }
        };

        let account_id = Uuid::new_v4().to_string();
        let insert_res = sqlx::query(
            r#"
            INSERT INTO railway_accounts
                (id, label, workspace, api_token_cipher, auth_mode, railway_user, status, last_checked_at, created_at, updated_at)
            VALUES ($1, $2, $3, $4, 'cli_login', $5, 'active', NOW(), NOW(), NOW())
            "#,
        )
        .bind(&account_id)
        .bind(&label)
        .bind(&workspace)
        .bind(&cipher)
        .bind(&railway_user)
        .execute(&pool)
        .await;

        if let Err(e) = insert_res {
            let mut map = login_jobs.write().await;
            if let Some(job) = map.get_mut(&jid) {
                job.status = "failed".to_string();
                job.error = Some(format!("DB insert failed: {e}"));
            }
            let _ = std::fs::remove_dir_all(&login_home);
            return;
        }

        let target_home = PathBuf::from(&config.slot_work_root)
            .join("_homes")
            .join(&account_id);
        let _ = write_cli_config(&target_home, &cfg_json);
        let _ = std::fs::remove_dir_all(&login_home);

        let _ = record_audit(
            &pool,
            "admin",
            "railway_cli_account_connected",
            Some(&format!(
                "label={label} user={}",
                railway_user.as_deref().unwrap_or("unknown")
            )),
        )
        .await;

        let mut map = login_jobs.write().await;
        if let Some(job) = map.get_mut(&jid) {
            job.status = "completed".to_string();
            job.account_id = Some(account_id);
            job.railway_user = railway_user;
        }
    });

    job_id
}

