use crate::domain::memory::{item_tags, MemoryItem};
use chrono::Utc;
use rusqlite::{params, Connection};

pub fn insert_item(conn: &Connection, item: &MemoryItem) -> Result<(), rusqlite::Error> {
    conn.execute(
        "INSERT INTO memory_items (id, kind, title, body, created_at, related, tags, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            item.id,
            item.kind,
            item.title,
            item.body,
            item.created_at,
            item.related,
            item.tags,
            item.created_at
        ],
    )?;
    Ok(())
}

pub fn upsert_item(conn: &Connection, item: &MemoryItem, updated_at: &str) -> Result<(), rusqlite::Error> {
    conn.execute(
        "INSERT INTO memory_items (id, kind, title, body, created_at, related, tags, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(id) DO UPDATE SET
           kind = excluded.kind,
           title = excluded.title,
           body = excluded.body,
           created_at = excluded.created_at,
           related = excluded.related,
           tags = excluded.tags,
           updated_at = excluded.updated_at",
        params![
            item.id,
            item.kind,
            item.title,
            item.body,
            item.created_at,
            item.related,
            item.tags,
            updated_at
        ],
    )?;
    Ok(())
}

pub fn list_item_stamps(conn: &Connection) -> Result<Vec<(MemoryItem, String)>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, kind, title, body, created_at, related, tags, updated_at
         FROM memory_items",
    )?;
    let rows = stmt
        .query_map([], |row| Ok((map_item(row)?, row.get::<_, String>(7)?)))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

fn touch_item(conn: &Connection, id: &str) -> Result<(), rusqlite::Error> {
    conn.execute(
        "UPDATE memory_items SET updated_at = ?1 WHERE id = ?2",
        params![Utc::now().to_rfc3339(), id],
    )?;
    Ok(())
}

pub fn list_items(
    conn: &Connection,
    kind: Option<&str>,
) -> Result<Vec<MemoryItem>, rusqlite::Error> {
    if let Some(kind) = kind.filter(|k| !k.is_empty() && *k != "all") {
        let mut stmt = conn.prepare(
            "SELECT id, kind, title, body, created_at, related, tags
             FROM memory_items
             ORDER BY created_at DESC",
        )?;
        let needle = kind.trim().to_lowercase();
        let rows = stmt
            .query_map([], map_item)?
            .collect::<Result<Vec<_>, _>>()?;
        return Ok(rows
            .into_iter()
            .filter(|item| item_tags(item).iter().any(|tag| tag == &needle))
            .collect());
    }

    let mut stmt = conn.prepare(
        "SELECT id, kind, title, body, created_at, related, tags
         FROM memory_items
         ORDER BY created_at DESC",
    )?;
    let rows = stmt
        .query_map([], map_item)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn search_items(conn: &Connection, query: &str) -> Result<Vec<MemoryItem>, rusqlite::Error> {
    let tokens = search_tokens(query);
    if tokens.is_empty() {
        return Ok(Vec::new());
    }

    let mut scored = list_items(conn, None)?
        .into_iter()
        .filter_map(|item| {
            let hay = format!(
                "{} {} {} {}",
                item.title,
                plain_body(&item.body),
                item.tags,
                item.related
            )
            .to_lowercase();
            let hits = tokens.iter().filter(|token| hay.contains(token.as_str())).count();
            (hits > 0).then_some((hits, item))
        })
        .collect::<Vec<_>>();

    scored.sort_by(|left, right| right.0.cmp(&left.0));
    Ok(scored.into_iter().map(|(_, item)| item).take(20).collect())
}

fn search_tokens(query: &str) -> Vec<String> {
    query
        .split(|ch: char| !ch.is_alphanumeric())
        .map(|part| part.trim().to_lowercase())
        .filter(|part| part.chars().count() >= 2)
        .collect()
}

fn plain_body(body: &str) -> String {
    let trimmed = body.trim();
    if !trimmed.starts_with('{') {
        return body.to_string();
    }
    let Ok(value) = serde_json::from_str::<serde_json::Value>(trimmed) else {
        return body.to_string();
    };
    let Some(nodes) = value.get("nodes").and_then(|nodes| nodes.as_array()) else {
        return body.to_string();
    };
    let texts = nodes
        .iter()
        .filter_map(|node| {
            if node.get("type").and_then(|kind| kind.as_str()) != Some("text") {
                return None;
            }
            node.get("value")
                .and_then(|value| value.as_str())
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string)
        })
        .collect::<Vec<_>>();
    if texts.is_empty() {
        String::new()
    } else {
        texts.join("\n")
    }
}

pub fn get_item(conn: &Connection, id: &str) -> Result<Option<MemoryItem>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        "SELECT id, kind, title, body, created_at, related, tags
         FROM memory_items WHERE id = ?1",
    )?;
    let mut rows = stmt.query(params![id])?;
    if let Some(row) = rows.next()? {
        Ok(Some(map_item(row)?))
    } else {
        Ok(None)
    }
}

pub fn delete_item(conn: &Connection, id: &str) -> Result<(), rusqlite::Error> {
    conn.execute("DELETE FROM memory_items WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn rename_item(conn: &Connection, id: &str, title: &str) -> Result<(), rusqlite::Error> {
    conn.execute(
        "UPDATE memory_items SET title = ?1 WHERE id = ?2",
        params![title, id],
    )?;
    touch_item(conn, id)
}

pub fn update_item_body(conn: &Connection, id: &str, body: &str) -> Result<(), rusqlite::Error> {
    conn.execute(
        "UPDATE memory_items SET body = ?1 WHERE id = ?2",
        params![body, id],
    )?;
    touch_item(conn, id)
}

pub fn update_item_tags(conn: &Connection, id: &str, tags: &str) -> Result<(), rusqlite::Error> {
    conn.execute(
        "UPDATE memory_items SET tags = ?1 WHERE id = ?2",
        params![tags, id],
    )?;
    touch_item(conn, id)
}

fn map_item(row: &rusqlite::Row<'_>) -> Result<MemoryItem, rusqlite::Error> {
    Ok(MemoryItem {
        id: row.get(0)?,
        kind: row.get(1)?,
        title: row.get(2)?,
        body: row.get(3)?,
        created_at: row.get(4)?,
        related: row.get(5)?,
        tags: row.get(6)?,
    })
}
