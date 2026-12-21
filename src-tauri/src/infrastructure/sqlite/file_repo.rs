use crate::domain::file::{NewStoredFile, StoredFile};
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};

pub fn insert_file(
    conn: &Connection,
    file: &NewStoredFile,
    chat_id: Option<&str>,
    message_id: Option<&str>,
) -> Result<StoredFile, rusqlite::Error> {
    let created_at = Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO stored_files
         (id, kind, name, mime, size_bytes, sha256, rel_path, remote_path, created_at, updated_at, chat_id, message_id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, ?10, ?11)",
        params![
            file.id,
            file.kind,
            file.name,
            file.mime,
            file.size_bytes,
            file.sha256,
            file.rel_path,
            if file.rel_path.starts_with("s3:") {
                file.rel_path.as_str()
            } else {
                ""
            },
            created_at,
            chat_id,
            message_id
        ],
    )?;
    Ok(StoredFile {
        id: file.id.clone(),
        kind: file.kind.clone(),
        name: file.name.clone(),
        mime: file.mime.clone(),
        size_bytes: file.size_bytes,
        sha256: file.sha256.clone(),
        remote_path: if file.rel_path.starts_with("s3:") {
            file.rel_path.clone()
        } else {
            String::new()
        },
        rel_path: file.rel_path.clone(),
        created_at,
        chat_id: chat_id.map(str::to_string),
        message_id: message_id.map(str::to_string),
    })
}

pub fn attach_to_message(
    conn: &Connection,
    message_id: &str,
    file_id: &str,
    ordinal: i64,
) -> Result<(), rusqlite::Error> {
    conn.execute(
        "UPDATE stored_files SET message_id = ?1 WHERE id = ?2",
        params![message_id, file_id],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO message_attachments (message_id, file_id, ordinal)
         VALUES (?1, ?2, ?3)",
        params![message_id, file_id, ordinal],
    )?;
    Ok(())
}

pub fn list_files_for_chat(
    conn: &Connection,
    chat_id: &str,
) -> Result<Vec<StoredFile>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, kind, name, mime, size_bytes, sha256, rel_path, remote_path, created_at, chat_id, message_id
         FROM stored_files
         WHERE chat_id = ?1
         ORDER BY created_at ASC",
    )?;
    let rows = stmt
        .query_map(params![chat_id], map_file)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn set_file_memory_id(
    conn: &Connection,
    file_id: &str,
    memory_id: &str,
) -> Result<(), rusqlite::Error> {
    conn.execute(
        "UPDATE stored_files SET memory_id = ?1, updated_at = ?2 WHERE id = ?3",
        params![memory_id, Utc::now().to_rfc3339(), file_id],
    )?;
    Ok(())
}

pub fn list_all_files(conn: &Connection) -> Result<Vec<StoredFile>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, kind, name, mime, size_bytes, sha256, rel_path, remote_path, created_at, chat_id, message_id
         FROM stored_files
         ORDER BY created_at ASC",
    )?;
    let rows = stmt
        .query_map([], map_file)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn update_file_rel_path(
    conn: &Connection,
    file_id: &str,
    rel_path: &str,
) -> Result<(), rusqlite::Error> {
    conn.execute(
        "UPDATE stored_files SET rel_path = ?1, remote_path = CASE WHEN ?1 LIKE 's3:%' THEN ?1 ELSE remote_path END, updated_at = ?2 WHERE id = ?3",
        params![rel_path, Utc::now().to_rfc3339(), file_id],
    )?;
    Ok(())
}

pub fn count_s3_files(conn: &Connection) -> Result<i64, rusqlite::Error> {
    conn.query_row(
        "SELECT COUNT(*) FROM stored_files WHERE rel_path LIKE 's3:%' OR remote_path LIKE 's3:%'",
        [],
        |row| row.get(0),
    )
}

pub fn get_file(conn: &Connection, file_id: &str) -> Result<Option<StoredFile>, rusqlite::Error> {
    conn.query_row(
        "SELECT id, kind, name, mime, size_bytes, sha256, rel_path, remote_path, created_at, chat_id, message_id
         FROM stored_files WHERE id = ?1",
        params![file_id],
        map_file,
    )
    .optional()
}

pub fn list_files_for_memory(
    conn: &Connection,
    memory_id: &str,
) -> Result<Vec<StoredFile>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, kind, name, mime, size_bytes, sha256, rel_path, remote_path, created_at, chat_id, message_id
         FROM stored_files
         WHERE memory_id = ?1
         ORDER BY created_at ASC",
    )?;
    let rows = stmt
        .query_map(params![memory_id], map_file)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn delete_files_for_chat(conn: &Connection, chat_id: &str) -> Result<Vec<String>, rusqlite::Error> {
    let files = list_files_for_chat(conn, chat_id)?;
    let rel_paths = files.iter().map(|f| f.rel_path.clone()).collect::<Vec<_>>();
    conn.execute(
        "DELETE FROM stored_files WHERE chat_id = ?1",
        params![chat_id],
    )?;
    Ok(rel_paths)
}

pub fn delete_files_for_memory(
    conn: &Connection,
    memory_id: &str,
) -> Result<Vec<String>, rusqlite::Error> {
    let files = list_files_for_memory(conn, memory_id)?;
    let rel_paths = files.iter().map(|f| f.rel_path.clone()).collect::<Vec<_>>();
    conn.execute(
        "DELETE FROM stored_files WHERE memory_id = ?1",
        params![memory_id],
    )?;
    Ok(rel_paths)
}

pub fn delete_file(conn: &Connection, file_id: &str) -> Result<Option<String>, rusqlite::Error> {
    let file = get_file(conn, file_id)?;
    let Some(file) = file else {
        return Ok(None);
    };
    conn.execute("DELETE FROM stored_files WHERE id = ?1", params![file_id])?;
    Ok(Some(file.rel_path))
}

pub fn set_file_remote_path(
    conn: &Connection,
    file_id: &str,
    remote_path: &str,
) -> Result<(), rusqlite::Error> {
    conn.execute(
        "UPDATE stored_files SET remote_path = ?1 WHERE id = ?2",
        params![remote_path, file_id],
    )?;
    Ok(())
}

pub fn list_memory_file_records(
    conn: &Connection,
) -> Result<Vec<(StoredFile, String, String)>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, kind, name, mime, size_bytes, sha256, rel_path, remote_path, created_at, chat_id, message_id, memory_id, updated_at
         FROM stored_files
         WHERE memory_id IS NOT NULL AND trim(memory_id) != ''
         ORDER BY created_at ASC",
    )?;
    let rows = stmt
        .query_map([], |row| {
            Ok((
                map_file(row)?,
                row.get::<_, String>(11)?,
                row.get::<_, String>(12)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn upsert_memory_file(
    conn: &Connection,
    file: &StoredFile,
    memory_id: &str,
    updated_at: &str,
) -> Result<(), rusqlite::Error> {
    conn.execute(
        "INSERT INTO stored_files
         (id, kind, name, mime, size_bytes, sha256, rel_path, remote_path, created_at, updated_at, chat_id, message_id, memory_id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL, NULL, ?11)
         ON CONFLICT(id) DO UPDATE SET
           kind = excluded.kind,
           name = excluded.name,
           mime = excluded.mime,
           size_bytes = excluded.size_bytes,
           sha256 = excluded.sha256,
           rel_path = excluded.rel_path,
           remote_path = excluded.remote_path,
           created_at = excluded.created_at,
           updated_at = excluded.updated_at,
           memory_id = excluded.memory_id",
        params![
            file.id,
            file.kind,
            file.name,
            file.mime,
            file.size_bytes,
            file.sha256,
            file.rel_path,
            file.remote_path,
            file.created_at,
            updated_at,
            memory_id
        ],
    )?;
    Ok(())
}

fn map_file(row: &rusqlite::Row<'_>) -> Result<StoredFile, rusqlite::Error> {
    Ok(StoredFile {
        id: row.get(0)?,
        kind: row.get(1)?,
        name: row.get(2)?,
        mime: row.get(3)?,
        size_bytes: row.get(4)?,
        sha256: row.get(5)?,
        rel_path: row.get(6)?,
        remote_path: row.get(7)?,
        created_at: row.get(8)?,
        chat_id: row.get(9)?,
        message_id: row.get(10)?,
    })
}
