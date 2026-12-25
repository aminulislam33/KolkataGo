use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap, HashSet, VecDeque};

use uuid::Uuid;

use crate::graph::{haversine_km, TransitGraph};
use crate::models::{
    EdgeOverlay, EdgeStatus, LatLng, RouteLeg, RouteObjective, RouteOption, RouteRequest,
    RouteResponse, RouteStop, TrafficScenario, TransportMode,
};
use crate::timetable::{
    current_ist_clock, days_label, format_hhmm, metro_is_open, parse_hhmm, SuburbanTimetable,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
struct SearchState {
    node_idx: usize,
    mode: u8,
    route_idx: u16,
}

#[derive(Debug, Clone)]
struct QueueEntry {
    f_score: f64,
    g_score: f64,
    state: SearchState,
}

impl PartialEq for QueueEntry {
    fn eq(&self, other: &Self) -> bool {
        self.f_score.to_bits() == other.f_score.to_bits()
    }
}
impl Eq for QueueEntry {}

impl PartialOrd for QueueEntry {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for QueueEntry {
    fn cmp(&self, other: &Self) -> Ordering {
        // Min-heap: reverse ordering on f_score.
        other.f_score.total_cmp(&self.f_score)
    }
}

#[derive(Debug, Clone)]
struct PrevStep {
    prev_state: Option<SearchState>,
    edge_idx: Option<usize>,
    access_walk_km: f64,
    access_walk_min: f64,
    wait_min: f64,
    live_time_min: f64,
    fare_inr: f64,
    elapsed_min: f64,
    train_idx: Option<usize>,
    train_dep_min: Option<u16>,
    train_arr_min: Option<u16>,
}

struct BuiltPath {
    option: RouteOption,
    edge_signature: HashSet<usize>,
    mode_signature: String,
}

/// Riders count a minute on foot as about two on the bus. Without this, walking ahead to a later
/// stop looks faster, although it only leads to the same bus.
const WALK_WEIGHT: f64 = 2.0;

const ORIGIN_STATE: SearchState = SearchState {
    node_idx: usize::MAX,
    mode: 0,
    route_idx: 0,
};

pub fn compute_routes(
    graph: &TransitGraph,
    overlays: &[EdgeOverlay],
    timetable: &SuburbanTimetable,
    scenario: TrafficScenario,
    active_reports_count: usize,
    req: &RouteRequest,
) -> RouteResponse {
    let (now_ist_min, now_ist_dow) = current_ist_clock();
    let depart_min = req
        .depart_at
        .as_deref()
        .and_then(parse_hhmm)
        .unwrap_or(now_ist_min);
    let day_of_week = req.day_of_week.filter(|&d| d < 7).unwrap_or(now_ist_dow);

    let origin_cands = graph.nearest_candidates(req.origin.lat, req.origin.lng, 1.05, 6);
    let dest_cands = graph.nearest_candidates(req.destination.lat, req.destination.lng, 1.05, 6);

    let dest_map: HashMap<usize, (f64, f64)> = dest_cands
        .iter()
        .map(|c| (c.node_idx, (c.distance_km, c.walk_time_min)))
        .collect();

    let avoided: HashSet<TransportMode> = req.avoid_modes.iter().copied().collect();

    let direct_km = haversine_km(
        req.origin.lat,
        req.origin.lng,
        req.destination.lat,
        req.destination.lng,
    );

    let objectives = match req.preferred_objective {
        RouteObjective::Fastest => vec![
            RouteObjective::Fastest,
            RouteObjective::Cheapest,
            RouteObjective::Comfort,
            RouteObjective::Shortest,
        ],
        RouteObjective::Cheapest => vec![
            RouteObjective::Cheapest,
            RouteObjective::Fastest,
            RouteObjective::Comfort,
            RouteObjective::Shortest,
        ],
        RouteObjective::Shortest => vec![
            RouteObjective::Shortest,
            RouteObjective::Fastest,
            RouteObjective::Cheapest,
            RouteObjective::Comfort,
        ],
        RouteObjective::Comfort => vec![
            RouteObjective::Comfort,
            RouteObjective::Fastest,
            RouteObjective::Cheapest,
            RouteObjective::Shortest,
        ],
    };

    let mut candidates: Vec<BuiltPath> = Vec::new();
    let mut used_penalties: HashSet<usize> = HashSet::new();

    for objective in objectives {
        if let Some(built) = run_astar(
            graph,
            overlays,
            timetable,
            depart_min,
            day_of_week,
            req,
            &origin_cands,
            &dest_map,
            &avoided,
            objective,
            None,
        ) {
            if !is_duplicate(&candidates, &built) {
                for &ei in &built.edge_signature {
                    used_penalties.insert(ei);
                }
                candidates.push(built);
            }
        }
    }

    // Include every direct (0-transfer) transit route connecting origin and destination stops.
    for built in find_direct_routes(
        graph,
        overlays,
        timetable,
        depart_min,
        day_of_week,
        req,
        &origin_cands,
        &dest_map,
        &avoided,
    ) {
        // A trip with a change can share most of its way with a direct bus, which must still be
        // offered. The same ride found twice is merged at the end.
        for &ei in &built.edge_signature {
            used_penalties.insert(ei);
        }
        candidates.push(built);
    }

    // Generate genuinely distinct alternative transfer routes using iterative corridor penalties
    // until no new competitive unique route is uncovered (no artificial low result cap).
    let best_time = candidates
        .iter()
        .map(|c| c.option.total_time_min)
        .fold(f64::INFINITY, f64::min);
    let max_alt_time = if best_time.is_finite() {
        (best_time * 2.5).max(best_time + 30.0)
    } else {
        f64::INFINITY
    };

    if !used_penalties.is_empty() {
        for _round in 0..8 {
            let mut added_in_round = false;
            for alt_obj in [
                RouteObjective::Fastest,
                RouteObjective::Cheapest,
                RouteObjective::Comfort,
                RouteObjective::Shortest,
            ] {
                if let Some(built) = run_astar(
                    graph,
                    overlays,
                    timetable,
                    depart_min,
                    day_of_week,
                    req,
                    &origin_cands,
                    &dest_map,
                    &avoided,
                    alt_obj,
                    Some(&used_penalties),
                ) {
                    if !is_duplicate(&candidates, &built)
                        && built.option.total_time_min <= max_alt_time
                    {
                        for &ei in &built.edge_signature {
                            used_penalties.insert(ei);
                        }
                        candidates.push(built);
                        added_in_round = true;
                    }
                }
            }
            if !added_in_round {
                break;
            }
        }
    }

    // If very short trip (< 1.6 km), include a pure walking option if not already covered.
    if direct_km <= 1.6 && direct_km >= 0.05 {
        let walk_km = round2(direct_km * 1.18);
        let walk_min = round1((walk_km / 4.5) * 60.0);
        let origin_stop = RouteStop {
            id: "origin".into(),
            name: req.origin_name.clone().unwrap_or_else(|| "Your Location".into()),
            lat: req.origin.lat,
            lng: req.origin.lng,
        };
        let dest_stop = RouteStop {
            id: "destination".into(),
            name: req.destination_name.clone().unwrap_or_else(|| "Destination".into()),
            lat: req.destination.lat,
            lng: req.destination.lng,
        };
        candidates.push(BuiltPath {
            option: RouteOption {
                id: format!("opt_{}", Uuid::new_v4().simple()),
                label: "Direct Walk".into(),
                primary_objective: RouteObjective::Shortest,
                total_time_min: walk_min,
                base_time_min: walk_min,
                delay_min: 0.0,
                total_distance_km: walk_km,
                total_fare_inr: 0.0,
                transfers: 0,
                walk_distance_km: walk_km,
                modes_used: vec![TransportMode::Walk],
                ac_share_pct: 0,
                reliability_pct: 99,
                traffic_risk: "Low".into(),
                luggage_friendly: walk_km <= 0.7,
                has_disruption: false,
                badges: vec!["Zero Fare".into()],
                trade_off_summary: format!("Short {walk_km:.1} km walk with zero fare and zero wait."),
                legs: vec![RouteLeg {
                    mode: TransportMode::Walk,
                    route_id: "direct_walk".into(),
                    route_name: "Direct Walk".into(),
                    line_color: "#64748B".into(),
                    corridor: "Pedestrian".into(),
                    from: origin_stop.clone(),
                    to: dest_stop.clone(),
                    stops: vec![origin_stop.clone(), dest_stop.clone()],
                    stop_count: 1,
                    distance_km: walk_km,
                    base_time_min: walk_min,
                    live_time_min: walk_min,
                    wait_time_min: 0.0,
                    fare_inr: 0.0,
                    ac: false,
                    luggage_friendly: walk_km <= 0.7,
                    status: EdgeStatus::Active,
                    confidence: 0.99,
                    advisories: vec![],
                    edge_ids: vec![],
                    polyline: vec![req.origin.clone(), req.destination.clone()],
                    train_no: None,
                    train_name: None,
                    next_departure: None,
                    arrival_time: None,
                    days_label: None,
                    is_galloping: false,
                    ladies_special: false,
                    timetable_source: None,
                }],
            },
            edge_signature: HashSet::new(),
            mode_signature: "walk_only".into(),
        });
    }

    let mut routes = keep_best_boarding(candidates);

    // Looking for alternatives can produce rides that go past the boarding stop and back again.
    if !routes.iter().all(rides_past_a_stop_twice) {
        routes.retain(|r| !rides_past_a_stop_twice(r));
    }

    // Put user's preferred objective route first, then sort cleanly.
    routes.sort_by(|a, b| {
        let a_pref = a.primary_objective == req.preferred_objective;
        let b_pref = b.primary_objective == req.preferred_objective;
        match (a_pref, b_pref) {
            (true, false) => Ordering::Less,
            (false, true) => Ordering::Greater,
            _ => match req.preferred_objective {
                RouteObjective::Fastest => a.total_time_min.total_cmp(&b.total_time_min),
                RouteObjective::Cheapest => a
                    .total_fare_inr
                    .total_cmp(&b.total_fare_inr)
                    .then_with(|| a.total_time_min.total_cmp(&b.total_time_min)),
                RouteObjective::Shortest => a.total_distance_km.total_cmp(&b.total_distance_km),
                RouteObjective::Comfort => b
                    .ac_share_pct
                    .cmp(&a.ac_share_pct)
                    .then_with(|| a.transfers.cmp(&b.transfers))
                    .then_with(|| a.total_time_min.total_cmp(&b.total_time_min)),
            },
        }
    });

    annotate_trade_offs(&mut routes);

    RouteResponse {
        scenario,
        scenario_label: scenario.label().to_string(),
        active_reports_count,
        origin_snapped_count: origin_cands.len(),
        destination_snapped_count: dest_cands.len(),
        depart_at_ist: format_hhmm(depart_min),
        day_of_week,
        rail_timetable_loaded: timetable.loaded,
        routes,
    }
}

/// The same buses, only boarded or left at other stops, are one option to a rider. Keeps the
/// version with the best balance of time and walking.
fn keep_best_boarding(candidates: Vec<BuiltPath>) -> Vec<RouteOption> {
    let cost = |o: &RouteOption| {
        let walking: f64 = o
            .legs
            .iter()
            .filter(|l| l.mode == TransportMode::Walk)
            .map(|l| l.live_time_min)
            .sum();
        o.total_time_min + walking * (WALK_WEIGHT - 1.0)
    };
    let mut kept: Vec<BuiltPath> = Vec::new();
    for candidate in candidates {
        match kept.iter_mut().find(|k| k.mode_signature == candidate.mode_signature) {
            Some(same) if cost(&candidate.option) < cost(&same.option) => *same = candidate,
            Some(_) => {}
            None => kept.push(candidate),
        }
    }
    kept.into_iter().map(|c| c.option).collect()
}

/// True if a single ride visits the same stop more than once, so part of it is pointless.
fn rides_past_a_stop_twice(route: &RouteOption) -> bool {
    route.legs.iter().any(|leg| {
        let mut seen = HashSet::new();
        leg.mode != TransportMode::Walk && !leg.stops.iter().all(|s| seen.insert(s.id.as_str()))
    })
}

fn is_duplicate(existing: &[BuiltPath], candidate: &BuiltPath) -> bool {
    for prev in existing {
        if prev.option.total_distance_km == candidate.option.total_distance_km
            && prev.option.total_fare_inr == candidate.option.total_fare_inr
            && prev.mode_signature == candidate.mode_signature
        {
            return true;
        }
        if !prev.edge_signature.is_empty() && !candidate.edge_signature.is_empty() {
            let inter = prev
                .edge_signature
                .intersection(&candidate.edge_signature)
                .count();
            let union = prev.edge_signature.union(&candidate.edge_signature).count();
            if union > 0 && (inter as f64 / union as f64) > 0.86 {
                return true;
            }
        }
    }
    false
}

#[allow(clippy::too_many_arguments)]
fn find_direct_routes(
    graph: &TransitGraph,
    overlays: &[EdgeOverlay],
    timetable: &SuburbanTimetable,
    depart_min: u16,
    day_of_week: u8,
    req: &RouteRequest,
    origin_cands: &[crate::graph::NearbyCandidate],
    dest_map: &HashMap<usize, (f64, f64)>,
    avoided: &HashSet<TransportMode>,
) -> Vec<BuiltPath> {
    let mut candidate_routes: Vec<u16> = Vec::new();
    let mut seen_routes: HashSet<u16> = HashSet::new();

    for cand in origin_cands {
        for &edge_idx in &graph.adj[cand.node_idx] {
            let edge = &graph.edges[edge_idx];
            if edge.data.mode == TransportMode::Walk || avoided.contains(&edge.data.mode) {
                continue;
            }
            if overlays[edge_idx].status == EdgeStatus::Suspended {
                continue;
            }
            if seen_routes.insert(edge.route_idx) {
                candidate_routes.push(edge.route_idx);
            }
        }
    }

    let mut results: Vec<BuiltPath> = Vec::new();

    for route_idx in candidate_routes {
        // Minutes with walking weighted; the real clock is `elapsed_min` in `prev`.
        let mut best_cost: HashMap<SearchState, f64> = HashMap::new();
        let mut prev: HashMap<SearchState, PrevStep> = HashMap::new();
        let mut queue: VecDeque<SearchState> = VecDeque::new();

        for cand in origin_cands {
            let start_state = SearchState {
                node_idx: cand.node_idx,
                mode: TransportMode::Walk.as_u8(),
                route_idx: 0,
            };
            best_cost.insert(start_state, cand.walk_time_min * WALK_WEIGHT);
            prev.insert(
                start_state,
                PrevStep {
                    prev_state: Some(ORIGIN_STATE),
                    edge_idx: None,
                    access_walk_km: cand.distance_km,
                    access_walk_min: cand.walk_time_min,
                    wait_min: 0.0,
                    live_time_min: cand.walk_time_min,
                    fare_inr: 0.0,
                    elapsed_min: cand.walk_time_min,
                    train_idx: None,
                    train_dep_min: None,
                    train_arr_min: None,
                },
            );
            queue.push_back(start_state);
        }

        let mut best_goal: Option<(f64, SearchState, f64, f64)> = None;

        while let Some(state) = queue.pop_front() {
            let Some(&cur_cost) = best_cost.get(&state) else {
                continue;
            };
            let cur_step = prev.get(&state).cloned();
            let cur_elapsed = cur_step.as_ref().map(|s| s.elapsed_min).unwrap_or(0.0);

            for &edge_idx in &graph.adj[state.node_idx] {
                let edge = &graph.edges[edge_idx];
                if edge.route_idx != route_idx {
                    continue;
                }
                let mode = edge.data.mode;
                if mode == TransportMode::Walk || avoided.contains(&mode) {
                    continue;
                }
                let ov = &overlays[edge_idx];
                if ov.status == EdgeStatus::Suspended {
                    continue;
                }

                let continuing_route = state.route_idx == route_idx;
                let abs_min = depart_min as u32 + cur_elapsed.round().max(0.0) as u32;
                let cur_clock_min = (abs_min % 1440) as u16;
                let cur_day = (day_of_week + (abs_min / 1440) as u8) % 7;

                if mode == TransportMode::Metro
                    && !continuing_route
                    && !metro_is_open(&edge.data.route_id, cur_clock_min, cur_day == 0)
                {
                    continue;
                }

                let mut live_time = (edge.data.base_time_min * ov.time_multiplier).max(0.5);
                let mut train_idx_out: Option<usize> = None;
                let mut train_dep_out: Option<u16> = None;
                let mut train_arr_out: Option<u16> = None;

                let wait_min = if continuing_route {
                    if mode == TransportMode::Rail {
                        if let Some(ref ps) = cur_step {
                            train_idx_out = ps.train_idx;
                            train_dep_out = ps.train_dep_min;
                            train_arr_out = Some((cur_clock_min + live_time.round().max(1.0) as u16) % 1440);
                        }
                    }
                    0.0
                } else if mode == TransportMode::Rail && timetable.loaded {
                    let from_id = &graph.nodes[edge.from].id;
                    let to_id = &graph.nodes[edge.to].id;
                    let Some(dep) = timetable.next_segment_departure(
                        from_id,
                        to_id,
                        cur_clock_min,
                        cur_day,
                        75,
                    ) else {
                        continue;
                    };
                    train_idx_out = Some(dep.train_idx);
                    train_dep_out = Some(dep.dep_min);
                    train_arr_out = Some(dep.arr_min);
                    live_time = (dep.ride_min * ov.time_multiplier).max(1.0);
                    dep.wait_min
                } else {
                    (edge.data.frequency_min * 0.45 * ov.wait_multiplier).min(12.0)
                };

                let edge_fare = if continuing_route {
                    edge.data.fare_inr
                } else {
                    edge.data.boarding_fare_inr + edge.data.fare_inr
                };

                let next_elapsed = cur_elapsed + wait_min + live_time;
                let next_cost = cur_cost + wait_min + live_time;
                let next_state = SearchState {
                    node_idx: edge.to,
                    mode: mode.as_u8(),
                    route_idx,
                };

                let is_better = best_cost
                    .get(&next_state)
                    .map(|&old| next_cost + 1e-6 < old)
                    .unwrap_or(true);
                if !is_better {
                    continue;
                }

                best_cost.insert(next_state, next_cost);
                prev.insert(
                    next_state,
                    PrevStep {
                        prev_state: Some(state),
                        edge_idx: Some(edge_idx),
                        access_walk_km: 0.0,
                        access_walk_min: 0.0,
                        wait_min,
                        live_time_min: live_time,
                        fare_inr: edge_fare,
                        elapsed_min: next_elapsed,
                        train_idx: train_idx_out,
                        train_dep_min: train_dep_out,
                        train_arr_min: train_arr_out,
                    },
                );

                if let Some(&(egress_km, egress_min)) = dest_map.get(&edge.to) {
                    let total_cost = next_cost + egress_min * WALK_WEIGHT;
                    let replace = best_goal
                        .as_ref()
                        .map(|g| total_cost < g.0)
                        .unwrap_or(true);
                    if replace {
                        best_goal = Some((total_cost, next_state, egress_km, egress_min));
                    }
                }
                // Ride on even past a stop near the destination: a later one may be closer.
                queue.push_back(next_state);
            }
        }

        if let Some((_, end_state, egress_km, egress_min)) = best_goal {
            if let Some(built) = reconstruct_path(
                graph,
                overlays,
                timetable,
                req,
                &prev,
                end_state,
                egress_km,
                egress_min,
                req.preferred_objective,
            ) {
                results.push(built);
            }
        }
    }

    results
}

#[allow(clippy::too_many_arguments)]
fn run_astar(
    graph: &TransitGraph,
    overlays: &[EdgeOverlay],
    timetable: &SuburbanTimetable,
    depart_min: u16,
    day_of_week: u8,
    req: &RouteRequest,
    origin_cands: &[crate::graph::NearbyCandidate],
    dest_map: &HashMap<usize, (f64, f64)>,
    avoided: &HashSet<TransportMode>,
    objective: RouteObjective,
    penalized_edges: Option<&HashSet<usize>>,
) -> Option<BuiltPath> {
    let mut heap: BinaryHeap<QueueEntry> = BinaryHeap::new();
    let mut best_g: HashMap<SearchState, f64> = HashMap::new();
    let mut prev: HashMap<SearchState, PrevStep> = HashMap::new();

    for cand in origin_cands {
        let state = SearchState {
            node_idx: cand.node_idx,
            mode: TransportMode::Walk.as_u8(),
            route_idx: 0,
        };
        let access_cost = match objective {
            RouteObjective::Fastest => cand.walk_time_min * WALK_WEIGHT,
            RouteObjective::Cheapest => cand.walk_time_min * 0.25 * WALK_WEIGHT,
            RouteObjective::Shortest => cand.distance_km * WALK_WEIGHT * 1.5,
            RouteObjective::Comfort => {
                cand.walk_time_min * (if req.luggage { 3.0 } else { WALK_WEIGHT })
            }
        };
        let h = heuristic(graph, cand.node_idx, &req.destination, objective);
        best_g.insert(state, access_cost);
        prev.insert(
            state,
            PrevStep {
                prev_state: Some(ORIGIN_STATE),
                edge_idx: None,
                access_walk_km: cand.distance_km,
                access_walk_min: cand.walk_time_min,
                wait_min: 0.0,
                live_time_min: cand.walk_time_min,
                fare_inr: 0.0,
                elapsed_min: cand.walk_time_min,
                train_idx: None,
                train_dep_min: None,
                train_arr_min: None,
            },
        );
        heap.push(QueueEntry {
            f_score: access_cost + h,
            g_score: access_cost,
            state,
        });
    }

    let mut best_goal: Option<(f64, SearchState, f64, f64)> = None;
    let mut expansions = 0usize;

    while let Some(current) = heap.pop() {
        expansions += 1;
        if expansions > 40_000 {
            break;
        }
        if let Some(&known) = best_g.get(&current.state) {
            if current.g_score > known + 1e-9 {
                continue;
            }
        }
        if let Some((goal_cost, _, _, _)) = best_goal {
            if current.f_score > goal_cost + 1e-9 {
                break;
            }
        }

        if let Some(&(egress_km, egress_min)) = dest_map.get(&current.state.node_idx) {
            let egress_cost = match objective {
                RouteObjective::Fastest => egress_min * WALK_WEIGHT,
                RouteObjective::Cheapest => egress_min * 0.25 * WALK_WEIGHT,
                RouteObjective::Shortest => egress_km * WALK_WEIGHT * 1.5,
                RouteObjective::Comfort => {
                    egress_min * (if req.luggage { 3.0 } else { WALK_WEIGHT })
                }
            };
            let total = current.g_score + egress_cost;
            if best_goal.is_none_or(|(g, _, _, _)| total < g) {
                best_goal = Some((total, current.state, egress_km, egress_min));
            }
        }

        for &edge_idx in &graph.adj[current.state.node_idx] {
            let edge = &graph.edges[edge_idx];
            let mode = edge.data.mode;
            if avoided.contains(&mode) {
                continue;
            }
            let ov = &overlays[edge_idx];
            if ov.status == EdgeStatus::Suspended {
                continue;
            }
            // Avoid pointless walk -> walk chains inside the transit graph.
            if current.state.mode == TransportMode::Walk.as_u8()
                && current.state.route_idx == 0
                && mode == TransportMode::Walk
            {
                continue;
            }
            if let Some(prev_step) = prev.get(&current.state) {
                if let Some(pe) = prev_step.edge_idx {
                    if graph.edges[pe].data.mode == TransportMode::Walk && mode == TransportMode::Walk {
                        continue;
                    }
                }
            }

            let continuing_route =
                mode != TransportMode::Walk && current.state.route_idx == edge.route_idx;
            let cur_step = prev.get(&current.state).cloned();
            let cur_elapsed = cur_step.as_ref().map(|s| s.elapsed_min).unwrap_or(0.0);
            let abs_min = depart_min as u32 + cur_elapsed.round().max(0.0) as u32;
            let cur_clock_min = (abs_min % 1440) as u16;
            let cur_day = (day_of_week + (abs_min / 1440) as u8) % 7;

            // Enforce real Kolkata Metro operating hours when boarding a Metro line.
            if mode == TransportMode::Metro
                && !continuing_route
                && !metro_is_open(&edge.data.route_id, cur_clock_min, cur_day == 0)
            {
                continue;
            }

            let mut live_time = (edge.data.base_time_min * ov.time_multiplier).max(0.5);
            let mut train_idx_out: Option<usize> = None;
            let mut train_dep_out: Option<u16> = None;
            let mut train_arr_out: Option<u16> = None;

            let wait_min = if mode == TransportMode::Walk {
                0.0
            } else if continuing_route {
                if mode == TransportMode::Rail {
                    if let Some(ref ps) = cur_step {
                        train_idx_out = ps.train_idx;
                        train_dep_out = ps.train_dep_min;
                        train_arr_out = Some((cur_clock_min + live_time.round().max(1.0) as u16) % 1440);
                    }
                }
                0.0
            } else {
                let transfer_buf = if current.state.route_idx != 0 { 1.5 } else { 0.0 };
                if mode == TransportMode::Rail && timetable.loaded {
                    let from_id = &graph.nodes[edge.from].id;
                    let to_id = &graph.nodes[edge.to].id;
                    let match_dep = timetable.next_segment_departure(
                        from_id,
                        to_id,
                        cur_clock_min,
                        cur_day,
                        75,
                    );
                    let Some(dep) = match_dep else {
                        // No train on this corridor within 75 min / past last train -> skip rail edge.
                        continue;
                    };
                    train_idx_out = Some(dep.train_idx);
                    train_dep_out = Some(dep.dep_min);
                    train_arr_out = Some(dep.arr_min);
                    live_time = (dep.ride_min * ov.time_multiplier).max(1.0);
                    dep.wait_min + transfer_buf
                } else {
                    let raw_wait = (edge.data.frequency_min * 0.45 * ov.wait_multiplier).min(12.0);
                    raw_wait + transfer_buf
                }
            };

            let edge_fare = if continuing_route {
                edge.data.fare_inr
            } else {
                edge.data.boarding_fare_inr + edge.data.fare_inr
            };

            let mut step_cost = match objective {
                RouteObjective::Fastest => live_time + wait_min,
                RouteObjective::Cheapest => edge_fare + (live_time + wait_min) * 0.08,
                RouteObjective::Shortest => edge.data.distance_km + if continuing_route { 0.0 } else { 0.05 },
                RouteObjective::Comfort => {
                    let ac_bonus = if edge.data.ac { 0.78 } else if mode == TransportMode::Walk { 1.15 } else { 1.25 };
                    let luggage_pen = if req.luggage && !edge.data.luggage_friendly { 3.5 } else { 0.0 };
                    let prefer_ac_pen = if req.prefer_ac && !edge.data.ac && mode != TransportMode::Walk { 3.0 } else { 0.0 };
                    let transfer_pen = if !continuing_route && mode != TransportMode::Walk && current.state.route_idx != 0 {
                        if req.luggage { 9.0 } else { 5.5 }
                    } else {
                        0.0
                    };
                    let reliability_pen = (1.0 - ov.confidence) * 4.5;
                    (live_time + wait_min) * ac_bonus + transfer_pen + luggage_pen + prefer_ac_pen + reliability_pen
                }
            };

            if let Some(pen_set) = penalized_edges {
                // Stretches within walking distance of either end stay as they are, or the search
                // would rather walk along them than ride.
                let near = |i: usize| {
                    dest_map.contains_key(&i) || origin_cands.iter().any(|c| c.node_idx == i)
                };
                if pen_set.contains(&edge_idx)
                    && mode != TransportMode::Walk
                    && !(near(edge.from) && near(edge.to))
                {
                    step_cost *= 3.2;
                }
            }

            let next_state = SearchState {
                node_idx: edge.to,
                mode: mode.as_u8(),
                route_idx: if mode == TransportMode::Walk {
                    0
                } else {
                    edge.route_idx
                },
            };

            let new_g = current.g_score + step_cost;
            if best_g.get(&next_state).is_none_or(|&old| new_g < old - 1e-9) {
                best_g.insert(next_state, new_g);
                prev.insert(
                    next_state,
                    PrevStep {
                        prev_state: Some(current.state),
                        edge_idx: Some(edge_idx),
                        access_walk_km: 0.0,
                        access_walk_min: 0.0,
                        wait_min,
                        live_time_min: live_time,
                        fare_inr: edge_fare,
                        elapsed_min: cur_elapsed + wait_min + live_time,
                        train_idx: train_idx_out,
                        train_dep_min: train_dep_out,
                        train_arr_min: train_arr_out,
                    },
                );
                let h = heuristic(graph, edge.to, &req.destination, objective);
                heap.push(QueueEntry {
                    f_score: new_g + h,
                    g_score: new_g,
                    state: next_state,
                });
            }
        }
    }

    let (_, end_state, egress_km, egress_min) = best_goal?;
    reconstruct_path(
        graph,
        overlays,
        timetable,
        req,
        &prev,
        end_state,
        egress_km,
        egress_min,
        objective,
    )
}

fn heuristic(
    graph: &TransitGraph,
    node_idx: usize,
    dest: &LatLng,
    objective: RouteObjective,
) -> f64 {
    let n = &graph.nodes[node_idx];
    let dist_km = haversine_km(n.lat, n.lng, dest.lat, dest.lng);
    match objective {
        // Max transit speed ~42 km/h => admissible lower bound in minutes.
        RouteObjective::Fastest => (dist_km / 42.0) * 60.0,
        RouteObjective::Cheapest => dist_km * 0.4,
        RouteObjective::Shortest => dist_km,
        RouteObjective::Comfort => (dist_km / 48.0) * 60.0,
    }
}

#[allow(clippy::too_many_arguments)]
fn reconstruct_path(
    graph: &TransitGraph,
    overlays: &[EdgeOverlay],
    timetable: &SuburbanTimetable,
    req: &RouteRequest,
    prev: &HashMap<SearchState, PrevStep>,
    end_state: SearchState,
    egress_km: f64,
    egress_min: f64,
    objective: RouteObjective,
) -> Option<BuiltPath> {
    let mut steps: Vec<(PrevStep, usize)> = Vec::new();
    let mut cur = end_state;
    let access_walk;

    loop {
        let step = prev.get(&cur)?.clone();
        match (step.prev_state, step.edge_idx) {
            (Some(ORIGIN_STATE), None) => {
                access_walk = (step.access_walk_km, step.access_walk_min, cur.node_idx);
                break;
            }
            (Some(ps), Some(edge_idx)) => {
                steps.push((step, edge_idx));
                cur = ps;
            }
            _ => return None,
        }
    }
    steps.reverse();

    let mut legs: Vec<RouteLeg> = Vec::new();
    let mut edge_signature = HashSet::new();

    // Access walk leg from origin GPS to V_start.
    if access_walk.0 >= 0.06 {
        let start_node = &graph.nodes[access_walk.2];
        let origin_stop = RouteStop {
            id: "origin".into(),
            name: req.origin_name.clone().unwrap_or_else(|| "Your Location".into()),
            lat: req.origin.lat,
            lng: req.origin.lng,
        };
        let to_stop = RouteStop {
            id: start_node.id.clone(),
            name: start_node.name.clone(),
            lat: start_node.lat,
            lng: start_node.lng,
        };
        legs.push(RouteLeg {
            mode: TransportMode::Walk,
            route_id: "access_walk".into(),
            route_name: "Walk to stop".into(),
            line_color: "#64748B".into(),
            corridor: "First-mile walk".into(),
            from: origin_stop.clone(),
            to: to_stop.clone(),
            stops: vec![origin_stop, to_stop],
            stop_count: 1,
            distance_km: round2(access_walk.0),
            base_time_min: round1(access_walk.1),
            live_time_min: round1(access_walk.1),
            wait_time_min: 0.0,
            fare_inr: 0.0,
            ac: false,
            luggage_friendly: access_walk.0 <= 0.5,
            status: EdgeStatus::Active,
            confidence: 0.99,
            advisories: vec![],
            edge_ids: vec![],
            polyline: vec![
                req.origin.clone(),
                LatLng {
                    lat: start_node.lat,
                    lng: start_node.lng,
                },
            ],
            train_no: None,
            train_name: None,
            next_departure: None,
            arrival_time: None,
            days_label: None,
            is_galloping: false,
            ladies_special: false,
            timetable_source: None,
        });
    }

    // Group consecutive edges with the same route_id into clean commuter legs.
    for (step, edge_idx) in steps {
        edge_signature.insert(edge_idx);
        let edge = &graph.edges[edge_idx];
        let ov = &overlays[edge_idx];
        let from_n = &graph.nodes[edge.from];
        let to_n = &graph.nodes[edge.to];

        let from_stop = RouteStop {
            id: from_n.id.clone(),
            name: from_n.name.clone(),
            lat: from_n.lat,
            lng: from_n.lng,
        };
        let to_stop = RouteStop {
            id: to_n.id.clone(),
            name: to_n.name.clone(),
            lat: to_n.lat,
            lng: to_n.lng,
        };

        let edge_poly = edge.data.polyline.clone().unwrap_or_else(|| {
            vec![
                LatLng {
                    lat: from_n.lat,
                    lng: from_n.lng,
                },
                LatLng {
                    lat: to_n.lat,
                    lng: to_n.lng,
                },
            ]
        });

        let can_merge = legs
            .last()
            .is_some_and(|l| l.route_id == edge.data.route_id && l.mode == edge.data.mode);

        if can_merge {
            let last = legs.last_mut().unwrap();
            last.to = to_stop.clone();
            last.stops.push(to_stop);
            last.stop_count += 1;
            last.distance_km = round2(last.distance_km + edge.data.distance_km);
            last.base_time_min = round1(last.base_time_min + edge.data.base_time_min);
            last.live_time_min = round1(last.live_time_min + step.live_time_min);
            last.wait_time_min = round1(last.wait_time_min + step.wait_min);
            last.fare_inr = round1(last.fare_inr + step.fare_inr);
            last.confidence = last.confidence.min(ov.confidence);
            if ov.status == EdgeStatus::Suspended {
                last.status = EdgeStatus::Suspended;
            } else if ov.status == EdgeStatus::Diverted && last.status != EdgeStatus::Suspended {
                last.status = EdgeStatus::Diverted;
            } else if ov.status == EdgeStatus::Congested && last.status == EdgeStatus::Active {
                last.status = EdgeStatus::Congested;
            }
            for adv in &ov.advisories {
                if !last.advisories.contains(adv) && last.advisories.len() < 3 {
                    last.advisories.push(adv.clone());
                }
            }
            last.edge_ids.push(edge.data.id.clone());
            for pt in edge_poly.into_iter().skip(1) {
                last.polyline.push(pt);
            }
            if let Some(arr_m) = step.train_arr_min {
                last.arrival_time = Some(format_hhmm(arr_m));
            }
        } else {
            let mut advisories = ov.advisories.clone();
            let (train_no, train_name, next_departure, arrival_time, days_lbl, is_gal, ladies_sp, tt_src) =
                if let Some(t_idx) = step.train_idx {
                    let tr = &timetable.trains[t_idx];
                    if !advisories.iter().any(|a| a.contains("Timetable")) && advisories.len() < 3 {
                        advisories.push("Timetable — verify live cancellations".into());
                    }
                    (
                        Some(tr.no.clone()),
                        Some(tr.name.clone()),
                        step.train_dep_min.map(format_hhmm),
                        step.train_arr_min.map(format_hhmm),
                        Some(days_label(tr.days)),
                        tr.galloping,
                        tr.ladies,
                        Some(if timetable.corridor_interpolated {
                            "corridor_interpolated".into()
                        } else {
                            "exact".into()
                        }),
                    )
                } else {
                    (None, None, None, None, None, false, false, None)
                };
            legs.push(RouteLeg {
                mode: edge.data.mode,
                route_id: edge.data.route_id.clone(),
                route_name: edge.data.route_name.clone(),
                line_color: edge.data.line_color.clone(),
                corridor: edge.data.corridor.clone(),
                from: from_stop.clone(),
                to: to_stop.clone(),
                stops: vec![from_stop, to_stop],
                stop_count: 1,
                distance_km: round2(edge.data.distance_km),
                base_time_min: round1(edge.data.base_time_min),
                live_time_min: round1(step.live_time_min),
                wait_time_min: round1(step.wait_min),
                fare_inr: round1(step.fare_inr),
                ac: edge.data.ac,
                luggage_friendly: edge.data.luggage_friendly,
                status: ov.status,
                confidence: ov.confidence,
                advisories,
                edge_ids: vec![edge.data.id.clone()],
                polyline: edge_poly,
                train_no,
                train_name,
                next_departure,
                arrival_time,
                days_label: days_lbl,
                is_galloping: is_gal,
                ladies_special: ladies_sp,
                timetable_source: tt_src,
            });
        }
    }

    // Egress walk leg from V_end to destination coordinates.
    if egress_km >= 0.06 {
        let end_node = &graph.nodes[end_state.node_idx];
        let from_stop = RouteStop {
            id: end_node.id.clone(),
            name: end_node.name.clone(),
            lat: end_node.lat,
            lng: end_node.lng,
        };
        let dest_stop = RouteStop {
            id: "destination".into(),
            name: req.destination_name.clone().unwrap_or_else(|| "Destination".into()),
            lat: req.destination.lat,
            lng: req.destination.lng,
        };
        legs.push(RouteLeg {
            mode: TransportMode::Walk,
            route_id: "egress_walk".into(),
            route_name: "Walk to destination".into(),
            line_color: "#64748B".into(),
            corridor: "Last-mile walk".into(),
            from: from_stop.clone(),
            to: dest_stop.clone(),
            stops: vec![from_stop, dest_stop],
            stop_count: 1,
            distance_km: round2(egress_km),
            base_time_min: round1(egress_min),
            live_time_min: round1(egress_min),
            wait_time_min: 0.0,
            fare_inr: 0.0,
            ac: false,
            luggage_friendly: egress_km <= 0.5,
            status: EdgeStatus::Active,
            confidence: 0.99,
            advisories: vec![],
            edge_ids: vec![],
            polyline: vec![
                LatLng {
                    lat: end_node.lat,
                    lng: end_node.lng,
                },
                req.destination.clone(),
            ],
            train_no: None,
            train_name: None,
            next_departure: None,
            arrival_time: None,
            days_label: None,
            is_galloping: false,
            ladies_special: false,
            timetable_source: None,
        });
    }

    let total_time_min = round1(
        legs.iter()
            .map(|l| l.live_time_min + l.wait_time_min)
            .sum::<f64>(),
    );
    let base_time_min = round1(
        legs.iter()
            .map(|l| l.base_time_min + l.wait_time_min)
            .sum::<f64>(),
    );
    let delay_min = round1((total_time_min - base_time_min).max(0.0));
    let total_distance_km = round2(legs.iter().map(|l| l.distance_km).sum::<f64>());
    let total_fare_inr = legs.iter().map(|l| l.fare_inr).sum::<f64>().round();
    let walk_distance_km = round2(
        legs.iter()
            .filter(|l| l.mode == TransportMode::Walk)
            .map(|l| l.distance_km)
            .sum::<f64>(),
    );

    let transit_legs: Vec<&RouteLeg> = legs
        .iter()
        .filter(|l| l.mode != TransportMode::Walk)
        .collect();
    let transfers = transit_legs.len().saturating_sub(1);

    let mut modes_used = Vec::new();
    for leg in &legs {
        if leg.mode != TransportMode::Walk && !modes_used.contains(&leg.mode) {
            modes_used.push(leg.mode);
        }
    }
    if modes_used.is_empty() {
        modes_used.push(TransportMode::Walk);
    }

    let transit_dist = transit_legs.iter().map(|l| l.distance_km).sum::<f64>().max(0.01);
    let ac_dist = transit_legs
        .iter()
        .filter(|l| l.ac)
        .map(|l| l.distance_km)
        .sum::<f64>();
    let ac_share_pct = ((ac_dist / transit_dist) * 100.0).round().clamp(0.0, 100.0) as u32;

    let avg_conf = if transit_legs.is_empty() {
        0.99
    } else {
        transit_legs.iter().map(|l| l.confidence).sum::<f64>() / transit_legs.len() as f64
    };
    let reliability_pct = (avg_conf * 100.0).round().clamp(15.0, 99.0) as u32;

    let has_disruption = legs.iter().any(|l| {
        matches!(
            l.status,
            EdgeStatus::Congested | EdgeStatus::Diverted | EdgeStatus::Suspended
        )
    });
    let traffic_risk = if delay_min >= 8.0 || legs.iter().any(|l| l.status == EdgeStatus::Diverted) {
        "High"
    } else if delay_min >= 3.0 || modes_used.iter().any(|m| m.is_road()) {
        "Moderate"
    } else {
        "Low"
    }
    .to_string();

    let luggage_friendly =
        walk_distance_km <= 0.9 && transit_legs.iter().all(|l| l.luggage_friendly);

    let mode_signature = transit_legs
        .iter()
        .map(|l| l.route_id.as_str())
        .collect::<Vec<_>>()
        .join("|");

    let label = build_label(objective, &modes_used, transfers);

    Some(BuiltPath {
        option: RouteOption {
            id: format!("opt_{}", Uuid::new_v4().simple()),
            label,
            primary_objective: objective,
            total_time_min,
            base_time_min,
            delay_min,
            total_distance_km,
            total_fare_inr,
            transfers,
            walk_distance_km,
            modes_used,
            ac_share_pct,
            reliability_pct,
            traffic_risk,
            luggage_friendly,
            has_disruption,
            badges: Vec::new(),
            trade_off_summary: String::new(),
            legs,
        },
        edge_signature,
        mode_signature,
    })
}

fn build_label(obj: RouteObjective, modes: &[TransportMode], transfers: usize) -> String {
    let mode_str = modes
        .iter()
        .map(|m| m.label())
        .collect::<Vec<_>>()
        .join(" + ");
    if transfers == 0 && modes.len() == 1 {
        format!("Direct {}", mode_str)
    } else {
        match obj {
            RouteObjective::Fastest => format!("Fastest via {}", mode_str),
            RouteObjective::Cheapest => format!("Budget via {}", mode_str),
            RouteObjective::Shortest => format!("Shortest via {}", mode_str),
            RouteObjective::Comfort => format!("Comfort via {}", mode_str),
        }
    }
}

fn annotate_trade_offs(routes: &mut [RouteOption]) {
    if routes.is_empty() {
        return;
    }
    let min_time = routes
        .iter()
        .map(|r| r.total_time_min)
        .fold(f64::INFINITY, f64::min);
    let fastest_fare = routes
        .iter()
        .min_by(|a, b| a.total_time_min.total_cmp(&b.total_time_min))
        .map(|r| r.total_fare_inr)
        .unwrap_or(0.0);
    let min_fare = routes
        .iter()
        .map(|r| r.total_fare_inr)
        .fold(f64::INFINITY, f64::min);
    let min_dist = routes
        .iter()
        .map(|r| r.total_distance_km)
        .fold(f64::INFINITY, f64::min);
    let min_transfers = routes.iter().map(|r| r.transfers).min().unwrap_or(0);

    for r in routes.iter_mut() {
        let mut badges = Vec::new();
        if (r.total_time_min - min_time).abs() < 0.5 {
            badges.push("Fastest".to_string());
        }
        if (r.total_fare_inr - min_fare).abs() < 0.5 {
            badges.push("Lowest Fare".to_string());
        }
        if (r.total_distance_km - min_dist).abs() < 0.15 {
            badges.push("Shortest".to_string());
        }
        if r.ac_share_pct >= 70 {
            badges.push("AC Heavy".to_string());
        }
        if r.transfers == min_transfers && r.transfers == 0 {
            badges.push("Direct".to_string());
        }
        if r.luggage_friendly {
            badges.push("Luggage OK".to_string());
        }
        r.badges = badges;

        let mut parts = Vec::new();
        let time_diff = (r.total_time_min - min_time).round() as i64;
        let fare_diff = (r.total_fare_inr - min_fare).round() as i64;
        let saved_vs_fastest = (fastest_fare - r.total_fare_inr).round() as i64;

        if time_diff == 0 && fare_diff == 0 {
            parts.push("Best overall balance of speed and fare right now".to_string());
        } else if time_diff == 0 {
            parts.push(format!("Fastest option (+₹{fare_diff} vs cheapest)"));
        } else if fare_diff == 0 && saved_vs_fastest > 0 {
            parts.push(format!("Saves ₹{saved_vs_fastest} vs fastest (+{time_diff} min)"));
        } else if fare_diff == 0 {
            parts.push(format!("Lowest fare (+{time_diff} min vs fastest)"));
        } else {
            parts.push(format!("+{time_diff} min, +₹{fare_diff} vs best marks"));
        }

        if r.delay_min >= 4.0 {
            parts.push(format!("~{:.0} min live delay", r.delay_min));
        } else if r.ac_share_pct >= 70 {
            parts.push("climate-controlled & predictable".to_string());
        } else if r.transfers == 0 {
            parts.push("no transfers required".to_string());
        } else {
            parts.push(format!("{} transfer{}", r.transfers, if r.transfers == 1 { "" } else { "s" }));
        }

        r.trade_off_summary = parts.join(" · ");
    }
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

#[cfg(test)]
mod boarding_tests {
    use super::*;
    use crate::dynamic::OverlaySet;
    use std::path::Path;

    /// Searches the real network, leaving IIEST by its First Gate at 10:00 on a Wednesday.
    fn from_iiest(lat: f64, lng: f64) -> Vec<RouteOption> {
        let graph = TransitGraph::load_from_file("../data/kolkata_network.json").unwrap();
        let timetable = SuburbanTimetable::load_from_file(Path::new("../data/suburban_timetable.json"));
        let overlays = OverlaySet::compute(&graph, &[]);
        let req: RouteRequest = serde_json::from_value(serde_json::json!({
            "origin": { "lat": 22.5568, "lng": 88.3075 },
            "destination": { "lat": lat, "lng": lng },
            "preferredObjective": "fastest",
            "avoidModes": [],
            "luggage": false,
            "preferAc": false,
            "departAt": "10:00",
            "dayOfWeek": 3
        }))
        .unwrap();
        let normal = TrafficScenario::Normal;
        compute_routes(&graph, overlays.get(normal), &timetable, normal, 0, &req).routes
    }

    fn direct_ride<'a>(routes: &'a [RouteOption], route_id: &str) -> Vec<&'a RouteLeg> {
        routes
            .iter()
            .filter(|r| r.transfers == 0)
            .flat_map(|r| &r.legs)
            .filter(|l| l.route_id == route_id)
            .collect()
    }

    #[test]
    fn boards_at_the_nearest_stop_instead_of_walking_ahead() {
        for (lat, lng, route_id) in [
            (22.563614, 88.35121, "minibus_rt6_out"),
            (22.5413, 88.3484, "bus_barasat_bgarden"),
        ] {
            let routes = from_iiest(lat, lng);
            let rides = direct_ride(&routes, route_id);
            assert_eq!(rides.len(), 1, "{route_id} should be offered exactly once");
            assert_eq!(rides[0].from.id, "b_iiest_shibpur");
        }
    }

    #[test]
    fn trips_with_changes_also_start_at_the_nearest_stop() {
        for (lat, lng) in [(22.563614, 88.35121), (22.5413, 88.3484)] {
            for route in from_iiest(lat, lng) {
                let first = route.legs.iter().find(|l| l.mode != TransportMode::Walk).unwrap();
                // Every bus from Shalimar into town on these two routes passes First Gate before.
                if ["minibus_rt6_out", "bus_barasat_bgarden"].contains(&first.route_id.as_str()) {
                    assert_eq!(first.from.id, "b_iiest_shibpur", "{}", route.label);
                }
            }
        }
    }
}
