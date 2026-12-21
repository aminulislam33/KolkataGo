use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

use tokio::sync::RwLock;
use tokio::task::JoinSet;

use crate::graph::haversine_km;
use crate::models::{LatLng, RouteOption, TransportMode};

const MAX_CACHE_ENTRIES: usize = 2000;
const MAX_UNCACHED_FETCHES_PER_REQUEST: usize = 6;
const MAX_CONCURRENT_FETCHES: usize = 2;
const MIN_WALK_KM_TO_SNAP: f64 = 0.04;
const WALK_SPEED_KMH: f64 = 4.5;
const MAX_POLYLINE_POINTS: usize = 60;

#[derive(Clone, Debug)]
struct CachedWalkPath {
    dist_km: f64,
    duration_min: f64,
    polyline: Vec<LatLng>,
}

/// Cached client for street-following pedestrian routes using FOSSGIS's free OSRM foot router.
/// Falls back silently to the existing polyline if the remote router times out or is unreachable.
pub struct WalkRouter {
    client: reqwest::Client,
    cache: RwLock<HashMap<String, CachedWalkPath>>,
}

impl WalkRouter {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_millis(3200))
            .user_agent("KolkataGo/1.2 (public transit planner)")
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            client,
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
                let a = LatLng {
                    lat: leg.from.lat,
                    lng: leg.from.lng,
                };
                let b = LatLng {
                    lat: leg.to.lat,
                    lng: leg.to.lng,
                };
                if haversine_km(a.lat, a.lng, b.lat, b.lng) < MIN_WALK_KM_TO_SNAP {
                    continue;
                }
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

        // 3. Fetch uncached pairs with bounded concurrency (max 2 in flight so FOSSGIS doesn't throttle).
        if !misses.is_empty() {
            let sem = Arc::new(tokio::sync::Semaphore::new(MAX_CONCURRENT_FETCHES));
            let mut join_set = JoinSet::new();
            for (key, a, b) in misses.into_iter().take(MAX_UNCACHED_FETCHES_PER_REQUEST) {
                let client = self.client.clone();
                let permit_sem = Arc::clone(&sem);
                join_set.spawn(async move {
                    let _permit = permit_sem.acquire_owned().await.ok();
                    let fetched = fetch_osrm_foot(&client, &a, &b).await;
                    (key, fetched)
                });
            }

            let mut to_insert: Vec<(String, CachedWalkPath)> = Vec::new();
            while let Some(Ok((key, Some(path)))) = join_set.join_next().await {
                resolved.insert(key.clone(), path.clone());
                to_insert.push((key, path));
            }

            if !to_insert.is_empty() {
                let mut guard = self.cache.write().await;
                if guard.len() + to_insert.len() > MAX_CACHE_ENTRIES {
                    // Simple eviction to keep memory bounded without extra deps.
                    let drop_keys: Vec<String> = guard.keys().take(400).cloned().collect();
                    for k in drop_keys {
                        guard.remove(&k);
                    }
                }
                for (k, v) in to_insert {
                    guard.insert(k, v);
                }
            }
        }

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
                let key = pair_key(&a, &b);
                let rev = pair_key(&b, &a);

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
}

fn pair_key(a: &LatLng, b: &LatLng) -> String {
    format!("{:.4},{:.4}__{:.4},{:.4}", a.lat, a.lng, b.lat, b.lng)
}

async fn fetch_osrm_foot(client: &reqwest::Client, a: &LatLng, b: &LatLng) -> Option<CachedWalkPath> {
    // Primary: FOSSGIS real pedestrian router (uses footpaths, footbridges & ignores one-way car rules).
    let foot_url = format!(
        "https://routing.openstreetmap.de/routed-foot/route/v1/foot/{:.6},{:.6};{:.6},{:.6}?overview=full&geometries=geojson",
        a.lng, a.lat, b.lng, b.lat
    );
    if let Some(path) = fetch_osrm_url(client, &foot_url, false).await {
        return Some(path);
    }

    // Fallback: main OSRM road router so users still get street-following paths if routed-foot throttles.
    let road_url = format!(
        "https://router.project-osrm.org/route/v1/driving/{:.6},{:.6};{:.6},{:.6}?overview=full&geometries=geojson",
        a.lng, a.lat, b.lng, b.lat
    );
    fetch_osrm_url(client, &road_url, true).await
}

async fn fetch_osrm_url(
    client: &reqwest::Client,
    url: &str,
    estimate_walk_duration: bool,
) -> Option<CachedWalkPath> {
    let resp = client.get(url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let json: serde_json::Value = resp.json().await.ok()?;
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
