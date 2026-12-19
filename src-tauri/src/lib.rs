mod application;
mod domain;
mod infrastructure;
mod state;

use application::commands::{
    add_memory, ask_memory, attach_memory_files, capture_memory, chat_memory, clear_provider,
    create_chat, delete_chat, delete_memory, delete_memory_file, get_active_provider,
    get_chat_messages, get_memory, get_settings, list_chats, list_memory, list_memory_files,
    list_provider_models, list_providers, memory_graph, move_memory_file, prepare_chat_attachments,
    read_stored_file, rename_memory, save_provider, set_active_provider, set_model, set_preferences,
    test_provider, update_memory_body,
};
use infrastructure::storage::{migrate_legacy_db, AppPaths};
use state::AppState;
use std::sync::Mutex;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir().expect("app data dir");
            let paths = AppPaths::ensure(data_dir.clone()).expect("create app storage dirs");
            migrate_legacy_db(&data_dir, &paths.db_path()).expect("migrate legacy database");
            let conn = infrastructure::sqlite::open(&paths.db_path()).expect("open sqlite database");
            app.manage(AppState {
                db: Mutex::new(conn),
                paths,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            set_model,
            set_preferences,
            list_memory,
            add_memory,
            capture_memory,
            get_memory,
            delete_memory,
            rename_memory,
            update_memory_body,
            attach_memory_files,
            delete_memory_file,
            move_memory_file,
            list_memory_files,
            read_stored_file,
            ask_memory,
            chat_memory,
            prepare_chat_attachments,
            list_chats,
            create_chat,
            delete_chat,
            get_chat_messages,
            list_providers,
            get_active_provider,
            save_provider,
            clear_provider,
            set_active_provider,
            test_provider,
            list_provider_models,
            memory_graph
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
