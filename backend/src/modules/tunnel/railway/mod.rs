pub mod cli;
pub mod deploy;
pub mod login;
pub mod template;

pub use cli::{check_railway_cli_available, prepare_account_auth, random_frp_token};
pub use deploy::{
    create_and_deploy_slot, inspect_slot_railway, redeploy_slot_railway, refresh_slot_tcp,
};
pub use login::{fetch_whoami, spawn_railway_cli_login};

#[cfg(test)]
mod tests {
    use uuid::Uuid;
    use super::cli::sanitize_slug;
    use super::login::parse_activation_line;
    use super::template::write_slot_files;
    use super::deploy::{
        build_railway_project_name, extract_project_id, extract_tcp_proxy_from_json,
        find_project_id_in_list_json,
    };

    #[test]
    fn slug_and_project_id_helpers() {
        assert_eq!(sanitize_slug("My Pro Account!"), "my-pro-account");
        assert_eq!(sanitize_slug("___"), "acct");
        assert_eq!(
            extract_project_id(r#"{"projectId":"abc12345-6789-4def-9012-abcdef123456"}"#),
            Some("abc12345-6789-4def-9012-abcdef123456".to_string())
        );
        assert_eq!(
            extract_project_id("Created project/11112222-3333-4444-5555-666677778888 ok"),
            Some("11112222-3333-4444-5555-666677778888".to_string())
        );
    }

    #[test]
    fn activation_and_tcp_proxy_parsing() {
        let (url, code) =
            parse_activation_line("  https://railway.com/activate?user_code=CXDB-FQZH");
        assert_eq!(
            url.as_deref(),
            Some("https://railway.com/activate?user_code=CXDB-FQZH")
        );
        assert_eq!(code.as_deref(), Some("CXDB-FQZH"));

        let (_, code2) = parse_activation_line("  \x1b[36mABCD-1234\x1b[0m  ");
        assert_eq!(code2.as_deref(), Some("ABCD-1234"));

        let proxy = extract_tcp_proxy_from_json(
            r#"[{"id":"tp_1","domain":"monorail.proxy.rlwy.net","proxyPort":45123}]"#,
        );
        assert_eq!(
            proxy,
            Some(("monorail.proxy.rlwy.net".to_string(), 45123))
        );

        let proxy_str = extract_tcp_proxy_from_json(
            r#"{"domain":"shinkansen.proxy.rlwy.net","proxyPort":"20239"}"#,
        );
        assert_eq!(
            proxy_str,
            Some(("shinkansen.proxy.rlwy.net".to_string(), 20239))
        );

        let list_out = r#"[{"id":"8b123456-7890-4abc-def0-1234567890ab","name":"nekotunnel-test-1795191181"}]"#;
        assert_eq!(
            find_project_id_in_list_json(list_out, "nekotunnel-test-1795191181").as_deref(),
            Some("8b123456-7890-4abc-def0-1234567890ab")
        );
    }

    #[test]
    fn write_slot_files_generates_expected_templates() {
        let dir = std::env::temp_dir().join(format!("nekotunnel-test-{}", Uuid::new_v4()));
        write_slot_files(&dir, "secret_frp_tok", "0.57.0").expect("write files");
        let df = std::fs::read_to_string(dir.join("Dockerfile")).expect("Dockerfile");
        let frps = std::fs::read_to_string(dir.join("frps.toml")).expect("frps.toml");
        let start = std::fs::read_to_string(dir.join("start.sh")).expect("start.sh");

        assert!(df.contains("FRP_VERSION=0.57.0"));
        assert!(frps.contains("auth.token = \"secret_frp_tok\""));
        assert!(frps.contains("tls.force = true"));
        assert!(start.contains("--ssh \"127.0.0.1:6000\""));
        assert!(start.contains("\"$TLS_OPT\" \"127.0.0.1:7000\""));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn railway_project_name_respects_32_char_limit() {
        let from_email = build_railway_project_name("guugstm140@mlaabs.tech", 1797749387, "a1b2");
        assert!(from_email.len() <= 32, "got len {}: {from_email}", from_email.len());
        assert!(!from_email.contains("--"), "unexpected double hyphen: {from_email}");
        assert!(from_email.starts_with("neko-guugstm140"));

        let long_label = "a-very-very-long-account-label-with-many-words@example.com";
        let trimmed = build_railway_project_name(long_label, 1797749387, "deadbeef");
        assert!(trimmed.len() <= 32, "got len {}: {trimmed}", trimmed.len());
        assert!(trimmed.ends_with("-dead"));

        let symbols = build_railway_project_name("___", 1797749387, "f00d");
        assert!(symbols.len() <= 32);
        assert!(symbols.starts_with("neko-acct-"));
    }
}
