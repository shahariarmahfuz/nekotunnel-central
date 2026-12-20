use url::Url;

const ALLOWED_EXACT_HOSTS: &[&str] = &[
    "facebook.com",
    "www.facebook.com",
    "m.facebook.com",
    "web.facebook.com",
    "mbasic.facebook.com",
    "fb.watch",
    "www.fb.watch",
    "fb.com",
    "www.fb.com",
];

pub fn validate_facebook_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Please paste a Facebook video or reel URL.".to_string());
    }
    if trimmed.len() > 2048 {
        return Err("URL is too long.".to_string());
    }

    let parsed = Url::parse(trimmed)
        .map_err(|_| "Invalid URL. Please enter a full https:// Facebook link.".to_string())?;

    if !matches!(parsed.scheme(), "https" | "http") {
        return Err("Only http:// and https:// Facebook links are allowed.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("URL must not contain credentials.".to_string());
    }

    let host = parsed
        .host_str()
        .map(|h| h.to_ascii_lowercase())
        .ok_or_else(|| "URL is missing a hostname.".to_string())?;

    let allowed = ALLOWED_EXACT_HOSTS.contains(&host.as_str())
        || host.ends_with(".facebook.com")
        || host.ends_with(".fb.watch");

    if !allowed {
        return Err("Only Facebook URLs (facebook.com, fb.watch, fb.com) are supported.".to_string());
    }

    if parsed.path().trim_matches('/').is_empty() && parsed.query().is_none() {
        return Err("Please paste a link to a specific Facebook video or reel.".to_string());
    }

    Ok(parsed.to_string())
}

pub fn sanitize_http_url(raw: &str) -> Option<String> {
    let parsed = Url::parse(raw.trim()).ok()?;
    if matches!(parsed.scheme(), "https" | "http") && parsed.host_str().is_some() {
        Some(parsed.to_string())
    } else {
        None
    }
}

pub fn is_valid_api_host(host: &str) -> bool {
    let trimmed = host.trim();
    !trimmed.is_empty()
        && trimmed.len() <= 253
        && !trimmed.contains("://")
        && trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-'))
}

pub fn summarize_target_url(url: &str) -> String {
    if let Ok(parsed) = Url::parse(url) {
        let host = parsed.host_str().unwrap_or("facebook.com");
        let path = parsed.path();
        return format!("{host}{path}");
    }
    url.chars().take(120).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_valid_facebook_urls() {
        assert!(validate_facebook_url("https://www.facebook.com/reel/1807623153746790").is_ok());
        assert!(validate_facebook_url("https://fb.watch/abc123XYZ/").is_ok());
        assert!(validate_facebook_url("https://m.facebook.com/watch/?v=123456789").is_ok());
    }

    #[test]
    fn rejects_invalid_or_non_facebook_urls() {
        assert!(validate_facebook_url("").is_err());
        assert!(validate_facebook_url("http://127.0.0.1:8080/admin").is_err());
        assert!(validate_facebook_url("https://evilfacebook.com/reel/1").is_err());
        assert!(validate_facebook_url("javascript:alert(1)").is_err());
        assert!(validate_facebook_url("https://www.facebook.com/").is_err());
        assert!(validate_facebook_url("https://user:pass@www.facebook.com/reel/1").is_err());
    }

    #[test]
    fn validates_api_host() {
        assert!(is_valid_api_host(
            "facebook-reel-and-video-downloader.p.rapidapi.com"
        ));
        assert!(!is_valid_api_host("https://evil.com/path"));
        assert!(!is_valid_api_host("host@evil.com"));
    }
}
