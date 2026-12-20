use rand::RngCore;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::process::Command;
use tokio::time::timeout;

use crate::{
    core::{config::Config, security::decrypt_secret},
    modules::tunnel::models::RailwayAccountSecret,
};

#[derive(Clone)]
pub enum RailwayAuth {
    CliHome(PathBuf),
    LegacyApiToken(String),
}

pub(super) fn tail_chars(input: &str, max_chars: usize) -> String {
    let total = input.chars().count();
    if total <= max_chars {
        return input.to_string();
    }
    input.chars().skip(total - max_chars).collect()
}

pub(super) fn sanitize_slug(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        let lower = ch.to_ascii_lowercase();
        if lower.is_ascii_alphanumeric() {
            out.push(lower);
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "acct".to_string()
    } else {
        trimmed
    }
}

pub fn random_frp_token() -> String {
    let mut buf = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut buf);
    hex::encode(buf)
}

pub async fn check_railway_cli_available(cli_path: &str) -> bool {
    let Ok(res) = timeout(
        Duration::from_secs(5),
        Command::new(cli_path).arg("--version").output(),
    )
    .await
    else {
        return false;
    };
    matches!(res, Ok(out) if out.status.success())
}

pub(super) fn write_cli_config(home_dir: &Path, config_json: &str) -> Result<(), String> {
    let railway_dir = home_dir.join(".railway");
    std::fs::create_dir_all(&railway_dir)
        .map_err(|e| format!("failed to create .railway dir: {e}"))?;
    let config_path = railway_dir.join("config.json");
    std::fs::write(&config_path, config_json)
        .map_err(|e| format!("failed to write .railway/config.json: {e}"))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&config_path, std::fs::Permissions::from_mode(0o600));
    }

    Ok(())
}

pub fn prepare_account_auth(
    config: &Config,
    account: &RailwayAccountSecret,
) -> Result<RailwayAuth, String> {
    let secret = decrypt_secret(&config.encryption_key, &account.api_token_cipher)?;
    let trimmed = secret.trim();
    if trimmed.starts_with('{') {
        let home_dir = PathBuf::from(&config.slot_work_root)
            .join("_homes")
            .join(&account.id);
        write_cli_config(&home_dir, trimmed)?;
        Ok(RailwayAuth::CliHome(home_dir))
    } else {
        Ok(RailwayAuth::LegacyApiToken(trimmed.to_string()))
    }
}

pub(super) async fn run_railway_cmd(
    cli_path: &str,
    args: &[&str],
    auth: &RailwayAuth,
    cwd: Option<&Path>,
    timeout_secs: u64,
) -> Result<String, String> {
    let mut cmd = Command::new(cli_path);
    cmd.args(args);
    cmd.stdin(Stdio::null());
    cmd.env_remove("RAILWAY_TOKEN");
    cmd.env_remove("RAILWAY_API_TOKEN");

    match auth {
        RailwayAuth::CliHome(home_dir) => {
            cmd.env("HOME", home_dir);
        }
        RailwayAuth::LegacyApiToken(token) => {
            cmd.env("RAILWAY_API_TOKEN", token);
        }
    }

    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }

    let output = timeout(Duration::from_secs(timeout_secs), cmd.output())
        .await
        .map_err(|_| format!("railway {:?} timed out after {timeout_secs}s", args))?
        .map_err(|e| format!("failed to spawn railway CLI ({cli_path}): {e}"))?;

    let mut combined = String::from_utf8_lossy(&output.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&output.stderr);
    if !stderr.is_empty() {
        if !combined.is_empty() {
            combined.push('\n');
        }
        combined.push_str(&stderr);
    }

    if !output.status.success() {
        return Err(tail_chars(&combined, 3000));
    }

    Ok(combined)
}

