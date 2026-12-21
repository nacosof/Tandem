use rusqlite::{params, Connection};

pub fn remember_deleted(
    conn: &Connection,
    kind: &str,
    id: &str,
    deleted_at: &str,
) -> Result<(), rusqlite::Error> {
    conn.execute(
        "INSERT INTO sync_tombstones (kind, id, deleted_at)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(kind, id) DO UPDATE SET deleted_at = excluded.deleted_at
         WHERE excluded.deleted_at > sync_tombstones.deleted_at",
        params![kind, id, deleted_at],
    )?;
    Ok(())
}

pub fn list_tombstones(
    conn: &Connection,
    kind: &str,
) -> Result<Vec<(String, String)>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, deleted_at FROM sync_tombstones WHERE kind = ?1",
    )?;
    let rows = stmt
        .query_map(params![kind], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}
