use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::Value;

use crate::graph::{TransitGraph, MAX_CONTRIBUTION_STOPS};
use crate::models::{
    CreateContributionRequest, DraftStop, EnrichContributionRequest, EnrichContributionResponse, NodeType, TransportMode,
    VerificationSource,
};
use crate::throttle::Throttle;

/// Nominatim allows at most one request per second.
const NOMINATIM_INTERVAL: Duration = Duration::from_millis(1100);
const NOMINATIM_MAX_WAIT: Duration = Duration::from_secs(10);
const MAX_CACHED_PLACES: usize = 1000;

const CONFIRM_THRESHOLD_DEFAULT: i64 = 3;

pub fn confirm_threshold() -> i64 {
    CONFIRM_THRESHOLD_DEFAULT
}

/// Only web links may be stored; `javascript:` and similar would run when clicked.
pub fn is_web_url(url: &str) -> bool {
    let lower = url.trim_start().to_ascii_lowercase();
    lower.starts_with("https://") || lower.starts_with("http://")
}

/// Bounds the free-text parts of a submission. Stops are checked against the graph separately.
pub fn validate_contribution_text(req: &CreateContributionRequest) -> Result<(), String> {
    let too_long = |s: &str, max: usize| s.chars().count() > max;
    if too_long(&req.route_name, 160)
        || too_long(&req.corridor, 160)
        || too_long(&req.zone, 80)
        || req.route_code.as_deref().is_some_and(|s| too_long(s, 40))
        || req.route_id.as_deref().is_some_and(|s| too_long(s, 100))
    {
        return Err("Route details are too long.".to_string());
    }
    if req.sources.len() > 10
        || req.sources.iter().any(|s| {
            too_long(&s.title, 300) || too_long(&s.snippet, 600) || too_long(&s.url, 1000)
        })
    {
        return Err("Too many or too long source references.".to_string());
    }
    if req.sources.iter().any(|s| !is_web_url(&s.url)) {
        return Err("Source links must start with http:// or https://.".to_string());
    }
    Ok(())
}

/// Each stop name is matched against the whole network, so the list must stay bounded.
pub fn validate_enrich_request(req: &EnrichContributionRequest) -> Result<(), String> {
    let too_long = |s: &Option<String>, max: usize| {
        s.as_deref().is_some_and(|s| s.chars().count() > max)
    };
    if req.stop_names.len() > MAX_CONTRIBUTION_STOPS {
        return Err(format!("At most {MAX_CONTRIBUTION_STOPS} stops are allowed."));
    }
    if req.stop_names.iter().any(|s| s.chars().count() > 120)
        || too_long(&req.route_id, 100)
        || too_long(&req.route_code, 40)
        || too_long(&req.route_name, 160)
        || too_long(&req.corridor, 160)
        || too_long(&req.area_hint, 80)
        || req.notes.chars().count() > 2000
    {
        return Err("One of the details is too long.".to_string());
    }
    Ok(())
}

/// Infers a Kolkata transit zone purely from verified geographic coordinates.
pub fn infer_kolkata_zone(lat: f64, lng: f64) -> String {
    if lng < 88.332 && lat >= 22.545 {
        return "Howrah".to_string();
    }
    if lng >= 88.395 && lat >= 22.505 && lat <= 22.645 {
        return "East Kolkata".to_string();
    }
    if lat >= 22.59 {
        return "North Kolkata".to_string();
    }
    if lat < 22.53 && lng < 88.332 {
        return "South-West Kolkata".to_string();
    }
    if lat < 22.535 {
        return "South Kolkata".to_string();
    }
    "Central Kolkata".to_string()
}

pub fn default_node_type(mode: TransportMode) -> NodeType {
    match mode {
        TransportMode::Metro => NodeType::Metro,
        TransportMode::Rail => NodeType::Rail,
        TransportMode::Auto => NodeType::AutoStand,
        TransportMode::Bus | TransportMode::Walk => NodeType::BusStop,
    }
}

fn sanitize_slug(s: &str) -> String {
    let mut out = String::new();
    let mut prev_us = false;
    for ch in s.to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            prev_us = false;
        } else if !prev_us && !out.is_empty() {
            out.push('_');
            prev_us = true;
        }
    }
    out.trim_matches('_').chars().take(28).collect()
}

type Place = (String, f64, f64);

/// Shared client for the free lookup services, so their limits hold across all visitors.
pub struct PlaceLookup {
    client: reqwest::Client,
    nominatim: Throttle,
    /// Answers by query, including "no such place".
    places: Mutex<HashMap<String, Option<Place>>>,
}

impl PlaceLookup {
    pub fn new() -> Self {
        Self {
            client: reqwest::Client::builder()
                .timeout(Duration::from_secs(6))
                .user_agent(concat!(
                    "KolkataGo/",
                    env!("CARGO_PKG_VERSION"),
                    " (community transit verification)"
                ))
                .build()
                .unwrap_or_default(),
            nominatim: Throttle::new(NOMINATIM_INTERVAL),
            places: Mutex::default(),
        }
    }

    /// Free OpenStreetMap Nominatim lookup bounded strictly to Greater Kolkata & Howrah.
    async fn find_place(&self, query: &str, area_hint: Option<&str>) -> Option<Place> {
        let q = match area_hint {
            Some(hint) if !hint.trim().is_empty() => {
                format!("{}, {}, Kolkata", query.trim(), hint.trim())
            }
            _ => format!("{}, Kolkata, West Bengal", query.trim()),
        };
        let key = q.to_lowercase();
        if let Some(known) = self.places.lock().ok()?.get(&key) {
            return known.clone();
        }
        if !self.nominatim.turn(NOMINATIM_MAX_WAIT).await {
            return None;
        }
        let result = self
            .client
            .get("https://nominatim.openstreetmap.org/search")
            .query(&[
                ("q", q.as_str()),
                ("format", "jsonv2"),
                ("limit", "1"),
                ("bounded", "1"),
                ("viewbox", "87.85,22.90,88.70,22.20"),
            ])
            .send()
            .await;
        self.nominatim.observe(&result);
        let resp = result.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let json: Value = resp.json().await.ok()?;
        let place = json
            .as_array()?
            .first()
            .and_then(|first| parse_place(first, query));
        let mut places = self.places.lock().ok()?;
        if places.len() >= MAX_CACHED_PLACES {
            places.clear();
        }
        places.insert(key, place.clone());
        place
    }
}

fn parse_place(first: &Value, query: &str) -> Option<Place> {
    let lat: f64 = first["lat"].as_str()?.parse().ok()?;
    let lng: f64 = first["lon"].as_str()?.parse().ok()?;
    let name = first["name"]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| query.trim().to_string());
    Some((name, lat, lng))
}

/// Free Wikipedia OpenSearch verification lookup (returns clickable source links).
async fn wikipedia_verify(
    client: &reqwest::Client,
    search_term: &str,
) -> Vec<VerificationSource> {
    let resp = match client
        .get("https://en.wikipedia.org/w/api.php")
        .query(&[
            ("action", "query"),
            ("list", "search"),
            ("srsearch", search_term),
            ("srlimit", "3"),
            ("format", "json"),
        ])
        .send()
        .await
    {
        Ok(r) => r,
        Err(_) => return Vec::new(),
    };
    let json: Value = match resp.json().await {
        Ok(v) => v,
        Err(_) => return Vec::new(),
    };
    let mut out = Vec::new();
    if let Some(items) = json["query"]["search"].as_array() {
        for item in items.iter().take(3) {
            let Some(title) = item["title"].as_str() else {
                continue;
            };
            let raw_snip = item["snippet"].as_str().unwrap_or("");
            let snippet = strip_html(raw_snip);
            let url = format!(
                "https://en.wikipedia.org/wiki/{}",
                title.replace(' ', "_")
            );
            out.push(VerificationSource {
                title: title.to_string(),
                url,
                snippet,
            });
        }
    }
    out
}

fn strip_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut in_tag = false;
    for ch in s.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&quot;", "\"")
        .replace("&amp;", "&")
        .replace("&#039;", "'")
}

/// Suggests up to 4 intermediate stops along an existing graph corridor when two consecutive
/// user-entered stops are far apart and share a short transit path.
fn suggest_intermediate_stops(
    graph: &TransitGraph,
    from_id: &str,
    to_id: &str,
    mode: TransportMode,
) -> Vec<usize> {
    let (Some(&start), Some(&goal)) = (graph.node_index.get(from_id), graph.node_index.get(to_id))
    else {
        return Vec::new();
    };
    if start == goal {
        return Vec::new();
    }

    let mut queue = VecDeque::new();
    let mut parent: Vec<Option<usize>> = vec![None; graph.nodes.len()];
    let mut visited = vec![false; graph.nodes.len()];
    visited[start] = true;
    queue.push_back((start, 0usize));

    let mut found = false;
    while let Some((u, depth)) = queue.pop_front() {
        if u == goal {
            found = true;
            break;
        }
        if depth >= 6 {
            continue;
        }
        for &eidx in &graph.adj[u] {
            let e = &graph.edges[eidx];
            if e.data.mode != mode && e.data.mode != TransportMode::Bus {
                continue;
            }
            if !visited[e.to] {
                visited[e.to] = true;
                parent[e.to] = Some(u);
                queue.push_back((e.to, depth + 1));
            }
        }
    }

    if !found {
        return Vec::new();
    }
    let mut path = Vec::new();
    let mut cur = goal;
    while let Some(p) = parent[cur] {
        if p == start {
            break;
        }
        path.push(p);
        cur = p;
    }
    path.reverse();
    path.into_iter().take(4).collect()
}

/// Matches a typed stop name against the existing live transit graph.
fn match_graph_stop(graph: &TransitGraph, query: &str) -> Option<(usize, f64)> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return None;
    }
    let mut best: Option<(usize, f64)> = None;
    for (idx, n) in graph.nodes.iter().enumerate() {
        let name = n.name.to_lowercase();
        let score = if name == q {
            1.0
        } else if n.aliases.iter().any(|a| a.to_lowercase() == q) {
            0.96
        } else if name.contains(&q) || q.contains(&name) {
            0.84
        } else if n.aliases.iter().any(|a| a.to_lowercase().contains(&q)) {
            0.78
        } else {
            0.0
        };
        if score > 0.0 && best.map(|(_, bs)| score > bs).unwrap_or(true) {
            best = Some((idx, score));
        }
    }
    best
}

pub async fn enrich_contribution(
    graph_snapshot: &TransitGraph,
    lookup: &PlaceLookup,
    req: &EnrichContributionRequest,
) -> EnrichContributionResponse {
    let mut warnings: Vec<String> = Vec::new();
    let mut resolved_stops: Vec<DraftStop> = Vec::new();
    let mut seen_names: HashSet<String> = HashSet::new();

    let cleaned_names: Vec<String> = req
        .stop_names
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    if cleaned_names.is_empty() {
        warnings.push("Please provide at least one stop or station name.".to_string());
    }

    let area_hint = req.area_hint.as_deref();
    let mut osm_lookups = 0usize;

    for (idx, raw_name) in cleaned_names.iter().enumerate() {
        // Direct coordinates override for single stop additions
        if idx == 0 {
            if let (Some(lat), Some(lng)) = (req.stop_lat, req.stop_lng) {
                let zone = infer_kolkata_zone(lat, lng);
                resolved_stops.push(DraftStop {
                    id: None,
                    name: raw_name.clone(),
                    lat,
                    lng,
                    zone,
                    node_type: default_node_type(req.mode),
                    source: "user".to_string(),
                    confidence: 0.95,
                });
                seen_names.insert(raw_name.to_lowercase());
                continue;
            }
        }

        if let Some((node_idx, conf)) = match_graph_stop(graph_snapshot, raw_name) {
            let n = &graph_snapshot.nodes[node_idx];
            resolved_stops.push(DraftStop {
                id: Some(n.id.clone()),
                name: n.name.clone(),
                lat: n.lat,
                lng: n.lng,
                zone: n.zone.clone(),
                node_type: n.node_type.clone(),
                source: "graph".to_string(),
                confidence: conf,
            });
            seen_names.insert(n.name.to_lowercase());
            continue;
        }

        // Fall back to OpenStreetMap Nominatim (cap lookups at 8 per enrich call to be polite).
        let mut found_osm = None;
        if osm_lookups < 8 {
            osm_lookups += 1;
            found_osm = lookup.find_place(raw_name, area_hint).await;
        }

        if let Some((osm_name, lat, lng)) = found_osm {
            let zone = infer_kolkata_zone(lat, lng);
            let display = if osm_name.len() >= 3 && osm_name.to_lowercase().contains(&raw_name.to_lowercase()) {
                osm_name
            } else {
                raw_name.clone()
            };
            resolved_stops.push(DraftStop {
                id: None,
                name: display.clone(),
                lat,
                lng,
                zone,
                node_type: default_node_type(req.mode),
                source: "osm".to_string(),
                confidence: 0.85,
            });
            seen_names.insert(display.to_lowercase());
        } else {
            warnings.push(format!(
                "Could not locate “{raw_name}” automatically — please edit or remove it before submitting."
            ));
            resolved_stops.push(DraftStop {
                id: None,
                name: raw_name.clone(),
                lat: 22.5726,
                lng: 88.3639,
                zone: area_hint
                    .filter(|s| !s.trim().is_empty())
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| "Central Kolkata".to_string()),
                node_type: default_node_type(req.mode),
                source: "unresolved".to_string(),
                confidence: 0.2,
            });
        }
    }

    // Auto-fill likely missing intermediate stops for multi-stop routes.
    let mut final_stops: Vec<DraftStop> = Vec::new();
    if req.kind != crate::models::ContributionKind::AddStop && resolved_stops.len() >= 2 {
        for i in 0..resolved_stops.len() {
            let cur = resolved_stops[i].clone();
            final_stops.push(cur.clone());
            if i + 1 < resolved_stops.len() {
                let nxt = &resolved_stops[i + 1];
                if let (Some(fid), Some(tid)) = (cur.id.as_deref(), nxt.id.as_deref()) {
                    // Only suggest intermediates if consecutive stops aren't already directly linked
                    let directly_linked = graph_snapshot.adj
                        [graph_snapshot.node_index[fid]]
                        .iter()
                        .any(|&eidx| graph_snapshot.edges[eidx].data.to == tid);
                    if !directly_linked {
                        let mids = suggest_intermediate_stops(graph_snapshot, fid, tid, req.mode);
                        for mid_idx in mids {
                            let mn = &graph_snapshot.nodes[mid_idx];
                            if seen_names.insert(mn.name.to_lowercase()) {
                                final_stops.push(DraftStop {
                                    id: Some(mn.id.clone()),
                                    name: mn.name.clone(),
                                    lat: mn.lat,
                                    lng: mn.lng,
                                    zone: mn.zone.clone(),
                                    node_type: mn.node_type.clone(),
                                    source: "suggested".to_string(),
                                    confidence: 0.65,
                                });
                            }
                        }
                    }
                }
            }
        }
    } else {
        final_stops = resolved_stops;
    }

    // Internet verification search (Wikipedia API, free & fast).
    let term = if req.kind == crate::models::ContributionKind::AddStop {
        format!("{} Kolkata {}", cleaned_names.first().map(|s| s.as_str()).unwrap_or(""), match req.mode {
            TransportMode::Rail => "railway station",
            TransportMode::Metro => "metro station",
            _ => "bus stop",
        })
    } else {
        let code = req.route_code.as_deref().unwrap_or("");
        let first = final_stops.first().map(|s| s.name.as_str()).unwrap_or("");
        format!("Kolkata {} {} bus route {}", code, first, req.route_name.as_deref().unwrap_or(""))
    };
    let mut sources = wikipedia_verify(&lookup.client, &term).await;

    // Always attach an OpenStreetMap verification link for the origin/stop.
    if let Some(s) = final_stops.first() {
        sources.push(VerificationSource {
            title: format!("OpenStreetMap: {}", s.name),
            url: format!("https://www.openstreetmap.org/?mlat={:.5}&mlon={:.5}#map=16/{:.5}/{:.5}", s.lat, s.lng, s.lat, s.lng),
            snippet: format!("Inferred zone: {} ({:.4}, {:.4})", s.zone, s.lat, s.lng),
        });
    }

    // Build complete route metadata from partial user inputs.
    let mode_prefix = match req.mode {
        TransportMode::Metro => "Metro",
        TransportMode::Rail => "Rail",
        TransportMode::Auto => "Auto",
        TransportMode::Bus | TransportMode::Walk => {
            if req.ac { "AC Bus" } else { "Bus" }
        }
    };
    let route_code = req
        .route_code
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_uppercase())
        .unwrap_or_else(|| match req.mode {
            TransportMode::Auto => "AUTO".to_string(),
            TransportMode::Rail => "RAIL".to_string(),
            TransportMode::Metro => "METRO".to_string(),
            _ => "NEW".to_string(),
        });

    let origin_name = final_stops
        .first()
        .map(|s| s.name.as_str())
        .unwrap_or("Start");
    let dest_name = final_stops
        .last()
        .map(|s| s.name.as_str())
        .unwrap_or(origin_name);

    let corridor = req
        .corridor
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            if req.kind == crate::models::ContributionKind::AddStop {
                final_stops
                    .first()
                    .map(|s| s.zone.clone())
                    .unwrap_or_else(|| "Kolkata".to_string())
            } else {
                format!("{origin_name}–{dest_name}")
            }
        });

    let route_name = req
        .route_name
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            if req.kind == crate::models::ContributionKind::AddStop {
                origin_name.to_string()
            } else {
                format!("{mode_prefix} {route_code} ({origin_name}–{dest_name})")
            }
        });

    let route_id = req
        .route_id
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            format!(
                "comm_{}_{}",
                sanitize_slug(&route_code),
                sanitize_slug(origin_name)
            )
        });

    let zone = final_stops
        .first()
        .map(|s| s.zone.clone())
        .unwrap_or_else(|| "Central Kolkata".to_string());

    let avg_conf = if final_stops.is_empty() {
        0.0
    } else {
        final_stops.iter().map(|s| s.confidence).sum::<f64>() / final_stops.len() as f64
    };
    let source_bonus = if sources.len() >= 2 { 0.08 } else { 0.0 };
    let confidence_score = ((avg_conf + source_bonus).clamp(0.15, 0.99) * 100.0).round() as u32;

    if final_stops.iter().any(|s| s.source == "suggested") {
        warnings.push("Intermediate stops tagged “Suggested” were filled from nearby road links — remove or reorder any that this route skips.".to_string());
    }

    EnrichContributionResponse {
        kind: req.kind,
        mode: req.mode,
        route_id,
        route_code,
        route_name,
        corridor,
        zone,
        ac: req.ac,
        bidirectional: req.bidirectional,
        stops: final_stops,
        sources,
        warnings,
        confidence_score,
        notes: req.notes.trim().to_string(),
    }
}
