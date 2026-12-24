use std::collections::HashMap;
use std::fs;
use std::path::Path;

use crate::models::{
    Bounds, ContributionKind, ContributionRecord, CreateReportRequest, DraftStop, LatLng, NetworkFile, TransitEdge,
    TransitNode, TransportMode,
};

const EARTH_RADIUS_KM: f64 = 6371.0088;
const GRID_SIZE: usize = 32;
const WALK_ROUTE_ID: &str = "walk_transfer";
/// A report only affects a route that actually passes this close to the reported point.
const REPORT_ROUTE_RADIUS_KM: f64 = 2.0;
pub const MAX_CONTRIBUTION_STOPS: usize = 150;
/// Slack around the network bounds (~15 km) for stops just past the current edge.
const BOUNDS_MARGIN_DEG: f64 = 0.15;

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

#[derive(Debug, Clone)]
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

    pub fn within_service_area(&self, lat: f64, lng: f64) -> bool {
        let m = BOUNDS_MARGIN_DEG;
        (self.bounds.min_lat - m..=self.bounds.max_lat + m).contains(&lat)
            && (self.bounds.min_lng - m..=self.bounds.max_lng + m).contains(&lng)
    }

    /// Edges a disruption report may influence: at most one route, and only if that route
    /// passes near the reported point. This caps the damage of any single report.
    pub fn report_targets(
        &self,
        edge_ids: &[String],
        route_id: Option<&str>,
        lat: f64,
        lng: f64,
    ) -> Vec<usize> {
        let mut listed = edge_ids
            .iter()
            .filter_map(|id| self.edge_index.get(id).copied())
            .peekable();
        let mut targets: Vec<usize> = if let Some(&first) = listed.peek() {
            let route = &self.edges[first].data.route_id;
            listed
                .filter(|&i| &self.edges[i].data.route_id == route)
                .collect()
        } else if let Some(rid) = route_id {
            self.edges
                .iter()
                .filter(|e| e.data.route_id == rid)
                .map(|e| e.idx)
                .collect()
        } else {
            return self
                .edges_near(lat, lng, 0.9, 10)
                .into_iter()
                .filter_map(|id| self.edge_index.get(&id).copied())
                .collect();
        };
        targets.sort_unstable();
        targets.dedup();

        // Walking links all share one route id city-wide, so each must be near on its own.
        if targets
            .first()
            .is_some_and(|&i| self.edges[i].data.route_id == WALK_ROUTE_ID)
        {
            targets.retain(|&i| self.edge_passes_near(i, lat, lng));
        } else if !targets.iter().any(|&i| self.edge_passes_near(i, lat, lng)) {
            targets.clear();
        }
        targets
    }

    fn edge_passes_near(&self, idx: usize, lat: f64, lng: f64) -> bool {
        let edge = &self.edges[idx];
        let near = |a: f64, b: f64| haversine_km(lat, lng, a, b) <= REPORT_ROUTE_RADIUS_KM;
        [edge.from, edge.to]
            .iter()
            .any(|&n| near(self.nodes[n].lat, self.nodes[n].lng))
            || edge
                .data
                .polyline
                .as_ref()
                .is_some_and(|pts| pts.iter().any(|p| near(p.lat, p.lng)))
    }

    /// Validates a report and trims it to what the graph can legitimately apply.
    pub fn sanitize_report(&self, req: &mut CreateReportRequest) -> Result<(), String> {
        if !self.within_service_area(req.lat, req.lng) {
            return Err("Report location is outside the Kolkata service area.".to_string());
        }
        if !req.edge_ids.is_empty() {
            let targets = self.report_targets(&req.edge_ids, None, req.lat, req.lng);
            if targets.is_empty() {
                return Err("The reported route does not pass near this location.".to_string());
            }
            req.edge_ids = targets
                .into_iter()
                .map(|i| self.edges[i].data.id.clone())
                .collect();
        }
        if req.route_id.as_deref().is_some_and(|s| s.len() > 100) {
            return Err("Invalid route id.".to_string());
        }
        for text in [&mut req.route_name, &mut req.corridor].into_iter().flatten() {
            *text = text.chars().take(160).collect();
        }
        Ok(())
    }

    /// Rules every contribution must satisfy, on submission and again before it goes live.
    pub fn check_contribution(
        &self,
        kind: ContributionKind,
        mode: TransportMode,
        route_id: Option<&str>,
        stops: &[DraftStop],
    ) -> Result<(), String> {
        if !mode.is_road() {
            return Err("Only bus and auto contributions are accepted.".to_string());
        }
        if stops.is_empty() {
            return Err("At least one verified stop is required.".to_string());
        }
        if stops.len() > MAX_CONTRIBUTION_STOPS {
            return Err(format!("At most {MAX_CONTRIBUTION_STOPS} stops are allowed."));
        }
        for s in stops {
            let name = s.name.trim();
            if name.is_empty() || name.chars().count() > 120 || name.contains(['<', '>']) {
                return Err("Stop names must be 1-120 characters without < or >.".to_string());
            }
            if s.zone.chars().count() > 80
                || s.source.len() > 40
                || s.id.as_deref().is_some_and(|id| id.len() > 100)
            {
                return Err(format!("Details for stop '{name}' are too long."));
            }
            if !self.within_service_area(s.lat, s.lng) {
                return Err(format!("Stop '{name}' is outside the Kolkata service area."));
            }
        }
        if kind == ContributionKind::AddStop {
            return Ok(());
        }

        let first = stops[0].name.trim().to_lowercase();
        if stops.iter().all(|s| s.name.trim().to_lowercase() == first) {
            return Err("A route needs at least two different stops.".to_string());
        }
        let route_id = route_id.filter(|s| !s.trim().is_empty());
        let existing_mode = route_id.and_then(|rid| {
            self.edges
                .iter()
                .find(|e| e.data.route_id == rid)
                .map(|e| e.data.mode)
        });
        match kind {
            ContributionKind::CorrectRoute if existing_mode != Some(mode) => {
                Err("Choose an existing bus or auto route to correct.".to_string())
            }
            ContributionKind::AddRoute if existing_mode.is_some() => {
                Err("That route already exists; submit a correction instead.".to_string())
            }
            _ => Ok(()),
        }
    }

    pub fn search_nodes(&self, query: &str, limit: usize) -> Vec<TransitNode> {
        let raw_q = query.trim().to_lowercase();
        let norm_q = normalize_search_text(query);
        let comp_q = compact_search_text(query);
        if norm_q.is_empty() && comp_q.is_empty() {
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

        let q_tokens: Vec<&str> = norm_q.split_whitespace().collect();
        let mut scored: Vec<(i32, &TransitNode)> = Vec::new();

        for node in &self.nodes {
            let score = score_node_match(node, &raw_q, &norm_q, &comp_q, &q_tokens);
            if score > 0 {
                // Slight preference for Metro & Rail hubs in autocomplete.
                let bonus = match node.node_type {
                    crate::models::NodeType::Metro => 6,
                    crate::models::NodeType::Rail => 4,
                    crate::models::NodeType::BusStop => 2,
                    _ => 0,
                };
                scored.push((score + bonus, node));
            }
        }

        scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.name.cmp(&b.1.name)));
        scored.into_iter().take(limit).map(|(_, n)| n.clone()).collect()
    }

    fn ensure_node(&mut self, stop: &DraftStop) -> usize {
        if let Some(ref id) = stop.id {
            if let Some(&idx) = self.node_index.get(id) {
                return idx;
            }
        }
        // Check by exact lowercase name too to avoid duplicate nodes
        let name_l = stop.name.trim().to_lowercase();
        if let Some((idx, _)) = self
            .nodes
            .iter()
            .enumerate()
            .find(|(_, n)| n.name.to_lowercase() == name_l)
        {
            return idx;
        }

        let slug: String = name_l
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
            .collect::<String>()
            .trim_matches('_')
            .chars()
            .take(24)
            .collect();
        let mut id = format!("c_{slug}");
        let mut seq = 1;
        while self.node_index.contains_key(&id) {
            id = format!("c_{slug}_{seq}");
            seq += 1;
        }

        let idx = self.nodes.len();
        let node = TransitNode {
            id: id.clone(),
            name: stop.name.trim().to_string(),
            lat: stop.lat,
            lng: stop.lng,
            node_type: stop.node_type.clone(),
            zone: stop.zone.clone(),
            aliases: vec![],
            ac_available: false,
            step_free: false,
            covered: false,
        };
        let cell = grid_cell(node.lat, node.lng, &self.bounds, self.lat_step, self.lng_step);
        self.grid[cell].push(idx);
        self.node_index.insert(id, idx);
        self.nodes.push(node);
        self.adj.push(Vec::new());

        // Link newly added stop with walking transfers to nearby hubs (<= 0.55 km) so it's immediately routable.
        let mut nearby: Vec<(usize, f64)> = Vec::new();
        for (other_idx, other) in self.nodes.iter().enumerate() {
            if other_idx == idx {
                continue;
            }
            let d = haversine_km(stop.lat, stop.lng, other.lat, other.lng);
            if d <= 0.55 {
                nearby.push((other_idx, d));
            }
        }
        nearby.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
        for (other_idx, d) in nearby.into_iter().take(4) {
            let walk_dist = ((d * 1.2).max(0.05) * 100.0).round() / 100.0;
            let walk_min = ((walk_dist / 4.2) * 60.0).max(1.0);
            let a_id = self.nodes[idx].id.clone();
            let b_id = self.nodes[other_idx].id.clone();
            self.push_edge_raw(
                idx,
                other_idx,
                0,
                TransitEdge {
                    id: format!("e_comm_w_{}_{}", idx, other_idx),
                    from: a_id.clone(),
                    to: b_id.clone(),
                    mode: TransportMode::Walk,
                    route_id: "walk_transfer".to_string(),
                    route_name: "Walking Transfer".to_string(),
                    line_color: "#64748B".to_string(),
                    base_time_min: walk_min,
                    distance_km: walk_dist,
                    fare_inr: 0.0,
                    boarding_fare_inr: 0.0,
                    ac: false,
                    luggage_friendly: true,
                    frequency_min: 1.0,
                    reliability_score: 0.99,
                    corridor: "Walking Transfer".to_string(),
                    polyline: None,
                },
            );
            self.push_edge_raw(
                other_idx,
                idx,
                0,
                TransitEdge {
                    id: format!("e_comm_w_{}_{}", other_idx, idx),
                    from: b_id,
                    to: a_id,
                    mode: TransportMode::Walk,
                    route_id: "walk_transfer".to_string(),
                    route_name: "Walking Transfer".to_string(),
                    line_color: "#64748B".to_string(),
                    base_time_min: walk_min,
                    distance_km: walk_dist,
                    fare_inr: 0.0,
                    boarding_fare_inr: 0.0,
                    ac: false,
                    luggage_friendly: true,
                    frequency_min: 1.0,
                    reliability_score: 0.99,
                    corridor: "Walking Transfer".to_string(),
                    polyline: None,
                },
            );
        }
        idx
    }

    fn push_edge_raw(&mut self, from: usize, to: usize, route_idx: u16, data: TransitEdge) {
        let idx = self.edges.len();
        self.edge_index.insert(data.id.clone(), idx);
        self.adj[from].push(idx);
        self.edges.push(IndexedEdge {
            idx,
            from,
            to,
            route_idx,
            data,
        });
    }

    /// Promotes an approved community contribution into the live in-memory graph.
    /// Re-checks the rules, since stored records may predate them.
    pub fn apply_approved_contribution(&mut self, rec: &ContributionRecord) -> Result<(), String> {
        self.check_contribution(rec.kind, rec.mode, rec.route_id.as_deref(), &rec.stops)?;
        let node_indices: Vec<usize> = rec.stops.iter().map(|s| self.ensure_node(s)).collect();
        if rec.kind == ContributionKind::AddStop {
            return Ok(());
        }
        // Differently named stops can still resolve to one node; never delete a route for nothing.
        if node_indices.windows(2).all(|w| w[0] == w[1]) {
            return Err("A route needs at least two different stops.".to_string());
        }

        let target_route_id = rec
            .route_id
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| format!("comm_{}", rec.id));

        // If correcting an existing route, drop its previous edges and rebuild adj/edge_index cleanly.
        if rec.kind == ContributionKind::CorrectRoute {
            self.edges.retain(|e| e.data.route_id != target_route_id);
            self.adj = vec![Vec::new(); self.nodes.len()];
            self.edge_index.clear();
            for (new_idx, e) in self.edges.iter_mut().enumerate() {
                e.idx = new_idx;
                self.edge_index.insert(e.data.id.clone(), new_idx);
                self.adj[e.from].push(new_idx);
            }
        }

        let next_route_idx = self
            .edges
            .iter()
            .map(|e| e.route_idx)
            .max()
            .unwrap_or(1)
            .saturating_add(1);

        let line_color = match rec.mode {
            TransportMode::Metro => "#004B8D",
            TransportMode::Rail => "#64748B",
            TransportMode::Auto => "#009B5D",
            TransportMode::Bus | TransportMode::Walk => {
                if rec.ac {
                    "#0EA5E9"
                } else {
                    "#0284C7"
                }
            }
        };
        let speed_kmh = match rec.mode {
            TransportMode::Metro => 34.0,
            TransportMode::Rail => 38.0,
            TransportMode::Auto => 18.0,
            TransportMode::Bus | TransportMode::Walk => 17.5,
        };
        let (fare_per_km, boarding_fare) = match rec.mode {
            TransportMode::Metro => (1.5, 5.0),
            TransportMode::Rail => (0.5, 5.0),
            TransportMode::Auto => (2.5, 10.0),
            TransportMode::Bus | TransportMode::Walk => {
                if rec.ac {
                    (2.2, 20.0)
                } else {
                    (1.4, 10.0)
                }
            }
        };

        let mut seq = 0usize;
        for w in node_indices.windows(2) {
            let (u, v) = (w[0], w[1]);
            if u == v {
                continue;
            }
            let a = self.nodes[u].clone();
            let b = self.nodes[v].clone();
            let dist_km = ((haversine_km(a.lat, a.lng, b.lat, b.lng) * 1.25).max(0.25) * 100.0).round() / 100.0;
            let base_time_min = (((dist_km / speed_kmh) * 60.0 + 1.0) * 10.0).round() / 10.0;
            let polyline = Some(vec![
                LatLng { lat: a.lat, lng: a.lng },
                LatLng { lat: b.lat, lng: b.lng },
            ]);

            self.push_edge_raw(
                u,
                v,
                next_route_idx,
                TransitEdge {
                    id: format!("e_comm_{}_{}", rec.id, seq),
                    from: a.id.clone(),
                    to: b.id.clone(),
                    mode: rec.mode,
                    route_id: target_route_id.clone(),
                    route_name: rec.route_name.clone(),
                    line_color: line_color.to_string(),
                    base_time_min,
                    distance_km: dist_km,
                    fare_inr: fare_per_km,
                    boarding_fare_inr: boarding_fare,
                    ac: rec.ac,
                    luggage_friendly: matches!(rec.mode, TransportMode::Metro | TransportMode::Rail) || rec.ac,
                    frequency_min: 14.0,
                    reliability_score: 0.72,
                    corridor: rec.corridor.clone(),
                    polyline: polyline.clone(),
                },
            );
            seq += 1;

            if rec.bidirectional {
                let rev_poly = polyline.map(|mut p| {
                    p.reverse();
                    p
                });
                self.push_edge_raw(
                    v,
                    u,
                    next_route_idx,
                    TransitEdge {
                        id: format!("e_comm_{}_{}", rec.id, seq),
                        from: b.id,
                        to: a.id,
                        mode: rec.mode,
                        route_id: target_route_id.clone(),
                        route_name: rec.route_name.clone(),
                        line_color: line_color.to_string(),
                        base_time_min,
                        distance_km: dist_km,
                        fare_inr: fare_per_km,
                        boarding_fare_inr: boarding_fare,
                        ac: rec.ac,
                        luggage_friendly: matches!(rec.mode, TransportMode::Metro | TransportMode::Rail) || rec.ac,
                        frequency_min: 14.0,
                        reliability_score: 0.72,
                        corridor: rec.corridor.clone(),
                        polyline: rev_poly,
                    },
                );
                seq += 1;
            }
        }
        Ok(())
    }
}

fn grid_cell(lat: f64, lng: f64, bounds: &Bounds, lat_step: f64, lng_step: f64) -> usize {
    let r = (((lat - bounds.min_lat) / lat_step).floor() as isize)
        .clamp(0, (GRID_SIZE - 1) as isize) as usize;
    let c = (((lng - bounds.min_lng) / lng_step).floor() as isize)
        .clamp(0, (GRID_SIZE - 1) as isize) as usize;
    r * GRID_SIZE + c
}

/// Normalizes text for stop matching: lowercases, turns punctuation/separators into single spaces,
/// and collapses consecutive single-letter initials (so "B.E. College", "B. E. College", and
/// "BE College" all become "be college").
pub fn normalize_search_text(input: &str) -> String {
    let spaced: String = input
        .chars()
        .flat_map(|c| {
            if c.is_alphanumeric() {
                c.to_lowercase().collect::<Vec<_>>()
            } else {
                vec![' ']
            }
        })
        .collect();
    let raw_tokens: Vec<&str> = spaced.split_whitespace().collect();
    let mut out: Vec<String> = Vec::with_capacity(raw_tokens.len());
    let mut i = 0;
    while i < raw_tokens.len() {
        let is_single_letter = |t: &str| t.len() == 1 && t.bytes().all(|b| b.is_ascii_alphabetic());
        if is_single_letter(raw_tokens[i]) {
            let mut j = i;
            while j < raw_tokens.len() && is_single_letter(raw_tokens[j]) {
                j += 1;
            }
            if j - i >= 2 {
                out.push(raw_tokens[i..j].concat());
                i = j;
                continue;
            }
        }
        out.push(raw_tokens[i].to_string());
        i += 1;
    }
    out.join(" ")
}

/// Strips all non-alphanumeric characters and lowercases (so "B. E. College" == "becollege").
pub fn compact_search_text(input: &str) -> String {
    input
        .chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

/// Bounded optimal string alignment (restricted Damerau-Levenshtein) distance.
/// Returns `None` as soon as distance exceeds `max_dist`.
fn damerau_levenshtein_within(a: &[char], b: &[char], max_dist: usize) -> Option<usize> {
    let la = a.len();
    let lb = b.len();
    if la.abs_diff(lb) > max_dist {
        return None;
    }
    if la == 0 {
        return Some(lb);
    }
    if lb == 0 {
        return Some(la);
    }
    let cols = lb + 1;
    let mut dp = vec![0usize; (la + 1) * cols];
    for i in 0..=la {
        dp[i * cols] = i;
    }
    for j in 0..=lb {
        dp[j] = j;
    }
    for i in 1..=la {
        let mut row_min = usize::MAX;
        for j in 1..=lb {
            let cost = if a[i - 1] == b[j - 1] { 0 } else { 1 };
            let mut val = (dp[(i - 1) * cols + j] + 1)
                .min(dp[i * cols + j - 1] + 1)
                .min(dp[(i - 1) * cols + j - 1] + cost);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                val = val.min(dp[(i - 2) * cols + j - 2] + 1);
            }
            dp[i * cols + j] = val;
            if val < row_min {
                row_min = val;
            }
        }
        if row_min > max_dist {
            return None;
        }
    }
    let dist = dp[la * cols + lb];
    (dist <= max_dist).then_some(dist)
}

fn max_fuzzy_edits(token_len: usize) -> usize {
    if token_len >= 7 {
        2
    } else if token_len >= 4 {
        1
    } else {
        0
    }
}

fn score_node_match(
    node: &TransitNode,
    raw_q: &str,
    norm_q: &str,
    comp_q: &str,
    q_tokens: &[&str],
) -> i32 {
    let name_l = node.name.to_lowercase();
    let name_n = normalize_search_text(&node.name);
    let name_c = compact_search_text(&node.name);
    let zone_n = normalize_search_text(&node.zone);

    let alias_forms: Vec<(String, String, String)> = node
        .aliases
        .iter()
        .map(|a| (a.to_lowercase(), normalize_search_text(a), compact_search_text(a)))
        .collect();

    if name_l == raw_q || name_n == norm_q || (!comp_q.is_empty() && name_c == comp_q) {
        return 110;
    }
    if alias_forms
        .iter()
        .any(|(l, n, c)| l == raw_q || n == norm_q || (!comp_q.is_empty() && c == comp_q))
    {
        return 100;
    }
    if name_n.starts_with(norm_q) || (comp_q.len() >= 2 && name_c.starts_with(comp_q)) {
        return 88;
    }
    if alias_forms
        .iter()
        .any(|(_, n, c)| n.starts_with(norm_q) || (comp_q.len() >= 2 && c.starts_with(comp_q)))
    {
        return 80;
    }
    if name_n.contains(norm_q) || (comp_q.len() >= 2 && name_c.contains(comp_q)) {
        return 66;
    }
    if alias_forms
        .iter()
        .any(|(_, n, c)| n.contains(norm_q) || (comp_q.len() >= 2 && c.contains(comp_q)))
    {
        return 60;
    }

    // Collect distinct candidate tokens from name and aliases for order-independent & fuzzy matching.
    let mut cand_tokens: Vec<&str> = name_n.split_whitespace().collect();
    for (_, n, _) in &alias_forms {
        cand_tokens.extend(n.split_whitespace());
    }

    if !q_tokens.is_empty() {
        let mut all_exact = true;
        let mut all_fuzzy = true;
        let mut total_edits = 0usize;

        for qt in q_tokens {
            if cand_tokens.iter().any(|ct| ct == qt || ct.contains(qt)) {
                continue;
            }
            all_exact = false;
            let qt_chars: Vec<char> = qt.chars().collect();
            let max_d = max_fuzzy_edits(qt_chars.len());
            if max_d == 0 {
                all_fuzzy = false;
                break;
            }
            let best = cand_tokens
                .iter()
                .filter_map(|ct| {
                    let ct_chars: Vec<char> = ct.chars().collect();
                    damerau_levenshtein_within(&qt_chars, &ct_chars, max_d)
                })
                .min();
            match best {
                Some(d) => total_edits += d,
                None => {
                    all_fuzzy = false;
                    break;
                }
            }
        }

        if all_exact {
            return 54;
        }
        if all_fuzzy && total_edits > 0 {
            return (46 - (total_edits as i32) * 4).max(28);
        }
    }

    if !norm_q.is_empty() && zone_n.contains(norm_q) {
        return 22;
    }
    if q_tokens.len() == 1 && q_tokens[0].len() >= 5 {
        let qt_chars: Vec<char> = q_tokens[0].chars().collect();
        if zone_n
            .split_whitespace()
            .any(|zt| damerau_levenshtein_within(&qt_chars, &zt.chars().collect::<Vec<_>>(), 1).is_some())
        {
            return 16;
        }
    }
    0
}

#[cfg(test)]
mod search_tests {
    use super::*;
    use crate::models::NodeType;

    fn sample_graph() -> TransitGraph {
        let nodes = vec![
            TransitNode {
                id: "b_iiest_shibpur".into(),
                name: "IIEST Shibpur / B.E. College".into(),
                lat: 22.5594,
                lng: 88.306,
                node_type: NodeType::BusStop,
                zone: "Howrah".into(),
                aliases: vec!["IIEST".into(), "BESU".into()],
                ac_available: false,
                step_free: false,
                covered: false,
            },
            TransitNode {
                id: "m_blue_esplanade".into(),
                name: "Esplanade Metro".into(),
                lat: 22.563614,
                lng: 88.35121,
                node_type: NodeType::Metro,
                zone: "Central".into(),
                aliases: vec!["Dharmatala".into()],
                ac_available: true,
                step_free: true,
                covered: true,
            },
            TransitNode {
                id: "b_iiest_first_gate".into(),
                name: "IIEST First Gate".into(),
                lat: 22.5582,
                lng: 88.3071,
                node_type: NodeType::BusStop,
                zone: "Howrah".into(),
                aliases: vec![],
                ac_available: false,
                step_free: false,
                covered: false,
            },
        ];
        TransitGraph::from_network(NetworkFile {
            city: "Kolkata".into(),
            version: "test".into(),
            generated_at: "2026-01-01T00:00:00Z".into(),
            bounds: Bounds {
                min_lat: 22.25,
                max_lat: 23.07,
                min_lng: 87.94,
                max_lng: 88.86,
            },
            nodes,
            edges: vec![],
        })
    }

    #[test]
    fn normalizes_dots_spaces_and_case() {
        assert_eq!(normalize_search_text("B.E. College"), "be college");
        assert_eq!(normalize_search_text("B. E. College"), "be college");
        assert_eq!(normalize_search_text("BE  College"), "be college");
        let g = sample_graph();
        for q in ["BE College", "B.E. College", "B. E. College", "be-college", "BECollege", "besu"] {
            let res = g.search_nodes(q, 5);
            assert_eq!(res.first().map(|n| n.id.as_str()), Some("b_iiest_shibpur"), "failed for {q}");
        }
    }

    #[test]
    fn fuzzy_matches_typos_and_transpositions() {
        let g = sample_graph();
        assert_eq!(g.search_nodes("Sibpur", 5).first().map(|n| n.id.as_str()), Some("b_iiest_shibpur"));
        assert_eq!(g.search_nodes("Sihbpur", 5).first().map(|n| n.id.as_str()), Some("b_iiest_shibpur"));
        assert_eq!(g.search_nodes("Esplanad", 5).first().map(|n| n.id.as_str()), Some("m_blue_esplanade"));
        assert!(g.search_nodes("zzzzqqqq", 5).is_empty());
    }

    #[test]
    fn shows_nearby_gate_alongside_main_stop() {
        let g = sample_graph();
        let ids: Vec<String> = g.search_nodes("IIEST", 5).into_iter().map(|n| n.id).collect();
        assert!(ids.contains(&"b_iiest_shibpur".to_string()));
        assert!(ids.contains(&"b_iiest_first_gate".to_string()));
    }
}
