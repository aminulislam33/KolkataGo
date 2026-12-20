use std::collections::HashMap;
use std::fs;
use std::path::Path;

use crate::models::{Bounds, NetworkFile, TransitEdge, TransitNode, TransportMode};

const EARTH_RADIUS_KM: f64 = 6371.0088;
const GRID_SIZE: usize = 32;

pub fn haversine_km(lat1: f64, lng1: f64, lat2: f64, lng2: f64) -> f64 {
    let d_lat = (lat2 - lat1).to_radians();
    let d_lng = (lng2 - lng1).to_radians();
    let a = (d_lat / 2.0).sin().powi(2)
        + lat1.to_radians().cos() * lat2.to_radians().cos() * (d_lng / 2.0).sin().powi(2);
    2.0 * EARTH_RADIUS_KM * a.sqrt().min(1.0).asin()
}

#[derive(Debug, Clone)]
pub struct IndexedEdge {
    pub idx: usize,
    pub from: usize,
    pub to: usize,
    pub route_idx: u16,
    pub data: TransitEdge,
}

#[derive(Debug, Clone)]
pub struct NearbyCandidate {
    pub node_idx: usize,
    pub distance_km: f64,
    pub walk_time_min: f64,
}

pub struct TransitGraph {
    pub city: String,
    pub version: String,
    pub bounds: Bounds,
    pub nodes: Vec<TransitNode>,
    pub node_index: HashMap<String, usize>,
    pub edges: Vec<IndexedEdge>,
    pub edge_index: HashMap<String, usize>,
    pub adj: Vec<Vec<usize>>,
    grid: Vec<Vec<usize>>,
    lat_step: f64,
    lng_step: f64,
}

impl TransitGraph {
    pub fn load_from_file<P: AsRef<Path>>(path: P) -> Result<Self, String> {
        let raw = fs::read_to_string(path.as_ref())
            .map_err(|e| format!("Failed to read network file {:?}: {e}", path.as_ref()))?;
        let parsed: NetworkFile =
            serde_json::from_str(&raw).map_err(|e| format!("Invalid network JSON: {e}"))?;
        Ok(Self::from_network(parsed))
    }

    pub fn from_network(file: NetworkFile) -> Self {
        let mut node_index = HashMap::with_capacity(file.nodes.len());
        for (idx, node) in file.nodes.iter().enumerate() {
            node_index.insert(node.id.clone(), idx);
        }

        let mut route_map: HashMap<String, u16> = HashMap::new();
        let mut next_route_idx: u16 = 1;
        let mut edges = Vec::with_capacity(file.edges.len());
        let mut edge_index = HashMap::with_capacity(file.edges.len());
        let mut adj = vec![Vec::new(); file.nodes.len()];

        for edge in file.edges {
            let Some(&from) = node_index.get(&edge.from) else {
                continue;
            };
            let Some(&to) = node_index.get(&edge.to) else {
                continue;
            };
            let route_idx = *route_map.entry(edge.route_id.clone()).or_insert_with(|| {
                let id = next_route_idx;
                next_route_idx = next_route_idx.saturating_add(1);
                id
            });
            let idx = edges.len();
            edge_index.insert(edge.id.clone(), idx);
            adj[from].push(idx);
            edges.push(IndexedEdge {
                idx,
                from,
                to,
                route_idx,
                data: edge,
            });
        }

        let lat_span = (file.bounds.max_lat - file.bounds.min_lat).max(0.01);
        let lng_span = (file.bounds.max_lng - file.bounds.min_lng).max(0.01);
        let lat_step = lat_span / GRID_SIZE as f64;
        let lng_step = lng_span / GRID_SIZE as f64;
        let mut grid = vec![Vec::new(); GRID_SIZE * GRID_SIZE];

        for (idx, node) in file.nodes.iter().enumerate() {
            let cell = grid_cell(
                node.lat,
                node.lng,
                &file.bounds,
                lat_step,
                lng_step,
            );
            grid[cell].push(idx);
        }

        Self {
            city: file.city,
            version: file.version,
            bounds: file.bounds,
            nodes: file.nodes,
            node_index,
            edges,
            edge_index,
            adj,
            grid,
            lat_step,
            lng_step,
        }
    }

    /// Spatial proximity search returning top viable boarding/alighting nodes across modes.
    pub fn nearest_candidates(
        &self,
        lat: f64,
        lng: f64,
        radius_km: f64,
        max_candidates: usize,
    ) -> Vec<NearbyCandidate> {
        let mut found: Vec<NearbyCandidate> = Vec::new();
        let d_lat_cells = ((radius_km / 111.0) / self.lat_step).ceil() as isize + 1;
        let cos_lat = lat.to_radians().cos().abs().max(0.2);
        let d_lng_cells = ((radius_km / (111.0 * cos_lat)) / self.lng_step).ceil() as isize + 1;

        let c_lat = (((lat - self.bounds.min_lat) / self.lat_step).floor() as isize)
            .clamp(0, (GRID_SIZE - 1) as isize);
        let c_lng = (((lng - self.bounds.min_lng) / self.lng_step).floor() as isize)
            .clamp(0, (GRID_SIZE - 1) as isize);

        for r in (c_lat - d_lat_cells).max(0)..=(c_lat + d_lat_cells).min((GRID_SIZE - 1) as isize) {
            for c in (c_lng - d_lng_cells).max(0)..=(c_lng + d_lng_cells).min((GRID_SIZE - 1) as isize) {
                let cell = (r as usize) * GRID_SIZE + (c as usize);
                for &node_idx in &self.grid[cell] {
                    let n = &self.nodes[node_idx];
                    let dist = haversine_km(lat, lng, n.lat, n.lng);
                    if dist <= radius_km {
                        let walk_dist = (dist * 1.18).max(0.02);
                        let walk_time = (walk_dist / 4.5) * 60.0;
                        found.push(NearbyCandidate {
                            node_idx,
                            distance_km: walk_dist,
                            walk_time_min: walk_time,
                        });
                    }
                }
            }
        }

        // If outside dense coverage or sparse area, fall back to full scan for closest hubs.
        if found.is_empty() {
            for (node_idx, n) in self.nodes.iter().enumerate() {
                let dist = haversine_km(lat, lng, n.lat, n.lng);
                let walk_dist = (dist * 1.18).max(0.02);
                found.push(NearbyCandidate {
                    node_idx,
                    distance_km: walk_dist,
                    walk_time_min: (walk_dist / 4.5) * 60.0,
                });
            }
        }

        found.sort_by(|a, b| a.distance_km.total_cmp(&b.distance_km));

        // Ensure multi-modal diversity: pick closest per node type first, then fill by distance.
        let mut selected = Vec::with_capacity(max_candidates);
        let mut picked = vec![false; self.nodes.len()];
        let mut type_seen = HashMap::new();

        for cand in &found {
            let nt = self.nodes[cand.node_idx].node_type;
            let count = type_seen.entry(nt).or_insert(0usize);
            if *count < 2 && selected.len() < max_candidates {
                selected.push(cand.clone());
                picked[cand.node_idx] = true;
                *count += 1;
            }
        }

        for cand in found {
            if selected.len() >= max_candidates {
                break;
            }
            if !picked[cand.node_idx] {
                selected.push(cand);
            }
        }

        selected
    }

    pub fn edges_near(&self, lat: f64, lng: f64, radius_km: f64, limit: usize) -> Vec<String> {
        let mut scored: Vec<(f64, String)> = Vec::new();
        for edge in &self.edges {
            if edge.data.mode == TransportMode::Walk {
                continue;
            }
            let u = &self.nodes[edge.from];
            let v = &self.nodes[edge.to];
            let mid_lat = (u.lat + v.lat) * 0.5;
            let mid_lng = (u.lng + v.lng) * 0.5;
            let d = haversine_km(lat, lng, mid_lat, mid_lng)
                .min(haversine_km(lat, lng, u.lat, u.lng))
                .min(haversine_km(lat, lng, v.lat, v.lng));
            if d <= radius_km {
                scored.push((d, edge.data.id.clone()));
            }
        }
        scored.sort_by(|a, b| a.0.total_cmp(&b.0));
        scored.into_iter().take(limit).map(|(_, id)| id).collect()
    }

    pub fn search_nodes(&self, query: &str, limit: usize) -> Vec<TransitNode> {
        let q = query.trim().to_lowercase();
        if q.is_empty() {
            let featured = [
                "m_green_howrah",
                "m_green_sealdah",
                "m_blue_esplanade",
                "m_blue_parkstreet",
                "m_green_sectorv",
                "m_yellow_airport",
                "b_gariahat",
                "b_jadavpur8b",
                "m_blue_kalighat",
                "b_biswabangla",
                "m_blue_dumdum",
                "m_blue_kavisubhash",
            ];
            let mut res = Vec::new();
            for id in featured {
                if let Some(&idx) = self.node_index.get(id) {
                    res.push(self.nodes[idx].clone());
                }
            }
            return res;
        }

        let mut scored: Vec<(i32, &TransitNode)> = Vec::new();
        for node in &self.nodes {
            let name_l = node.name.to_lowercase();
            let zone_l = node.zone.to_lowercase();
            let mut score = 0;

            if name_l == q {
                score = 100;
            } else if name_l.starts_with(&q) {
                score = 80;
            } else if node.aliases.iter().any(|a| a.to_lowercase() == q) {
                score = 78;
            } else if node.aliases.iter().any(|a| a.to_lowercase().starts_with(&q)) {
                score = 65;
            } else if name_l.contains(&q) {
                score = 50;
            } else if node.aliases.iter().any(|a| a.to_lowercase().contains(&q)) {
                score = 45;
            } else if zone_l.contains(&q) {
                score = 20;
            }

            if score > 0 {
                // Slight preference for Metro & Rail hubs in autocomplete.
                score += match node.node_type {
                    crate::models::NodeType::Metro => 6,
                    crate::models::NodeType::Rail => 4,
                    crate::models::NodeType::BusStop => 2,
                    _ => 0,
                };
                scored.push((score, node));
            }
        }

        scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.name.cmp(&b.1.name)));
        scored.into_iter().take(limit).map(|(_, n)| n.clone()).collect()
    }
}

fn grid_cell(lat: f64, lng: f64, bounds: &Bounds, lat_step: f64, lng_step: f64) -> usize {
    let r = (((lat - bounds.min_lat) / lat_step).floor() as isize)
        .clamp(0, (GRID_SIZE - 1) as isize) as usize;
    let c = (((lng - bounds.min_lng) / lng_step).floor() as isize)
        .clamp(0, (GRID_SIZE - 1) as isize) as usize;
    r * GRID_SIZE + c
}
