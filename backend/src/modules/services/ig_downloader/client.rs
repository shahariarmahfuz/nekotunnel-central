use reqwest::StatusCode as ReqwestStatus;
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

use super::validator::{is_valid_api_host, sanitize_http_url};

#[derive(Debug, Clone, Serialize)]
pub struct IgMediaItem {
    pub id: Option<String>,
    pub media_type: String,
    pub download_url: String,
    pub thumbnail_url: Option<String>,
    pub width: Option<u64>,
    pub height: Option<u64>,
    pub duration: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct IgMediaResult {
    pub id: Option<String>,
    pub source_url: String,
    pub media_type: String,
    pub caption: Option<String>,
    pub thumbnail_url: Option<String>,
    pub width: Option<u64>,
    pub height: Option<u64>,
    pub duration: Option<u64>,
    pub download_url: String,
    pub items: Vec<IgMediaItem>,
}

#[derive(Debug)]
pub struct ExtractError {
    pub http_status: u16,
    pub message: String,
}

pub async fn fetch_instagram_media(
    client: &reqwest::Client,
    api_host: &str,
    api_key: &str,
    ig_url: &str,
) -> Result<(IgMediaResult, u16), ExtractError> {
    if !is_valid_api_host(api_host) {
        return Err(ExtractError {
            http_status: 500,
            message: "Configured RapidAPI host is invalid. Update it in Admin → Services."
                .to_string(),
        });
    }

    let endpoint = format!("https://{}/fetch", api_host.trim());
    let resp = client
        .get(&endpoint)
        .query(&[("url", ig_url)])
        .header("x-rapidapi-host", api_host.trim())
        .header("x-rapidapi-key", api_key.trim())
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|err| ExtractError {
            http_status: 502,
            message: if err.is_timeout() {
                "Instagram extractor timed out. Please try again.".to_string()
            } else {
                "Could not reach Instagram extractor service.".to_string()
            },
        })?;

    let status = resp.status();
    let status_code = status.as_u16();
    let body_text = resp.text().await.unwrap_or_default();

    if !status.is_success() {
        let message = match status {
            ReqwestStatus::UNAUTHORIZED | ReqwestStatus::FORBIDDEN => {
                "Downloader API authentication failed. Check the RapidAPI key in Admin → Services."
                    .to_string()
            }
            ReqwestStatus::TOO_MANY_REQUESTS => {
                "Upstream API quota or rate limit exceeded. Please try again later.".to_string()
            }
            _ => format!("Downloader API returned HTTP {status_code}."),
        };
        return Err(ExtractError {
            http_status: if status_code == 429 { 429 } else { 502 },
            message,
        });
    }

    let parsed: Value = serde_json::from_str(&body_text).map_err(|_| ExtractError {
        http_status: 502,
        message: "Downloader API returned an invalid response.".to_string(),
    })?;

    let result = normalize_rapidapi_response(&parsed, ig_url).map_err(|msg| ExtractError {
        http_status: 422,
        message: msg,
    })?;

    Ok((result, status_code))
}

fn parse_u64_field(value: &Value, key: &str) -> Option<u64> {
    value.get(key).and_then(|v| {
        v.as_u64()
            .or_else(|| v.as_f64().filter(|f| *f >= 0.0).map(|f| f.round() as u64))
    })
}

pub fn normalize_rapidapi_response(json: &Value, fallback_url: &str) -> Result<IgMediaResult, String> {
    if let Some(ok) = json.get("ok").and_then(Value::as_bool) {
        if !ok {
            let msg = json
                .get("message")
                .or_else(|| json.get("error"))
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("Could not find downloadable media for this Instagram URL. Make sure the post is public.");
            return Err(msg.to_string());
        }
    }

    let id = json
        .get("id")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let media_type = json
        .get("type")
        .and_then(Value::as_str)
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "video".to_string());

    let caption = json
        .get("caption")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let thumbnail_url = json
        .get("thumbnail_url")
        .or_else(|| json.get("thumbnail"))
        .and_then(Value::as_str)
        .and_then(sanitize_http_url);

    let width = parse_u64_field(json, "width");
    let height = parse_u64_field(json, "height");
    let duration = parse_u64_field(json, "duration");

    let mut items: Vec<IgMediaItem> = Vec::new();

    if let Some(dl_url) = json
        .get("download_url")
        .and_then(Value::as_str)
        .and_then(sanitize_http_url)
    {
        items.push(IgMediaItem {
            id: id.clone(),
            media_type: media_type.clone(),
            download_url: dl_url,
            thumbnail_url: thumbnail_url.clone(),
            width,
            height,
            duration,
        });
    }

    // Defensive support if upstream returns an array for carousel posts/stories
    if items.is_empty() {
        for arr_key in ["items", "media", "result"] {
            if let Some(arr) = json.get(arr_key).and_then(Value::as_array) {
                for entry in arr {
                    let Some(dl_url) = entry
                        .get("download_url")
                        .or_else(|| entry.get("url"))
                        .and_then(Value::as_str)
                        .and_then(sanitize_http_url)
                    else {
                        continue;
                    };
                    items.push(IgMediaItem {
                        id: entry
                            .get("id")
                            .and_then(Value::as_str)
                            .map(str::to_string),
                        media_type: entry
                            .get("type")
                            .and_then(Value::as_str)
                            .map(|s| s.to_ascii_lowercase())
                            .unwrap_or_else(|| media_type.clone()),
                        download_url: dl_url,
                        thumbnail_url: entry
                            .get("thumbnail_url")
                            .or_else(|| entry.get("thumbnail"))
                            .and_then(Value::as_str)
                            .and_then(sanitize_http_url),
                        width: parse_u64_field(entry, "width"),
                        height: parse_u64_field(entry, "height"),
                        duration: parse_u64_field(entry, "duration"),
                    });
                }
                if !items.is_empty() {
                    break;
                }
            }
        }
    }

    let first = items
        .first()
        .ok_or_else(|| "No downloadable media was found for this Instagram link.".to_string())?;

    Ok(IgMediaResult {
        id: id.or_else(|| first.id.clone()),
        source_url: fallback_url.to_string(),
        media_type: first.media_type.clone(),
        caption,
        thumbnail_url: thumbnail_url.or_else(|| first.thumbnail_url.clone()),
        width: width.or(first.width),
        height: height.or(first.height),
        duration: duration.or(first.duration),
        download_url: first.download_url.clone(),
        items,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn normalizes_instagram_rapidapi_payload() {
        let sample = json!({
            "ok": true,
            "id": "DhInpQWTz3z",
            "source": "instagram.com",
            "type": "video",
            "download_url": "https://scontent-vie1-1.cdninstagram.com/video.mp4",
            "width": 720,
            "height": 1280,
            "thumbnail_url": "https://scontent-vie1-1.cdninstagram.com/thumb.jpg",
            "duration": 79,
            "caption": "Obuna bo'ling"
        });

        let res = normalize_rapidapi_response(
            &sample,
            "https://www.instagram.com/reel/DhInpQWTz3z/",
        )
        .expect("normalize");

        assert_eq!(res.id.as_deref(), Some("DhInpQWTz3z"));
        assert_eq!(res.media_type, "video");
        assert_eq!(res.width, Some(720));
        assert_eq!(res.height, Some(1280));
        assert_eq!(res.duration, Some(79));
        assert_eq!(res.caption.as_deref(), Some("Obuna bo'ling"));
        assert_eq!(res.items.len(), 1);
        assert!(res.download_url.starts_with("https://"));
    }

    #[test]
    fn handles_error_and_carousel_items() {
        let fail = json!({ "ok": false, "message": "Account is private" });
        assert!(normalize_rapidapi_response(&fail, "https://instagram.com/reel/1/").is_err());

        let carousel = json!({
            "ok": true,
            "items": [
                {
                    "type": "video",
                    "download_url": "https://cdn.example.com/1.mp4",
                    "thumbnail_url": "https://cdn.example.com/1.jpg"
                },
                {
                    "type": "image",
                    "download_url": "https://cdn.example.com/2.jpg"
                }
            ]
        });
        let res = normalize_rapidapi_response(&carousel, "https://instagram.com/p/abc/")
            .expect("carousel");
        assert_eq!(res.items.len(), 2);
        assert_eq!(res.download_url, "https://cdn.example.com/1.mp4");
    }
}
