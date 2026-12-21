use crate::domain::file::StoredFile;
use crate::domain::memory::MemoryItem;
use crate::infrastructure::sqlite;
use crate::infrastructure::storage::s3;
use crate::infrastructure::storage::{load_s3, local_file_exists};
use crate::state::AppState;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;

const S3_PREFIX: &str = "s3:";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MemoryCatalog {
    pub v: u32,
    pub updated_at: String,
    #[serde(default)]
    pub items: Vec<CatalogItem>,
    #[serde(default)]
    pub files: Vec<CatalogFile>,
    #[serde(default)]
    pub deleted_items: Vec<Tombstone>,
    #[serde(default)]
    pub deleted_files: Vec<Tombstone>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogItem {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub body: String,
    pub created_at: String,
    pub related: String,
    pub tags: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogFile {
    pub id: String,
    pub kind: String,
    pub name: String,
    pub mime: String,
    pub size_bytes: i64,
    pub sha256: String,
    pub rel_path: String,
    pub created_at: String,
    pub memory_id: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tombstone {
    pub id: String,
    pub deleted_at: String,
}

pub async fn sync_catalog(state: &AppState) -> Result<(), String> {
    let config = load_s3(state)?;
    if !config.enabled || !config.configured() {
        return Ok(());
    }

    for _ in 0..3 {
        upload_local_memory_files(state, &config).await?;
        let local = snapshot(state)?;
        let remote = fetch_catalog(&config).await?;
        let merged = merge_catalogs(&local, remote.as_ref());
        apply_catalog(state, &merged)?;
        let published = snapshot(state)?;
        put_catalog(&config, &published).await?;
        let confirmed = fetch_catalog(&config).await?;
        if confirmed
            .as_ref()
            .map(|catalog| catalog.updated_at == published.updated_at)
            .unwrap_or(false)
        {
            return Ok(());
        }
    }
    Ok(())
}

pub async fn sync_if_enabled(state: &AppState) {
    let _ = sync_catalog(state).await;
}

async fn upload_local_memory_files(
    state: &AppState,
    config: &crate::domain::storage::S3Settings,
) -> Result<(), String> {
    let records = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        sqlite::list_memory_file_records(&conn).map_err(|e| e.to_string())?
    };
    let attachments = state.attachments_dir()?;
    for (file, _, _) in records {
        if file.rel_path.starts_with(S3_PREFIX) || file.remote_path.starts_with(S3_PREFIX) {
            continue;
        }
        if !local_file_exists(&attachments, &file.rel_path) {
            continue;
        }
        let bytes = fs::read(attachments.join(&file.rel_path))
            .map_err(|e| format!("Не удалось прочитать файл: {e}"))?;
        let key = s3::object_key(config, &file.rel_path);
        s3::put_object(config, &key, &bytes, &file.mime).await?;
        let remote = format!("{S3_PREFIX}{key}");
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        sqlite::set_file_remote_path(&conn, &file.id, &remote).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn snapshot(state: &AppState) -> Result<MemoryCatalog, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let items = sqlite::list_item_stamps(&conn)
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|(item, updated_at)| CatalogItem {
            id: item.id,
            kind: item.kind,
            title: item.title,
            body: item.body,
            created_at: item.created_at,
            related: item.related,
            tags: item.tags,
            updated_at,
        })
        .collect();
    let files = sqlite::list_memory_file_records(&conn)
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|(file, memory_id, updated_at)| {
            let rel_path = catalog_path(&file);
            CatalogFile {
                id: file.id,
                kind: file.kind,
                name: file.name,
                mime: file.mime,
                size_bytes: file.size_bytes,
                sha256: file.sha256,
                rel_path,
                created_at: file.created_at,
                memory_id,
                updated_at,
            }
        })
        .collect();
    Ok(MemoryCatalog {
        v: 1,
        updated_at: Utc::now().to_rfc3339(),
        items,
        files,
        deleted_items: sqlite::list_tombstones(&conn, "item")
            .map_err(|e| e.to_string())?
            .into_iter()
            .map(|(id, deleted_at)| Tombstone { id, deleted_at })
            .collect(),
        deleted_files: sqlite::list_tombstones(&conn, "file")
            .map_err(|e| e.to_string())?
            .into_iter()
            .map(|(id, deleted_at)| Tombstone { id, deleted_at })
            .collect(),
    })
}

fn catalog_path(file: &StoredFile) -> String {
    if file.remote_path.starts_with(S3_PREFIX) {
        file.remote_path.clone()
    } else {
        file.rel_path.clone()
    }
}

async fn fetch_catalog(
    config: &crate::domain::storage::S3Settings,
) -> Result<Option<MemoryCatalog>, String> {
    let Some(bytes) = s3::get_object_if_exists(config, &s3::catalog_key(config)).await? else {
        return Ok(None);
    };
    let catalog = serde_json::from_slice::<MemoryCatalog>(&bytes)
        .map_err(|e| format!("Не удалось прочитать каталог S3: {e}"))?;
    Ok(Some(catalog))
}

async fn put_catalog(
    config: &crate::domain::storage::S3Settings,
    catalog: &MemoryCatalog,
) -> Result<(), String> {
    let bytes = serde_json::to_vec(catalog).map_err(|e| e.to_string())?;
    s3::put_object(config, &s3::catalog_key(config), &bytes, "application/json").await
}

pub fn merge_catalogs(local: &MemoryCatalog, remote: Option<&MemoryCatalog>) -> MemoryCatalog {
    let Some(remote) = remote else {
        return local.clone();
    };

    let deleted_items = merge_tombstones(&local.deleted_items, &remote.deleted_items);
    let deleted_files = merge_tombstones(&local.deleted_files, &remote.deleted_files);
    let deleted_item_at = stamp_map(&deleted_items);
    let deleted_file_at = stamp_map(&deleted_files);

    let mut items: HashMap<String, CatalogItem> = HashMap::new();
    for item in local.items.iter().chain(remote.items.iter()) {
        if deleted_item_at
            .get(&item.id)
            .is_some_and(|deleted_at| deleted_at >= &item.updated_at)
        {
            continue;
        }
        match items.get(&item.id) {
            Some(current) if current.updated_at >= item.updated_at => {}
            _ => {
                items.insert(item.id.clone(), item.clone());
            }
        }
    }

    let live_items: HashSet<String> = items.keys().cloned().collect();
    let mut files: HashMap<String, CatalogFile> = HashMap::new();
    for file in local.files.iter().chain(remote.files.iter()) {
        if deleted_file_at
            .get(&file.id)
            .is_some_and(|deleted_at| deleted_at >= &file.updated_at)
        {
            continue;
        }
        if !live_items.contains(&file.memory_id) {
            continue;
        }
        match files.get(&file.id) {
            Some(current) if current.updated_at >= file.updated_at => {}
            _ => {
                files.insert(file.id.clone(), prefer_remote_path(files.get(&file.id), file));
            }
        }
    }

    MemoryCatalog {
        v: 1,
        updated_at: Utc::now().to_rfc3339(),
        items: items.into_values().collect(),
        files: files.into_values().collect(),
        deleted_items,
        deleted_files,
    }
}

fn prefer_remote_path(current: Option<&CatalogFile>, next: &CatalogFile) -> CatalogFile {
    let mut chosen = next.clone();
    if let Some(current) = current {
        if !chosen.rel_path.starts_with(S3_PREFIX) && current.rel_path.starts_with(S3_PREFIX) {
            chosen.rel_path = current.rel_path.clone();
        }
    }
    chosen
}

fn merge_tombstones(left: &[Tombstone], right: &[Tombstone]) -> Vec<Tombstone> {
    let mut map = HashMap::new();
    for item in left.iter().chain(right.iter()) {
        match map.get(&item.id) {
            Some(current) if current >= &item.deleted_at => {}
            _ => {
                map.insert(item.id.clone(), item.deleted_at.clone());
            }
        }
    }
    map.into_iter()
        .map(|(id, deleted_at)| Tombstone { id, deleted_at })
        .collect()
}

fn stamp_map(items: &[Tombstone]) -> HashMap<String, String> {
    items
        .iter()
        .map(|item| (item.id.clone(), item.deleted_at.clone()))
        .collect()
}

fn apply_catalog(state: &AppState, catalog: &MemoryCatalog) -> Result<(), String> {
    let attachments = state.attachments_dir()?;
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let local_items = sqlite::list_item_stamps(&conn).map_err(|e| e.to_string())?;
    let keep_items: HashSet<String> = catalog.items.iter().map(|item| item.id.clone()).collect();
    for (item, _) in &local_items {
        if !keep_items.contains(&item.id) {
            let files = sqlite::list_files_for_memory(&conn, &item.id).map_err(|e| e.to_string())?;
            for file in files {
                let _ = sqlite::delete_file(&conn, &file.id);
            }
            sqlite::delete_item(&conn, &item.id).map_err(|e| e.to_string())?;
        }
    }
    for item in &catalog.items {
        sqlite::upsert_item(
            &conn,
            &MemoryItem {
                id: item.id.clone(),
                kind: item.kind.clone(),
                title: item.title.clone(),
                body: item.body.clone(),
                created_at: item.created_at.clone(),
                related: item.related.clone(),
                tags: item.tags.clone(),
            },
            &item.updated_at,
        )
        .map_err(|e| e.to_string())?;
    }

    let local_files = sqlite::list_memory_file_records(&conn).map_err(|e| e.to_string())?;
    let keep_files: HashSet<String> = catalog.files.iter().map(|file| file.id.clone()).collect();
    for (file, _, _) in local_files {
        if !keep_files.contains(&file.id) {
            let _ = sqlite::delete_file(&conn, &file.id);
        }
    }

    for file in &catalog.files {
        let existing = sqlite::get_file(&conn, &file.id).map_err(|e| e.to_string())?;
        let keep_local = existing.as_ref().is_some_and(|current| {
            !current.rel_path.starts_with(S3_PREFIX) && attachments.join(&current.rel_path).exists()
        });
        let rel_path = if keep_local {
            existing
                .as_ref()
                .map(|current| current.rel_path.clone())
                .unwrap_or_else(|| file.rel_path.clone())
        } else {
            file.rel_path.clone()
        };
        let remote_path = if file.rel_path.starts_with(S3_PREFIX) {
            file.rel_path.clone()
        } else {
            existing
                .as_ref()
                .map(|current| current.remote_path.clone())
                .unwrap_or_default()
        };
        sqlite::upsert_memory_file(
            &conn,
            &StoredFile {
                id: file.id.clone(),
                kind: file.kind.clone(),
                name: file.name.clone(),
                mime: file.mime.clone(),
                size_bytes: file.size_bytes,
                sha256: file.sha256.clone(),
                rel_path,
                remote_path,
                created_at: file.created_at.clone(),
                chat_id: None,
                message_id: None,
            },
            &file.memory_id,
            &file.updated_at,
        )
        .map_err(|e| e.to_string())?;
    }

    for tombstone in &catalog.deleted_items {
        sqlite::remember_deleted(&conn, "item", &tombstone.id, &tombstone.deleted_at)
            .map_err(|e| e.to_string())?;
    }
    for tombstone in &catalog.deleted_files {
        sqlite::remember_deleted(&conn, "file", &tombstone.id, &tombstone.deleted_at)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(id: &str, title: &str, updated_at: &str) -> CatalogItem {
        CatalogItem {
            id: id.into(),
            kind: "vault".into(),
            title: title.into(),
            body: String::new(),
            created_at: updated_at.into(),
            related: String::new(),
            tags: "фото".into(),
            updated_at: updated_at.into(),
        }
    }

    #[test]
    fn remote_folder_appears_on_empty_computer() {
        let local = MemoryCatalog {
            v: 1,
            updated_at: "2026-01-01T00:00:00Z".into(),
            ..MemoryCatalog::default()
        };
        let remote = MemoryCatalog {
            v: 1,
            updated_at: "2026-01-02T00:00:00Z".into(),
            items: vec![item("folder-1", "Отдых", "2026-01-02T00:00:00Z")],
            files: vec![CatalogFile {
                id: "file-1".into(),
                kind: "image".into(),
                name: "sea.jpg".into(),
                mime: "image/jpeg".into(),
                size_bytes: 12,
                sha256: "abc".into(),
                rel_path: "s3:tandem/files/file-1.jpg".into(),
                created_at: "2026-01-02T00:00:00Z".into(),
                memory_id: "folder-1".into(),
                updated_at: "2026-01-02T00:00:00Z".into(),
            }],
            ..MemoryCatalog::default()
        };
        let merged = merge_catalogs(&local, Some(&remote));
        assert_eq!(merged.items.len(), 1);
        assert_eq!(merged.items[0].title, "Отдых");
        assert_eq!(merged.files.len(), 1);
        assert_eq!(merged.files[0].rel_path, "s3:tandem/files/file-1.jpg");
    }

    #[test]
    fn newer_delete_removes_folder() {
        let local = MemoryCatalog {
            v: 1,
            updated_at: "2026-01-03T00:00:00Z".into(),
            deleted_items: vec![Tombstone {
                id: "folder-1".into(),
                deleted_at: "2026-01-03T00:00:00Z".into(),
            }],
            ..MemoryCatalog::default()
        };
        let remote = MemoryCatalog {
            v: 1,
            updated_at: "2026-01-02T00:00:00Z".into(),
            items: vec![item("folder-1", "Отдых", "2026-01-02T00:00:00Z")],
            ..MemoryCatalog::default()
        };
        let merged = merge_catalogs(&local, Some(&remote));
        assert!(merged.items.is_empty());
    }
}
