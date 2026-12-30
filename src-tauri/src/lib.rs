use std::{
    collections::HashMap,
    env,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    thread,
};

use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use tauri::{
    ipc::{Channel, InvokeResponseBody},
    menu::{Menu, MenuItem},
    tray::{MouseButton, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, RunEvent, State, WindowEvent,
};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ShellType {
    Powershell,
    Cmd,
    Gitbash,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum TreeNode {
    Group {
        id: String,
        name: String,
        children: Vec<TreeNode>,
    },
    Terminal {
        id: String,
        name: String,
        cwd: String,
    },
}

fn default_sidebar_width() -> u16 {
    280
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellPaths {
    pub powershell: Option<String>,
    pub cmd: Option<String>,
    pub gitbash: Option<String>,
}

fn default_shell() -> ShellType {
    ShellType::Powershell
}

fn default_auto_open_first_terminal() -> bool {
    true
}

fn default_scrollback() -> u32 {
    10000
}

fn default_font_size() -> u16 {
    13
}

fn default_background_opacity() -> u8 {
    35
}

fn default_window_opacity() -> u8 {
    85
}

fn default_terminal_brightness() -> u8 {
    100
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_shell")]
    pub default_shell: ShellType,
    #[serde(default = "default_auto_open_first_terminal")]
    pub auto_open_first_terminal: bool,
    #[serde(default = "default_scrollback")]
    pub scrollback: u32,
    #[serde(default = "default_font_size")]
    pub font_size: u16,
    #[serde(default)]
    pub background_image: Option<String>,
    #[serde(default = "default_background_opacity")]
    pub background_opacity: u8,
    #[serde(default = "default_window_opacity", alias = "terminalBackgroundOpacity")]
    pub window_opacity: u8,
    #[serde(default = "default_terminal_brightness")]
    pub terminal_brightness: u8,
    #[serde(default)]
    pub shell_paths: ShellPaths,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            default_shell: default_shell(),
            auto_open_first_terminal: default_auto_open_first_terminal(),
            scrollback: default_scrollback(),
            font_size: default_font_size(),
            background_image: None,
            background_opacity: default_background_opacity(),
            window_opacity: default_window_opacity(),
            terminal_brightness: default_terminal_brightness(),
            shell_paths: ShellPaths {
                powershell: None,
                cmd: None,
                gitbash: None,
            },
        }
    }
}

#[tauri::command]
fn import_background_image(app: AppHandle, path: String) -> Result<String, String> {
    let source = Path::new(&path);
    if !source.is_file() {
        return Err("背景图不存在或不是文件".to_string());
    }

    let extension = source
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .unwrap_or_default();
    if !matches!(
        extension.as_str(),
        "png" | "jpg" | "jpeg" | "webp" | "bmp"
    ) {
        return Err("仅支持 PNG、JPG、WEBP、BMP 图片".to_string());
    }

    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "无法获取应用数据目录".to_string())?;
    let background_dir = data_dir.join("background");
    fs::create_dir_all(&background_dir).map_err(|e| e.to_string())?;

    let target = background_dir.join(format!("background-{}.{extension}", Uuid::new_v4()));
    fs::copy(source, &target).map_err(|e| format!("复制背景图失败: {e}"))?;

    Ok(target.to_string_lossy().to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub version: u32,
    pub nodes: Vec<TreeNode>,
    #[serde(default)]
    pub expanded: Vec<String>,
    #[serde(default = "default_sidebar_width")]
    pub sidebar_width: u16,
    #[serde(default)]
    pub settings: AppSettings,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            version: 1,
            nodes: Vec::new(),
            expanded: Vec::new(),
            sidebar_width: default_sidebar_width(),
            settings: AppSettings::default(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SessionCreated {
    session_id: String,
    shell: ShellType,
    cwd: String,
    pid: Option<u32>,
}

fn base64_encode(data: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut encoded = String::with_capacity(data.len().div_ceil(3) * 4);

    for chunk in data.chunks(3) {
        let byte_0 = chunk[0] as u32;
        let byte_1 = *chunk.get(1).unwrap_or(&0) as u32;
        let byte_2 = *chunk.get(2).unwrap_or(&0) as u32;
        let value = (byte_0 << 16) | (byte_1 << 8) | byte_2;

        encoded.push(TABLE[(value >> 18) as usize & 63] as char);
        encoded.push(TABLE[(value >> 12) as usize & 63] as char);
        encoded.push(if chunk.len() > 1 {
            TABLE[(value >> 6) as usize & 63] as char
        } else {
            '='
        });
        encoded.push(if chunk.len() > 2 {
            TABLE[value as usize & 63] as char
        } else {
            '='
        });
    }

    encoded
}

#[tauri::command]
fn read_background_image(app: AppHandle, path: String) -> Result<String, String> {
    let background_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "无法获取应用数据目录".to_string())?
        .join("background");
    let allowed_dir = fs::canonicalize(&background_dir).map_err(|e| e.to_string())?;
    let image_path = fs::canonicalize(&path).map_err(|e| e.to_string())?;
    if !image_path.starts_with(&allowed_dir) {
        return Err("背景图路径无效".to_string());
    }

    let extension = image_path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase())
        .unwrap_or_default();
    let media_type = match extension.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        _ => return Err("不支持的背景图格式".to_string()),
    };

    let data = fs::read(&image_path).map_err(|e| e.to_string())?;
    Ok(format!("data:{media_type};base64,{}", base64_encode(&data)))
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SessionExitPayload {
    session_id: String,
    exit_code: u32,
}

struct Session {
    master: Box<dyn MasterPty + Send>,
    writer: Mutex<Box<dyn Write + Send>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    reader: Mutex<Option<Box<dyn Read + Send>>>,
    child: Mutex<Option<Box<dyn portable_pty::Child + Send + Sync>>>,
}

#[derive(Default)]
struct SessionManager {
    sessions: Mutex<HashMap<String, Session>>,
}

#[derive(Default)]
struct ConfigManager {
    save_lock: Mutex<()>,
}

impl SessionManager {
    fn close_all(&self) {
        let sessions = {
            let mut guard = self.sessions.lock().expect("session manager poisoned");
            std::mem::take(&mut *guard)
        };

        for (_, session) in sessions {
            if let Ok(mut killer) = session.killer.lock() {
                let _ = killer.kill();
            }
        }
    }
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("config.json"))
        .map_err(|_| "无法获取应用数据目录".to_string())
}

#[cfg(windows)]
fn replace_file_atomically(source: &Path, target: &Path) -> std::io::Result<()> {
    use std::iter;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{
        MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
    };

    let source: Vec<u16> = source
        .as_os_str()
        .encode_wide()
        .chain(iter::once(0))
        .collect();
    let target: Vec<u16> = target
        .as_os_str()
        .encode_wide()
        .chain(iter::once(0))
        .collect();
    let result = unsafe {
        MoveFileExW(
            source.as_ptr(),
            target.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    };
    if result == 0 {
        Err(std::io::Error::last_os_error())
    } else {
        Ok(())
    }
}

#[cfg(not(windows))]
fn replace_file_atomically(source: &Path, target: &Path) -> std::io::Result<()> {
    fs::rename(source, target)
}

fn write_config_file(path: &Path, config: &AppConfig) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "配置路径无效".to_string())?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;

    let raw = serde_json::to_vec_pretty(config).map_err(|e| e.to_string())?;
    let temp_path = parent.join(format!("config-{}.tmp", Uuid::new_v4()));
    let write_result = (|| -> Result<(), String> {
        let mut file = fs::File::create(&temp_path).map_err(|e| e.to_string())?;
        file.write_all(&raw).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        Ok(())
    })();
    if let Err(err) = write_result {
        let _ = fs::remove_file(&temp_path);
        return Err(err);
    }

    if let Err(err) = replace_file_atomically(&temp_path, path) {
        let _ = fs::remove_file(&temp_path);
        return Err(err.to_string());
    }
    Ok(())
}

const LEGACY_APP_IDENTIFIER: &str = "com.tabglm.client";

fn migrate_legacy_data_dir(legacy_dir: &Path, new_dir: &Path) -> Result<bool, String> {
    let new_config = new_dir.join("config.json");
    if new_config.exists() {
        return Ok(false);
    }

    let legacy_config = legacy_dir.join("config.json");
    if !legacy_config.is_file() {
        return Ok(false);
    }

    let raw = fs::read_to_string(&legacy_config).map_err(|e| e.to_string())?;
    let mut config: AppConfig = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    let new_background_dir = new_dir.join("background");
    fs::create_dir_all(&new_background_dir).map_err(|e| e.to_string())?;

    if let Some(background_image) = config.settings.background_image.take() {
        if let Some(file_name) = Path::new(&background_image).file_name() {
            let source = legacy_dir.join("background").join(file_name);
            if source.is_file() {
                let target = new_background_dir.join(file_name);
                fs::copy(&source, &target).map_err(|e| e.to_string())?;
                config.settings.background_image = Some(target.to_string_lossy().into_owned());
            }
        }
    }

    let raw = serde_json::to_vec_pretty(&config).map_err(|e| e.to_string())?;
    fs::write(&new_config, raw).map_err(|e| e.to_string())?;
    Ok(true)
}

fn migrate_legacy_app_data(app: &AppHandle) {
    let Ok(new_dir) = app.path().app_data_dir() else {
        return;
    };
    let Some(legacy_dir) = new_dir
        .parent()
        .map(|parent| parent.join(LEGACY_APP_IDENTIFIER))
    else {
        return;
    };
    let _ = migrate_legacy_data_dir(&legacy_dir, &new_dir);
}

fn cleanup_background_files(background_dir: &Path, keep: Option<&Path>) {
    let Ok(entries) = fs::read_dir(background_dir) else {
        return;
    };

    for entry in entries.flatten() {
        let entry_path = entry.path();
        if entry_path.is_file()
            && entry_path
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| name.starts_with("background-"))
            && Some(entry_path.as_path()) != keep
        {
            let _ = fs::remove_file(entry_path);
        }
    }
}

#[tauri::command]
fn default_cwd() -> Result<String, String> {
    std::env::current_dir()
        .map(|path| path.to_string_lossy().to_string())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn path_exists(path: String) -> Result<bool, String> {
    Ok(Path::new(&path).is_dir())
}

#[tauri::command]
fn path_is_file(path: String) -> Result<bool, String> {
    Ok(Path::new(&path).is_file())
}

#[tauri::command]
fn load_config(app: AppHandle) -> Result<AppConfig, String> {
    let path = config_path(&app)?;
    if !path.exists() {
        return Ok(AppConfig::default());
    }

    let raw = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    serde_json::from_str(&raw).map_err(|e| format!("配置文件解析失败: {e}"))
}

#[tauri::command]
fn save_config(
    app: AppHandle,
    config_state: State<'_, ConfigManager>,
    config: AppConfig,
) -> Result<(), String> {
    let _guard = config_state
        .save_lock
        .lock()
        .map_err(|_| "配置写入锁已损坏".to_string())?;
    let path = config_path(&app)?;
    write_config_file(&path, &config)?;

    let background_dir = path
        .parent()
        .ok_or_else(|| "配置路径无效".to_string())?
        .join("background");
    cleanup_background_files(
        &background_dir,
        config.settings.background_image.as_deref().map(Path::new),
    );
    Ok(())
}

fn executable_on_path(name: &str) -> Option<PathBuf> {
    let path = env::var_os("PATH")?;
    for dir in env::split_paths(&path) {
        let candidate = dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn shell_executable(shell: ShellType, settings: &AppSettings) -> Result<PathBuf, String> {
    let configured_path = match shell {
        ShellType::Powershell => settings.shell_paths.powershell.as_deref(),
        ShellType::Cmd => settings.shell_paths.cmd.as_deref(),
        ShellType::Gitbash => settings.shell_paths.gitbash.as_deref(),
    };
    let shell_name = match shell {
        ShellType::Powershell => "PowerShell",
        ShellType::Cmd => "CMD",
        ShellType::Gitbash => "Git Bash",
    };

    if let Some(path) = configured_path.map(str::trim).filter(|path| !path.is_empty()) {
        let path = Path::new(path);
        if path.is_file() {
            return Ok(path.to_path_buf());
        }
        return Err(format!("自定义{shell_name}路径不存在或不是文件: {path:?}"));
    }

    match shell {
        ShellType::Powershell => executable_on_path("pwsh.exe")
            .or_else(|| executable_on_path("powershell.exe"))
            .ok_or_else(|| "未找到 PowerShell，请确认已安装".to_string()),
        ShellType::Cmd => executable_on_path("cmd.exe")
            .ok_or_else(|| "未找到 cmd.exe".to_string()),
        ShellType::Gitbash => find_git_bash()
            .ok_or_else(|| "未找到 Git Bash，请安装 Git for Windows".to_string()),
    }
}

fn find_git_bash() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Some(program_files) = env::var_os("ProgramFiles") {
        let program_files = PathBuf::from(program_files);
        candidates.push(program_files.join("Git").join("bin").join("bash.exe"));
        candidates.push(program_files.join("Git").join("usr").join("bin").join("bash.exe"));
    }
    if let Some(program_files_x86) = env::var_os("ProgramFiles(x86)") {
        let program_files_x86 = PathBuf::from(program_files_x86);
        candidates.push(program_files_x86.join("Git").join("bin").join("bash.exe"));
    }
    candidates.push(PathBuf::from(r"C:\Program Files\Git\bin\bash.exe"));
    candidates.push(PathBuf::from(r"C:\Program Files\Git\usr\bin\bash.exe"));

    candidates
        .into_iter()
        .find(|path| path.is_file())
}

#[tauri::command]
fn create_session(
    state: State<'_, SessionManager>,
    shell: ShellType,
    cwd: String,
    cols: u16,
    rows: u16,
    settings: AppSettings,
) -> Result<SessionCreated, String> {
    let cwd_path = Path::new(&cwd);
    if !cwd_path.is_dir() {
        return Err(format!("目录不存在: {cwd}"));
    }

    let executable = shell_executable(shell, &settings)?;
    let mut command = CommandBuilder::new(&executable);
    command.cwd(cwd_path);
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");
    if shell == ShellType::Gitbash {
        command.env("CHERE_INVOKING", "1");
        command.arg("--login");
        command.arg("-i");
    }

    let pty_system = portable_pty::native_pty_system();
    let pair = pty_system
        .openpty(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("创建终端失败: {e}"))?;

    let child = pair
        .slave
        .spawn_command(command)
        .map_err(|e| format!("启动命令行失败: {e}"))?;
    let pid = child.process_id();
    let killer = child.clone_killer();
    let reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("获取终端输出失败: {e}"))?;
    let writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("获取终端输入失败: {e}"))?;

    let session_id = Uuid::new_v4().to_string();
    let session = Session {
        master: pair.master,
        writer: Mutex::new(writer),
        killer: Mutex::new(killer),
        reader: Mutex::new(Some(reader)),
        child: Mutex::new(Some(child)),
    };
    state
        .sessions
        .lock()
        .expect("session manager poisoned")
        .insert(session_id.clone(), session);

    Ok(SessionCreated {
        session_id,
        shell,
        cwd,
        pid,
    })
}

#[tauri::command]
fn start_session(
    app: AppHandle,
    state: State<'_, SessionManager>,
    session_id: String,
    on_output: Channel<InvokeResponseBody>,
) -> Result<(), String> {
    let sessions = state.sessions.lock().expect("session manager poisoned");
    let session = sessions
        .get(&session_id)
        .ok_or_else(|| "终端会话已退出".to_string())?;
    let reader = session
        .reader
        .lock()
        .expect("terminal reader poisoned")
        .take();
    let child = session
        .child
        .lock()
        .expect("terminal child poisoned")
        .take();

    let (Some(mut reader), Some(mut child)) = (reader, child) else {
        return Ok(());
    };
    drop(sessions);

    thread::spawn(move || {
        let mut buffer = [0u8; 4096];

        loop {
            match reader.read(&mut buffer) {
                Ok(0) => break,
                Ok(size) => {
                    if on_output
                        .send(InvokeResponseBody::Raw(buffer[..size].to_vec()))
                        .is_err()
                    {
                        break;
                    }
                }
                Err(_) => break,
            }
        }

        let exit_code = child
            .wait()
            .map(|status| status.exit_code())
            .unwrap_or(1);
        let _ = app.emit(
            "session-exit",
            SessionExitPayload {
                session_id: session_id.clone(),
                exit_code,
            },
        );
    });

    Ok(())
}

#[tauri::command]
fn write_session(
    state: State<'_, SessionManager>,
    session_id: String,
    data: String,
) -> Result<(), String> {
    let sessions = state.sessions.lock().expect("session manager poisoned");
    let session = sessions
        .get(&session_id)
        .ok_or_else(|| "终端会话已退出".to_string())?;
    let mut writer = session.writer.lock().expect("terminal writer poisoned");
    writer
        .write_all(data.as_bytes())
        .map_err(|e| e.to_string())?;
    writer.flush().map_err(|e| e.to_string())
}

#[tauri::command]
fn resize_session(
    state: State<'_, SessionManager>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let sessions = state.sessions.lock().expect("session manager poisoned");
    let session = sessions
        .get(&session_id)
        .ok_or_else(|| "终端会话已退出".to_string())?;
    session
        .master
        .resize(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn close_session(state: State<'_, SessionManager>, session_id: String) -> Result<(), String> {
    let session = state
        .sessions
        .lock()
        .expect("session manager poisoned")
        .remove(&session_id)
        .ok_or_else(|| "终端会话已退出".to_string())?;

    if let Ok(mut killer) = session.killer.lock() {
        killer.kill().map_err(|e| e.to_string())?;
    }
    Ok(())
}

const TRAY_SHOW_MAIN: &str = "show_main";
const TRAY_QUIT: &str = "quit";

/// 显示并聚焦主窗口（隐藏到托盘后点击托盘图标/菜单或二次启动时调用）
fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// 创建系统托盘：左键点击或菜单“显示主界面”恢复窗口，“退出”真正退出程序。
fn init_tray(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let show_main = MenuItem::with_id(app, TRAY_SHOW_MAIN, "显示主界面", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, TRAY_QUIT, "退出", true, None::<&str>)?;
    let tray_menu = Menu::with_items(app, &[&show_main, &quit])?;

    let _tray = TrayIconBuilder::new()
        .icon(
            app.default_window_icon()
                .expect("主窗口图标缺失")
                .clone(),
        )
        .menu(&tray_menu)
        .tooltip("ShellDeck")
        .on_menu_event(|app, event| match event.id().as_ref() {
            TRAY_SHOW_MAIN => show_main_window(app),
            TRAY_QUIT => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        // 单实例：二次启动时唤醒已有主窗口而不是新开一个实例
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .manage(ConfigManager::default())
        .manage(SessionManager::default())
        .setup(|app| {
            migrate_legacy_app_data(app.handle());
            init_tray(app.handle())?;
            Ok(())
        })
        // 关闭按钮改为隐藏到托盘，仅托盘菜单“退出”真正结束进程
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            load_config,
            save_config,
            default_cwd,
            path_exists,
            path_is_file,
            import_background_image,
            read_background_image,
            create_session,
            start_session,
            write_session,
            resize_session,
            close_session
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if matches!(event, RunEvent::ExitRequested { .. }) {
                app.state::<SessionManager>().close_all();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_legacy_terminal_config() {
        let raw = r#"{
            "version": 1,
            "nodes": [
                {
                    "type": "terminal",
                    "id": "terminal-1",
                    "name": "Project",
                    "shell": "powershell",
                    "cwd": "C:/tmp"
                }
            ],
            "expanded": []
        }"#;

        let config: AppConfig = serde_json::from_str(raw).expect("parse legacy config");
        assert_eq!(config.sidebar_width, 280);
        assert!(matches!(
            config.nodes.first(),
            Some(TreeNode::Terminal { .. })
        ));
    }

    #[test]
    fn loads_legacy_terminal_background_opacity() {
        let raw = r#"{
            "version": 1,
            "nodes": [],
            "expanded": [],
            "settings": {
                "terminalBackgroundOpacity": 60
            }
        }"#;

        let config: AppConfig = serde_json::from_str(raw).expect("parse legacy opacity");
        assert_eq!(config.settings.window_opacity, 60);
    }

    #[test]
    fn encodes_background_image_as_base64() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foob"), "Zm9vYg==");
        assert_eq!(base64_encode(b"fooba"), "Zm9vYmE=");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn writes_and_replaces_config_atomically() {
        let root = std::env::temp_dir().join(format!("shell-deck-config-{}", Uuid::new_v4()));
        let path = root.join("config.json");
        let first = AppConfig::default();
        write_config_file(&path, &first).expect("write config");

        let mut second = AppConfig::default();
        second.sidebar_width = 336;
        write_config_file(&path, &second).expect("replace config");

        let loaded: AppConfig =
            serde_json::from_str(&fs::read_to_string(&path).expect("read config"))
                .expect("parse config");
        assert_eq!(loaded.sidebar_width, 336);
        assert_eq!(fs::read_dir(&root).expect("read temp dir").count(), 1);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn migrates_legacy_app_data_and_background() {
        let root = std::env::temp_dir().join(format!("shell-deck-migration-{}", Uuid::new_v4()));
        let legacy_dir = root.join(LEGACY_APP_IDENTIFIER);
        let new_dir = root.join("com.shell-deck.client");
        let legacy_background = legacy_dir.join("background").join("background-test.jpg");
        let expected_background = new_dir.join("background").join("background-test.jpg");

        fs::create_dir_all(legacy_background.parent().unwrap()).unwrap();
        fs::write(&legacy_background, b"image").unwrap();

        let config = AppConfig {
            settings: AppSettings {
                background_image: Some(legacy_background.to_string_lossy().into_owned()),
                ..AppSettings::default()
            },
            ..AppConfig::default()
        };
        fs::write(
            legacy_dir.join("config.json"),
            serde_json::to_vec_pretty(&config).unwrap(),
        )
        .unwrap();

        assert!(migrate_legacy_data_dir(&legacy_dir, &new_dir).unwrap());
        let migrated: AppConfig = serde_json::from_str(
            &fs::read_to_string(new_dir.join("config.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(
            migrated.settings.background_image,
            Some(expected_background.to_string_lossy().into_owned())
        );
        assert_eq!(fs::read(&expected_background).unwrap(), b"image");
        assert!(!migrate_legacy_data_dir(&legacy_dir, &new_dir).unwrap());

        let _ = fs::remove_dir_all(root);
    }
}
