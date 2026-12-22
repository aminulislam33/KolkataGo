use chrono::{DateTime, Utc};

use crate::graph::TransitGraph;
use crate::models::{
    EdgeOverlay, EdgeStatus, ReportIssueType, TrafficScenario, TransitReport, TransportMode,
};

/// Overlays for every scenario, so each viewer can plan with their own.
pub struct OverlaySet([Vec<EdgeOverlay>; 4]);

impl OverlaySet {
    pub fn compute(graph: &TransitGraph, reports: &[TransitReport]) -> Self {
        Self(TrafficScenario::ALL.map(|s| compute_overlays(graph, s, reports)))
    }

    pub fn get(&self, scenario: TrafficScenario) -> &[EdgeOverlay] {
        &self.0[scenario as usize]
    }
}

/// Reporter plus two independent confirmations.
const SUSPEND_QUORUM: i64 = 3;

/// Recomputes the dynamic edge-weight overlay vector (indexed by edge.idx)
/// from the active traffic scenario plus all active, non-expired crowdsourced reports.
/// Keeping overlays as a dense `Vec<EdgeOverlay>` gives O(1) cache-friendly lookup
/// inside the A*/Dijkstra inner loop.
pub fn compute_overlays(
    graph: &TransitGraph,
    scenario: TrafficScenario,
    reports: &[TransitReport],
) -> Vec<EdgeOverlay> {
    let now = Utc::now();
    let mut overlays: Vec<EdgeOverlay> = graph
        .edges
        .iter()
        .map(|edge| {
            let (mut time_mult, wait_mult, mut status, mut confidence, mut advisories) =
                scenario_baseline(scenario, edge.data.mode, &edge.data.corridor);

            if edge.data.mode == TransportMode::Walk {
                time_mult = match scenario {
                    TrafficScenario::HeavyMonsoon => 1.18,
                    _ => 1.0,
                };
            } else {
                confidence = (confidence * (0.4 + 0.6 * edge.data.reliability_score)).clamp(0.25, 0.99);
            }

            if time_mult >= 1.55 && status == EdgeStatus::Active {
                status = EdgeStatus::Congested;
                if advisories.is_empty() {
                    advisories.push(format!("{} traffic slowdown", scenario.label()));
                }
            }

            EdgeOverlay {
                edge_id: edge.data.id.clone(),
                time_multiplier: time_mult,
                wait_multiplier: wait_mult,
                status,
                confidence,
                report_count: 0,
                advisories,
            }
        })
        .collect();

    for report in reports {
        if report.status != "active" {
            continue;
        }
        if let Ok(exp) = DateTime::parse_from_rfc3339(&report.expires_at) {
            if exp.with_timezone(&Utc) <= now {
                continue;
            }
        }
        // Quorum net score: upvotes corroborate, resolved votes dampen.
        let base_quorum = (1 + report.upvotes - report.resolved_votes).max(0);
        if base_quorum == 0 {
            continue;
        }
        // Boost effective weight when GPS confirmed reporter was near the scene (<= 500 m)
        // or Open-Meteo confirmed rainfall for a waterlogging report.
        let near_bonus = if report.near_scene { 0.5 } else { 0.0 };
        let weather_bonus =
            if report.weather_confirmed && report.issue_type == ReportIssueType::Waterlogging {
                0.6
            } else {
                0.0
            };
        let eff_quorum = (base_quorum as f64) + near_bonus + weather_bonus;
        let quorum = eff_quorum.floor() as i64;
        // Closing a road removes it from routing, so it needs real people. The bonuses do not
        // count here: "near scene" is only the reporter's own claim.
        let can_suspend = base_quorum >= SUSPEND_QUORUM;

        // Freshness decay factor between 0.55 and 1.0
        let age_factor = DateTime::parse_from_rfc3339(&report.created_at)
            .map(|created| {
                let elapsed_min = (now - created.with_timezone(&Utc)).num_minutes().max(0) as f64;
                let ttl = report.issue_type.ttl_minutes() as f64;
                (1.0 - 0.45 * (elapsed_min / ttl)).clamp(0.55, 1.0)
            })
            .unwrap_or(1.0);

        let target_indices = graph.report_targets(
            &report.edge_ids,
            report.route_id.as_deref(),
            report.lat,
            report.lng,
        );

        for idx in target_indices {
            let edge = &graph.edges[idx];
            // Road incidents shouldn't break underground metro tunnels except service_suspended.
            if matches!(
                report.issue_type,
                ReportIssueType::Congestion | ReportIssueType::Roadblock | ReportIssueType::Waterlogging
            ) && edge.data.mode == TransportMode::Metro
            {
                continue;
            }
            if edge.data.mode == TransportMode::Walk
                && !matches!(report.issue_type, ReportIssueType::Waterlogging | ReportIssueType::Roadblock)
            {
                continue;
            }

            let ov = &mut overlays[idx];
            ov.report_count += 1;

            let advisory = if report.comment.trim().is_empty() {
                format!(
                    "{} ({} confirmed)",
                    report.issue_type.label(),
                    1 + report.upvotes
                )
            } else {
                format!("{}: {}", report.issue_type.label(), report.comment.trim())
            };
            if ov.advisories.len() < 3 && !ov.advisories.iter().any(|a| a == &advisory) {
                ov.advisories.push(advisory);
            }

            match report.issue_type {
                ReportIssueType::Congestion => {
                    let boost = (0.45 + 0.25 * (quorum as f64 - 1.0).min(4.0)) * age_factor;
                    ov.time_multiplier = (ov.time_multiplier + boost).min(3.5);
                    if ov.status == EdgeStatus::Active {
                        ov.status = EdgeStatus::Congested;
                    }
                    ov.confidence = (ov.confidence * 0.88).max(0.25);
                }
                ReportIssueType::Diversion => {
                    let boost = (0.55 + 0.2 * (quorum as f64 - 1.0).min(3.0)) * age_factor;
                    ov.time_multiplier = (ov.time_multiplier + boost).min(3.8);
                    if ov.status != EdgeStatus::Suspended {
                        ov.status = EdgeStatus::Diverted;
                    }
                    ov.confidence = (ov.confidence * 0.82).max(0.2);
                }
                ReportIssueType::Waterlogging | ReportIssueType::Roadblock => {
                    if can_suspend && edge.data.mode.is_road() {
                        ov.status = EdgeStatus::Suspended;
                        ov.time_multiplier = ov.time_multiplier.max(5.0);
                        ov.confidence = 0.2;
                    } else {
                        let boost = (1.6 + 0.45 * (quorum as f64 - 1.0).min(2.0)) * age_factor;
                        ov.time_multiplier = (ov.time_multiplier + boost).min(4.8);
                        if ov.status == EdgeStatus::Active {
                            ov.status = EdgeStatus::Congested;
                        }
                        ov.confidence = (ov.confidence * 0.65).max(0.2);
                    }
                }
                ReportIssueType::ServiceSuspended => {
                    if can_suspend {
                        ov.status = EdgeStatus::Suspended;
                        ov.confidence = 0.15;
                    } else {
                        ov.wait_multiplier = (ov.wait_multiplier * 2.2).min(4.0);
                        ov.time_multiplier = (ov.time_multiplier + 0.8).min(3.5);
                        if ov.status == EdgeStatus::Active {
                            ov.status = EdgeStatus::Diverted;
                        }
                        ov.confidence = (ov.confidence * 0.45).max(0.18);
                    }
                }
            }
        }
    }

    overlays
}

fn scenario_baseline(
    scenario: TrafficScenario,
    mode: TransportMode,
    corridor: &str,
) -> (f64, f64, EdgeStatus, f64, Vec<String>) {
    let c = corridor.to_lowercase();
    let is_hotspot = c.contains("ajc bose")
        || c.contains("vip road")
        || c.contains("chowringhee")
        || c.contains("ult")
        || c.contains("dh rd")
        || c.contains("alipore")
        || c.contains("gariahat");

    match (scenario, mode) {
        (TrafficScenario::Normal, _) => (1.0, 1.0, EdgeStatus::Active, 0.96, Vec::new()),

        (TrafficScenario::OfficePeak, TransportMode::Metro) => {
            (1.04, 0.85, EdgeStatus::Active, 0.98, Vec::new())
        }
        (TrafficScenario::OfficePeak, TransportMode::Rail) => {
            (1.08, 0.9, EdgeStatus::Active, 0.90, Vec::new())
        }
        (TrafficScenario::OfficePeak, TransportMode::Bus) => {
            if is_hotspot {
                (
                    1.78,
                    1.25,
                    EdgeStatus::Congested,
                    0.78,
                    vec!["Peak-hour bottleneck".to_string()],
                )
            } else {
                (
                    1.48,
                    1.15,
                    EdgeStatus::Active,
                    0.82,
                    vec!["Heavy office-hour traffic".to_string()],
                )
            }
        }
        (TrafficScenario::OfficePeak, TransportMode::Auto) => {
            if is_hotspot {
                (
                    1.62,
                    1.25,
                    EdgeStatus::Congested,
                    0.78,
                    vec!["Auto queue & slow movement".to_string()],
                )
            } else {
                (1.38, 1.1, EdgeStatus::Active, 0.84, Vec::new())
            }
        }
        (TrafficScenario::OfficePeak, TransportMode::Walk) => {
            (1.0, 1.0, EdgeStatus::Active, 0.99, Vec::new())
        }

        (TrafficScenario::HeavyMonsoon, TransportMode::Metro) => (
            1.08,
            1.1,
            EdgeStatus::Active,
            0.94,
            vec!["High ridership during rain".to_string()],
        ),
        (TrafficScenario::HeavyMonsoon, TransportMode::Rail) => (
            1.28,
            1.35,
            EdgeStatus::Congested,
            0.72,
            vec!["Signal delays due to rain".to_string()],
        ),
        (TrafficScenario::HeavyMonsoon, TransportMode::Bus) => {
            let waterlogged = c.contains("gariahat")
                || c.contains("cit rd")
                || c.contains("dh rd")
                || c.contains("vip road")
                || c.contains("em bypass")
                || c.contains("ajc bose");
            if waterlogged {
                (
                    2.35,
                    1.8,
                    EdgeStatus::Congested,
                    0.55,
                    vec!["Monsoon waterlogging & bus delays".to_string()],
                )
            } else {
                (
                    1.92,
                    1.5,
                    EdgeStatus::Congested,
                    0.62,
                    vec!["Slow monsoon road traffic".to_string()],
                )
            }
        }
        (TrafficScenario::HeavyMonsoon, TransportMode::Auto) => (
            2.1,
            1.9,
            EdgeStatus::Congested,
            0.58,
            vec!["Limited autos & rain slowdown".to_string()],
        ),
        (TrafficScenario::HeavyMonsoon, TransportMode::Walk) => (
            1.2,
            1.0,
            EdgeStatus::Active,
            0.9,
            vec!["Wet sidewalks".to_string()],
        ),

        (TrafficScenario::NightSparse, TransportMode::Metro) => (
            1.0,
            1.9,
            EdgeStatus::Active,
            0.88,
            vec!["Reduced late-night frequency".to_string()],
        ),
        (TrafficScenario::NightSparse, TransportMode::Rail) => (
            1.0,
            2.1,
            EdgeStatus::Active,
            0.75,
            vec!["Sparse late-night trains".to_string()],
        ),
        (TrafficScenario::NightSparse, TransportMode::Bus) => (
            0.82,
            2.3,
            EdgeStatus::Active,
            0.60,
            vec!["Clear roads, fewer buses running".to_string()],
        ),
        (TrafficScenario::NightSparse, TransportMode::Auto) => (
            0.84,
            1.7,
            EdgeStatus::Active,
            0.68,
            vec!["Fewer shared autos available".to_string()],
        ),
        (TrafficScenario::NightSparse, TransportMode::Walk) => {
            (1.0, 1.0, EdgeStatus::Active, 0.99, Vec::new())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::graph::haversine_km;
    use crate::models::{ContributionKind, ContributionRecord, DraftStop, NodeType};
    use std::path::Path;

    fn graph() -> TransitGraph {
        TransitGraph::load_from_file(
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../data/kolkata_network.json"),
        )
        .unwrap()
    }

    fn report(edge_ids: Vec<String>, lat: f64, lng: f64, upvotes: i64) -> TransitReport {
        let now = Utc::now();
        TransitReport {
            id: "r".into(),
            edge_ids,
            route_id: None,
            route_name: "r".into(),
            corridor: "c".into(),
            lat,
            lng,
            issue_type: ReportIssueType::ServiceSuspended,
            comment: String::new(),
            upvotes,
            resolved_votes: 0,
            near_scene: true,
            weather_confirmed: true,
            confirm_count: 1,
            status: "active".into(),
            created_at: now.to_rfc3339(),
            expires_at: (now + chrono::Duration::minutes(30)).to_rfc3339(),
        }
    }

    fn suspended(g: &TransitGraph, r: TransitReport) -> Vec<usize> {
        compute_overlays(g, TrafficScenario::Normal, &[r])
            .iter()
            .enumerate()
            .filter(|(_, o)| o.status == EdgeStatus::Suspended)
            .map(|(i, _)| i)
            .collect()
    }

    fn contribution(kind: ContributionKind, mode: TransportMode, route: &str) -> ContributionRecord {
        let stop = |name: &str, lat: f64| DraftStop {
            id: None,
            name: name.into(),
            lat,
            lng: 88.36,
            zone: "z".into(),
            node_type: NodeType::BusStop,
            source: "user".into(),
            confidence: 1.0,
        };
        ContributionRecord {
            id: "ctb_test".into(),
            kind,
            mode,
            route_id: Some(route.into()),
            route_code: "T".into(),
            route_name: "T".into(),
            corridor: "T".into(),
            zone: "T".into(),
            ac: false,
            bidirectional: true,
            stops: vec![stop("Test Stop One", 22.55), stop("Test Stop Two", 22.58)],
            sources: vec![],
            notes: String::new(),
            status: "approved".into(),
            approvals: 3,
            rejections: 0,
            confirm_threshold: 3,
            created_at: String::new(),
            approved_at: None,
        }
    }

    #[test]
    fn one_report_cannot_touch_more_than_one_nearby_route() {
        let g = graph();
        let all: Vec<String> = g.edges.iter().map(|e| e.data.id.clone()).collect();
        let first = &g.edges[0];
        let at = &g.nodes[first.from];
        let hit = suspended(&g, report(all.clone(), at.lat, at.lng, 5));
        assert!(!hit.is_empty());
        assert!(hit.iter().all(|&i| g.edges[i].data.route_id == first.data.route_id));

        // Same edges claimed from a corner of the map the route never visits.
        let far = g
            .nodes
            .iter()
            .find(|n| {
                g.edges
                    .iter()
                    .filter(|e| e.data.route_id == first.data.route_id)
                    .all(|e| {
                        let p = &g.nodes[e.from];
                        haversine_km(p.lat, p.lng, n.lat, n.lng) > 15.0
                    })
            })
            .unwrap();
        assert!(suspended(&g, report(all, far.lat, far.lng, 5)).is_empty());
    }

    #[test]
    fn suspension_needs_three_people_regardless_of_bonuses() {
        let g = graph();
        let e = g.edges.iter().find(|e| e.data.mode.is_road()).unwrap();
        let at = &g.nodes[e.from];
        let ids = vec![e.data.id.clone()];
        assert!(suspended(&g, report(ids.clone(), at.lat, at.lng, 1)).is_empty());
        assert_eq!(suspended(&g, report(ids, at.lat, at.lng, 2)), vec![e.idx]);
    }

    #[test]
    fn contributions_cannot_replace_protected_routes() {
        let mut g = graph();
        let before = g.edges.len();
        let bus = g
            .edges
            .iter()
            .find(|e| e.data.mode == TransportMode::Bus)
            .unwrap()
            .data
            .route_id
            .clone();
        use ContributionKind::{AddRoute, CorrectRoute};
        for (kind, mode, route) in [
            (CorrectRoute, TransportMode::Bus, "metro_blue"),
            (CorrectRoute, TransportMode::Metro, "metro_blue"),
            (CorrectRoute, TransportMode::Bus, "walk_transfer"),
            (CorrectRoute, TransportMode::Bus, "does_not_exist"),
            (AddRoute, TransportMode::Bus, "metro_blue"),
            (AddRoute, TransportMode::Bus, bus.as_str()),
        ] {
            assert!(g.apply_approved_contribution(&contribution(kind, mode, route)).is_err());
        }
        let mut html = contribution(AddRoute, TransportMode::Bus, "new");
        html.stops[0].name = "<img src=x onerror=alert(1)>".into();
        assert!(g.apply_approved_contribution(&html).is_err());
        assert_eq!(g.edges.len(), before);

        g.apply_approved_contribution(&contribution(CorrectRoute, TransportMode::Bus, &bus))
            .unwrap();
        assert_eq!(g.edges.iter().filter(|e| e.data.route_id == bus).count(), 2);
        assert!(g.edges.iter().enumerate().all(|(i, e)| e.idx == i));
    }
}
