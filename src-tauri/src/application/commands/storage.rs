use crate::domain::storage::{S3Settings, StorageMoveResult};
use crate::infrastructure::sqlite;
use crate::infrastructure::storage::{self, StorageLocation};
use crate::state::AppState;
use std::path::PathBuf;
use tauri::State;

#[tauri::command]
pub fn get_storage_settings(state: State<'_, AppState>) -> Result<S3Settings, String> {
    storage::load_s3(state.inner())
}

#[tauri::command]
pub async fn save_storage_settings(
    state: State<'_, AppState>,
    settings: S3Settings,
) -> Result<S3Settings, String> {
    let settings = normalize(settings)?;
    if settings.enabled && !settings.configured() {
        return Err("Чтобы хранить файлы в S3, укажи S3 URL, название бакета, регион, ключ и секрет.".into());
    }
    {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        storage::save_s3(&conn, &settings)?;
    }
    if settings.enabled {
        storage::sync_catalog(state.inner()).await?;
    }
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    storage::read_s3(&conn)
}

#[tauri::command]
pub async fn sync_memory(state: State<'_, AppState>) -> Result<(), String> {
    storage::sync_catalog(state.inner()).await
}

#[tauri::command]
pub async fn test_storage_settings(settings: S3Settings) -> Result<String, String> {
    let settings = normalize(settings)?;
    storage::test_s3(&settings).await?;
    Ok("S3 отвечает: запись, чтение и удаление прошли.".into())
}

#[tauri::command]
pub fn clear_storage_settings(state: State<'_, AppState>) -> Result<S3Settings, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    let remote = sqlite::count_s3_files(&conn).map_err(|e| e.to_string())?;
    if remote > 0 {
        return Err("Сначала отключи S3. Ключи нужны, пока в бакете есть файлы приложения.".into());
    }
    storage::save_s3(&conn, &S3Settings::default())?;
    storage::read_s3(&conn)
}

#[tauri::command]
pub async fn move_files_to_s3(state: State<'_, AppState>) -> Result<StorageMoveResult, String> {
    let config = storage::load_s3(state.inner())?;
    if !config.enabled || !config.configured() {
        return Err("Сначала подключи и включи S3.".into());
    }
    let files = {
        let conn = state.db.lock().map_err(|e| e.to_string())?;
        sqlite::list_all_files(&conn).map_err(|e| e.to_string())?
    };

    let mut moved = 0;
    let mut missing = 0;
    for file in files {
        if file.rel_path.starts_with("s3:") {
            continue;
        }
        if !storage::local_file_exists(&state.attachments_dir()?, &file.rel_path) {
            missing += 1;
            continue;
        }
        let Some(next_path) =
            storage::move_local_file_to_s3(state.inner(), &config, &file.rel_path, &file.mime).await?
        else {
            missing += 1;
            continue;
        };
        {
            let conn = state.db.lock().map_err(|e| e.to_string())?;
            sqlite::update_file_rel_path(&conn, &file.id, &next_path).map_err(|e| e.to_string())?;
        }
        storage::remove_local_after_move(&state.attachments_dir()?, &file.rel_path);
        moved += 1;
    }

    storage::sync_if_enabled(state.inner()).await;
    Ok(StorageMoveResult { moved, missing })
}

#[tauri::command]
pub fn get_storage_location(state: State<'_, AppState>) -> Result<StorageLocation, String> {
    storage::current_location(state.inner())
}

#[tauri::command]
pub async fn pick_storage_folder() -> Result<Option<String>, String> {
    let folder = rfd::AsyncFileDialog::new()
        .set_title("Папка хранения")
        .pick_folder()
        .await;
    Ok(folder.map(|item| item.path().display().to_string()))
}

#[tauri::command]
pub fn set_storage_location(
    state: State<'_, AppState>,
    path: String,
) -> Result<StorageLocation, String> {
    storage::relocate(state.inner(), PathBuf::from(path.trim()))
}

#[tauri::command]
pub fn reset_storage_location(state: State<'_, AppState>) -> Result<StorageLocation, String> {
    storage::relocate(state.inner(), state.default_root.clone())
}

fn normalize(mut settings: S3Settings) -> Result<S3Settings, String> {
    settings.bucket_url = settings.bucket_url.trim().trim_end_matches('/').to_string();
    settings.access_key = settings.access_key.trim().to_string();
    settings.secret_key = settings.secret_key.trim().to_string();
    settings.prefix = settings
        .prefix
        .trim()
        .trim_matches('/')
        .chars()
        .take(80)
        .collect();
    if settings.prefix.is_empty() {
        settings.prefix = "tandem".into();
    }
    if settings.bucket_url.is_empty() {
        return Err("Укажи S3 URL.".into());
    }
    let parsed = storage::parse_bucket_url(&settings.bucket_url)?;
    settings.bucket = settings.bucket.trim().to_string();
    if settings.bucket.is_empty() {
        settings.bucket = parsed.bucket;
    }
    settings.endpoint = storage::endpoint_for_bucket(&parsed.endpoint, &settings.bucket);
    if settings.bucket.is_empty() {
        return Err("Укажи название бакета.".into());
    }
    settings.region = settings.region.trim().to_string();
    if settings.region.is_empty() {
        return Err("Укажи регион.".into());
    }
    Ok(settings)
}
