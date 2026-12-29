#![windows_subsystem = "windows"]

use serde_json::Value;
use std::{
    env, fs,
    io::{self, Write},
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    ptr,
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, HWND},
    System::Threading::*,
    UI::{Controls::*, WindowsAndMessaging::*},
};

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

fn json(path: &Path) -> Value {
    fs::read(path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

// Only inspect the lock. Orca remains responsible for acquisition and stale-lock recovery.
fn owner(lock: &Path) -> Option<PathBuf> {
    let pid = json(lock)["pid"].as_u64()? as u32;
    let mut buf = [0u16; 32768];
    let mut len = buf.len() as u32;
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return None;
        }
        let ok = QueryFullProcessImageNameW(process, 0, buf.as_mut_ptr(), &mut len);
        CloseHandle(process);
        (ok != 0).then(|| PathBuf::from(String::from_utf16_lossy(&buf[..len as usize])))
    }
}

struct Wait {
    lock: PathBuf,
    released: bool,
}

unsafe extern "system" fn tick(hwnd: HWND, msg: u32, _: usize, _: isize, data: isize) -> i32 {
    if msg == TDN_TIMER as u32 {
        // TaskDialogIndirect runs synchronously and the context outlives the dialog.
        let state = &mut *(data as *mut Wait);
        if owner(&state.lock).is_none() {
            state.released = true;
            PostMessageW(hwnd, TDM_CLICK_BUTTON as u32, IDCANCEL as usize, 0);
        }
    }
    0
}

fn dialog(title: &str, detail: &str, actions: &[&str], wait: Option<&mut Wait>) -> i32 {
    let title = wide(title);
    let detail = wide(detail);
    let caption = wide("Orca QQ");
    let labels: Vec<_> = actions.iter().map(|s| wide(s)).collect();
    let buttons: Vec<_> = labels
        .iter()
        .enumerate()
        .map(|(i, s)| TASKDIALOG_BUTTON {
            nButtonID: 100 + i as i32,
            pszButtonText: s.as_ptr(),
        })
        .collect();
    let mut config = TASKDIALOGCONFIG {
        cbSize: size_of::<TASKDIALOGCONFIG>() as u32,
        dwFlags: TDF_ALLOW_DIALOG_CANCELLATION | TDF_USE_COMMAND_LINKS,
        dwCommonButtons: TDCBF_CANCEL_BUTTON,
        pszWindowTitle: caption.as_ptr(),
        pszMainInstruction: title.as_ptr(),
        pszContent: detail.as_ptr(),
        cButtons: buttons.len() as u32,
        pButtons: buttons.as_ptr(),
        ..Default::default()
    };
    if let Some(state) = wait {
        config.dwFlags |= TDF_CALLBACK_TIMER;
        config.pfCallback = Some(tick);
        config.lpCallbackData = state as *mut Wait as isize;
    }
    let mut choice = IDCANCEL;
    unsafe {
        if TaskDialogIndirect(&config, &mut choice, ptr::null_mut(), ptr::null_mut()) < 0 {
            MessageBoxW(
                ptr::null_mut(),
                detail.as_ptr(),
                title.as_ptr(),
                MB_ICONWARNING,
            );
        }
    }
    choice
}

fn copy_diagnostic(text: &str) -> io::Result<()> {
    let mut clip = Command::new(system("clip.exe"))
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::piped())
        .spawn()?;
    let bytes: Vec<_> = text.encode_utf16().flat_map(u16::to_le_bytes).collect();
    clip.stdin.take().unwrap().write_all(&bytes)?;
    if !clip.wait()?.success() {
        return Err(io::Error::other("clipboard"));
    }
    Ok(())
}

fn system(name: &str) -> PathBuf {
    PathBuf::from(env::var_os("SystemRoot").unwrap_or_default())
        .join("System32")
        .join(name)
}

// Build a separate Electron search path without changing any file in the installation.
// Hard links reuse the signed binary, DLLs and locale packs on the same NTFS volume.
fn runtime(original: &Path, cache: &Path, bundle: &Path) -> io::Result<()> {
    if cache.join("ready").exists()
        && cache.join("electron.exe").is_file()
        && cache.join("resources/default_app.asar").is_file()
    {
        return Ok(());
    }
    fs::create_dir_all(cache.join("resources"))?;
    fs::create_dir_all(cache.join("locales"))?;
    let link = |source: &Path, dest: PathBuf| -> io::Result<()> {
        if !dest.exists() {
            fs::hard_link(source, &dest).or_else(|_| fs::copy(source, &dest).map(|_| ()))?;
        }
        Ok(())
    };
    link(&original.join("Orca.exe"), cache.join("electron.exe"))?;
    for dir in ["", "locales"] {
        for file in fs::read_dir(original.join(dir))? {
            let path = file?.path();
            if matches!(
                path.extension().and_then(|s| s.to_str()),
                Some("dll" | "pak" | "dat" | "bin" | "json")
            ) {
                let name = path.file_name().unwrap();
                let dest = if name == "Orca_wer.dll" {
                    cache.join("electron_wer.dll")
                } else {
                    cache.join(dir).join(name)
                };
                link(&path, dest)?;
            }
        }
    }
    fs::create_dir_all(cache.join("resources/bin"))?;
    for name in [
        "journal-file-lock",
        "orca-agent-hook",
        "orca-sidecar",
        "orca-terminal-host",
    ] {
        let file = format!("resources/bin/{name}.exe");
        link(&original.join(&file), cache.join(&file))?;
    }
    link(
        &original.join("resources/agent-browser-win32-x64.exe"),
        cache.join("resources/agent-browser-win32-x64.exe"),
    )?;
    fs::copy(
        bundle.join("default_app.asar"),
        cache.join("resources/default_app.asar"),
    )?;
    fs::write(cache.join("ready"), b"")
}

fn matches(release: &Value, supported: &Value) -> bool {
    release["version"] == supported["version"] && release["commit"] == supported["commit"]
}

fn launch(bundle: &Path, local: &Path, profile: &Path, supported: &Value) -> Result<(), String> {
    let original = local.join("Programs/orca");
    let installed = original.join("resources/app.asar.unpacked/out/package.json");
    let app = bundle.join("qq-portable");
    let runtime_dir = Path::new("OrcaQQ").join(env!("CARGO_PKG_VERSION"));
    let cache = local.join(&runtime_dir);
    let exe = cache.join("electron.exe");
    if !local.is_absolute() || !profile.is_absolute() {
        return Err("无法定位当前用户的 Orca 目录。".into());
    }
    let verify_installation = || {
        if original.join("Orca.exe").is_file() && matches(&json(&installed), supported) {
            Ok(())
        } else {
            Err(String::from(
                "原版缺失或构建不匹配，请查看兼容版本。不要降级已迁移的 Profile。",
            ))
        }
    };
    verify_installation()?;
    let lock = profile.join("orcad.lock");
    if let Some(path) = owner(&lock) {
        // Windows may report the physical path behind a redirected LocalAppData.
        if !path.ends_with(runtime_dir.join("electron.exe")) {
            let other_qq = path
                .parent()
                .and_then(Path::parent)
                .is_some_and(|dir| dir.ends_with("OrcaQQ"));
            let (title, actions): (_, &[&str]) = if other_qq {
                ("其他版本的 Orca QQ 正在运行", &["等待退出并启动新版"])
            } else {
                (
                    "原版 Orca 或其他服务正在使用此配置",
                    &["返回原版", "等待退出并启动 QQ 版"],
                )
            };
            match dialog(
                title,
                "请自行退出正在运行的版本（包括托盘）。等待期间可以随时取消，启动器不会关闭任何进程。",
                actions,
                None,
            ) {
                100 if !other_qq => {
                    Command::new(original.join("Orca.exe"))
                        .spawn()
                        .map_err(|_| "无法打开原版 Orca")?;
                    return Ok(());
                }
                100 | 101 => {
                    let mut state = Wait {
                        lock: lock.clone(),
                        released: false,
                    };
                    dialog(
                        "等待 Orca 退出",
                        "配置锁释放后将自动启动 QQ 版。",
                        &[],
                        Some(&mut state),
                    );
                    if !state.released {
                        return Ok(());
                    }
                }
                _ => return Ok(()),
            }
        }
    }
    // An update may have landed while waiting.
    verify_installation()?;
    if !profile.join("orca-profile-index.json").is_file() {
        return Err("请先启动一次原版 Orca 并退出。".into());
    }
    let manifest = json(&app.join("qq-desktop.json"));
    if supported["desktopVersion"] != env!("CARGO_PKG_VERSION")
        || !matches(&manifest, supported)
        || manifest["desktopVersion"] != supported["desktopVersion"]
        || manifest["electronVersion"] != supported["electronVersion"]
        || !matches(&json(&app.join("out/package.json")), supported)
        || !app.join("index.cjs").is_file()
        || !app.join("out/main/index.js").is_file()
        || !app.join("out/renderer/index.html").is_file()
        || !app.join("out/preload/index.js").is_file()
        || !bundle.join("default_app.asar").is_file()
    {
        return Err("QQ 版文件不完整或版本不匹配，请重新解压。".into());
    }
    runtime(&original, &cache, bundle)
        .map_err(|e| format!("无法准备运行时，系统错误 {:?}", e.raw_os_error()))?;
    let mut command = Command::new(exe);
    for key in [
        "ELECTRON_RUN_AS_NODE",
        "ELECTRON_FORCE_IS_PACKAGED",
        "NODE_OPTIONS",
        "NODE_PATH",
        "ORCA_BACKGROUND_LAUNCH",
        "ORCA_BYPASS_SINGLE_INSTANCE_LOCK",
    ] {
        command.env_remove(key);
    }
    // Orca's own second-instance handler restores the correct window, including from tray.
    let status = command
        .arg(&app)
        .current_dir(bundle)
        .status()
        .map_err(|e| format!("无法启动 Electron，系统错误 {:?}", e.raw_os_error()))?;
    match status.code() {
        Some(0 | 3) => Ok(()),
        Some(10) => Err("运行时、配置或资源校验未通过，请检查安装和解压目录。".into()),
        _ => Err(format!("QQ 版异常退出，退出码 {status}")),
    }
}

fn main() {
    let bundle = env::current_exe().unwrap().parent().unwrap().to_owned();
    let local = PathBuf::from(env::var_os("LOCALAPPDATA").unwrap_or_default());
    let profile = PathBuf::from(env::var_os("APPDATA").unwrap_or_default()).join("orca");
    let supported: Value = serde_json::from_str(include_str!("../../versions.json")).unwrap();
    if let Err(reason) = launch(&bundle, &local, &profile, &supported) {
        let installed =
            json(&local.join("Programs/orca/resources/app.asar.unpacked/out/package.json"));
        let current = installed["version"]
            .as_str()
            .filter(|v| v.len() < 32 && v.chars().all(|c| c.is_ascii_digit() || c == '.'))
            .unwrap_or("未知");
        let revision = installed["commit"]
            .as_str()
            .filter(|s| s.len() == 40 && s.bytes().all(|b| b.is_ascii_hexdigit()))
            .map(|s| &s[..9])
            .unwrap_or("未知构建");
        let detail = format!(
            "{}\n\n当前 Orca {} ({})\n支持 Orca {} ({})\nOrca QQ {}  ·  Electron {}  ·  Windows x64",
            reason,
            current,
            revision,
            supported["version"].as_str().unwrap(),
            &supported["commit"].as_str().unwrap()[..9],
            env!("CARGO_PKG_VERSION"),
            supported["electronVersion"].as_str().unwrap()
        );
        let dir = local.join("OrcaQQ");
        let log = dir.join("launcher.log");
        let _ = fs::create_dir_all(dir);
        let _ = fs::write(&log, &detail);
        let original = local.join("Programs/orca/Orca.exe");
        let mut actions = vec!["查看兼容版本", "查看日志", "复制脱敏诊断信息"];
        if original.is_file() {
            actions.push("返回原版");
        }
        loop {
            match dialog("Orca QQ 未启动", &detail, &actions, None) {
                100 => {
                    let _ = Command::new(system("explorer.exe"))
                        .arg("https://github.com/Arukasaeled/QQ-Theme/releases")
                        .spawn();
                }
                101 => {
                    let _ = Command::new(system("notepad.exe")).arg(&log).spawn();
                }
                102 => {
                    if copy_diagnostic(&detail).is_ok() {
                        break;
                    }
                }
                103 => {
                    if Command::new(&original).spawn().is_ok() {
                        return;
                    }
                }
                _ => break,
            }
        }
        std::process::exit(1)
    }
}
