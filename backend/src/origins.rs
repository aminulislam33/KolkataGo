//! Which websites may use this API from a visitor's browser.

use std::sync::Arc;

use axum::extract::{Request, State};
use axum::http::{header, HeaderValue, Method, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use tower_http::cors::{AllowHeaders, AllowOrigin, CorsLayer};

const DEFAULT_ORIGINS: &str = "https://kolkata-go.vercel.app";

#[derive(Clone)]
pub struct AllowedOrigins(Arc<Vec<String>>);

impl AllowedOrigins {
    /// `ALLOWED_ORIGINS` is a comma-separated list such as `https://a.example,https://b.example`,
    /// and replaces the default.
    pub fn from_env() -> Self {
        let configured = std::env::var("ALLOWED_ORIGINS")
            .ok()
            .filter(|s| !s.trim().is_empty());
        Self::parse(configured.as_deref().unwrap_or(DEFAULT_ORIGINS))
    }

    fn parse(list: &str) -> Self {
        let origins = list
            .split(',')
            .map(|s| s.trim().trim_end_matches('/').to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .collect();
        Self(Arc::new(origins))
    }

    fn allows(&self, origin: &HeaderValue) -> bool {
        origin
            .to_str()
            .is_ok_and(|o| is_loopback(o) || self.0.iter().any(|allowed| allowed == o))
    }

    pub fn cors(&self) -> CorsLayer {
        let origins = self.clone();
        CorsLayer::new()
            .allow_origin(AllowOrigin::predicate(move |origin, _| origins.allows(origin)))
            .allow_methods([Method::GET, Method::POST])
            .allow_headers(AllowHeaders::list([
                header::CONTENT_TYPE,
                header::AUTHORIZATION,
                header::HeaderName::from_static("x-device-id"),
            ]))
    }
}

/// The visitor's own device: local development, and the Android app, whose pages are served
/// from `https://localhost`.
fn is_loopback(origin: &str) -> bool {
    let Some((_, host)) = origin.split_once("://") else {
        return false;
    };
    let name = host.split_once(':').map_or(host, |(name, _)| name);
    name == "localhost" || name == "127.0.0.1"
}

/// CORS alone only hides responses: another website could still make its visitors' browsers
/// send votes. Clients that are not browsers send no `Origin` and are not affected.
pub async fn refuse_foreign_writes(
    State(origins): State<AllowedOrigins>,
    req: Request,
    next: Next,
) -> Response {
    let foreign = req
        .headers()
        .get(header::ORIGIN)
        .is_some_and(|origin| !origins.allows(origin));
    if foreign && !matches!(*req.method(), Method::GET | Method::HEAD | Method::OPTIONS) {
        return (StatusCode::FORBIDDEN, "This website may not use the API.").into_response();
    }
    next.run(req).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_listed_and_loopback_origins_are_allowed() {
        let origins = AllowedOrigins::parse("https://Example.org/, https://b.example");
        let allows = |o: &str| origins.allows(&HeaderValue::from_str(o).unwrap());
        for good in [
            "https://example.org",
            "https://b.example",
            "https://localhost",
            "http://localhost:5173",
            "http://127.0.0.1:5173",
        ] {
            assert!(allows(good), "{good}");
        }
        for bad in [
            "https://example.org.evil.com",
            "https://localhost.evil.com",
            "http://example.org",
            "null",
        ] {
            assert!(!allows(bad), "{bad}");
        }
    }
}
