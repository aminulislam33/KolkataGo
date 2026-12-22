use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::io::Write;

use axum::body::Bytes;
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use flate2::{write::GzEncoder, Compression};

use crate::graph::TransitGraph;
use crate::models::{EdgeStatus, LatLng, NetworkEdgeView, NetworkResponse, TrafficScenario};

/// The full network, serialized and compressed once per graph change instead of per request.
///
/// Edges carry baseline values only; clients overlay `/api/network/live` on top. That keeps
/// this body, and so its ETag, stable while reports and scenarios come and go.
pub struct NetworkSnapshot {
    json: Bytes,
    gzip: Bytes,
    etag: String,
}

impl NetworkSnapshot {
    pub fn build(graph: &TransitGraph) -> Result<Self, String> {
        let edges = graph
            .edges
            .iter()
            .map(|e| {
                let point = |i: usize| LatLng {
                    lat: graph.nodes[i].lat,
                    lng: graph.nodes[i].lng,
                };
                NetworkEdgeView {
                    id: e.data.id.clone(),
                    from: e.data.from.clone(),
                    to: e.data.to.clone(),
                    mode: e.data.mode,
                    route_id: e.data.route_id.clone(),
                    route_name: e.data.route_name.clone(),
                    line_color: e.data.line_color.clone(),
                    corridor: e.data.corridor.clone(),
                    status: EdgeStatus::Active,
                    time_multiplier: 1.0,
                    base_time_min: e.data.base_time_min,
                    live_time_min: e.data.base_time_min,
                    distance_km: e.data.distance_km,
                    fare_inr: e.data.fare_inr,
                    ac: e.data.ac,
                    report_count: 0,
                    polyline: e
                        .data
                        .polyline
                        .clone()
                        .unwrap_or_else(|| vec![point(e.from), point(e.to)]),
                }
            })
            .collect();
        let json = serde_json::to_vec(&NetworkResponse {
            city: graph.city.clone(),
            version: graph.version.clone(),
            bounds: graph.bounds.clone(),
            scenario: TrafficScenario::Normal,
            nodes: graph.nodes.clone(),
            edges,
        })
        .map_err(|e| e.to_string())?;

        let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(&json).map_err(|e| e.to_string())?;
        let gzip = encoder.finish().map_err(|e| e.to_string())?;

        let mut hasher = DefaultHasher::new();
        json.hash(&mut hasher);
        Ok(Self {
            // Weak, because the gzip and plain bodies share it.
            etag: format!("W/\"{:016x}\"", hasher.finish()),
            json: json.into(),
            gzip: gzip.into(),
        })
    }

    pub fn respond(&self, request: &HeaderMap) -> Response {
        let value = |name| request.get(name).and_then(|v| v.to_str().ok()).unwrap_or("");
        let common = [
            (header::ETAG, self.etag.as_str()),
            // Reuse is fine, but only after checking the ETag with us.
            (header::CACHE_CONTROL, "public, no-cache"),
            (header::VARY, "accept-encoding"),
        ];
        let opaque = |tag: &str| tag.trim().trim_start_matches("W/").to_string();
        let ours = opaque(&self.etag);
        if value(header::IF_NONE_MATCH)
            .split(',')
            .any(|tag| tag.trim() == "*" || opaque(tag) == ours)
        {
            return (StatusCode::NOT_MODIFIED, common).into_response();
        }
        let json_type = [(header::CONTENT_TYPE, "application/json")];
        if value(header::ACCEPT_ENCODING).contains("gzip") {
            let encoding = [(header::CONTENT_ENCODING, "gzip")];
            (common, json_type, encoding, self.gzip.clone()).into_response()
        } else {
            (common, json_type, self.json.clone()).into_response()
        }
    }
}
