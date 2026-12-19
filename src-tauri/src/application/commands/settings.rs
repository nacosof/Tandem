use crate::domain::settings::AppSettings;
use crate::infrastructure::sqlite;
use crate::state::AppState;
use tauri::State;

fn read_settings(conn: &rusqlite::Connection) -> Result<AppSettings, String> {
    let model = sqlite::get_setting(conn, "model")
        .map_err(|e| e.to_string())?
        .unwrap_or_else(|| "GPT-4o".into());
    let locale = sqlite::get_setting(conn, "locale").map_err(|e| e.to_string())?;
    let theme = sqlite::get_setting(conn, "theme").map_err(|e| e.to_string())?;
    let locale_chosen = sqlite::get_setting(conn, "locale_chosen")
        .map_err(|e| e.to_string())?
        .as_deref()
        == Some("1");
    Ok(AppSettings {
        model,
        locale,
        theme,
        locale_chosen,
    })
}

fn normalize_locale(value: &str) -> Result<String, String> {
    match value.trim() {
        "ru" | "en" => Ok(value.trim().to_string()),
        _ => Err("Unsupported locale.".into()),
    }
}

fn normalize_theme(value: &str) -> Result<String, String> {
    match value.trim() {
        "mono" | "paper" | "laguna" => Ok(value.trim().to_string()),
        _ => Err("Unsupported theme.".into()),
    }
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    read_settings(&conn)
}

#[tauri::command]
pub fn set_model(state: State<'_, AppState>, model: String) -> Result<AppSettings, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    sqlite::set_setting(&conn, "model", model.trim()).map_err(|e| e.to_string())?;
    read_settings(&conn)
}

#[tauri::command]
pub fn set_preferences(
    state: State<'_, AppState>,
    locale: Option<String>,
    theme: Option<String>,
    locale_chosen: Option<bool>,
) -> Result<AppSettings, String> {
    let conn = state.db.lock().map_err(|e| e.to_string())?;
    if let Some(locale) = locale {
        let locale = normalize_locale(&locale)?;
        sqlite::set_setting(&conn, "locale", &locale).map_err(|e| e.to_string())?;
    }
    if let Some(theme) = theme {
        let theme = normalize_theme(&theme)?;
        sqlite::set_setting(&conn, "theme", &theme).map_err(|e| e.to_string())?;
    }
    if let Some(locale_chosen) = locale_chosen {
        sqlite::set_setting(&conn, "locale_chosen", if locale_chosen { "1" } else { "0" })
            .map_err(|e| e.to_string())?;
    }
    read_settings(&conn)
}
