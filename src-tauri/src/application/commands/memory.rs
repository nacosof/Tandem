use crate::domain::file::StoredFile;
use crate::domain::memory::{ChatAttachment, MemoryItem, NewMemoryItem};
use crate::infrastructure::{sqlite, storage};
use crate::state::AppState;
use base64::{engine::general_purpose::STANDARD, Engine as _};
use chrono::Utc;
use serde::Serialize;
use tauri::State;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredFileContent {
    pub mime: String,
    pub data: String,
}

#[tauri::command]
pub fn list_memory(
    state: State<'_, AppState>,
    kind: Option<String>,
) -> Result<Vec<MemoryItem>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    sqlite::list_items(&conn, kind.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_memory(state: State<'_, AppState>, id: String) -> Result<MemoryItem, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    sqlite::get_item(&conn, &id)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Запись не найдена.".into())
}

#[tauri::command]
pub fn list_memory_files(
    state: State<'_, AppState>,
    memory_id: String,
) -> Result<Vec<StoredFile>, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    sqlite::list_files_for_memory(&conn, &memory_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn read_stored_file(
    state: State<'_, AppState>,
    file_id: String,
) -> Result<StoredFileContent, String> {
    let file = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        sqlite::get_file(&conn, &file_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Файл не найден.".to_string())?
    };
    let bytes = storage::read_stored_bytes_with_remote(state.inner(), &file.rel_path, &file.remote_path).await?;
    Ok(StoredFileContent {
        mime: file.mime,
        data: STANDARD.encode(bytes),
    })
}

#[tauri::command]
pub async fn delete_memory(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let rel_paths = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        if sqlite::get_item(&conn, &id)
            .map_err(|e| e.to_string())?
            .is_none()
        {
            return Err("Запись не найдена.".into());
        }
        let files = sqlite::list_files_for_memory(&conn, &id).map_err(|e| e.to_string())?;
        let deleted_at = chrono::Utc::now().to_rfc3339();
        sqlite::remember_deleted(&conn, "item", &id, &deleted_at).map_err(|e| e.to_string())?;
        for file in &files {
            sqlite::remember_deleted(&conn, "file", &file.id, &deleted_at).map_err(|e| e.to_string())?;
        }
        let rel_paths = files
            .iter()
            .flat_map(|file| [file.rel_path.clone(), file.remote_path.clone()])
            .filter(|path| !path.is_empty())
            .collect::<Vec<_>>();
        sqlite::delete_files_for_memory(&conn, &id).map_err(|e| e.to_string())?;
        sqlite::delete_item(&conn, &id).map_err(|e| e.to_string())?;
        rel_paths
    };
    for rel in rel_paths {
        let _ = storage::remove_stored_bytes(state.inner(), &rel).await;
    }
    storage::sync_if_enabled(state.inner()).await;
    Ok(())
}

#[tauri::command]
pub async fn add_memory(state: State<'_, AppState>, item: NewMemoryItem) -> Result<MemoryItem, String> {
    let tags = crate::domain::memory::normalize_tags(&item.kind);
    let memory = MemoryItem {
        id: uuid::Uuid::new_v4().to_string(),
        kind: "vault".into(),
        title: item.title,
        body: item.body,
        created_at: Utc::now().to_rfc3339(),
        related: item.related,
        tags: if tags.is_empty() { "vault".into() } else { tags },
    };
    {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        sqlite::insert_item(&conn, &memory).map_err(|e| e.to_string())?;
    }
    storage::sync_if_enabled(state.inner()).await;
    Ok(memory)
}

#[tauri::command]
pub async fn rename_memory(
    state: State<'_, AppState>,
    id: String,
    title: String,
) -> Result<MemoryItem, String> {
    let title = title.trim().to_string();
    if title.is_empty() {
        return Err("Название не может быть пустым.".into());
    }
    let title: String = title.chars().take(96).collect();
    let item = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        if sqlite::get_item(&conn, &id)
            .map_err(|e| e.to_string())?
            .is_none()
        {
            return Err("Запись не найдена.".into());
        }
        sqlite::rename_item(&conn, &id, &title).map_err(|e| e.to_string())?;
        sqlite::get_item(&conn, &id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Запись не найдена.".to_string())?
    };
    storage::sync_if_enabled(state.inner()).await;
    Ok(item)
}

#[tauri::command]
pub async fn update_memory_tags(
    state: State<'_, AppState>,
    id: String,
    tags: String,
) -> Result<MemoryItem, String> {
    let tags = crate::domain::memory::normalize_tags(&tags);
    let item = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        if sqlite::get_item(&conn, &id)
            .map_err(|e| e.to_string())?
            .is_none()
        {
            return Err("Запись не найдена.".into());
        }
        sqlite::update_item_tags(&conn, &id, &tags).map_err(|e| e.to_string())?;
        sqlite::get_item(&conn, &id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Запись не найдена.".to_string())?
    };
    storage::sync_if_enabled(state.inner()).await;
    Ok(item)
}

#[tauri::command]
pub async fn update_memory_body(
    state: State<'_, AppState>,
    id: String,
    body: String,
) -> Result<MemoryItem, String> {
    let item = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        if sqlite::get_item(&conn, &id)
            .map_err(|e| e.to_string())?
            .is_none()
        {
            return Err("Запись не найдена.".into());
        }
        sqlite::update_item_body(&conn, &id, &body).map_err(|e| e.to_string())?;
        sqlite::get_item(&conn, &id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Запись не найдена.".to_string())?
    };
    storage::sync_if_enabled(state.inner()).await;
    Ok(item)
}

#[tauri::command]
pub async fn delete_memory_file(state: State<'_, AppState>, file_id: String) -> Result<(), String> {
    let paths = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        let file = sqlite::get_file(&conn, &file_id)
            .map_err(|e| e.to_string())?
            .ok_or_else(|| "Файл не найден.".to_string())?;
        sqlite::remember_deleted(&conn, "file", &file_id, &chrono::Utc::now().to_rfc3339())
            .map_err(|e| e.to_string())?;
        sqlite::delete_file(&conn, &file_id).map_err(|e| e.to_string())?;
        [file.rel_path, file.remote_path]
    };
    for rel in paths {
        if !rel.is_empty() {
            let _ = storage::remove_stored_bytes(state.inner(), &rel).await;
        }
    }
    storage::sync_if_enabled(state.inner()).await;
    Ok(())
}

#[tauri::command]
pub async fn move_memory_file(
    state: State<'_, AppState>,
    file_id: String,
    memory_id: String,
) -> Result<(), String> {
    {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        if sqlite::get_file(&conn, &file_id)
            .map_err(|e| e.to_string())?
            .is_none()
        {
            return Err("Файл не найден.".into());
        }
        if sqlite::get_item(&conn, &memory_id)
            .map_err(|e| e.to_string())?
            .is_none()
        {
            return Err("Запись не найдена.".into());
        }
        let existing = sqlite::list_files_for_memory(&conn, &memory_id).map_err(|e| e.to_string())?;
        if existing.iter().any(|file| file.id == file_id) {
            return Ok(());
        }
        if existing.len() >= 40 {
            return Err("В записи слишком много файлов.".into());
        }
        sqlite::set_file_memory_id(&conn, &file_id, &memory_id).map_err(|e| e.to_string())?;
    }
    storage::sync_if_enabled(state.inner()).await;
    Ok(())
}

#[tauri::command]
pub async fn attach_memory_files(
    state: State<'_, AppState>,
    memory_id: String,
    attachments: Vec<ChatAttachment>,
) -> Result<Vec<StoredFile>, String> {
    if attachments.is_empty() {
        return Err("Добавь файл.".into());
    }
    if attachments.len() > 40 {
        return Err("Слишком много вложений (максимум 40).".into());
    }

    {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        if sqlite::get_item(&conn, &memory_id)
            .map_err(|e| e.to_string())?
            .is_none()
        {
            return Err("Запись не найдена.".into());
        }

        let existing = sqlite::list_files_for_memory(&conn, &memory_id).map_err(|e| e.to_string())?;
        if existing.len() + attachments.len() > 40 {
            return Err("В записи слишком много файлов.".into());
        }
    }

    let mut prepared = Vec::with_capacity(attachments.len());
    for item in &attachments {
        prepared.push(storage::store_attachment(state.inner(), item).await?);
    }

    let saved = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        let mut saved = Vec::with_capacity(prepared.len());
        for stored_file in &prepared {
            let file = sqlite::insert_file(&conn, stored_file, None, None).map_err(|e| e.to_string())?;
            sqlite::set_file_memory_id(&conn, &file.id, &memory_id).map_err(|e| e.to_string())?;
            saved.push(file);
        }
        saved
    };
    storage::sync_if_enabled(state.inner()).await;
    Ok(saved)
}
