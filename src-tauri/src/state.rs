use crate::infrastructure::storage::AppPaths;
use rusqlite::Connection;
use std::path::PathBuf;
use std::sync::Mutex;

pub struct AppState {
    pub db: Mutex<Connection>,
    pub paths: Mutex<AppPaths>,
    pub default_root: PathBuf,
}

impl AppState {
    pub fn current_paths(&self) -> Result<AppPaths, String> {
        self.paths
            .lock()
            .map(|paths| paths.clone())
            .map_err(|e| e.to_string())
    }

    pub fn attachments_dir(&self) -> Result<PathBuf, String> {
        Ok(self.current_paths()?.attachments_dir())
    }
}
