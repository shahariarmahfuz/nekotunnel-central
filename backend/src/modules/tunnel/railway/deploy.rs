use chrono::Utc;
use serde_json::Value;
use sqlx::PgPool;
use std::path::{Path, PathBuf};
use std::time::Duration;
use uuid::Uuid;

use crate::{
    core::{
        audit::record_audit,
        config::Config,
        security::{decrypt_secret, encrypt_secret},
    },
    modules::tunnel::models::{RailwayAccountSecret, SlotSecretRow},
};
use super::cli::{
    prepare_account_auth, random_frp_token, run_railway_cmd, sanitize_slug, tail_chars, RailwayAuth,
};
use super::template::write_slot_files;

pub(super) fn extract_project_id(output: &str) -> Option<String> {
    if let Ok(parsed) = serde_json::from_str::<Value>(output.trim()) {
        let mut stack = vec![&parsed];
        while let Some(node) = stack.pop() {
            match node {
                Value::Object(map) => {
                    for key in ["projectId", "project_id", "id"] {
                        if let Some(Value::String(val)) = map.get(key) {
                            if !val.is_empty() && val.len() >= 16 {
                                return Some(val.clone());
                            }
                        }
                    }
                    for v in map.values() {
                        stack.push(v);
                    }
                }
                Value::Array(arr) => {
                    for v in arr {
                        stack.push(v);
                    }
                }
                _ => {}
            }
        }
    }

    for line in output.lines() {
        if let Some(idx) = line.find("project") {
            let slice = &line[idx..];
            for token in slice.split(|c: char| !c.is_ascii_alphanumeric() && c != '-') {
                if token.len() >= 16 && token.contains('-') {
                    return Some(token.to_string());
                }
            }
        }
    }
    None
}

pub(super) fn find_project_id_in_list_json(output: &str, project_name: &str) -> Option<String> {
    let parsed: Value = serde_json::from_str(output.trim()).ok()?;
    let mut stack = vec![&parsed];
    while let Some(node) = stack.pop() {
        match node {
            Value::Object(map) => {
                let name = map.get("name").and_then(|v| v.as_str());
                let id = map
                    .get("id")
                    .or_else(|| map.get("projectId"))
                    .and_then(|v| v.as_str());
                if let (Some(n), Some(pid)) = (name, id) {
                    if n.eq_ignore_ascii_case(project_name) && !pid.is_empty() {
                        return Some(pid.to_string());
                    }
                }
                for v in map.values() {
                    stack.push(v);
                }
            }
            Value::Array(arr) => {
                for v in arr {
                    stack.push(v);
                }
            }
            _ => {}
        }
    }
    None
}

fn json_port_value(v: &Value) -> Option<i32> {
    if let Some(n) = v.as_i64() {
        return Some(n as i32);
    }
    if let Some(s) = v.as_str() {
        return s.trim().parse::<i32>().ok();
    }
    None
}

pub(super) fn extract_tcp_proxy_from_json(output: &str) -> Option<(String, i32)> {
    let parsed: Value = serde_json::from_str(output.trim()).ok()?;
    let mut stack = vec![&parsed];
    while let Some(node) = stack.pop() {
        match node {
            Value::Object(map) => {
                let domain = map
                    .get("domain")
                    .or_else(|| map.get("proxyDomain"))
                    .or_else(|| map.get("host"))
                    .and_then(|v| v.as_str());
                let port = map
                    .get("proxyPort")
                    .or_else(|| map.get("port"))
                    .or_else(|| map.get("externalPort"))
                    .and_then(json_port_value);
                if let (Some(d), Some(p)) = (domain, port) {
                    if !d.is_empty() && (1..=65535).contains(&p) {
                        return Some((d.to_string(), p));
                    }
                }
                for v in map.values() {
                    stack.push(v);
                }
            }
            Value::Array(arr) => {
                for v in arr {
                    stack.push(v);
                }
            }
            _ => {}
        }
    }
    None
}

async fn resolve_project_id(
    cli_path: &str,
    auth: &RailwayAuth,
    project_name: &str,
    slot_dir: Option<&Path>,
) -> Option<String> {
    if let Some(dir) = slot_dir {
        if dir.exists() {
            if let Ok(out) = run_railway_cmd(cli_path, &["status", "--json"], auth, Some(dir), 30).await {
                if let Some(pid) = extract_project_id(&out) {
                    return Some(pid);
                }
            }
        }
    }
    if let Ok(out) = run_railway_cmd(cli_path, &["list", "--json"], auth, None, 30).await {
        if let Some(pid) = find_project_id_in_list_json(&out, project_name) {
            return Some(pid);
        }
    }
    None
}

async fn ensure_and_collect_tcp_link(
    cli_path: &str,
    auth: &RailwayAuth,
    service_name: &str,
    project_id: Option<&str>,
    slot_dir: Option<&Path>,
    internal_port: u16,
    create_if_missing: bool,
) -> Result<(Option<String>, Option<i32>, Option<String>), String> {
    let cwd = slot_dir.filter(|p| p.exists());

    // 1. Check existing TCP proxies first (do not fail if already created)
    let mut list_args = vec!["tcp-proxy", "list", "-s", service_name, "-e", "production", "--json"];
    if let Some(pid) = project_id {
        list_args.push("-p");
        list_args.push(pid);
    }
    if let Ok(out) = run_railway_cmd(cli_path, &list_args, auth, cwd, 60).await {
        if let Some((host, port)) = extract_tcp_proxy_from_json(&out) {
            return Ok((Some(host), Some(port), None));
        }
    }

    // 2. Create TCP proxy if missing
    if create_if_missing {
        let port_str = internal_port.to_string();
        let mut create_args = vec![
            "tcp-proxy",
            "create",
            "--port",
            &port_str,
            "-s",
            service_name,
            "-e",
            "production",
            "--json",
        ];
        if let Some(pid) = project_id {
            create_args.push("-p");
            create_args.push(pid);
        }
        if let Ok(out) = run_railway_cmd(cli_path, &create_args, auth, cwd, 60).await {
            if let Some((host, port)) = extract_tcp_proxy_from_json(&out) {
                return Ok((Some(host), Some(port), None));
            }
        }
        if let Ok(out) = run_railway_cmd(cli_path, &list_args, auth, cwd, 60).await {
            if let Some((host, port)) = extract_tcp_proxy_from_json(&out) {
                return Ok((Some(host), Some(port), None));
            }
        }
    }

    // 3. Fallback: inspect service env vars via `railway run`
    let mut args = vec!["run", "-s", service_name, "-e", "production"];
    if let Some(pid) = project_id {
        args.push("-p");
        args.push(pid);
    }
    args.push("--");
    args.push("sh");
    args.push("-c");
    args.push(r#"printf "%s:%s" "$RAILWAY_TCP_PROXY_DOMAIN" "$RAILWAY_TCP_PROXY_PORT""#);

    let out = run_railway_cmd(cli_path, &args, auth, cwd, 120).await?;
    let trimmed = out.trim();
    if let Some((host, p_str)) = trimmed.rsplit_once(':') {
        let valid_host = !host.is_empty()
            && host
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-');
        if valid_host {
            if let Ok(port) = p_str.parse::<i32>() {
                if (1..=65535).contains(&port) {
                    return Ok((Some(host.to_string()), Some(port), None));
                }
            }
        }
    }

    Ok((None, None, Some(tail_chars(trimmed, 500))))
}

const MAX_RAILWAY_PROJECT_NAME_LEN: usize = 32;

pub(super) fn build_railway_project_name(label: &str, stamp: i64, nonce: &str) -> String {
    let prefix = "neko-";
    let clean_nonce: String = nonce
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(4)
        .collect::<String>()
        .to_ascii_lowercase();
    let suffix = if clean_nonce.is_empty() {
        format!("-{:x}", stamp.unsigned_abs())
    } else {
        format!("-{:x}-{clean_nonce}", stamp.unsigned_abs())
    };
    let fixed_len = prefix.len() + suffix.len();
    if fixed_len >= MAX_RAILWAY_PROJECT_NAME_LEN {
        return format!("neko-{:x}", stamp.unsigned_abs())
            .chars()
            .take(MAX_RAILWAY_PROJECT_NAME_LEN)
            .collect();
    }
    let max_slug = MAX_RAILWAY_PROJECT_NAME_LEN - fixed_len;
    let raw_slug = sanitize_slug(label);
    let slug: String = raw_slug.chars().take(max_slug).collect();
    let slug = slug.trim_matches('-');
    let slug = if slug.is_empty() { "slot" } else { slug };
    format!("{prefix}{slug}{suffix}")
}

pub async fn create_and_deploy_slot(
    pool: &PgPool,
    config: &Config,
    account: &RailwayAccountSecret,
) -> Result<String, String> {
    let auth = prepare_account_auth(config, account)?;
    let slot_id = Uuid::new_v4();
    let stamp = Utc::now().timestamp();
    let project_name = build_railway_project_name(
        &account.label,
        stamp,
        &slot_id.simple().to_string()[..4],
    );
    let slot_id = slot_id.to_string();

    let frp_token = random_frp_token();
    let frp_token_cipher = encrypt_secret(&config.encryption_key, &frp_token)?;
    let slot_dir = PathBuf::from(&config.slot_work_root).join(&project_name);
    write_slot_files(&slot_dir, &frp_token, &config.frp_version)?;
    sqlx::query(
        r#"
        INSERT INTO slots (id, railway_account_id, project_name, service_name, frp_token_cipher, status, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, 'deploying', NOW(), NOW())
        "#,
    )
    .bind(&slot_id)
    .bind(&account.id)
    .bind(&project_name)
    .bind(&config.service_name)
    .bind(&frp_token_cipher)
    .execute(pool)
    .await
    .map_err(|e| format!("failed to insert deploying slot: {e}"))?;

    let _ = record_audit(
        pool,
        "admin",
        "slot_create_started",
        Some(&format!("project={project_name}")),
    )
    .await;

    let deploy_result: Result<(), String> = async {
        let mut init_args = vec!["init", "-n", &project_name];
        let ws = account.workspace.trim();
        if !ws.is_empty() {
            init_args.push("-w");
            init_args.push(ws);
        }
        init_args.push("--json");

        let init_out = run_railway_cmd(
            &config.railway_cli_path,
            &init_args,
            &auth,
            Some(&slot_dir),
            300,
        )
        .await?;

        let mut project_id = extract_project_id(&init_out);
        if project_id.is_none() {
            project_id = resolve_project_id(
                &config.railway_cli_path,
                &auth,
                &project_name,
                Some(&slot_dir),
            )
            .await;
        }
        if let Some(ref pid) = project_id {
            sqlx::query("UPDATE slots SET project_id = $1, updated_at = NOW() WHERE id = $2")
                .bind(pid)
                .bind(&slot_id)
                .execute(pool)
                .await
                .map_err(|e| e.to_string())?;
        }

        if let Err(err) = run_railway_cmd(
            &config.railway_cli_path,
            &["add", "-s", &config.service_name],
            &auth,
            Some(&slot_dir),
            180,
        )
        .await
        {
            if !err.to_lowercase().contains("already") {
                return Err(err);
            }
        }

        if let Some(ref pid) = project_id {
            let _ = run_railway_cmd(
                &config.railway_cli_path,
                &[
                    "link",
                    "-p",
                    pid,
                    "-e",
                    "production",
                    "-s",
                    &config.service_name,
                ],
                &auth,
                Some(&slot_dir),
                30,
            )
            .await;
        }

        run_railway_cmd(
            &config.railway_cli_path,
            &["up", "-s", &config.service_name, "--detach"],
            &auth,
            Some(&slot_dir),
            900,
        )
        .await?;

        tokio::time::sleep(Duration::from_secs(5)).await;

        match ensure_and_collect_tcp_link(
            &config.railway_cli_path,
            &auth,
            &config.service_name,
            project_id.as_deref(),
            Some(&slot_dir),
            config.tcp_internal_port,
            true,
        )
        .await
        {
            Ok((Some(addr), Some(port), _)) => {
                sqlx::query(
                    r#"
                    UPDATE slots
                    SET server_addr = $1,
                        server_port = $2,
                        status = 'free',
                        last_error = NULL,
                        updated_at = NOW()
                    WHERE id = $3
                    "#,
                )
                .bind(&addr)
                .bind(port)
                .bind(&slot_id)
                .execute(pool)
                .await
                .map_err(|e| e.to_string())?;
            }
            Ok((_, _, err)) => {
                let msg = err.unwrap_or_else(|| {
                    format!(
                        "TCP proxy missing. Enable internal port {} in Railway.",
                        config.tcp_internal_port
                    )
                });
                sqlx::query(
                    "UPDATE slots SET status = 'tcp_pending', last_error = $1, updated_at = NOW() WHERE id = $2",
                )
                .bind(&msg)
                .bind(&slot_id)
                .execute(pool)
                .await
                .map_err(|e| e.to_string())?;
            }
            Err(exc) => {
                let msg = format!("Deployed, but TCP link not found yet: {exc}");
                sqlx::query(
                    "UPDATE slots SET status = 'tcp_pending', last_error = $1, updated_at = NOW() WHERE id = $2",
                )
                .bind(&msg)
                .bind(&slot_id)
                .execute(pool)
                .await
                .map_err(|e| e.to_string())?;
            }
        }

        Ok(())
    }
    .await;

    if let Err(err) = deploy_result {
        let short_err = tail_chars(&err, 3000);
        let _ = sqlx::query(
            "UPDATE slots SET status = 'failed', last_error = $1, updated_at = NOW() WHERE id = $2",
        )
        .bind(&short_err)
        .bind(&slot_id)
        .execute(pool)
        .await;
        let _ = record_audit(
            pool,
            "admin",
            "slot_create_failed",
            Some(&format!("project={project_name} error={short_err}")),
        )
        .await;
    } else {
        let _ = record_audit(
            pool,
            "admin",
            "slot_create_finished",
            Some(&format!("project={project_name}")),
        )
        .await;
    }

    Ok(slot_id)
}

pub async fn refresh_slot_tcp(
    pool: &PgPool,
    config: &Config,
    slot: &SlotSecretRow,
    account: Option<&RailwayAccountSecret>,
) -> Result<(), String> {
    let Some(acct) = account else {
        let msg = "No Railway account attached.";
        let _ = sqlx::query("UPDATE slots SET last_error = $1, updated_at = NOW() WHERE id = $2")
            .bind(msg)
            .bind(&slot.id)
            .execute(pool)
            .await;
        return Err(msg.to_string());
    };

    let auth = prepare_account_auth(config, acct)?;
    let slot_dir = PathBuf::from(&config.slot_work_root).join(&slot.project_name);
    let _ = std::fs::create_dir_all(&slot_dir);

    let mut project_id = slot.project_id.clone();
    if project_id.is_none() {
        project_id = resolve_project_id(
            &config.railway_cli_path,
            &auth,
            &slot.project_name,
            Some(&slot_dir),
        )
        .await;
        if let Some(ref pid) = project_id {
            let _ = sqlx::query("UPDATE slots SET project_id = $1, updated_at = NOW() WHERE id = $2")
                .bind(pid)
                .bind(&slot.id)
                .execute(pool)
                .await;
        }
    }

    if let Some(ref pid) = project_id {
        let _ = run_railway_cmd(
            &config.railway_cli_path,
            &[
                "link",
                "-p",
                pid,
                "-e",
                "production",
                "-s",
                &slot.service_name,
            ],
            &auth,
            Some(&slot_dir),
            30,
        )
        .await;
    }

    match ensure_and_collect_tcp_link(
        &config.railway_cli_path,
        &auth,
        &slot.service_name,
        project_id.as_deref(),
        Some(&slot_dir),
        config.tcp_internal_port,
        true,
    )
    .await
    {
        Ok((Some(addr), Some(port), _)) => {
            sqlx::query(
                r#"
                UPDATE slots
                SET server_addr = $1,
                    server_port = $2,
                    status = CASE
                        WHEN current_session_id IS NOT NULL THEN 'busy'
                        WHEN status IN ('tcp_pending', 'offline', 'failed', 'deploying') THEN 'free'
                        ELSE status
                    END,
                    last_error = NULL,
                    updated_at = NOW()
                WHERE id = $3
                "#,
            )
            .bind(&addr)
            .bind(port)
            .bind(&slot.id)
            .execute(pool)
            .await
            .map_err(|e| e.to_string())?;

            let _ = record_audit(
                pool,
                "admin",
                "slot_tcp_refreshed",
                Some(&format!("{} => {}:{}", slot.project_name, addr, port)),
            )
            .await;
            Ok(())
        }
        Ok((_, _, err)) => {
            let msg = err.unwrap_or_else(|| {
                format!(
                    "TCP proxy missing. Enable internal port {}.",
                    config.tcp_internal_port
                )
            });
            let _ = sqlx::query("UPDATE slots SET last_error = $1, updated_at = NOW() WHERE id = $2")
                .bind(&msg)
                .bind(&slot.id)
                .execute(pool)
                .await;
            let _ = record_audit(pool, "admin", "slot_tcp_missing", Some(&slot.project_name)).await;
            Err(msg)
        }
        Err(exc) => {
            let short_err = tail_chars(&exc, 3000);
            let _ = sqlx::query("UPDATE slots SET last_error = $1, updated_at = NOW() WHERE id = $2")
                .bind(&short_err)
                .bind(&slot.id)
                .execute(pool)
                .await;
            Err(short_err)
        }
    }
}

pub async fn inspect_slot_railway(
    pool: &PgPool,
    config: &Config,
    slot: &SlotSecretRow,
    account: Option<&RailwayAccountSecret>,
) -> Result<Value, String> {
    let Some(acct) = account else {
        return Err("No Railway account attached to this slot.".to_string());
    };
    let auth = prepare_account_auth(config, acct)?;
    let slot_dir = PathBuf::from(&config.slot_work_root).join(&slot.project_name);
    let _ = std::fs::create_dir_all(&slot_dir);

    let mut project_id = slot.project_id.clone();
    if project_id.is_none() {
        project_id = resolve_project_id(
            &config.railway_cli_path,
            &auth,
            &slot.project_name,
            Some(&slot_dir),
        )
        .await;
        if let Some(ref pid) = project_id {
            let _ = sqlx::query("UPDATE slots SET project_id = $1, updated_at = NOW() WHERE id = $2")
                .bind(pid)
                .bind(&slot.id)
                .execute(pool)
                .await;
        }
    }

    if let Some(ref pid) = project_id {
        let _ = run_railway_cmd(
            &config.railway_cli_path,
            &["link", "-p", pid, "-e", "production", "-s", &slot.service_name],
            &auth,
            Some(&slot_dir),
            30,
        )
        .await;
    }

    let mut tcp_args = vec!["tcp-proxy", "list", "-s", &slot.service_name, "-e", "production", "--json"];
    let mut dep_args = vec!["deployment", "list", "-s", &slot.service_name, "-e", "production", "--json"];
    let mut log_args = vec!["logs", "--lines", "40", "--latest", "-s", &slot.service_name, "-e", "production"];
    if let Some(ref pid) = project_id {
        tcp_args.extend(["-p", pid]);
        dep_args.extend(["-p", pid]);
        log_args.extend(["-p", pid]);
    }

    let tcp_out = run_railway_cmd(&config.railway_cli_path, &tcp_args, &auth, Some(&slot_dir), 30).await;
    let dep_out = run_railway_cmd(&config.railway_cli_path, &dep_args, &auth, Some(&slot_dir), 30).await;
    let log_out = run_railway_cmd(&config.railway_cli_path, &log_args, &auth, Some(&slot_dir), 30).await;

    Ok(serde_json::json!({
        "project_id": project_id,
        "tcp_proxies": tcp_out.as_deref().unwrap_or_else(|e| e),
        "deployments": dep_out.as_deref().unwrap_or_else(|e| e),
        "logs": log_out.as_deref().unwrap_or_else(|e| e),
    }))
}

pub async fn redeploy_slot_railway(
    pool: &PgPool,
    config: &Config,
    slot: &SlotSecretRow,
    account: Option<&RailwayAccountSecret>,
) -> Result<(), String> {
    let Some(acct) = account else {
        return Err("No Railway account attached to this slot.".to_string());
    };
    let auth = prepare_account_auth(config, acct)?;
    let frp_token = decrypt_secret(&config.encryption_key, &slot.frp_token_cipher)?;
    let slot_dir = PathBuf::from(&config.slot_work_root).join(&slot.project_name);
    write_slot_files(&slot_dir, &frp_token, &config.frp_version)?;

    let mut project_id = slot.project_id.clone();
    if project_id.is_none() {
        project_id = resolve_project_id(
            &config.railway_cli_path,
            &auth,
            &slot.project_name,
            Some(&slot_dir),
        )
        .await;
        if let Some(ref pid) = project_id {
            let _ = sqlx::query("UPDATE slots SET project_id = $1, updated_at = NOW() WHERE id = $2")
                .bind(pid)
                .bind(&slot.id)
                .execute(pool)
                .await;
        }
    }

    let Some(ref pid) = project_id else {
        return Err("Could not resolve Railway project ID for redeploy.".to_string());
    };

    run_railway_cmd(
        &config.railway_cli_path,
        &["link", "-p", pid, "-e", "production", "-s", &slot.service_name],
        &auth,
        Some(&slot_dir),
        30,
    )
    .await?;

    run_railway_cmd(
        &config.railway_cli_path,
        &["up", "-s", &slot.service_name, "--detach"],
        &auth,
        Some(&slot_dir),
        900,
    )
    .await?;

    let _ = sqlx::query(
        r#"
        UPDATE slots
        SET last_error = NULL,
            status = CASE
                WHEN current_session_id IS NOT NULL THEN 'busy'
                WHEN server_addr IS NOT NULL AND server_port IS NOT NULL THEN 'free'
                ELSE 'tcp_pending'
            END,
            updated_at = NOW()
        WHERE id = $1
        "#,
    )
    .bind(&slot.id)
    .execute(pool)
    .await;

    let _ = record_audit(
        pool,
        "admin",
        "slot_redeployed",
        Some(&format!("project={}", slot.project_name)),
    )
    .await;

    Ok(())
}

