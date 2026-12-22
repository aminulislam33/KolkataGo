use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

use tokio::sync::RwLock;
use tokio::task::JoinSet;
use tokio::time::Instant;

use crate::graph::haversine_km;
use crate::models::{LatLng, RouteOption, RouteStop, TransportMode};
use crate::throttle::Throttle;

const MAX_CACHE_ENTRIES: usize = 2000;
const MAX_UNCACHED_FETCHES_PER_REQUEST: usize = 6;
/// Both public OSRM servers allow at most one request per second.
const FETCH_INTERVAL: Duration = Duration::from_millis(1100);
/// Longest queue per server; past this the leg keeps its straight line.
const MAX_FETCH_WAIT: Duration = Duration::from_millis(2300);
/// Longest a route response is held back for street paths. Lookups still running then
/// finish in the background and fill the cache for the next request.
const ENRICH_DEADLINE: Duration = Duration::from_secs(5);
const MIN_WALK_KM_TO_SNAP: f64 = 0.04;
/// Same for walks that start or end at the visitor: rounding their position (see
/// `shared_point`) would distort anything shorter.
const MIN_VISITOR_WALK_KM_TO_SNAP: f64 = 0.25;
const WALK_SPEED_KMH: f64 = 4.5;
const MAX_POLYLINE_POINTS: usize = 60;

#[derive(Clone, Debug)]
struct CachedWalkPath {
    dist_km: f64,
    duration_min: f64,
    polyline: Vec<LatLng>,
}

struct Router {
    base_url: String,
    /// The car router's durations are useless on foot, so estimate them from the distance.
    estimate_walk_duration: bool,
    throttle: Throttle,
}

impl Router {
    fn new(base_url: &str, estimate_walk_duration: bool, interval: Duration) -> Self {
        Self {
            base_url: base_url.to_string(),
            estimate_walk_duration,
            throttle: Throttle::new(interval),
        }
    }
}

/// Cached client for street-following pedestrian routes using free public OSRM servers.
/// Falls back silently to the existing polyline if they are slow, busy or unreachable.
pub struct WalkRouter {
    client: reqwest::Client,
    /// In order of preference.
    routers: Vec<Router>,
    cache: RwLock<HashMap<String, CachedWalkPath>>,
}

impl WalkRouter {
    pub fn new() -> Self {
        Self::with_routers(vec![
            // FOSSGIS real pedestrian router (uses footpaths, footbridges & ignores one-way car rules).
            Router::new(
                "https://routing.openstreetmap.de/routed-foot/route/v1/foot",
                false,
                FETCH_INTERVAL,
            ),
            // Main OSRM road router, so users still get street-following paths if the first is busy.
            Router::new(
                "https://router.project-osrm.org/route/v1/driving",
                true,
                FETCH_INTERVAL,
            ),
        ])
    }

    fn with_routers(routers: Vec<Router>) -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_millis(3200))
            .user_agent(concat!(
                "KolkataGo/",
                env!("CARGO_PKG_VERSION"),
                " (public transit planner)"
            ))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            client,
            routers,
            cache: RwLock::new(HashMap::new()),
        }
    }

    /// Enriches any straight-line walking legs (`polyline.len() <= 2`) across `routes`
    /// with street-following pedestrian geometry and accurate walking distance/time.
    pub async fn enrich_routes(self: &Arc<Self>, routes: &mut [RouteOption]) {
        // 1. Collect unique canonical coordinate pairs needing pedestrian snapping.
        let mut needed: Vec<(String, LatLng, LatLng)> = Vec::new();
        let mut seen_keys: HashSet<String> = HashSet::new();

        for opt in routes.iter() {
            for leg in &opt.legs {
                if leg.mode != TransportMode::Walk || leg.polyline.len() > 2 {
                    continue;
                }
                let min_km = if is_visitor_point(&leg.from) || is_visitor_point(&leg.to) {
                    MIN_VISITOR_WALK_KM_TO_SNAP
                } else {
                    MIN_WALK_KM_TO_SNAP
                };
                if haversine_km(leg.from.lat, leg.from.lng, leg.to.lat, leg.to.lng) < min_km {
                    continue;
                }
                let (a, b) = (shared_point(&leg.from), shared_point(&leg.to));
                let key = pair_key(&a, &b);
                let rev = pair_key(&b, &a);
                if seen_keys.contains(&key) || seen_keys.contains(&rev) {
                    continue;
                }
                seen_keys.insert(key.clone());
                needed.push((key, a, b));
            }
        }

        if needed.is_empty() {
            return;
        }

        // 2. Partition into cache hits vs misses.
        let mut resolved: HashMap<String, CachedWalkPath> = HashMap::new();
        let mut misses: Vec<(String, LatLng, LatLng)> = Vec::new();
        {
            let guard = self.cache.read().await;
            for (key, a, b) in needed {
                let rev = pair_key(&b, &a);
                if let Some(hit) = guard.get(&key) {
                    resolved.insert(key, hit.clone());
                } else if let Some(hit) = guard.get(&rev) {
                    let mut reversed_poly = hit.polyline.clone();
                    reversed_poly.reverse();
                    resolved.insert(
                        key,
                        CachedWalkPath {
                            dist_km: hit.dist_km,
                            duration_min: hit.duration_min,
                            polyline: reversed_poly,
                        },
                    );
                } else {
                    misses.push((key, a, b));
                }
            }
        }

        // 3. Fetch uncached pairs. Each lookup stands alone: one failing leaves the rest intact.
        let mut fetches = JoinSet::new();
        for (key, a, b) in misses.into_iter().take(MAX_UNCACHED_FETCHES_PER_REQUEST) {
            let router = Arc::clone(self);
            fetches.spawn(async move {
                let path = router.fetch(&a, &b).await?;
                router.remember(key.clone(), path.clone()).await;
                Some((key, path))
            });
        }
        let deadline = Instant::now() + ENRICH_DEADLINE;
        while let Ok(Some(finished)) = tokio::time::timeout_at(deadline, fetches.join_next()).await {
            if let Ok(Some((key, path))) = finished {
                resolved.insert(key, path);
            }
        }
        fetches.detach_all();

        if resolved.is_empty() {
            return;
        }

        // 4. Apply street-following polylines and update route totals cleanly.
        for opt in routes.iter_mut() {
            let mut updated_any_metrics = false;
            for leg in opt.legs.iter_mut() {
                if leg.mode != TransportMode::Walk || leg.polyline.len() > 2 {
                    continue;
                }
                let a = LatLng {
                    lat: leg.from.lat,
                    lng: leg.from.lng,
                };
                let b = LatLng {
                    lat: leg.to.lat,
                    lng: leg.to.lng,
                };
                let (shared_a, shared_b) = (shared_point(&leg.from), shared_point(&leg.to));
                let key = pair_key(&shared_a, &shared_b);
                let rev = pair_key(&shared_b, &shared_a);

                let maybe_path = resolved.get(&key).cloned().or_else(|| {
                    resolved.get(&rev).map(|p| {
                        let mut poly = p.polyline.clone();
                        poly.reverse();
                        CachedWalkPath {
                            dist_km: p.dist_km,
                            duration_min: p.duration_min,
                            polyline: poly,
                        }
                    })
                });

                let Some(path) = maybe_path else {
                    continue;
                };
                if path.polyline.len() < 2 {
                    continue;
                }

                // Anchor endpoints exactly to the leg's origin/destination pins.
                let mut poly = path.polyline;
                if let Some(first) = poly.first_mut() {
                    *first = a.clone();
                }
                if let Some(last) = poly.last_mut() {
                    *last = b.clone();
                }
                leg.polyline = poly;

                let straight = haversine_km(a.lat, a.lng, b.lat, b.lng).max(0.03);
                if path.dist_km >= straight * 0.85 && path.dist_km <= straight * 4.0 {
                    leg.distance_km = round2(path.dist_km);
                    let walk_min = round1(path.duration_min.max((path.dist_km / WALK_SPEED_KMH) * 60.0 * 0.75).max(0.5));
                    leg.base_time_min = walk_min;
                    leg.live_time_min = walk_min;
                    updated_any_metrics = true;
                }
            }

            if updated_any_metrics {
                opt.total_time_min = round1(
                    opt.legs
                        .iter()
                        .map(|l| l.live_time_min + l.wait_time_min)
                        .sum::<f64>(),
                );
                opt.base_time_min = round1(
                    opt.legs
                        .iter()
                        .map(|l| l.base_time_min + l.wait_time_min)
                        .sum::<f64>(),
                );
                opt.delay_min = round1((opt.total_time_min - opt.base_time_min).max(0.0));
                opt.total_distance_km = round2(opt.legs.iter().map(|l| l.distance_km).sum::<f64>());
                opt.walk_distance_km = round2(
                    opt.legs
                        .iter()
                        .filter(|l| l.mode == TransportMode::Walk)
                        .map(|l| l.distance_km)
                        .sum::<f64>(),
                );
            }
        }
    }

    async fn fetch(&self, a: &LatLng, b: &LatLng) -> Option<CachedWalkPath> {
        for router in &self.routers {
            if !router.throttle.turn(MAX_FETCH_WAIT).await {
                continue;
            }
            if let Some(path) = self.fetch_from(router, a, b).await {
                return Some(path);
            }
        }
        None
    }

    async fn fetch_from(&self, router: &Router, a: &LatLng, b: &LatLng) -> Option<CachedWalkPath> {
        let url = format!(
            "{}/{:.6},{:.6};{:.6},{:.6}?overview=full&geometries=geojson",
            router.base_url, a.lng, a.lat, b.lng, b.lat
        );
        let result = self.client.get(url).send().await;
        router.throttle.observe(&result);
        let resp = result.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        parse_osrm_route(&resp.json().await.ok()?, router.estimate_walk_duration)
    }

    async fn remember(&self, key: String, path: CachedWalkPath) {
        let mut cache = self.cache.write().await;
        if cache.len() >= MAX_CACHE_ENTRIES {
            // Simple eviction to keep memory bounded without extra deps.
            let drop_keys: Vec<String> = cache.keys().take(400).cloned().collect();
            for k in drop_keys {
                cache.remove(&k);
            }
        }
        cache.insert(key, path);
    }
}

/// Whether this is a point the visitor chose (often their GPS position) rather than a stop.
fn is_visitor_point(stop: &RouteStop) -> bool {
    stop.id == "origin" || stop.id == "destination"
}

/// The position other services may see: stops exactly, visitors only to about 100 m.
fn shared_point(stop: &RouteStop) -> LatLng {
    let round = |v: f64| {
        if is_visitor_point(stop) {
            (v * 1000.0).round() / 1000.0
        } else {
            v
        }
    };
    LatLng {
        lat: round(stop.lat),
        lng: round(stop.lng),
    }
}

fn pair_key(a: &LatLng, b: &LatLng) -> String {
    format!("{:.4},{:.4}__{:.4},{:.4}", a.lat, a.lng, b.lat, b.lng)
}

fn parse_osrm_route(json: &serde_json::Value, estimate_walk_duration: bool) -> Option<CachedWalkPath> {
    let route = json.get("routes")?.get(0)?;
    let coords = route.get("geometry")?.get("coordinates")?.as_array()?;
    if coords.len() < 2 {
        return None;
    }

    let mut pts = Vec::with_capacity(coords.len());
    for pair in coords {
        let lng = pair.get(0)?.as_f64()?;
        let lat = pair.get(1)?.as_f64()?;
        pts.push(LatLng { lat, lng });
    }

    let dist_m = route.get("distance")?.as_f64()?;
    let dist_km = dist_m / 1000.0;
    let duration_min = if estimate_walk_duration {
        (dist_km / WALK_SPEED_KMH) * 60.0
    } else {
        route.get("duration")?.as_f64().unwrap_or(dist_m / 1.25) / 60.0
    };

    Some(CachedWalkPath {
        dist_km,
        duration_min,
        polyline: simplify_polyline(pts, MAX_POLYLINE_POINTS),
    })
}

fn simplify_polyline(pts: Vec<LatLng>, max_pts: usize) -> Vec<LatLng> {
    if pts.len() <= max_pts || max_pts < 2 {
        return pts;
    }
    let mut out = Vec::with_capacity(max_pts);
    let last_idx = pts.len() - 1;
    for i in 0..max_pts {
        let idx = (i * last_idx) / (max_pts - 1);
        out.push(pts[idx].clone());
    }
    out
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    fn stop(id: &str, lat: f64, lng: f64) -> RouteStop {
        RouteStop {
            id: id.into(),
            name: id.into(),
            lat,
            lng,
        }
    }

    fn walk(from: RouteStop, to: RouteStop) -> RouteOption {
        let polyline = vec![
            LatLng { lat: from.lat, lng: from.lng },
            LatLng { lat: to.lat, lng: to.lng },
        ];
        let leg = crate::models::RouteLeg {
            mode: TransportMode::Walk,
            route_id: String::new(),
            route_name: String::new(),
            line_color: String::new(),
            corridor: String::new(),
            from,
            to,
            stops: vec![],
            stop_count: 1,
            distance_km: 1.0,
            base_time_min: 1.0,
            live_time_min: 1.0,
            wait_time_min: 0.0,
            fare_inr: 0.0,
            ac: false,
            luggage_friendly: true,
            status: crate::models::EdgeStatus::Active,
            confidence: 1.0,
            advisories: vec![],
            edge_ids: vec![],
            polyline,
            train_no: None,
            train_name: None,
            next_departure: None,
            arrival_time: None,
            days_label: None,
            is_galloping: false,
            ladies_special: false,
            timetable_source: None,
        };
        RouteOption {
            id: String::new(),
            label: String::new(),
            primary_objective: crate::models::RouteObjective::Fastest,
            total_time_min: 1.0,
            base_time_min: 1.0,
            delay_min: 0.0,
            total_distance_km: 1.0,
            total_fare_inr: 0.0,
            transfers: 0,
            walk_distance_km: 1.0,
            modes_used: vec![],
            ac_share_pct: 0,
            reliability_pct: 0,
            traffic_risk: String::new(),
            luggage_friendly: true,
            has_disruption: false,
            badges: vec![],
            trade_off_summary: String::new(),
            legs: vec![leg],
        }
    }

    #[tokio::test]
    async fn one_failed_lookup_keeps_the_others_and_positions_are_rounded() {
        let asked = Arc::new(Mutex::new(Vec::<String>::new()));
        let log = Arc::clone(&asked);
        let app = axum::Router::new().fallback(move |uri: axum::http::Uri| {
            let mut asked = log.lock().unwrap();
            asked.push(uri.path().to_string());
            let body = if asked.len() == 1 {
                serde_json::json!({ "code": "NoRoute" })
            } else {
                serde_json::json!({ "routes": [{ "distance": 900.0, "duration": 700.0,
                    "geometry": { "coordinates": [[88.36, 22.57], [88.365, 22.57], [88.36, 22.575]] } }] })
            };
            async move { axum::Json(body) }
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let router = Arc::new(WalkRouter::with_routers(vec![Router::new(
            &base,
            false,
            Duration::from_millis(20),
        )]));

        let mut routes: Vec<RouteOption> = (0..4)
            .map(|i| {
                let lat = 22.571234 + f64::from(i) * 0.01;
                walk(stop("origin", lat, 88.361234), stop("s", lat + 0.006543, 88.361234))
            })
            .collect();
        // Too short to look up without giving away or distorting the visitor's position.
        routes.push(walk(stop("origin", 22.5, 88.3), stop("s", 22.5015, 88.3)));
        router.enrich_routes(&mut routes).await;

        let snapped = routes.iter().filter(|r| r.legs[0].polyline.len() == 3).count();
        assert_eq!(snapped, 3, "only the failed lookup keeps its straight line");
        let first = &routes.iter().find(|r| r.legs[0].polyline.len() == 3).unwrap().legs[0];
        assert_eq!(first.polyline[0].lng, 88.361234, "the visitor still sees the exact start");

        let asked = asked.lock().unwrap();
        assert_eq!(asked.len(), 4);
        assert!(asked.iter().all(|p| p.starts_with("/88.361000,22.") && p.contains("88.361234")));
        assert!(!asked.iter().any(|p| p.contains("1234;")), "exact position was sent: {asked:?}");
    }
}
