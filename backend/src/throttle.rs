//! Keeps the whole server within the usage policy of a free public service, however many
//! visitors (or bots) there are.

use std::sync::Mutex;
use std::time::Duration;

use reqwest::{Response, StatusCode};
use tokio::time::Instant;

/// How long a service is left alone after it says we are asking too much or is failing.
const COOL_DOWN: Duration = Duration::from_secs(60);

/// Spaces calls to one service at least `interval` apart.
pub struct Throttle {
    interval: Duration,
    next: Mutex<Instant>,
}

impl Throttle {
    pub fn new(interval: Duration) -> Self {
        Self {
            interval,
            next: Mutex::new(Instant::now()),
        }
    }

    /// Waits for a turn. Returns false right away if that would take longer than `max_wait`.
    pub async fn turn(&self, max_wait: Duration) -> bool {
        let at = {
            let mut next = self.next.lock().unwrap_or_else(|e| e.into_inner());
            let now = Instant::now();
            let at = (*next).max(now);
            if at - now > max_wait {
                return false;
            }
            *next = at + self.interval;
            at
        };
        tokio::time::sleep_until(at).await;
        true
    }

    /// Call with every result, so a service that pushes back or cannot be reached gets a break
    /// and visitors do not keep waiting for it.
    pub fn observe(&self, result: &reqwest::Result<Response>) {
        match result {
            Ok(resp) => self.observe_status(resp.status()),
            Err(err) if err.is_connect() => self.pause(),
            Err(_) => {}
        }
    }

    fn observe_status(&self, status: StatusCode) {
        if matches!(
            status,
            StatusCode::TOO_MANY_REQUESTS | StatusCode::FORBIDDEN
        ) || status.is_server_error()
        {
            self.pause();
        }
    }

    fn pause(&self) {
        let mut next = self.next.lock().unwrap_or_else(|e| e.into_inner());
        *next = (*next).max(Instant::now() + COOL_DOWN);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn calls_are_spaced_and_excess_is_refused() {
        let t = Throttle::new(Duration::from_millis(100));
        let start = Instant::now();
        let max = Duration::from_millis(250);
        let got = tokio::join!(t.turn(max), t.turn(max), t.turn(max), t.turn(max));
        assert_eq!(got, (true, true, true, false));
        assert!(start.elapsed() >= Duration::from_millis(200));
    }

    #[tokio::test]
    async fn push_back_pauses_the_service() {
        let t = Throttle::new(Duration::ZERO);
        t.observe_status(StatusCode::NOT_FOUND);
        assert!(t.turn(Duration::ZERO).await);
        t.observe_status(StatusCode::TOO_MANY_REQUESTS);
        assert!(!t.turn(Duration::from_secs(5)).await);
    }
}
