use std::collections::HashMap;
use std::fs;
use std::path::Path;

use chrono::{Datelike, FixedOffset, Timelike, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawTimetableFile {
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub corridor_interpolated: bool,
    #[serde(default)]
    pub stations: Vec<RailStation>,
    #[serde(default)]
    pub node_to_code: HashMap<String, String>,
    #[serde(default)]
    pub trains: Vec<RawTrain>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RailStation {
    pub code: String,
    pub name: String,
    pub node_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawTrain {
    pub no: String,
    pub name: String,
    pub zone: String,
    pub from: String,
    pub to: String,
    pub dep_min: u16,
    pub arr_min: u16,
    pub dur_min: u16,
    pub halts: u16,
    pub days: u8,
    pub dist_km: u16,
    #[serde(default)]
    pub ac: bool,
    #[serde(default)]
    pub ladies: bool,
    #[serde(default)]
    pub galloping: bool,
    pub stops: Vec<(String, u16)>,
}

#[derive(Debug, Clone)]
pub struct TrainInfo {
    pub no: String,
    pub name: String,
    pub zone: String,
    pub from: String,
    pub to: String,
    pub dep_min: u16,
    pub arr_min: u16,
    pub dur_min: u16,
    pub halts: u16,
    pub days: u8,
    pub dist_km: u16,
    pub ac: bool,
    pub ladies: bool,
    pub galloping: bool,
    pub stops: Vec<(String, u16)>,
}

#[derive(Debug, Clone, Copy)]
pub struct SegmentDeparture {
    pub dep_min: u16,
    pub arr_min: u16,
    pub train_idx: u32,
}

#[derive(Debug, Clone)]
pub struct NextRailMatch {
    pub train_idx: usize,
    pub dep_min: u16,
    pub arr_min: u16,
    pub wait_min: f64,
    pub ride_min: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RailTrainSummary {
    pub train_no: String,
    pub name: String,
    pub zone: String,
    pub origin: String,
    pub destination: String,
    pub from_station: String,
    pub to_station: String,
    pub dep_time: String,
    pub arr_time: String,
    pub duration_min: u16,
    pub days_label: String,
    pub ac: bool,
    pub ladies_special: bool,
    pub is_galloping: bool,
    pub corridor_interpolated: bool,
}

pub struct SuburbanTimetable {
    pub loaded: bool,
    pub version: String,
    pub corridor_interpolated: bool,
    pub stations: Vec<RailStation>,
    pub node_to_code: HashMap<String, String>,
    pub trains: Vec<TrainInfo>,
    /// Key: (from_code, to_code) sorted by dep_min for O(log N) lookup
    seg_index: HashMap<(String, String), Vec<SegmentDeparture>>,
}

impl SuburbanTimetable {
    pub fn empty() -> Self {
        Self {
            loaded: false,
            version: "none".into(),
            corridor_interpolated: false,
            stations: vec![],
            node_to_code: HashMap::new(),
            trains: vec![],
            seg_index: HashMap::new(),
        }
    }

    pub fn load_from_file(path: &Path) -> Self {
        let content = match fs::read_to_string(path) {
            Ok(c) => c,
            Err(err) => {
                tracing::warn!(
                    "Suburban timetable not loaded from {}: {err}. Falling back to static rail frequency.",
                    path.display()
                );
                return Self::empty();
            }
        };
        let raw: RawTimetableFile = match serde_json::from_str(&content) {
            Ok(r) => r,
            Err(err) => {
                tracing::error!("Failed to parse {}: {err}", path.display());
                return Self::empty();
            }
        };

        let mut seg_index: HashMap<(String, String), Vec<SegmentDeparture>> = HashMap::new();
        let mut trains = Vec::with_capacity(raw.trains.len());

        for (t_idx, rt) in raw.trains.into_iter().enumerate() {
            // Index consecutive station pairs for fast A* edge lookup
            for w in rt.stops.windows(2) {
                let (ref a, dep_raw) = w[0];
                let (ref b, arr_raw) = w[1];
                let dep_min = dep_raw % 1440;
                let arr_min = arr_raw % 1440;
                seg_index
                    .entry((a.clone(), b.clone()))
                    .or_default()
                    .push(SegmentDeparture {
                        dep_min,
                        arr_min,
                        train_idx: t_idx as u32,
                    });
            }
            trains.push(TrainInfo {
                no: rt.no,
                name: rt.name,
                zone: rt.zone,
                from: rt.from,
                to: rt.to,
                dep_min: rt.dep_min,
                arr_min: rt.arr_min,
                dur_min: rt.dur_min,
                halts: rt.halts,
                days: rt.days,
                dist_km: rt.dist_km,
                ac: rt.ac,
                ladies: rt.ladies,
                galloping: rt.galloping,
                stops: rt.stops,
            });
        }

        for list in seg_index.values_mut() {
            list.sort_by_key(|d| d.dep_min);
        }

        tracing::info!(
            "Loaded suburban rail timetable v{}: {} trains, {} stations, {} indexed segments",
            raw.version,
            trains.len(),
            raw.stations.len(),
            seg_index.len()
        );

        Self {
            loaded: true,
            version: raw.version,
            corridor_interpolated: raw.corridor_interpolated,
            stations: raw.stations,
            node_to_code: raw.node_to_code,
            trains,
            seg_index,
        }
    }

    /// Finds the earliest suburban train serving consecutive graph nodes `from_node_id -> to_node_id`
    /// departing at or after `current_min` (0..1439 IST) on `day_of_week` (0=Sun..6=Sat).
    /// Also checks next-day early morning wrap if `current_min` is late night.
    pub fn next_segment_departure(
        &self,
        from_node_id: &str,
        to_node_id: &str,
        current_min: u16,
        day_of_week: u8,
        max_wait_min: u16,
    ) -> Option<NextRailMatch> {
        if !self.loaded {
            return None;
        }
        let from_code = self.node_to_code.get(from_node_id)?;
        let to_code = self.node_to_code.get(to_node_id)?;
        let list = self.seg_index.get(&(from_code.clone(), to_code.clone()))?;

        let cur = current_min % 1440;
        let today_bit = 1u8 << (day_of_week % 7);

        let start = list.partition_point(|d| d.dep_min < cur);
        for item in &list[start..] {
            let wait = item.dep_min - cur;
            if wait > max_wait_min {
                break;
            }
            let tr = &self.trains[item.train_idx as usize];
            if (tr.days & today_bit) != 0 {
                let ride = if item.arr_min >= item.dep_min {
                    item.arr_min - item.dep_min
                } else {
                    (1440 - item.dep_min) + item.arr_min
                };
                return Some(NextRailMatch {
                    train_idx: item.train_idx as usize,
                    dep_min: item.dep_min,
                    arr_min: item.arr_min,
                    wait_min: wait as f64,
                    ride_min: ride.max(1) as f64,
                });
            }
        }

        // Check early morning wrap past midnight (next day)
        let next_bit = 1u8 << ((day_of_week + 1) % 7);
        let remaining = 1440 - cur;
        if remaining <= max_wait_min {
            for item in list {
                let wait = remaining + item.dep_min;
                if wait > max_wait_min {
                    break;
                }
                let tr = &self.trains[item.train_idx as usize];
                if (tr.days & next_bit) != 0 {
                    let ride = if item.arr_min >= item.dep_min {
                        item.arr_min - item.dep_min
                    } else {
                        (1440 - item.dep_min) + item.arr_min
                    };
                    return Some(NextRailMatch {
                        train_idx: item.train_idx as usize,
                        dep_min: item.dep_min,
                        arr_min: item.arr_min,
                        wait_min: wait as f64,
                        ride_min: ride.max(1) as f64,
                    });
                }
            }
        }
        None
    }

    /// Queries upcoming trains from any station code `from_code` to `to_code` on a given weekday.
    pub fn query_trains(
        &self,
        from_code: &str,
        to_code: &str,
        day_of_week: u8,
        after_min: u16,
        limit: usize,
    ) -> Vec<RailTrainSummary> {
        let fc = if from_code.eq_ignore_ascii_case("KGK") {
            "BNXR"
        } else {
            from_code
        };
        let tc = if to_code.eq_ignore_ascii_case("KGK") {
            "BNXR"
        } else {
            to_code
        };
        let day_bit = 1u8 << (day_of_week % 7);
        let mut hits: Vec<(u16, RailTrainSummary)> = Vec::new();

        for tr in &self.trains {
            if (tr.days & day_bit) == 0 {
                continue;
            }
            let Some(i_from) = tr
                .stops
                .iter()
                .position(|(c, _)| c.eq_ignore_ascii_case(fc))
            else {
                continue;
            };
            let Some(i_to) = tr
                .stops
                .iter()
                .position(|(c, _)| c.eq_ignore_ascii_case(tc))
            else {
                continue;
            };
            if i_from >= i_to {
                continue;
            }
            let dep_raw = tr.stops[i_from].1;
            let arr_raw = tr.stops[i_to].1;
            let dep_min = dep_raw % 1440;
            if dep_min < after_min {
                continue;
            }
            let dur = arr_raw.saturating_sub(dep_raw);
            hits.push((
                dep_min,
                RailTrainSummary {
                    train_no: tr.no.clone(),
                    name: tr.name.clone(),
                    zone: tr.zone.clone(),
                    origin: tr.from.clone(),
                    destination: tr.to.clone(),
                    from_station: fc.to_uppercase(),
                    to_station: tc.to_uppercase(),
                    dep_time: format_hhmm(dep_min),
                    arr_time: format_hhmm(arr_raw % 1440),
                    duration_min: dur.max(1),
                    days_label: days_label(tr.days),
                    ac: tr.ac,
                    ladies_special: tr.ladies,
                    is_galloping: tr.galloping,
                    corridor_interpolated: self.corridor_interpolated,
                },
            ));
        }

        hits.sort_by_key(|(d, _)| *d);
        hits.into_iter().take(limit).map(|(_, s)| s).collect()
    }

    pub fn stats_json(&self) -> serde_json::Value {
        let mut er = 0usize;
        let mut ser = 0usize;
        let mut ac = 0usize;
        let mut ladies = 0usize;
        let mut galloping = 0usize;
        let mut mon_sat_only = 0usize;
        for t in &self.trains {
            if t.zone == "ER" {
                er += 1;
            } else {
                ser += 1;
            }
            if t.ac {
                ac += 1;
            }
            if t.ladies {
                ladies += 1;
            }
            if t.galloping {
                galloping += 1;
            }
            if t.days == 126 {
                mon_sat_only += 1;
            }
        }
        serde_json::json!({
            "loaded": self.loaded,
            "version": self.version,
            "totalTrains": self.trains.len(),
            "erTrains": er,
            "serTrains": ser,
            "acLocals": ac,
            "ladiesSpecials": ladies,
            "gallopingTrains": galloping,
            "monSatOnlyTrains": mon_sat_only,
            "stationsCount": self.stations.len(),
            "corridorInterpolated": self.corridor_interpolated,
            "stations": self.stations,
        })
    }
}

pub fn format_hhmm(min: u16) -> String {
    let m = min % 1440;
    format!("{:02}:{:02}", m / 60, m % 60)
}

pub fn parse_hhmm(s: &str) -> Option<u16> {
    let trimmed = s.trim();
    let (h, m) = trimmed.split_once(':')?;
    let hh: u16 = h.trim().parse().ok()?;
    let mm: u16 = m.trim().parse().ok()?;
    if hh > 23 || mm > 59 {
        return None;
    }
    Some(hh * 60 + mm)
}

pub fn days_label(mask: u8) -> String {
    match mask {
        127 => "Daily".into(),
        126 => "Mon–Sat".into(),
        62 => "Mon–Fri".into(),
        30 => "Mon–Thu".into(),
        1 => "Sun only".into(),
        64 => "Sat only".into(),
        63 => "Sun–Fri".into(),
        _ => {
            const NAMES: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
            let parts: Vec<&str> = (0..7)
                .filter(|i| (mask & (1u8 << i)) != 0)
                .map(|i| NAMES[i])
                .collect();
            if parts.is_empty() {
                "Daily".into()
            } else {
                parts.join(", ")
            }
        }
    }
}

/// Returns current (minute_of_day, day_of_week 0=Sun..6=Sat) in IST (UTC+05:30).
pub fn current_ist_clock() -> (u16, u8) {
    let ist = FixedOffset::east_opt(5 * 3600 + 1800).unwrap();
    let now = Utc::now().with_timezone(&ist);
    let mins = (now.hour() * 60 + now.minute()) as u16;
    let dow = now.weekday().num_days_from_sunday() as u8;
    (mins, dow)
}

/// Approximate Kolkata Metro operating hours (IST) so closed-hour routes are skipped automatically.
pub fn metro_is_open(route_id: &str, current_min: u16, is_sunday: bool) -> bool {
    let m = current_min % 1440;
    let (open, close) = match route_id {
        // Blue Line: ~06:50–21:40 Mon-Sat; ~09:00–21:40 Sunday
        "metro_blue" => {
            if is_sunday {
                (9 * 60, 21 * 60 + 45)
            } else {
                (6 * 60 + 50, 21 * 60 + 45)
            }
        }
        // Green Line (East-West): 06:00–22:30 Mon-Sat; 09:00–22:30 Sunday. The last trains leave
        // both ends at 22:30.
        "metro_green" => {
            if is_sunday {
                (9 * 60, 22 * 60 + 30)
            } else {
                (6 * 60, 22 * 60 + 30)
            }
        }
        // Orange / Purple / Yellow lines: shorter daytime schedules
        "metro_orange" | "metro_purple" | "metro_yellow" => (8 * 60, 20 * 60 + 30),
        _ => (6 * 60 + 30, 22 * 60),
    };
    m >= open && m <= close
}

#[cfg(test)]
mod metro_hours_tests {
    use super::metro_is_open;

    #[test]
    fn green_line_follows_its_published_hours() {
        let open = |h: u16, m: u16, sunday| metro_is_open("metro_green", h * 60 + m, sunday);
        assert!(!open(5, 59, false));
        assert!(open(6, 0, false));
        assert!(open(22, 30, false));
        assert!(!open(22, 31, false));
        assert!(!open(8, 59, true));
        assert!(open(9, 0, true));
        assert!(open(22, 30, true));
    }
}
