//! Keeps a copy of the SQLite file in an S3-compatible bucket (Cloudflare R2, AWS S3, ...),
//! for hosts whose local disk is wiped on every restart.
//!
//! The database is small, so the whole file is uploaded as one object: an upload either
//! replaces the previous backup completely or not at all.

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use reqwest::StatusCode;
use rusty_s3::actions::S3Action;
use rusty_s3::{Bucket, Credentials, UrlStyle};
use tokio::sync::Mutex;

use crate::db::{on_blocking_thread, Database};

const OBJECT_KEY: &str = "transit.db";
/// Start time of the instance that wrote the backup, in Unix milliseconds.
const STARTED_HEADER: &str = "x-amz-meta-started";
const URL_TTL: Duration = Duration::from_secs(120);
const RESTORE_ATTEMPTS: u32 = 5;

pub struct Backup {
    client: reqwest::Client,
    bucket: Bucket,
    credentials: Credentials,
    started: i64,
    progress: Mutex<Progress>,
}

#[derive(Default)]
struct Progress {
    saved_changes: i64,
    superseded: bool,
}

impl Backup {
    /// Returns `None` when no backup variable is set, and an error when only some are.
    pub fn from_env() -> Result<Option<Self>, String> {
        let names = [
            "BACKUP_S3_ENDPOINT",
            "BACKUP_S3_BUCKET",
            "BACKUP_S3_ACCESS_KEY_ID",
            "BACKUP_S3_SECRET_ACCESS_KEY",
        ];
        let values = names.map(|n| std::env::var(n).unwrap_or_default().trim().to_string());
        if values.iter().all(|v| v.is_empty()) {
            return Ok(None);
        }
        if let Some(i) = values.iter().position(|v| v.is_empty()) {
            return Err(format!("{} must be set to enable database backups", names[i]));
        }
        let [endpoint, bucket, key, secret] = values;
        let region = std::env::var("BACKUP_S3_REGION")
            .ok()
            .filter(|r| !r.trim().is_empty())
            .unwrap_or_else(|| "auto".to_string());
        let endpoint = endpoint
            .parse()
            .map_err(|e| format!("BACKUP_S3_ENDPOINT is not a valid URL: {e}"))?;
        Ok(Some(Self {
            client: reqwest::Client::builder()
                .timeout(Duration::from_secs(20))
                .build()
                .map_err(|e| e.to_string())?,
            bucket: Bucket::new(endpoint, UrlStyle::Path, bucket, region)
                .map_err(|e| format!("Invalid backup bucket: {e}"))?,
            credentials: Credentials::new(key, secret),
            started: chrono::Utc::now().timestamp_millis(),
            progress: Mutex::default(),
        }))
    }

    /// Downloads the backup if there is no local database yet.
    ///
    /// Any failure other than "no backup exists" is an error: starting empty would soon
    /// replace the good backup with an empty one.
    pub async fn restore(&self, path: &Path) -> Result<(), String> {
        if path.exists() {
            return Ok(());
        }
        let mut attempt = 1;
        let bytes = loop {
            match self.download().await {
                Ok(Some(bytes)) => break bytes,
                Ok(None) => {
                    tracing::info!("No database backup found; starting with a new database");
                    return Ok(());
                }
                Err(err) if attempt < RESTORE_ATTEMPTS => {
                    tracing::warn!("Backup download failed (attempt {attempt}): {err}");
                    tokio::time::sleep(Duration::from_secs(2 * u64::from(attempt))).await;
                    attempt += 1;
                }
                Err(err) => return Err(format!("Could not download the database backup: {err}")),
            }
        };
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        // Verify under a temporary name so a bad download never becomes the live database.
        let partial = path.with_extension("restoring");
        std::fs::write(&partial, &bytes).map_err(|e| e.to_string())?;
        Database::verify_file(&partial)?;
        std::fs::rename(&partial, path).map_err(|e| e.to_string())?;
        tracing::info!("Restored database backup ({} bytes)", bytes.len());
        Ok(())
    }

    /// Records the current state as already saved, so an instance that never receives a
    /// write (such as a failed deploy) never touches the backup.
    pub async fn mark_current(&self, db: &Arc<Database>) -> Result<(), String> {
        self.progress.lock().await.saved_changes =
            on_blocking_thread(db, |db| db.change_count()).await?;
        Ok(())
    }

    /// Uploads the database if it changed since the last upload.
    pub async fn save(&self, db: &Arc<Database>) -> Result<(), String> {
        let mut progress = self.progress.lock().await;
        let changes = on_blocking_thread(db, |db| db.change_count()).await?;
        if progress.superseded || changes == progress.saved_changes {
            return Ok(());
        }
        // During a deploy the old and new instance overlap; the newer one wins.
        if self.last_writer_started().await? > self.started {
            tracing::warn!("A newer instance owns the backup; this one stops uploading");
            progress.superseded = true;
            return Ok(());
        }
        let (bytes, changes) = on_blocking_thread(db, |db| db.snapshot()).await?;
        let started = self.started.to_string();
        let mut action = self.bucket.put_object(Some(&self.credentials), OBJECT_KEY);
        action.headers_mut().insert(STARTED_HEADER, started.clone());
        let resp = self
            .client
            .put(action.sign(URL_TTL))
            .header(STARTED_HEADER, started)
            .body(bytes)
            .send()
            .await
            .map_err(describe)?;
        if !resp.status().is_success() {
            return Err(format!("upload returned {}", resp.status()));
        }
        progress.saved_changes = changes;
        Ok(())
    }

    async fn download(&self) -> Result<Option<Vec<u8>>, String> {
        let url = self
            .bucket
            .get_object(Some(&self.credentials), OBJECT_KEY)
            .sign(URL_TTL);
        let resp = self.client.get(url).send().await.map_err(describe)?;
        match resp.status() {
            StatusCode::NOT_FOUND => {
                let body = resp.text().await.map_err(describe)?;
                // A mistyped bucket is also a 404, and must not pass for "no backup yet".
                if body.contains("NoSuchBucket") {
                    return Err("the bucket does not exist".to_string());
                }
                Ok(None)
            }
            s if s.is_success() => Ok(Some(resp.bytes().await.map_err(describe)?.to_vec())),
            s => Err(format!("download returned {s}")),
        }
    }

    async fn last_writer_started(&self) -> Result<i64, String> {
        let url = self
            .bucket
            .head_object(Some(&self.credentials), OBJECT_KEY)
            .sign(URL_TTL);
        let resp = self.client.head(url).send().await.map_err(describe)?;
        match resp.status() {
            StatusCode::NOT_FOUND => Ok(0),
            s if s.is_success() => Ok(resp
                .headers()
                .get(STARTED_HEADER)
                .and_then(|v| v.to_str().ok()?.parse().ok())
                .unwrap_or(0)),
            s => Err(format!("backup check returned {s}")),
        }
    }
}

/// Signed URLs contain credentials-derived signatures, so keep them out of logs.
fn describe(err: reqwest::Error) -> String {
    err.without_url().to_string()
}
