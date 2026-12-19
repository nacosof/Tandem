use crate::infrastructure::sqlite;
use crate::infrastructure::storage::AppPaths;
use crate::state::AppState;
use rusqlite::Connection;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

const POINTER_NAME: &str = "storage-root.txt";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageLocation {
    pub path: String,
    pub default_path: String,
    pub custom: bool,
    pub available: bool,
}

pub fn pointer_path(default_root: &Path) -> PathBuf {
    default_root.join(POINTER_NAME)
}

pub fn read_custom_root(default_root: &Path) -> Option<PathBuf> {
    let text = fs::read_to_string(pointer_path(default_root)).ok()?;
    let path = PathBuf::from(text.trim());
    if path.as_os_str().is_empty() {
        None
    } else {
        Some(path)
    }
}

pub fn resolve_root(default_root: &Path) -> (PathBuf, bool) {
    match read_custom_root(default_root) {
        Some(custom) if custom.is_dir() => (custom, true),
        Some(_) => (default_root.to_path_buf(), false),
        None => (default_root.to_path_buf(), true),
    }
}

pub fn current_location(state: &AppState) -> Result<StorageLocation, String> {
    let paths = state.current_paths()?;
    let custom_root = read_custom_root(&state.default_root);
    let available = custom_root
        .as_ref()
        .map(|path| path.is_dir())
        .unwrap_or(true);
    let path = if available {
        paths.root
    } else {
        custom_root.clone().unwrap_or(paths.root)
    };
    Ok(StorageLocation {
        path: path.display().to_string(),
        default_path: state.default_root.display().to_string(),
        custom: custom_root.is_some(),
        available,
    })
}

pub fn relocate(state: &AppState, next_root: PathBuf) -> Result<StorageLocation, String> {
    let next_root = normalize_root(next_root)?;
    let current = state.current_paths()?;
    if same_path(&current.root, &next_root) {
        return current_location(state);
    }
    if next_root.starts_with(&current.root) || current.root.starts_with(&next_root) {
        return Err("Новая папка не должна быть внутри текущей папки хранения.".into());
    }
    if next_root.join("db").join("tandem.db").exists() {
        return Err("В этой папке уже есть данные Tandem.".into());
    }

    fs::create_dir_all(&next_root).map_err(|e| format!("Не удалось создать папку: {e}"))?;
    ensure_writable(&next_root)?;

    let mut db = state.db.lock().map_err(|e| e.to_string())?;
    db.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")
        .map_err(|e| format!("Не удалось подготовить базу: {e}"))?;
    let placeholder = Connection::open_in_memory().map_err(|e| e.to_string())?;
    let old = std::mem::replace(&mut *db, placeholder);
    drop(old);

    let move_result = copy_library(&current.root, &next_root).and_then(|_| {
        AppPaths::ensure(next_root.clone()).map_err(|e| format!("Не удалось открыть новую папку: {e}"))
    });

    match move_result {
        Ok(next_paths) => {
            let conn = sqlite::open(&next_paths.db_path()).map_err(|e| e.to_string())?;
            *db = conn;
            let mut paths = state.paths.lock().map_err(|e| e.to_string())?;
            *paths = next_paths;
            drop(paths);
            drop(db);
            write_pointer(&state.default_root, &next_root)?;
            remove_library_contents(&current.root, &state.default_root)?;
            current_location(state)
        }
        Err(error) => {
            let _ = remove_copied_library(&next_root);
            let conn = sqlite::open(&current.db_path()).map_err(|e| e.to_string())?;
            *db = conn;
            Err(error)
        }
    }
}

fn normalize_root(path: PathBuf) -> Result<PathBuf, String> {
    if path.as_os_str().is_empty() {
        return Err("Папка не выбрана.".into());
    }
    if path.exists() && !path.is_dir() {
        return Err("Нужно выбрать папку.".into());
    }
    Ok(path)
}

fn same_path(left: &Path, right: &Path) -> bool {
    match (left.canonicalize(), right.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => left == right,
    }
}

fn ensure_writable(root: &Path) -> Result<(), String> {
    let probe = root.join(".tandem-write-check");
    fs::write(&probe, b"ok").map_err(|_| "В эту папку нельзя записывать.".to_string())?;
    let _ = fs::remove_file(probe);
    Ok(())
}

fn copy_library(from: &Path, to: &Path) -> Result<(), String> {
    for name in ["db", "files", "cache"] {
        let source = from.join(name);
        if source.exists() {
            copy_dir(&source, &to.join(name))?;
        }
    }
    Ok(())
}

fn copy_dir(from: &Path, to: &Path) -> Result<(), String> {
    fs::create_dir_all(to).map_err(|e| format!("Не удалось создать папку: {e}"))?;
    for entry in fs::read_dir(from).map_err(|e| format!("Не удалось прочитать папку: {e}"))? {
        let entry = entry.map_err(|e| format!("Не удалось прочитать папку: {e}"))?;
        let target = to.join(entry.file_name());
        let file_type = entry
            .file_type()
            .map_err(|e| format!("Не удалось прочитать папку: {e}"))?;
        if file_type.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else if file_type.is_file() {
            fs::copy(entry.path(), &target).map_err(|e| format!("Не удалось скопировать файл: {e}"))?;
        }
    }
    Ok(())
}

fn write_pointer(default_root: &Path, next_root: &Path) -> Result<(), String> {
    fs::create_dir_all(default_root).map_err(|e| format!("Не удалось сохранить путь: {e}"))?;
    if same_path(default_root, next_root) {
        let pointer = pointer_path(default_root);
        if pointer.exists() {
            fs::remove_file(pointer).map_err(|e| format!("Не удалось сохранить путь: {e}"))?;
        }
        return Ok(());
    }
    fs::write(pointer_path(default_root), next_root.display().to_string())
        .map_err(|e| format!("Не удалось сохранить путь: {e}"))
}

fn remove_copied_library(root: &Path) -> Result<(), String> {
    for name in ["db", "files", "cache"] {
        let path = root.join(name);
        if path.exists() {
            fs::remove_dir_all(&path).map_err(|e| format!("Не удалось очистить незавершённый перенос: {e}"))?;
        }
    }
    Ok(())
}

fn remove_library_contents(root: &Path, default_root: &Path) -> Result<(), String> {
    for name in ["db", "files", "cache"] {
        let path = root.join(name);
        if path.exists() {
            fs::remove_dir_all(&path).map_err(|e| format!("Данные перенесены, но старую папку не удалось очистить: {e}"))?;
        }
    }
    if !same_path(root, default_root) && root.exists() {
        let _ = fs::remove_dir(root);
    }
    Ok(())
}
