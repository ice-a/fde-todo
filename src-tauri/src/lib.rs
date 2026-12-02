pub mod ai;
pub mod db;
pub mod model;
mod secrets;

#[cfg(feature = "desktop")]
mod desktop {
    use crate::{
        db::{validate_snapshot, Database, Result},
        model::*,
    };
    use std::{collections::HashMap, fs, io::Write, path::Path, sync::Mutex};
    use tauri::{Emitter, Manager};
    use tauri_plugin_dialog::DialogExt;

    pub struct AppState(pub Mutex<Database>);
    pub struct AiState {
        store: Mutex<crate::ai::AiStore>,
        requests: Mutex<HashMap<String, tokio::task::AbortHandle>>,
    }
    #[tauri::command]
    fn ai_providers(state: tauri::State<AiState>) -> Result<Vec<crate::ai::Provider>> {
        state.store.lock().map_err(|_| "AI 配置正忙")?.list()
    }
    #[tauri::command]
    fn save_ai_provider(
        state: tauri::State<AiState>,
        provider: crate::ai::ProviderInput,
    ) -> Result<()> {
        state
            .store
            .lock()
            .map_err(|_| "AI 配置正忙")?
            .save(&provider)
    }
    #[tauri::command]
    fn delete_ai_provider(state: tauri::State<AiState>, id: String) -> Result<()> {
        state.store.lock().map_err(|_| "AI 配置正忙")?.remove(&id)
    }
    #[tauri::command]
    async fn fetch_ai_models(
        state: tauri::State<'_, AiState>,
        provider: crate::ai::ProviderInput,
    ) -> Result<Vec<String>> {
        let config = {
            state
                .store
                .lock()
                .map_err(|_| "AI 配置正忙")?
                .config_from_input(&provider)?
        };
        crate::ai::fetch_models(&config).await
    }
    #[tauri::command]
    async fn ai_assist(
        state: tauri::State<'_, AiState>,
        input: crate::ai::AssistInput,
    ) -> Result<crate::ai::Suggestion> {
        let config = {
            state
                .store
                .lock()
                .map_err(|_| "AI 配置正忙")?
                .config(&input.provider_id)?
        };
        let id = input.request_id.clone();
        let handle = tokio::spawn(async move { crate::ai::assist(config, &input).await });
        {
            let mut requests = state.requests.lock().map_err(|_| "AI 请求状态不可用")?;
            if requests.contains_key(&id) {
                handle.abort();
                return Err("AI 请求 ID 重复".into());
            }
            requests.insert(id.clone(), handle.abort_handle());
        }
        let result = handle.await;
        state
            .requests
            .lock()
            .map_err(|_| "AI 请求状态不可用")?
            .remove(&id);
        result.map_err(|e| {
            if e.is_cancelled() {
                "AI 请求已取消".to_string()
            } else {
                "AI 处理失败，请重试".to_string()
            }
        })?
    }
    #[tauri::command]
    fn cancel_ai_request(state: tauri::State<AiState>, id: String) -> Result<()> {
        if let Some(handle) = state
            .requests
            .lock()
            .map_err(|_| "AI 请求状态不可用")?
            .remove(&id)
        {
            handle.abort();
        }
        Ok(())
    }
    fn lock(state: &AppState) -> Result<std::sync::MutexGuard<'_, Database>> {
        state
            .0
            .lock()
            .map_err(|_| "数据库正忙，请重新启动应用".into())
    }
    fn failure(e: impl std::fmt::Display) -> String {
        e.to_string()
    }
    #[tauri::command]
    fn bootstrap(state: tauri::State<AppState>) -> Result<Bootstrap> {
        let db = lock(&state)?;
        Ok(Bootstrap {
            data: db.snapshot()?,
            data_dir: db
                .path
                .parent()
                .unwrap_or(Path::new("."))
                .to_string_lossy()
                .to_string(),
            database_path: db.path.to_string_lossy().to_string(),
        })
    }
    #[tauri::command]
    fn save_task(state: tauri::State<AppState>, task: Task) -> Result<()> {
        lock(&state)?.save_task(&task)
    }
    #[tauri::command]
    fn save_tasks(state: tauri::State<AppState>, tasks: Vec<Task>) -> Result<()> {
        lock(&state)?.save_tasks(&tasks)
    }
    #[tauri::command]
    fn save_list(state: tauri::State<AppState>, list: TaskList) -> Result<()> {
        lock(&state)?.save_list(&list)
    }
    #[tauri::command]
    fn save_folder(state: tauri::State<AppState>, folder: Folder) -> Result<()> {
        lock(&state)?.save_folder(&folder)
    }
    #[tauri::command]
    fn save_tag(state: tauri::State<AppState>, tag: Tag) -> Result<()> {
        lock(&state)?.save_tag(&tag)
    }
    #[tauri::command]
    fn save_settings(state: tauri::State<AppState>, settings: serde_json::Value) -> Result<()> {
        lock(&state)?.settings(&settings)
    }
    #[tauri::command]
    fn purge_task(state: tauri::State<AppState>, id: String) -> Result<()> {
        lock(&state)?.purge(&id)
    }
    #[tauri::command]
    fn apply_import(
        state: tauri::State<AppState>,
        data: Snapshot,
        overwrite: bool,
    ) -> Result<usize> {
        lock(&state)?.import(&data, overwrite)
    }

    fn write_new(path: &Path, content: &[u8]) -> Result<()> {
        let temp = path.with_extension(format!("{}.partial", uuid::Uuid::new_v4()));
        if path.exists() {
            return Err("文件已存在，请使用新的文件名".into());
        }
        let result = (|| {
            let mut f = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&temp)
                .map_err(failure)?;
            f.write_all(content).map_err(failure)?;
            f.sync_all().map_err(failure)?;
            drop(f);
            fs::rename(&temp, path).map_err(failure)
        })();
        if result.is_err() {
            let _ = fs::remove_file(temp);
        }
        result
    }
    #[tauri::command]
    async fn export_json(
        app: tauri::AppHandle,
        state: tauri::State<'_, AppState>,
    ) -> Result<Option<String>> {
        let data = lock(&state)?.snapshot()?;
        let path = app
            .dialog()
            .file()
            .add_filter("FDE JSON", &["json"])
            .set_file_name(format!(
                "fde-todo-{}.json",
                chrono::Local::now().format("%Y%m%d-%H%M%S")
            ))
            .blocking_save_file();
        let Some(path) = path else { return Ok(None) };
        let path = path.into_path().map_err(failure)?;
        write_new(&path, &serde_json::to_vec_pretty(&data).map_err(failure)?)?;
        Ok(Some(path.to_string_lossy().to_string()))
    }
    #[tauri::command]
    async fn preview_import(
        app: tauri::AppHandle,
        state: tauri::State<'_, AppState>,
    ) -> Result<Option<ImportPreview>> {
        let path = app
            .dialog()
            .file()
            .add_filter("FDE JSON", &["json"])
            .blocking_pick_file();
        let Some(path) = path else { return Ok(None) };
        let path = path.into_path().map_err(failure)?;
        if fs::metadata(&path).map_err(failure)?.len() > 30 * 1024 * 1024 {
            return Err("导入文件不能超过 30 MB".into());
        }
        let data: Snapshot = serde_json::from_slice(&fs::read(path).map_err(failure)?)
            .map_err(|e| format!("JSON 格式错误：{e}"))?;
        validate_snapshot(&data)?;
        let current = lock(&state)?.snapshot()?;
        let ids: std::collections::HashSet<_> = current.tasks.iter().map(|t| &t.id).collect();
        let conflicts = data.tasks.iter().filter(|t| ids.contains(&t.id)).count();
        Ok(Some(ImportPreview {
            data,
            conflicts,
            warnings: vec!["合并导入保留本机外观设置。相同 ID 的任务按所选冲突策略处理。".into()],
        }))
    }
    #[tauri::command]
    async fn create_backup(
        app: tauri::AppHandle,
        state: tauri::State<'_, AppState>,
    ) -> Result<Option<String>> {
        let path = app
            .dialog()
            .file()
            .add_filter("SQLite 备份", &["sqlite3"])
            .set_file_name(format!(
                "fde-backup-{}.sqlite3",
                chrono::Local::now().format("%Y%m%d-%H%M%S")
            ))
            .blocking_save_file();
        let Some(path) = path else { return Ok(None) };
        let path = path.into_path().map_err(failure)?;
        lock(&state)?.backup(&path)?;
        Ok(Some(path.to_string_lossy().to_string()))
    }
    #[tauri::command]
    async fn restore_backup(
        app: tauri::AppHandle,
        state: tauri::State<'_, AppState>,
    ) -> Result<Option<String>> {
        let path = app
            .dialog()
            .file()
            .add_filter("SQLite 备份", &["sqlite3", "db"])
            .blocking_pick_file();
        let Some(path) = path else { return Ok(None) };
        let path = path.into_path().map_err(failure)?;
        let mut db = lock(&state)?;
        if fs::metadata(&path).map_err(failure)?.len() > 300 * 1024 * 1024 {
            return Err("备份超过 300 MB，当前版本无法恢复".into());
        }
        let folder = db.path.parent().unwrap().join("backups");
        fs::create_dir_all(&folder).map_err(failure)?;
        let safety = folder.join(format!("before-restore-{}.sqlite3", uuid::Uuid::new_v4()));
        db.restore(&path, &safety)?;
        Ok(Some(safety.to_string_lossy().to_string()))
    }

    pub fn run() {
        tauri::Builder::default()
            .plugin(tauri_plugin_dialog::init())
            .plugin(tauri_plugin_single_instance::init(|app, _, _| {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.show();
                    let _ = w.unminimize();
                    let _ = w.set_focus();
                }
            }))
            .plugin(
                tauri_plugin_global_shortcut::Builder::new()
                    .with_handler(|app, _, event| {
                        if event.state == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                            if let Some(w) = app.get_webview_window("main") {
                                let _ = w.show();
                                let _ = w.unminimize();
                                let _ = w.set_focus();
                                let _ = w.emit("quick-add", ());
                            }
                        }
                    })
                    .build(),
            )
            .setup(|app| {
                // Isolated data for automated debug startup checks; release builds ignore the variable.
                let dir = if cfg!(debug_assertions) {
                    std::env::var_os("FDE_TODO_TEST_DATA_DIR")
                        .map(std::path::PathBuf::from)
                        .unwrap_or(app.path().app_data_dir()?)
                } else {
                    app.path().app_data_dir()?
                };
                fs::create_dir_all(&dir)?;
                let db =
                    Database::open(&dir.join("fde-todo.sqlite3")).map_err(std::io::Error::other)?;
                app.manage(AppState(Mutex::new(db)));
                app.manage(AiState {
                    store: Mutex::new(
                        crate::ai::AiStore::open(&dir.join("ai-providers.sqlite3"))
                            .map_err(std::io::Error::other)?,
                    ),
                    requests: Mutex::new(HashMap::new()),
                });
                use tauri::menu::{Menu, MenuItem};
                let show = MenuItem::with_id(app, "show", "打开 FDE 清单", true, None::<&str>)?;
                let add = MenuItem::with_id(app, "add", "快速新增", true, None::<&str>)?;
                let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
                let menu = Menu::with_items(app, &[&show, &add, &quit])?;
                tauri::tray::TrayIconBuilder::new()
                    .icon(tauri::image::Image::from_bytes(include_bytes!(
                        "../icons/icon.png"
                    ))?)
                    .tooltip("FDE 清单 · 数据保存在本机")
                    .menu(&menu)
                    .on_menu_event(|app, event| {
                        if event.id.as_ref() == "quit" {
                            app.exit(0);
                        } else if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                            if event.id.as_ref() == "add" {
                                let _ = w.emit("quick-add", ());
                            }
                        }
                    })
                    .build(app)?;
                use tauri_plugin_global_shortcut::GlobalShortcutExt;
                // A conflict must not stop the app from starting.
                if let Err(e) = app
                    .global_shortcut()
                    .register("CommandOrControl+Shift+Space")
                {
                    eprintln!("全局快捷键未注册：{e}");
                }
                Ok(())
            })
            .on_window_event(|window, event| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            })
            .invoke_handler(tauri::generate_handler![
                bootstrap,
                save_task,
                save_tasks,
                ai_providers,
                save_ai_provider,
                delete_ai_provider,
                fetch_ai_models,
                ai_assist,
                cancel_ai_request,
                save_list,
                save_folder,
                save_tag,
                save_settings,
                purge_task,
                preview_import,
                apply_import,
                export_json,
                create_backup,
                restore_backup
            ])
            .run(tauri::generate_context!())
            .expect("FDE 清单启动失败");
    }
}
#[cfg(feature = "desktop")]
pub use desktop::run;
