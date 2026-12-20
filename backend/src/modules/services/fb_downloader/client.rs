use reqwest::StatusCode as ReqwestStatus;
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;
use std::time::Duration;

use super::validator::{is_valid_api_host, sanitize_http_url};

#[derive(Debug, Clone, Serialize)]
pub struct DownloadOption {
    pub quality: String,
    pub label: String,
    pub url: String,
    pub codec: Option<String>,
    pub resolution: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct FbVideoResult {
    pub title: String,
    pub source_url: String,
    pub thumbnail: Option<String>,
    pub width: Option<u64>,
    pub height: Option<u64>,
    pub downloads: Vec<DownloadOption>,
}

#[derive(Debug)]
pub struct ExtractError {
    pub http_status: u16,
    pub message: String,
}

pub async fn fetch_facebook_video(
    client: &reqwest::Client,
    api_host: &str,
    api_key: &str,
    fb_url: &str,
) -> Result<(FbVideoResult, u16), ExtractError> {
    if !is_valid_api_host(api_host) {
        return Err(ExtractError {
            http_status: 500,
            message: "Configured RapidAPI host is invalid. Update it in Admin → Services."
                .to_string(),
        });
    }

    let endpoint = format!("https://{}/app/main.php", api_host.trim());
    let resp = client
        .get(&endpoint)
        .query(&[("url", fb_url)])
        .header("x-rapidapi-host", api_host.trim())
        .header("x-rapidapi-key", api_key.trim())
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|err| ExtractError {
            http_status: 502,
            message: if err.is_timeout() {
                "Video extractor timed out. Please try again.".to_string()
            } else {
                "Could not reach video extractor service.".to_string()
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

    let result = normalize_rapidapi_response(&parsed, fb_url).map_err(|msg| ExtractError {
        http_status: 422,
        message: msg,
    })?;

    Ok((result, status_code))
}

pub fn normalize_rapidapi_response(json: &Value, fallback_url: &str) -> Result<FbVideoResult, String> {
    if let Some(success) = json.get("success").and_then(Value::as_bool) {
        if !success {
            let msg = json
                .get("message")
                .or_else(|| json.get("error"))
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("Could not find downloadable video links for this URL. Make sure the video is public.");
            return Err(msg.to_string());
        }
    }

    let title = json
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Facebook Video")
        .to_string();

    let source_url = json
        .get("url")
        .and_then(Value::as_str)
        .and_then(sanitize_http_url)
        .unwrap_or_else(|| fallback_url.to_string());

    let first_media = json
        .get("media")
        .and_then(Value::as_array)
        .and_then(|arr| arr.first());

    let width = first_media.and_then(|m| m.get("width")).and_then(Value::as_u64);
    let height = first_media.and_then(|m| m.get("height")).and_then(Value::as_u64);

    let thumbnail = json
        .get("thumbnail")
        .and_then(Value::as_str)
        .and_then(sanitize_http_url)
        .or_else(|| {
            first_media
                .and_then(|m| m.get("image"))
                .and_then(Value::as_str)
                .and_then(sanitize_http_url)
        });

    let codecs_map: BTreeMap<String, String> = json
        .get("codecs")
        .and_then(Value::as_object)
        .map(|obj| {
            obj.iter()
                .filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_string())))
                .collect()
        })
        .unwrap_or_default();

    let mut hd_option: Option<DownloadOption> = None;
    let mut sd_option: Option<DownloadOption> = None;
    let mut other_options: Vec<DownloadOption> = Vec::new();

    if let Some(links) = json.get("links").and_then(Value::as_object) {
        for (raw_label, raw_url) in links {
            let Some(url) = raw_url.as_str().and_then(sanitize_http_url) else {
                continue;
            };
            let lower = raw_label.to_ascii_lowercase();
            let codec = codecs_map.get(raw_label).cloned();

            if lower.contains("high") || lower.contains("hd") {
                hd_option = Some(DownloadOption {
                    quality: "hd".to_string(),
                    label: "High Quality (HD)".to_string(),
                    url,
                    codec: codec.or_else(|| {
                        first_media
                            .and_then(|m| m.get("hd_codec"))
                            .and_then(Value::as_str)
                            .map(str::to_string)
                    }),
                    resolution: match (width, height) {
                        (Some(w), Some(h)) => Some(format!("{w}×{h}")),
                        _ => None,
                    },
                });
            } else if lower.contains("low") || lower.contains("sd") {
                sd_option = Some(DownloadOption {
                    quality: "sd".to_string(),
                    label: "Low Quality (SD)".to_string(),
                    url,
                    codec: codec.or_else(|| {
                        first_media
                            .and_then(|m| m.get("sd_codec"))
                            .and_then(Value::as_str)
                            .map(str::to_string)
                    }),
                    resolution: None,
                });
            } else {
                other_options.push(DownloadOption {
                    quality: "other".to_string(),
                    label: raw_label.clone(),
                    url,
                    codec,
                    resolution: None,
                });
            }
        }
    }

    // Fallback to media[0].hd_url / sd_url when links object is absent or partial
    if let Some(media) = first_media {
        if hd_option.is_none() {
            if let Some(url) = media.get("hd_url").and_then(Value::as_str).and_then(sanitize_http_url) {
                hd_option = Some(DownloadOption {
                    quality: "hd".to_string(),
                    label: "High Quality (HD)".to_string(),
                    url,
                    codec: media.get("hd_codec").and_then(Value::as_str).map(str::to_string),
                    resolution: match (width, height) {
                        (Some(w), Some(h)) => Some(format!("{w}×{h}")),
                        _ => None,
                    },
                });
            }
        }
        if sd_option.is_none() {
            if let Some(url) = media.get("sd_url").and_then(Value::as_str).and_then(sanitize_http_url) {
                sd_option = Some(DownloadOption {
                    quality: "sd".to_string(),
                    label: "Low Quality (SD)".to_string(),
                    url,
                    codec: media.get("sd_codec").and_then(Value::as_str).map(str::to_string),
                    resolution: None,
                });
            }
        }
    }

    let mut downloads = Vec::new();
    if let Some(hd) = hd_option {
        downloads.push(hd);
    }
    if let Some(sd) = sd_option {
        downloads.push(sd);
    }
    downloads.extend(other_options);

    if downloads.is_empty() {
        return Err("No downloadable video qualities were found for this Facebook link.".to_string());
    }

    Ok(FbVideoResult {
        title,
        source_url,
        thumbnail,
        width,
        height,
        downloads,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn normalizes_two_quality_rapidapi_payload() {
        let sample = json!({
            "success": true,
            "title": "Facebook",
            "thumbnail": "https://scontent.fbcdn.net/thumb.jpg",
            "url": "https://www.facebook.com/reel/1807623153746790",
            "links": {
                "Download Low Quality": "https://video.fbcdn.net/low.mp4?dl=1",
                "Download High Quality": "https://video.fbcdn.net/high.mp4?dl=1"
            },
            "media": [{
                "id": "1807623153746790",
                "type": "Video",
                "width": 1080,
                "height": 1920,
                "hd_codec": "h264",
                "sd_codec": "h264"
            }],
            "codecs": {
                "Download Low Quality": "h264",
                "Download High Quality": "h264"
            }
        });

        let result = normalize_rapidapi_response(
            &sample,
            "https://www.facebook.com/reel/1807623153746790",
        )
        .expect("normalize");

        assert_eq!(result.downloads.len(), 2);
        assert_eq!(result.downloads[0].quality, "hd");
        assert_eq!(result.downloads[0].label, "High Quality (HD)");
        assert_eq!(result.downloads[0].codec.as_deref(), Some("h264"));
        assert_eq!(result.downloads[0].resolution.as_deref(), Some("1080×1920"));
        assert_eq!(result.downloads[1].quality, "sd");
        assert_eq!(result.downloads[1].label, "Low Quality (SD)");
        assert_eq!(result.width, Some(1080));
        assert_eq!(result.height, Some(1920));
    }

    #[test]
    fn falls_back_to_media_urls_and_handles_failure() {
        let sample = json!({
            "success": true,
            "media": [{
                "image": "https://scontent.fbcdn.net/fallback.jpg",
                "sd_url": "https://video.fbcdn.net/sd.mp4",
                "sd_codec": "h264"
            }]
        });
        let res = normalize_rapidapi_response(&sample, "https://fb.watch/test/").expect("fallback");
        assert_eq!(res.downloads.len(), 1);
        assert_eq!(res.downloads[0].quality, "sd");
        assert_eq!(res.thumbnail.as_deref(), Some("https://scontent.fbcdn.net/fallback.jpg"));

        let fail = json!({ "success": false, "message": "Private video" });
        assert!(normalize_rapidapi_response(&fail, "https://fb.watch/x/").is_err());
    }
}
