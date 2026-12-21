use rusqlite::{params, Connection, OptionalExtension};

const LATEST: u32 = 4;

pub fn run(conn: &Connection) -> Result<(), rusqlite::Error> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS schema_meta (
            key TEXT PRIMARY KEY NOT NULL,
            value TEXT NOT NULL
        );
        ",
    )?;

    let mut version = current_version(conn)?;
    while version < LATEST {
        version += 1;
        match version {
            1 => migrate_v1(conn)?,
            2 => migrate_v2(conn)?,
            3 => migrate_v3(conn)?,
            4 => migrate_v4(conn)?,
            _ => {}
        }
        set_version(conn, version)?;
    }
    Ok(())
}

fn current_version(conn: &Connection) -> Result<u32, rusqlite::Error> {
    let value: Option<String> = conn
        .query_row(
            "SELECT value FROM schema_meta WHERE key = 'schema_version'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    Ok(value.and_then(|v| v.parse::<u32>().ok()).unwrap_or(0))
}

fn set_version(conn: &Connection, version: u32) -> Result<(), rusqlite::Error> {
    conn.execute(
        "INSERT INTO schema_meta (key, value) VALUES ('schema_version', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![version.to_string()],
    )?;
    Ok(())
}

fn migrate_v1(conn: &Connection) -> Result<(), rusqlite::Error> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS stored_files (
            id TEXT PRIMARY KEY NOT NULL,
            kind TEXT NOT NULL,
            name TEXT NOT NULL,
            mime TEXT NOT NULL,
            size_bytes INTEGER NOT NULL DEFAULT 0,
            sha256 TEXT NOT NULL DEFAULT '',
            rel_path TEXT NOT NULL,
            created_at TEXT NOT NULL,
            chat_id TEXT,
            message_id TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_stored_files_chat_id ON stored_files(chat_id);
        CREATE INDEX IF NOT EXISTS idx_stored_files_message_id ON stored_files(message_id);

        CREATE TABLE IF NOT EXISTS message_attachments (
            message_id TEXT NOT NULL,
            file_id TEXT NOT NULL,
            ordinal INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (message_id, file_id),
            FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE,
            FOREIGN KEY (file_id) REFERENCES stored_files(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_message_attachments_file_id ON message_attachments(file_id);
        ",
    )?;
    Ok(())
}

fn migrate_v2(conn: &Connection) -> Result<(), rusqlite::Error> {
    let _ = conn.execute("ALTER TABLE stored_files ADD COLUMN memory_id TEXT", []);
    conn.execute_batch(
        "CREATE INDEX IF NOT EXISTS idx_stored_files_memory_id ON stored_files(memory_id);",
    )?;
    Ok(())
}

fn migrate_v3(conn: &Connection) -> Result<(), rusqlite::Error> {
    let _ = conn.execute(
        "ALTER TABLE memory_items ADD COLUMN tags TEXT NOT NULL DEFAULT ''",
        [],
    );
    conn.execute(
        "UPDATE memory_items SET tags = kind WHERE trim(tags) = ''",
        [],
    )?;
    Ok(())
}

fn migrate_v4(conn: &Connection) -> Result<(), rusqlite::Error> {
    let _ = conn.execute(
        "ALTER TABLE memory_items ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''",
        [],
    );
    let _ = conn.execute(
        "ALTER TABLE stored_files ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''",
        [],
    );
    let _ = conn.execute(
        "ALTER TABLE stored_files ADD COLUMN remote_path TEXT NOT NULL DEFAULT ''",
        [],
    );
    conn.execute(
        "UPDATE memory_items SET updated_at = created_at WHERE trim(updated_at) = ''",
        [],
    )?;
    conn.execute(
        "UPDATE stored_files SET updated_at = created_at WHERE trim(updated_at) = ''",
        [],
    )?;
    conn.execute(
        "UPDATE stored_files SET remote_path = rel_path WHERE rel_path LIKE 's3:%' AND trim(remote_path) = ''",
        [],
    )?;
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS sync_tombstones (
            kind TEXT NOT NULL,
            id TEXT NOT NULL,
            deleted_at TEXT NOT NULL,
            PRIMARY KEY (kind, id)
        );
        ",
    )?;
    Ok(())
}
