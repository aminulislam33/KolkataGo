use std::path::Path;
use std::sync::Mutex;

use chrono::{Duration, Utc};
use rusqlite::{params, Connection};
use uuid::Uuid;

use crate::models::{CreateReportRequest, ReportIssueType, TrafficScenario, TransitReport};

pub struct Database {
    conn: Mutex<Connection>,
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
             );",
        )
        .map_err(|e| format!("Failed to initialize SQLite schema: {e}"))?;

        let db = Self {
            conn: Mutex::new(conn),
        };
        db.seed_if_empty()?;
        Ok(db)
    }

    fn seed_if_empty(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM reports", [], |row| row.get(0))
            .map_err(|e| e.to_string())?;
        if count == 0 {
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
                "SELECT id, edge_ids_json, route_id, route_name, corridor, lat, lng, issue_type, comment, upvotes, resolved_votes, status, created_at, expires_at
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
                    status: row.get(11)?,
                    created_at: row.get(12)?,
                    expires_at: row.get(13)?,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut list = Vec::new();
        for item in rows {
            list.push(item.map_err(|e| e.to_string())?);
        }
        Ok(list)
    }

    pub fn create_report(&self, req: &CreateReportRequest) -> Result<TransitReport, String> {
        let id = format!("rep_{}", Uuid::new_v4().simple());
        let now = Utc::now();
        let expires = now + Duration::minutes(req.issue_type.ttl_minutes());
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

        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO reports (id, edge_ids_json, route_id, route_name, corridor, lat, lng, issue_type, comment, upvotes, resolved_votes, status, created_at, expires_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, 0, 'active', ?10, ?11)",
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
                now.to_rfc3339(),
                expires.to_rfc3339()
            ],
        )
        .map_err(|e| e.to_string())?;

        Ok(TransitReport {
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
            status: "active".into(),
            created_at: now.to_rfc3339(),
            expires_at: expires.to_rfc3339(),
        })
    }

    pub fn upvote_report(&self, id: &str) -> Result<bool, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let changed = conn
            .execute(
                "UPDATE reports SET upvotes = upvotes + 1 WHERE id = ?1 AND status = 'active'",
                params![id],
            )
            .map_err(|e| e.to_string())?;
        Ok(changed > 0)
    }

    pub fn resolve_report(&self, id: &str) -> Result<bool, String> {
        let conn = self.conn.lock().map_err(|_| "DB lock poisoned".to_string())?;
        let changed = conn
            .execute(
                "UPDATE reports SET resolved_votes = resolved_votes + 1,
                 status = CASE WHEN resolved_votes + 1 >= 1 + upvotes THEN 'resolved' ELSE status END
                 WHERE id = ?1 AND status = 'active'",
                params![id],
            )
            .map_err(|e| e.to_string())?;
        Ok(changed > 0)
    }
}
