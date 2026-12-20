use chrono::{DateTime, Utc};

use crate::graph::TransitGraph;
use crate::models::{
    EdgeOverlay, EdgeStatus, ReportIssueType, TrafficScenario, TransitReport, TransportMode,
};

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

        // Freshness decay factor between 0.55 and 1.0
        let age_factor = DateTime::parse_from_rfc3339(&report.created_at)
            .map(|created| {
                let elapsed_min = (now - created.with_timezone(&Utc)).num_minutes().max(0) as f64;
                let ttl = report.issue_type.ttl_minutes() as f64;
                (1.0 - 0.45 * (elapsed_min / ttl)).clamp(0.55, 1.0)
            })
            .unwrap_or(1.0);

        let target_indices: Vec<usize> = if !report.edge_ids.is_empty() {
            report
                .edge_ids
                .iter()
                .filter_map(|id| graph.edge_index.get(id).copied())
                .collect()
        } else if let Some(ref rid) = report.route_id {
            graph
                .edges
                .iter()
                .filter(|e| &e.data.route_id == rid)
                .map(|e| e.idx)
                .collect()
        } else {
            graph
                .edges_near(report.lat, report.lng, 0.9, 10)
                .into_iter()
                .filter_map(|id| graph.edge_index.get(&id).copied())
                .collect()
        };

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
                    if quorum >= 2 && edge.data.mode.is_road() {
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
                    if quorum >= 2 {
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
