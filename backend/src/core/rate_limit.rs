use std::collections::{HashMap, VecDeque};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

#[derive(Clone, Default)]
pub struct RateLimiter {
    buckets: Arc<Mutex<HashMap<String, VecDeque<Instant>>>>,
}

impl RateLimiter {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn check_and_record(&self, key: &str, max_per_minute: i32) -> Result<(), u64> {
        if max_per_minute <= 0 {
            return Ok(());
        }
        let limit = max_per_minute as usize;
        let window = Duration::from_secs(60);
        let now = Instant::now();

        let mut buckets = self.buckets.lock().await;

        // Occasional pruning to avoid unbounded memory growth on long-running containers
        if buckets.len() > 2048 {
            buckets.retain(|_, q| {
                while let Some(&front) = q.front() {
                    if now.duration_since(front) >= window {
                        q.pop_front();
                    } else {
                        break;
                    }
                }
                !q.is_empty()
            });
        }

        let queue = buckets.entry(key.to_string()).or_default();
        while let Some(&front) = queue.front() {
            if now.duration_since(front) >= window {
                queue.pop_front();
            } else {
                break;
            }
        }

        if queue.len() >= limit {
            let wait_secs = queue
                .front()
                .map(|&oldest| window.saturating_sub(now.duration_since(oldest)).as_secs().max(1))
                .unwrap_or(60);
            return Err(wait_secs);
        }

        queue.push_back(now);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn enforces_per_key_limit() {
        let limiter = RateLimiter::new();
        assert!(limiter.check_and_record("fb:1.2.3.4", 2).await.is_ok());
        assert!(limiter.check_and_record("fb:1.2.3.4", 2).await.is_ok());
        assert!(limiter.check_and_record("fb:1.2.3.4", 2).await.is_err());
        assert!(limiter.check_and_record("fb:5.6.7.8", 2).await.is_ok());
    }
}
