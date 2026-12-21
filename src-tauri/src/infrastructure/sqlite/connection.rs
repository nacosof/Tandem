use super::chat_repo;
use super::migrations;
use super::provider_repo;
use super::seed::seed_if_empty;
use rusqlite::Connection;
use std::path::Path;

pub fn open(path: &Path) -> Result<Connection, rusqlite::Error> {
    let conn = Connection::open(path)?;
    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;

        CREATE TABLE IF NOT EXISTS memory_items (
            id TEXT PRIMARY KEY NOT NULL,
            kind TEXT NOT NULL,
            title TEXT NOT NULL,
            body TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            related TEXT NOT NULL DEFAULT '',
            tags TEXT NOT NULL DEFAULT ''
        );

        CREATE INDEX IF NOT EXISTS idx_memory_created_at ON memory_items(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_memory_kind ON memory_items(kind);

        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY NOT NULL,
            value TEXT NOT NULL
        );
        ",
    )?;
    provider_repo::ensure_schema(&conn)?;
    chat_repo::ensure_schema(&conn)?;
    migrations::run(&conn)?;
    seed_if_empty(&conn)?;
    Ok(conn)
}
