use std::convert::Infallible;
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;

use axum::extract::{ConnectInfo, FromRequestParts};
use axum::http::request::Parts;
use axum::http::{header, HeaderMap, HeaderName};

use crate::handlers::AppState;

const MIN_ADMIN_TOKEN_LEN: usize = 16;

/// Identifies a client for rate limiting and one-vote-per-client checks.
///
/// Only network-level identity counts. Anything the client can choose freely
/// (`X-Device-Id`, `X-Forwarded-For`) is ignored, because rotating it would
/// otherwise mint unlimited voters.
pub struct ClientKey(pub String);

impl FromRequestParts<Arc<AppState>> for ClientKey {
    type Rejection = Infallible;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Arc<AppState>,
    ) -> Result<Self, Self::Rejection> {
        let peer = parts
            .extensions
            .get::<ConnectInfo<SocketAddr>>()
            .map(|c| c.0.ip());
        Ok(Self(client_key(
            &parts.headers,
            peer,
            state.client_ip_header.as_ref(),
        )))
    }
}

fn client_key(headers: &HeaderMap, peer: Option<IpAddr>, trusted: Option<&HeaderName>) -> String {
    let forwarded = trusted.and_then(|name| {
        let mut values = headers.get_all(name).iter();
        let first = values.next()?;
        // A proxy-set header has exactly one value; duplicates mean tampering.
        if values.next().is_some() {
            return None;
        }
        first.to_str().ok()?.trim().parse::<IpAddr>().ok()
    });
    match forwarded.or(peer) {
        Some(ip) => format!("ip:{}", normalize_ip(ip)),
        None => "ip:unknown".to_string(),
    }
}

/// Collapses IPv6 to its /64, since a single subscriber controls the whole block.
fn normalize_ip(ip: IpAddr) -> String {
    match ip.to_canonical() {
        IpAddr::V4(v4) => v4.to_string(),
        IpAddr::V6(v6) => {
            let s = v6.segments();
            format!("{:x}:{:x}:{:x}:{:x}::/64", s[0], s[1], s[2], s[3])
        }
    }
}

/// Reads `ADMIN_TOKEN`; unset or too-short tokens disable the admin API entirely.
pub fn admin_token_from_env() -> Option<String> {
    let token = std::env::var("ADMIN_TOKEN").ok()?.trim().to_string();
    if token.len() < MIN_ADMIN_TOKEN_LEN {
        tracing::warn!(
            "ADMIN_TOKEN is shorter than {MIN_ADMIN_TOKEN_LEN} characters; admin API disabled"
        );
        return None;
    }
    Some(token)
}

pub fn is_admin(headers: &HeaderMap, expected: &str) -> bool {
    let Some(given) = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
    else {
        return false;
    };
    // Compare every byte so timing does not reveal how much of the token matched.
    given.len() == expected.len()
        && given
            .bytes()
            .zip(expected.bytes())
            .fold(0u8, |acc, (a, b)| acc | (a ^ b))
            == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn headers(pairs: &[(&'static str, &'static str)]) -> HeaderMap {
        let mut h = HeaderMap::new();
        for (k, v) in pairs {
            h.append(*k, v.parse().unwrap());
        }
        h
    }

    #[test]
    fn client_supplied_headers_do_not_change_identity() {
        let peer = Some("203.0.113.7".parse().unwrap());
        let h = headers(&[
            ("x-device-id", "rotated-device-1"),
            ("x-forwarded-for", "10.0.0.1"),
            ("cf-connecting-ip", "10.0.0.2"),
        ]);
        assert_eq!(client_key(&h, peer, None), "ip:203.0.113.7");
    }

    #[test]
    fn trusted_header_is_used_only_when_well_formed() {
        let peer = Some("203.0.113.7".parse().unwrap());
        let name = HeaderName::from_static("cf-connecting-ip");
        let ok = headers(&[("cf-connecting-ip", "198.51.100.4")]);
        assert_eq!(client_key(&ok, peer, Some(&name)), "ip:198.51.100.4");
        for bad in [
            headers(&[("cf-connecting-ip", "junk")]),
            headers(&[("cf-connecting-ip", "1.1.1.1"), ("cf-connecting-ip", "2.2.2.2")]),
        ] {
            assert_eq!(client_key(&bad, peer, Some(&name)), "ip:203.0.113.7");
        }
    }

    #[test]
    fn ipv6_addresses_in_one_subnet_share_a_key() {
        let a = normalize_ip("2001:db8:1:2::1".parse().unwrap());
        assert_eq!(a, normalize_ip("2001:db8:1:2:ffff::9".parse().unwrap()));
        assert_ne!(a, normalize_ip("2001:db8:1:3::1".parse().unwrap()));
        assert_eq!(normalize_ip("::ffff:1.2.3.4".parse().unwrap()), "1.2.3.4");
    }

    #[test]
    fn admin_requires_the_exact_bearer_token() {
        let secret = "0123456789abcdef";
        assert!(is_admin(&headers(&[("authorization", "Bearer 0123456789abcdef")]), secret));
        for bad in ["Bearer 0123456789abcdeX", "Bearer ", "0123456789abcdef"] {
            assert!(!is_admin(&headers(&[("authorization", bad)]), secret));
        }
        assert!(!is_admin(&HeaderMap::new(), secret));
    }
}
