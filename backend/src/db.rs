use std::path::Path;
use std::sync::{Arc, Mutex};

use chrono::{DateTime, Duration, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::contributions::is_web_url;
use crate::models::{
    ContributionKind, ContributionRecord, CreateContributionRequest, CreateReportRequest,
    CreateReportResponse, DraftStop, ReportIssueType, SearchMissRecord, TrafficScenario,
    TransitReport, TransportMode, VerificationSource,
};

pub enum ContribVoteOutcome {
    Applied(ContributionRecord),
    Duplicate,
    NotFound,
}

pub enum ContribDecisionOutcome {
    Applied(ContributionRecord),
    AlreadyDecided,
    NotFound,
}

pub enum VoteOutcome {
    Applied,
    Duplicate,
    NotFound,
}

pub enum ReportSubmitError {
    RateLimited(String),
    Db(String),
}

impl From<String> for ReportSubmitError {
    fn from(err: String) -> Self {
        Self::Db(err)
    }
}

/// How long finished reports are kept.
const REPORT_RETENTION_DAYS: i64 = 7;
/// How long after submission a rejected contribution is kept.
const REJECTED_RETENTION_DAYS: i64 = 90;
/// Size of a contribution list response, in bytes of stored stops and sources.
const MAX_LIST_BYTES: usize = 1_000_000;

fn haversine_km(lat1: f64, lng1: f64, lat2: f64, lng2: f64) -> f64 {
    let r = 6371.0_f64;
    let d_lat = (lat2 - lat1).to_radians();
    let d_lng = (lng2 - lng1).to_radians();
    let a = (d_lat / 2.0).sin().powi(2)
        + lat1.to_radians().cos() * lat2.to_radians().cos() * (d_lng / 2.0).sin().powi(2);
    2.0 * r * a.sqrt().atan2((1.0 - a).max(0.0).sqrt())
}

pub struct Database {
    conn: Mutex<Connection>,
}

/// Runs a query where it may wait for the disk or the connection without holding up
/// other requests.
pub async fn on_blocking_thread<T, E>(
    db: &Arc<Database>,
    query: impl FnOnce(&Database) -> Result<T, E> + Send + 'static,
) -> Result<T, E>
where
    T: Send + 'static,
    E: From<String> + Send + 'static,
{
    let db = Arc::clone(db);
    tokio::task::spawn_blocking(move || query(&db))
        .await
        .unwrap_or_else(|err| Err(err.to_string().into()))
}

impl Database {
    pub fn open<P: AsRef<Path>>(path: P) -> Result<Self, String> {
        if let Some(parent) = path.as_ref().parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed to create db directory: {e}"))?;
            }
        }
        let conn = Connection::open(path).map_err(|e| format!("Failed to open SQLite: {e}"))?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA busy_timeout = 5000;
             CREATE TABLE IF NOT EXISTS reports (
                 id TEXT PRIMARY KEY,
                 edge_ids_json TEXT NOT NULL,
                 route_id TEXT,
                 route_name TEXT NOT NULL,
                 corridor TEXT NOT NULL,
                 lat REAL NOT NULL,
                 lng REAL NOT NULL,
                 issue_type TEXT NOT NULL,
                 comment TEXT NOT NULL,
                 upvotes INTEGER NOT NULL DEFAULT 0,
                 resolved_votes INTEGER NOT NULL DEFAULT 0,
                 status TEXT NOT NULL DEFAULT 'active',
                 created_at TEXT NOT NULL,
                 expires_at TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS settings (
                 key TEXT PRIMARY KEY,
                 value TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS site_stats (
                 key TEXT PRIMARY KEY,
                 value INTEGER NOT NULL DEFAULT 0
             );
             CREATE TABLE IF NOT EXISTS report_votes (
                 report_id TEXT NOT NULL,
                 voter_key TEXT NOT NULL,
                 vote_type TEXT NOT NULL,
                 created_at TEXT NOT NULL,
                 PRIMARY KEY (report_id, voter_key)
             );
             CREATE TABLE IF NOT EXISTS report_rate_limits (
                 client_key TEXT NOT NULL,
                 created_at TEXT NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_rate_limits_client_time
                 ON report_rate_limits (client_key, created_at);
             CREATE TABLE IF NOT EXISTS contributions (
                 id TEXT PRIMARY KEY,
                 kind TEXT NOT NULL,
                 mode TEXT NOT NULL,
                 route_id TEXT,
                 route_code TEXT NOT NULL,
                 route_name TEXT NOT NULL,
                 corridor TEXT NOT NULL,
                 zone TEXT NOT NULL,
                 ac INTEGER NOT NULL DEFAULT 0,
                 bidirectional INTEGER NOT NULL DEFAULT 1,
                 stops_json TEXT NOT NULL,
                 sources_json TEXT NOT NULL,
                 notes TEXT NOT NULL DEFAULT '',
                 status TEXT NOT NULL DEFAULT 'pending_review',
                 approvals INTEGER NOT NULL DEFAULT 0,
                 rejections INTEGER NOT NULL DEFAULT 0,
                 confirm_threshold INTEGER NOT NULL DEFAULT 3,
                 submitter_key TEXT,
                 created_at TEXT NOT NULL,
                 approved_at TEXT
             );
             CREATE TABLE IF NOT EXISTS contribution_votes (
                 contribution_id TEXT NOT NULL,
                 voter_key TEXT NOT NULL,
                 vote TEXT NOT NULL,
                 created_at TEXT NOT NULL,
                 PRIMARY KEY (contribution_id, voter_key)
             );
             CREATE TABLE IF NOT EXISTS search_misses (
                 normalized_query TEXT NOT NULL,
                 surface TEXT NOT NULL,
                 reason TEXT NOT NULL,
                 sample_query TEXT NOT NULL,
                 miss_count INTEGER NOT NULL DEFAULT 1,
                 last_seen_at TEXT NOT NULL,
                 PRIMARY KEY (normalized_query, surface, reason)
             );",
        )
        .map_err(|e| format!("Failed to initialize SQLite schema: {e}"))?;

        // Safe idempotent column migrations for existing databases.
        for sql in [
            "ALTER TABLE reports ADD COLUMN near_scene INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE reports ADD COLUMN weather_confirmed INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE reports ADD COLUMN confirm_count INTEGER NOT NULL DEFAULT 1",
            "ALTER TABLE reports ADD COLUMN reporter_key TEXT",
        ] {
            let _ = conn.execute(sql, []);
        }

        let db = Self {
            conn: Mutex::new(conn),
        };
        db.seed_if_empty()?;
        Ok(db)
    }

    fn seed_if_empty(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        // Settings are written below on first start. The reports table can also be empty later,
        // once old reports are deleted, and must not be given sample reports again.
        let is_new: bool = conn
            .query_row("SELECT NOT EXISTS (SELECT 1 FROM settings)", [], |row| row.get(0))
            .map_err(|e| e.to_string())?;
        if is_new {
            let now = Utc::now();
            let exp_long = now + Duration::minutes(120);
            let exp_med = now + Duration::minutes(75);
            conn.execute(
                "INSERT INTO reports (id, edge_ids_json, route_id, route_name, corridor, lat, lng, issue_type, comment, upvotes, resolved_votes, status, created_at, expires_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 0, 'active', ?11, ?12)",
                params![
                    format!("rep_{}", Uuid::new_v4().simple()),
                    "[]",
                    "bus_s12",
                    "Bus S-12 (Newtown–Esplanade–Howrah)",
                    "Maa Flyover / AJC Bose Rd",
                    22.5432,
                    88.3660,
                    "congestion",
                    "Slow queue near Park Circus 7-Point merging ramp",
                    2,
                    now.to_rfc3339(),
                    exp_med.to_rfc3339()
                ],
            )
            .map_err(|e| e.to_string())?;

            conn.execute(
                "INSERT INTO reports (id, edge_ids_json, route_id, route_name, corridor, lat, lng, issue_type, comment, upvotes, resolved_votes, status, created_at, expires_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 0, 'active', ?11, ?12)",
                params![
                    format!("rep_{}", Uuid::new_v4().simple()),
                    "[]",
                    "bus_230",
                    "Bus 230 (Esplanade–Alipore–Behala)",
                    "Alipore / Diamond Harbour Rd",
                    22.5072,
                    88.3237,
                    "diversion",
                    "Partial utility work lane closure near Taratala",
                    1,
                    now.to_rfc3339(),
                    exp_long.to_rfc3339()
                ],
            )
            .map_err(|e| e.to_string())?;
        }

        conn.execute(
            "INSERT OR IGNORE INTO settings (key, value) VALUES ('traffic_scenario', 'normal')",
            [],
        )
        .map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT OR IGNORE INTO site_stats (key, value) VALUES ('visitor_count', 0)",
            [],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    /// Rows changed through this connection since it was opened.
    pub fn change_count(&self) -> Result<i64, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        total_changes(&conn)
    }

    /// A consistent copy of the whole database, with the change count it corresponds to.
    pub fn snapshot(&self) -> Result<(Vec<u8>, i64), String> {
        let path = std::env::temp_dir().join(format!("transit-{}.db", Uuid::new_v4().simple()));
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let copied = conn
            .execute("VACUUM INTO ?1", params![path.to_string_lossy()])
            .map_err(|e| e.to_string())
            .and_then(|_| std::fs::read(&path).map_err(|e| e.to_string()));
        let _ = std::fs::remove_file(&path);
        Ok((copied?, total_changes(&conn)?))
    }

    pub fn verify_file(path: &Path) -> Result<(), String> {
        let conn = Connection::open(path).map_err(|e| e.to_string())?;
        let result: String = conn
            .query_row("PRAGMA quick_check", [], |row| row.get(0))
            .map_err(|e| format!("Backup is not a valid database: {e}"))?;
        if result != "ok" {
            return Err(format!("Backup is damaged: {result}"));
        }
        Ok(())
    }

    /// Counts one use of `key`; returns false once `max` uses happened within 15 minutes.
    pub fn take_rate_slot(&self, key: &str, max: i64) -> Result<bool, String> {
        let now = Utc::now();
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "DELETE FROM report_rate_limits WHERE created_at < ?1",
            params![(now - Duration::minutes(60)).to_rfc3339()],
        )
        .map_err(|e| e.to_string())?;
        let used: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM report_rate_limits WHERE client_key = ?1 AND created_at >= ?2",
                params![key, (now - Duration::minutes(15)).to_rfc3339()],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        if used >= max {
            return Ok(false);
        }
        conn.execute(
            "INSERT INTO report_rate_limits (client_key, created_at) VALUES (?1, ?2)",
            params![key, now.to_rfc3339()],
        )
        .map_err(|e| e.to_string())?;
        Ok(true)
    }

    pub fn get_visitor_count(&self) -> Result<i64, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let val: i64 = conn
            .query_row(
                "SELECT value FROM site_stats WHERE key = 'visitor_count'",
                [],
                |row| row.get(0),
            )
            .unwrap_or(0);
        Ok(val)
    }

    pub fn increment_visitor_count(&self) -> Result<i64, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO site_stats (key, value) VALUES ('visitor_count', 1)
             ON CONFLICT(key) DO UPDATE SET value = value + 1",
            [],
        )
        .map_err(|e| e.to_string())?;
        let val: i64 = conn
            .query_row(
                "SELECT value FROM site_stats WHERE key = 'visitor_count'",
                [],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        Ok(val)
    }

    pub fn get_scenario(&self) -> Result<TrafficScenario, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let val: String = conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'traffic_scenario'",
                [],
                |row| row.get(0),
            )
            .unwrap_or_else(|_| "normal".to_string());
        Ok(TrafficScenario::from_db(&val))
    }

    pub fn set_scenario(&self, scenario: TrafficScenario) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO settings (key, value) VALUES ('traffic_scenario', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![scenario.as_str()],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_active_reports(&self) -> Result<Vec<TransitReport>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let now_str = Utc::now().to_rfc3339();
        let mut stmt = conn
            .prepare(
                "SELECT id, edge_ids_json, route_id, route_name, corridor, lat, lng, issue_type, comment, upvotes, resolved_votes, near_scene, weather_confirmed, confirm_count, status, created_at, expires_at
                 FROM reports
                 WHERE status = 'active' AND expires_at > ?1
                 ORDER BY created_at DESC",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map(params![now_str], |row| {
                let edge_json: String = row.get(1)?;
                let edge_ids: Vec<String> = serde_json::from_str(&edge_json).unwrap_or_default();
                let issue_str: String = row.get(7)?;
                let near_int: i64 = row.get(11)?;
                let weather_int: i64 = row.get(12)?;
                let confirm_count: i64 = row.get(13)?;
                Ok(TransitReport {
                    id: row.get(0)?,
                    edge_ids,
                    route_id: row.get(2)?,
                    route_name: row.get(3)?,
                    corridor: row.get(4)?,
                    lat: row.get(5)?,
                    lng: row.get(6)?,
                    issue_type: ReportIssueType::from_db(&issue_str),
                    comment: row.get(8)?,
                    upvotes: row.get(9)?,
                    resolved_votes: row.get(10)?,
                    near_scene: near_int != 0,
                    weather_confirmed: weather_int != 0,
                    confirm_count: confirm_count.max(1),
                    status: row.get(14)?,
                    created_at: row.get(15)?,
                    expires_at: row.get(16)?,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut list = Vec::new();
        for item in rows {
            list.push(item.map_err(|e| e.to_string())?);
        }
        Ok(list)
    }

    pub fn create_report(
        &self,
        req: &CreateReportRequest,
        client_key: &str,
        is_raining_now: bool,
    ) -> Result<CreateReportResponse, ReportSubmitError> {
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let window_start = (now - Duration::minutes(15)).to_rfc3339();
        let expires = now + Duration::minutes(req.issue_type.ttl_minutes());
        let expires_str = expires.to_rfc3339();

        // Check 1: GPS "Near Scene" verification (within 500 m of reported location).
        let near_scene = match (req.reporter_lat, req.reporter_lng) {
            (Some(rlat), Some(rlng)) => haversine_km(rlat, rlng, req.lat, req.lng) <= 0.5,
            _ => false,
        };

        // Check 2: Open-Meteo weather sanity check for waterlogging reports.
        let weather_confirmed = req.issue_type == ReportIssueType::Waterlogging && is_raining_now;

        let conn = self
            .conn
            .lock()
            .map_err(|_| ReportSubmitError::Db("DB lock poisoned".to_string()))?;

        // Check 3: Per-device/IP rate limit (max 5 report submissions per 15 minutes).
        let _ = conn.execute(
            "DELETE FROM report_rate_limits WHERE created_at < ?1",
            params![(now - Duration::minutes(60)).to_rfc3339()],
        );
        let recent_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM report_rate_limits WHERE client_key = ?1 AND created_at >= ?2",
                params![client_key, window_start],
                |row| row.get(0),
            )
            .map_err(|e| ReportSubmitError::Db(e.to_string()))?;
        if recent_count >= 5 {
            return Err(ReportSubmitError::RateLimited(
                "Too many reports submitted recently. Please wait a few minutes before submitting again.".to_string(),
            ));
        }

        prune(&conn, now).map_err(ReportSubmitError::Db)?;

        // Check 4: Merge duplicate active report of the same issue type within 300 m.
        let mut duplicate_id: Option<(String, String, i64, i64, i64, i64)> = None;
        {
            let mut stmt = conn
                .prepare(
                    "SELECT id, lat, lng, comment, upvotes, near_scene, weather_confirmed, confirm_count
                     FROM reports
                     WHERE status = 'active' AND expires_at > ?1 AND issue_type = ?2",
                )
                .map_err(|e| ReportSubmitError::Db(e.to_string()))?;
            let candidates = stmt
                .query_map(params![now_str, req.issue_type.as_str()], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, f64>(1)?,
                        row.get::<_, f64>(2)?,
                        row.get::<_, String>(3)?,
                        row.get::<_, i64>(4)?,
                        row.get::<_, i64>(5)?,
                        row.get::<_, i64>(6)?,
                        row.get::<_, i64>(7)?,
                    ))
                })
                .map_err(|e| ReportSubmitError::Db(e.to_string()))?;

            let mut best_dist = 0.30_f64;
            for cand in candidates.flatten() {
                let d = haversine_km(cand.1, cand.2, req.lat, req.lng);
                if d <= best_dist {
                    best_dist = d;
                    duplicate_id = Some((cand.0, cand.3, cand.4, cand.5, cand.6, cand.7));
                }
            }
        }

        if let Some((dup_id, existing_comment, existing_upvotes, existing_near, existing_weather, existing_confirm)) = duplicate_id {
            // Only count a confirmation boost if this device/IP hasn't already voted on the merged report.
            let inserted_vote = conn
                .execute(
                    "INSERT OR IGNORE INTO report_votes (report_id, voter_key, vote_type, created_at)
                     VALUES (?1, ?2, 'confirm', ?3)",
                    params![dup_id, client_key, now_str],
                )
                .unwrap_or(0)
                > 0;

            let new_upvotes = if inserted_vote { existing_upvotes + 1 } else { existing_upvotes };
            let new_confirm = if inserted_vote { existing_confirm + 1 } else { existing_confirm };
            let new_near = if near_scene { 1 } else { existing_near };
            let new_weather = if weather_confirmed { 1 } else { existing_weather };
            let trimmed = req.comment.trim().chars().take(280).collect::<String>();
            let merged_comment = if existing_comment.trim().is_empty() && !trimmed.is_empty() {
                trimmed
            } else {
                existing_comment
            };

            conn.execute(
                "UPDATE reports
                 SET upvotes = ?1,
                     confirm_count = ?2,
                     near_scene = ?3,
                     weather_confirmed = ?4,
                     comment = ?5,
                     expires_at = CASE WHEN expires_at < ?6 THEN ?6 ELSE expires_at END
                 WHERE id = ?7",
                params![new_upvotes, new_confirm, new_near, new_weather, merged_comment, expires_str, dup_id],
            )
            .map_err(|e| ReportSubmitError::Db(e.to_string()))?;

            let _ = conn.execute(
                "INSERT INTO report_rate_limits (client_key, created_at) VALUES (?1, ?2)",
                params![client_key, now_str],
            );

            let report = conn
                .query_row(
                    "SELECT id, edge_ids_json, route_id, route_name, corridor, lat, lng, issue_type, comment, upvotes, resolved_votes, near_scene, weather_confirmed, confirm_count, status, created_at, expires_at
                     FROM reports WHERE id = ?1",
                    params![dup_id],
                    |row| {
                        let edge_json: String = row.get(1)?;
                        let edge_ids: Vec<String> = serde_json::from_str(&edge_json).unwrap_or_default();
                        let issue_str: String = row.get(7)?;
                        Ok(TransitReport {
                            id: row.get(0)?,
                            edge_ids,
                            route_id: row.get(2)?,
                            route_name: row.get(3)?,
                            corridor: row.get(4)?,
                            lat: row.get(5)?,
                            lng: row.get(6)?,
                            issue_type: ReportIssueType::from_db(&issue_str),
                            comment: row.get(8)?,
                            upvotes: row.get(9)?,
                            resolved_votes: row.get(10)?,
                            near_scene: row.get::<_, i64>(11)? != 0,
                            weather_confirmed: row.get::<_, i64>(12)? != 0,
                            confirm_count: row.get::<_, i64>(13)?.max(1),
                            status: row.get(14)?,
                            created_at: row.get(15)?,
                            expires_at: row.get(16)?,
                        })
                    },
                )
                .map_err(|e| ReportSubmitError::Db(e.to_string()))?;

            return Ok(CreateReportResponse {
                near_scene: report.near_scene,
                weather_confirmed: report.weather_confirmed,
                report,
                merged: true,
            });
        }

        // Insert new report.
        let id = format!("rep_{}", Uuid::new_v4().simple());
        let edge_json = serde_json::to_string(&req.edge_ids).unwrap_or_else(|_| "[]".into());
        let route_name = req
            .route_name
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "Nearby Corridor".to_string());
        let corridor = req
            .corridor
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "Kolkata Road Network".to_string());
        let comment = req.comment.trim().chars().take(280).collect::<String>();

        conn.execute(
            "INSERT INTO reports (id, edge_ids_json, route_id, route_name, corridor, lat, lng, issue_type, comment, upvotes, resolved_votes, near_scene, weather_confirmed, confirm_count, reporter_key, status, created_at, expires_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, 0, ?10, ?11, 1, ?12, 'active', ?13, ?14)",
            params![
                id,
                edge_json,
                req.route_id,
                route_name,
                corridor,
                req.lat,
                req.lng,
                req.issue_type.as_str(),
                comment,
                if near_scene { 1 } else { 0 },
                if weather_confirmed { 1 } else { 0 },
                client_key,
                now_str,
                expires_str
            ],
        )
        .map_err(|e| ReportSubmitError::Db(e.to_string()))?;

        // Record author as having already voted on their own report (prevents self-upvoting).
        let _ = conn.execute(
            "INSERT OR IGNORE INTO report_votes (report_id, voter_key, vote_type, created_at)
             VALUES (?1, ?2, 'author', ?3)",
            params![id, client_key, now_str],
        );
        let _ = conn.execute(
            "INSERT INTO report_rate_limits (client_key, created_at) VALUES (?1, ?2)",
            params![client_key, now_str],
        );

        let report = TransitReport {
            id,
            edge_ids: req.edge_ids.clone(),
            route_id: req.route_id.clone(),
            route_name,
            corridor,
            lat: req.lat,
            lng: req.lng,
            issue_type: req.issue_type,
            comment,
            upvotes: 0,
            resolved_votes: 0,
            near_scene,
            weather_confirmed,
            confirm_count: 1,
            status: "active".into(),
            created_at: now_str,
            expires_at: expires_str,
        };

        Ok(CreateReportResponse {
            report,
            merged: false,
            near_scene,
            weather_confirmed,
        })
    }

    pub fn upvote_report(&self, id: &str, voter_key: &str) -> Result<VoteOutcome, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let exists: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM reports WHERE id = ?1 AND status = 'active'",
                params![id],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        if exists == 0 {
            return Ok(VoteOutcome::NotFound);
        }

        let inserted = conn
            .execute(
                "INSERT OR IGNORE INTO report_votes (report_id, voter_key, vote_type, created_at)
                 VALUES (?1, ?2, 'upvote', ?3)",
                params![id, voter_key, Utc::now().to_rfc3339()],
            )
            .map_err(|e| e.to_string())?;
        if inserted == 0 {
            return Ok(VoteOutcome::Duplicate);
        }

        conn.execute(
            "UPDATE reports SET upvotes = upvotes + 1 WHERE id = ?1 AND status = 'active'",
            params![id],
        )
        .map_err(|e| e.to_string())?;
        Ok(VoteOutcome::Applied)
    }

    pub fn resolve_report(&self, id: &str, voter_key: &str) -> Result<VoteOutcome, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let exists: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM reports WHERE id = ?1 AND status = 'active'",
                params![id],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        if exists == 0 {
            return Ok(VoteOutcome::NotFound);
        }

        let inserted = conn
            .execute(
                "INSERT OR IGNORE INTO report_votes (report_id, voter_key, vote_type, created_at)
                 VALUES (?1, ?2, 'resolve', ?3)",
                params![id, voter_key, Utc::now().to_rfc3339()],
            )
            .map_err(|e| e.to_string())?;
        if inserted == 0 {
            return Ok(VoteOutcome::Duplicate);
        }

        conn.execute(
            "UPDATE reports SET resolved_votes = resolved_votes + 1,
             status = CASE WHEN resolved_votes + 1 >= 1 + upvotes THEN 'resolved' ELSE status END
             WHERE id = ?1 AND status = 'active'",
            params![id],
        )
        .map_err(|e| e.to_string())?;
        Ok(VoteOutcome::Applied)
    }

    pub fn create_contribution(
        &self,
        req: &CreateContributionRequest,
        submitter_key: &str,
        confirm_threshold: i64,
    ) -> Result<ContributionRecord, ReportSubmitError> {
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let window_start = (now - Duration::minutes(15)).to_rfc3339();
        let conn = self
            .conn
            .lock()
            .map_err(|_| ReportSubmitError::Db("DB lock poisoned".to_string()))?;

        // Reuse rate-limit table: max 5 new contributions per 15 min per device/IP.
        let recent: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM report_rate_limits WHERE client_key = ?1 AND created_at >= ?2",
                params![format!("contrib:{submitter_key}"), window_start],
                |row| row.get(0),
            )
            .map_err(|e| ReportSubmitError::Db(e.to_string()))?;
        if recent >= 5 {
            return Err(ReportSubmitError::RateLimited(
                "Too many contributions submitted recently. Please wait a few minutes.".to_string(),
            ));
        }

        prune(&conn, now).map_err(ReportSubmitError::Db)?;

        let id = format!("ctb_{}", Uuid::new_v4().simple());
        let mode_str = match req.mode {
            TransportMode::Metro => "metro",
            TransportMode::Rail => "rail",
            TransportMode::Auto => "auto",
            TransportMode::Walk => "walk",
            TransportMode::Bus => "bus",
        };
        let route_code = req
            .route_code
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| mode_str.to_uppercase());
        let stops_json = serde_json::to_string(&req.stops).unwrap_or_else(|_| "[]".into());
        let sources_json = serde_json::to_string(&req.sources).unwrap_or_else(|_| "[]".into());
        let notes = req.notes.trim().chars().take(320).collect::<String>();

        conn.execute(
            "INSERT INTO contributions (id, kind, mode, route_id, route_code, route_name, corridor, zone, ac, bidirectional, stops_json, sources_json, notes, status, approvals, rejections, confirm_threshold, submitter_key, created_at, approved_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'pending_review', 0, 0, ?14, ?15, ?16, NULL)",
            params![
                id,
                req.kind.as_str(),
                mode_str,
                req.route_id,
                route_code,
                req.route_name.trim(),
                req.corridor.trim(),
                req.zone.trim(),
                if req.ac { 1 } else { 0 },
                if req.bidirectional { 1 } else { 0 },
                stops_json,
                sources_json,
                notes,
                confirm_threshold,
                submitter_key,
                now_str
            ],
        )
        .map_err(|e| ReportSubmitError::Db(e.to_string()))?;

        // Prevent submitter from self-approving their own contribution.
        let _ = conn.execute(
            "INSERT OR IGNORE INTO contribution_votes (contribution_id, voter_key, vote, created_at)
             VALUES (?1, ?2, 'submitter', ?3)",
            params![id, submitter_key, now_str],
        );
        let _ = conn.execute(
            "INSERT INTO report_rate_limits (client_key, created_at) VALUES (?1, ?2)",
            params![format!("contrib:{submitter_key}"), now_str],
        );

        Ok(ContributionRecord {
            id,
            kind: req.kind,
            mode: req.mode,
            route_id: req.route_id.clone(),
            route_code,
            route_name: req.route_name.trim().to_string(),
            corridor: req.corridor.trim().to_string(),
            zone: req.zone.trim().to_string(),
            ac: req.ac,
            bidirectional: req.bidirectional,
            stops: req.stops.clone(),
            sources: req.sources.clone(),
            notes,
            status: "pending_review".to_string(),
            approvals: 0,
            rejections: 0,
            confirm_threshold,
            created_at: now_str,
            approved_at: None,
        })
    }

    pub fn list_contributions(&self, status_filter: Option<&str>) -> Result<Vec<ContributionRecord>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let sql = if status_filter.is_some() {
            "SELECT id, kind, mode, route_id, route_code, route_name, corridor, zone, ac, bidirectional, stops_json, sources_json, notes, status, approvals, rejections, confirm_threshold, created_at, approved_at
             FROM contributions WHERE status = ?1 ORDER BY created_at DESC LIMIT 100"
        } else {
            "SELECT id, kind, mode, route_id, route_code, route_name, corridor, zone, ac, bidirectional, stops_json, sources_json, notes, status, approvals, rejections, confirm_threshold, created_at, approved_at
             FROM contributions WHERE status IN ('pending_review', 'approved') ORDER BY created_at DESC LIMIT 100"
        };
        let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
        let mut list = Vec::new();
        if let Some(st) = status_filter {
            let rows = stmt.query_map(params![st], contribution_from_row).map_err(|e| e.to_string())?;
            for r in rows {
                list.push(r.map_err(|e| e.to_string())?);
            }
        } else {
            let rows = stmt.query_map([], contribution_from_row).map_err(|e| e.to_string())?;
            for r in rows {
                list.push(r.map_err(|e| e.to_string())?);
            }
        }
        let mut bytes = 0;
        let fits = list
            .iter()
            .take_while(|rec| {
                bytes += stored_size(rec);
                bytes <= MAX_LIST_BYTES
            })
            .count();
        list.truncate(fits);
        Ok(list)
    }

    /// Every approved contribution in the order it went live, so that replaying them on
    /// startup lets later corrections win over earlier ones.
    pub fn list_approved_contributions(&self) -> Result<Vec<ContributionRecord>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare(&format!(
                "SELECT {CONTRIBUTION_COLUMNS} FROM contributions WHERE status = 'approved'
                 ORDER BY COALESCE(approved_at, created_at), rowid"
            ))
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], contribution_from_row)
            .map_err(|e| e.to_string())?;
        rows.collect::<Result<_, _>>().map_err(|e| e.to_string())
    }

    pub fn vote_contribution(
        &self,
        id: &str,
        voter_key: &str,
        vote: &str,
    ) -> Result<ContribVoteOutcome, String> {
        let is_approve = vote == "approve";
        let now_str = Utc::now().to_rfc3339();
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;

        let current: Option<(String, i64, i64, i64)> = conn
            .query_row(
                "SELECT status, approvals, rejections, confirm_threshold FROM contributions WHERE id = ?1",
                params![id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .ok();

        let Some((status, approvals, rejections, threshold)) = current else {
            return Ok(ContribVoteOutcome::NotFound);
        };
        if status != "pending_review" {
            return Ok(ContribVoteOutcome::Duplicate);
        }

        let inserted = conn
            .execute(
                "INSERT OR IGNORE INTO contribution_votes (contribution_id, voter_key, vote, created_at)
                 VALUES (?1, ?2, ?3, ?4)",
                params![id, voter_key, if is_approve { "approve" } else { "reject" }, now_str],
            )
            .map_err(|e| e.to_string())?;
        if inserted == 0 {
            return Ok(ContribVoteOutcome::Duplicate);
        }

        // Approvals never publish by themselves; see `decide_contribution`.
        let new_approvals = if is_approve { approvals + 1 } else { approvals };
        let new_rejections = if !is_approve { rejections + 1 } else { rejections };
        let new_status = if new_rejections >= threshold {
            "rejected"
        } else {
            "pending_review"
        };

        conn.execute(
            "UPDATE contributions SET approvals = ?1, rejections = ?2, status = ?3 WHERE id = ?4",
            params![new_approvals, new_rejections, new_status, id],
        )
        .map_err(|e| e.to_string())?;

        fetch_contribution(&conn, id)?
            .map(ContribVoteOutcome::Applied)
            .ok_or_else(|| "Contribution disappeared while voting".to_string())
    }

    pub fn get_contribution(&self, id: &str) -> Result<Option<ContributionRecord>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        fetch_contribution(&conn, id)
    }

    /// Records the admin's decision. Pending items can go either way; an approved one can
    /// still be rejected, which takes effect in the live graph on the next restart.
    pub fn decide_contribution(
        &self,
        id: &str,
        approve: bool,
    ) -> Result<ContribDecisionOutcome, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let changed = if approve {
            conn.execute(
                "UPDATE contributions SET status = 'approved', approved_at = ?1
                 WHERE id = ?2 AND status = 'pending_review'",
                params![Utc::now().to_rfc3339(), id],
            )
        } else {
            conn.execute(
                "UPDATE contributions SET status = 'rejected'
                 WHERE id = ?1 AND status IN ('pending_review', 'approved')",
                params![id],
            )
        }
        .map_err(|e| e.to_string())?;

        Ok(match fetch_contribution(&conn, id)? {
            None => ContribDecisionOutcome::NotFound,
            Some(_) if changed == 0 => ContribDecisionOutcome::AlreadyDecided,
            Some(record) => ContribDecisionOutcome::Applied(record),
        })
    }
}

/// Deletes rows nobody needs any more. Runs as part of a submission rather than on a timer,
/// so that an idle server never writes to the database on its own.
fn prune(conn: &Connection, now: DateTime<Utc>) -> Result<(), String> {
    let run = |sql: &str, days: i64| {
        conn.execute(sql, params![(now - Duration::days(days)).to_rfc3339()])
            .map_err(|e| e.to_string())
    };
    run("DELETE FROM reports WHERE expires_at < ?1", REPORT_RETENTION_DAYS)?;
    run(
        "DELETE FROM contributions WHERE status = 'rejected' AND created_at < ?1",
        REJECTED_RETENTION_DAYS,
    )?;
    conn.execute_batch(
        "DELETE FROM report_votes WHERE report_id NOT IN (SELECT id FROM reports);
         DELETE FROM contribution_votes
             WHERE contribution_id NOT IN (SELECT id FROM contributions);",
    )
    .map_err(|e| e.to_string())
}

fn total_changes(conn: &Connection) -> Result<i64, String> {
    conn.query_row("SELECT total_changes()", [], |row| row.get(0))
        .map_err(|e| e.to_string())
}

fn stored_size(rec: &ContributionRecord) -> usize {
    let stops: usize = rec
        .stops
        .iter()
        .map(|s| 150 + s.name.len() + s.zone.len() + s.id.as_ref().map_or(0, String::len))
        .sum();
    let sources: usize = rec
        .sources
        .iter()
        .map(|s| 50 + s.title.len() + s.url.len() + s.snippet.len())
        .sum();
    500 + stops + sources
}

const CONTRIBUTION_COLUMNS: &str = "id, kind, mode, route_id, route_code, route_name, corridor, zone, ac, bidirectional, stops_json, sources_json, notes, status, approvals, rejections, confirm_threshold, created_at, approved_at";

const MAX_SEARCH_MISS_ROWS: i64 = 500;

impl Database {
    /// Records an unmatched or abandoned stop search without storing any IP or user identity.
    pub fn record_search_miss(
        &self,
        normalized_query: &str,
        sample_query: &str,
        surface: &str,
        reason: &str,
    ) -> Result<(), String> {
        let now = Utc::now().to_rfc3339();
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned")?;
        conn.execute(
            "INSERT INTO search_misses (normalized_query, surface, reason, sample_query, miss_count, last_seen_at)
             VALUES (?1, ?2, ?3, ?4, 1, ?5)
             ON CONFLICT(normalized_query, surface, reason) DO UPDATE SET
                 miss_count = miss_count + 1,
                 sample_query = excluded.sample_query,
                 last_seen_at = excluded.last_seen_at",
            params![normalized_query, surface, reason, sample_query, now],
        )
        .map_err(|e| format!("Failed to record search miss: {e}"))?;

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM search_misses", [], |r| r.get(0))
            .unwrap_or(0);
        if count > MAX_SEARCH_MISS_ROWS {
            let trim = count - MAX_SEARCH_MISS_ROWS;
            let _ = conn.execute(
                "DELETE FROM search_misses WHERE rowid IN (
                    SELECT rowid FROM search_misses
                    ORDER BY miss_count ASC, last_seen_at ASC
                    LIMIT ?1
                 )",
                params![trim],
            );
        }
        Ok(())
    }

    pub fn list_search_misses(&self, limit: usize) -> Result<Vec<SearchMissRecord>, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned")?;
        let mut stmt = conn
            .prepare(
                "SELECT normalized_query, sample_query, surface, reason, miss_count, last_seen_at
                 FROM search_misses
                 ORDER BY miss_count DESC, last_seen_at DESC
                 LIMIT ?1",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![limit as i64], |r| {
                Ok(SearchMissRecord {
                    normalized_query: r.get(0)?,
                    sample_query: r.get(1)?,
                    surface: r.get(2)?,
                    reason: r.get(3)?,
                    miss_count: r.get(4)?,
                    last_seen_at: r.get(5)?,
                })
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }
}

fn fetch_contribution(conn: &Connection, id: &str) -> Result<Option<ContributionRecord>, String> {
    conn.query_row(
        &format!("SELECT {CONTRIBUTION_COLUMNS} FROM contributions WHERE id = ?1"),
        params![id],
        contribution_from_row,
    )
    .optional()
    .map_err(|e| e.to_string())
}

fn contribution_from_row(row: &rusqlite::Row) -> rusqlite::Result<ContributionRecord> {
    let kind_s: String = row.get(1)?;
    let mode_s: String = row.get(2)?;
    let stops_j: String = row.get(10)?;
    let sources_j: String = row.get(11)?;
    let mode = match mode_s.as_str() {
        "metro" => TransportMode::Metro,
        "rail" => TransportMode::Rail,
        "auto" => TransportMode::Auto,
        "walk" => TransportMode::Walk,
        _ => TransportMode::Bus,
    };
    let stops: Vec<DraftStop> = serde_json::from_str(&stops_j).unwrap_or_default();
    let mut sources: Vec<VerificationSource> = serde_json::from_str(&sources_j).unwrap_or_default();
    // Rows saved before URL validation may still hold script links.
    sources.retain(|s| is_web_url(&s.url));
    Ok(ContributionRecord {
        id: row.get(0)?,
        kind: ContributionKind::from_db(&kind_s),
        mode,
        route_id: row.get(3)?,
        route_code: row.get(4)?,
        route_name: row.get(5)?,
        corridor: row.get(6)?,
        zone: row.get(7)?,
        ac: row.get::<_, i64>(8)? != 0,
        bidirectional: row.get::<_, i64>(9)? != 0,
        stops,
        sources,
        notes: row.get(12)?,
        status: row.get(13)?,
        approvals: row.get(14)?,
        rejections: row.get(15)?,
        confirm_threshold: row.get(16)?,
        created_at: row.get(17)?,
        approved_at: row.get(18)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn approved_contributions_are_all_listed_oldest_approval_first() {
        let db = Database::open(":memory:").unwrap();
        for i in 0..150 {
            db.conn
                .lock()
                .unwrap()
                .execute(
                    "INSERT INTO contributions (id, kind, mode, route_code, route_name, corridor, zone, stops_json, sources_json, status, created_at, approved_at)
                     VALUES (?1, 'add_stop', 'bus', '', '', '', '', '[]', '[]', 'approved', ?2, ?3)",
                    // Created in one order, approved in the opposite one.
                    params![format!("c{i}"), format!("2026-01-01T{i:03}"), format!("2026-02-01T{:03}", 149 - i)],
                )
                .unwrap();
        }
        let list = db.list_approved_contributions().unwrap();
        assert_eq!(list.len(), 150);
        assert_eq!((list[0].id.as_str(), list[149].id.as_str()), ("c149", "c0"));
    }

    #[test]
    fn old_rows_are_pruned_and_samples_do_not_come_back() {
        let path = std::env::temp_dir().join(format!("test-{}.db", Uuid::new_v4().simple()));
        let count = |db: &Database, table: &str| -> i64 {
            let conn = db.conn.lock().unwrap();
            conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))
                .unwrap()
        };
        let db = Database::open(&path).unwrap();
        assert_eq!(count(&db, "reports"), 2);
        db.conn
            .lock()
            .unwrap()
            .execute_batch(
                "INSERT INTO report_votes SELECT id, 'v', 'upvote', '' FROM reports;
                 INSERT INTO contributions (id, kind, mode, route_code, route_name, corridor, zone, stops_json, sources_json, status, created_at)
                 VALUES ('old', 'add_stop', 'bus', '', '', '', '', '[]', '[]', 'rejected', '2020-01-01T00:00:00+00:00'),
                        ('kept', 'add_stop', 'bus', '', '', '', '', '[]', '[]', 'approved', '2020-01-01T00:00:00+00:00');
                 INSERT INTO contribution_votes VALUES ('old', 'v', 'reject', ''), ('kept', 'v', 'approve', '');",
            )
            .unwrap();
        let prune_at = |days| prune(&db.conn.lock().unwrap(), Utc::now() + Duration::days(days));

        prune_at(6).unwrap();
        assert_eq!((count(&db, "reports"), count(&db, "report_votes")), (2, 2));
        prune_at(8).unwrap();
        assert_eq!((count(&db, "reports"), count(&db, "report_votes")), (0, 0));
        assert!(db.get_contribution("old").unwrap().is_none());
        assert!(db.get_contribution("kept").unwrap().is_some());
        assert_eq!(count(&db, "contribution_votes"), 1);

        drop(db);
        let reopened = Database::open(&path).unwrap();
        assert_eq!(count(&reopened, "reports"), 0);
        drop(reopened);
        for ext in ["db", "db-wal", "db-shm"] {
            let _ = std::fs::remove_file(path.with_extension(ext));
        }
    }

    #[test]
    fn rate_slots_run_out_per_key() {
        let db = Database::open(":memory:").unwrap();
        assert!((0..3).all(|_| db.take_rate_slot("a", 3).unwrap()));
        assert!(!db.take_rate_slot("a", 3).unwrap());
        assert!(db.take_rate_slot("b", 3).unwrap());
    }

    #[test]
    fn snapshot_is_a_complete_database() {
        let db = Database::open(":memory:").unwrap();
        db.increment_visitor_count().unwrap();
        let (bytes, changes) = db.snapshot().unwrap();
        assert_eq!(changes, db.change_count().unwrap());
        let path = std::env::temp_dir().join(format!("test-{}.db", Uuid::new_v4().simple()));
        std::fs::write(&path, bytes).unwrap();
        Database::verify_file(&path).unwrap();
        let count = Database::open(&path).unwrap().get_visitor_count().unwrap();
        for ext in ["db", "db-wal", "db-shm"] {
            let _ = std::fs::remove_file(path.with_extension(ext));
        }
        assert_eq!(count, 1);
    }

    #[test]
    fn votes_never_publish_and_admin_decides_once() {
        let db = Database::open(":memory:").unwrap();
        db.conn
            .lock()
            .unwrap()
            .execute(
                "INSERT INTO contributions (id, kind, mode, route_code, route_name, corridor, zone, stops_json, sources_json, created_at)
                 VALUES ('c1', 'add_stop', 'bus', 'C', 'C', 'C', 'C', '[]',
                         '[{\"title\":\"a\",\"url\":\"javascript:alert(1)\",\"snippet\":\"\"},{\"title\":\"b\",\"url\":\"https://x.org\",\"snippet\":\"\"}]', '')",
                [],
            )
            .unwrap();
        for i in 0..10 {
            match db.vote_contribution("c1", &format!("ip:{i}"), "approve").unwrap() {
                ContribVoteOutcome::Applied(rec) => assert_eq!(rec.status, "pending_review"),
                _ => panic!("vote should count"),
            }
        }
        let rec = db.get_contribution("c1").unwrap().unwrap();
        assert_eq!(rec.approvals, 10);
        assert_eq!(rec.sources.len(), 1, "unsafe stored links are dropped on read");

        assert!(matches!(
            db.decide_contribution("c1", true).unwrap(),
            ContribDecisionOutcome::Applied(r) if r.status == "approved"
        ));
        assert!(matches!(
            db.decide_contribution("c1", true).unwrap(),
            ContribDecisionOutcome::AlreadyDecided
        ));
        assert!(matches!(
            db.decide_contribution("nope", true).unwrap(),
            ContribDecisionOutcome::NotFound
        ));
    }

    #[test]
    fn search_misses_aggregate_and_sort_by_count() {
        let db = Database::open(":memory:").unwrap();
        db.record_search_miss("iiest first gate", "IIEST First Gate", "planner", "no_results")
            .unwrap();
        db.record_search_miss("iiest first gate", "iiest first gate", "planner", "no_results")
            .unwrap();
        db.record_search_miss("nabanna gate 2", "Nabanna Gate 2", "directory", "abandoned")
            .unwrap();
        let rows = db.list_search_misses(10).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].normalized_query, "iiest first gate");
        assert_eq!(rows[0].miss_count, 2);
        assert_eq!(rows[1].normalized_query, "nabanna gate 2");
        assert_eq!(rows[1].miss_count, 1);
    }
}
