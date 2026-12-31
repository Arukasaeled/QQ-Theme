#![windows_subsystem = "windows"]

mod compatibility;
mod install;
use serde_json::Value;
use sha2::Digest;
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
    for name in install::files()["helpers"].as_array().unwrap() {
        let file = Path::new("resources").join(name.as_str().unwrap());
        link(&original.join(&file), cache.join(&file))?;
    }
    let dest = cache.join("resources/default_app.asar");
    if !dest.is_file() {
        fs::copy(bundle.join("default_app.asar"), dest)?;
    }
    Ok(())
}

fn matches(release: &Value, supported: &Value) -> bool {
    release["version"] == supported["version"] && release["commit"] == supported["commit"]
}

fn return_original(original: &Path, supported: &Value) -> Result<(), String> {
    install::verify(original, supported)?;
    Command::new(original.join("Orca.exe"))
        .current_dir(original)
        .spawn()
        .map_err(|_| "无法打开原版 Orca")?;
    Ok(())
}

fn launch(
    bundle: &Path,
    local: &Path,
    profile: &Path,
    original: &Path,
    supported: &Value,
) -> Result<(), String> {
    let app = bundle.join("qq-portable");
    let key = sha2::Sha256::new()
        .chain_update(install::path_key(original))
        .chain_update([0])
        .chain_update(install::path_key(bundle))
        .finalize();
    let runtime_dir = Path::new("OrcaQQ").join(format!(
        "{}-{}-{:016x}",
        env!("CARGO_PKG_VERSION"),
        supported["commit"].as_str().unwrap(),
        u64::from_le_bytes(key[..8].try_into().unwrap())
    ));
    let cache = local.join(&runtime_dir);
    let exe = cache.join("electron.exe");
    if !profile.is_absolute() {
        return Err("无法定位当前用户的 Orca 目录。".into());
    }
    let manifest = json(&app.join("qq-desktop.json"));
    let mobile: Value =
        serde_json::from_str(include_str!("../../mobile-web-release.json")).unwrap();
    if supported["desktopVersion"] != env!("CARGO_PKG_VERSION")
        || manifest["entryMode"] != "portable"
        || manifest["mobilePageVersion"] != mobile["pageVersion"]
        || !manifest["qqCommit"].as_str().is_some_and(|value| {
            value.len() == 40
                && value
                    .bytes()
                    .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
        })
        || manifest["platform"] != "win32"
        || manifest["arch"] != "x64"
        || json(&app.join("versions.json")) != *supported
        || json(&app.join("runtime-files.json")) != install::files()
        || !app.join("portable-config.cjs").is_file()
        || !app.join("mobile-web.cjs").is_file()
        || json(&app.join("mobile-web-release.json")) != mobile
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
    install::verify_mobile_files(original)?;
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
                    return return_original(original,supported);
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
                    // An update may have landed while waiting.
                    install::verify(original,supported)?;
                }
                _ => return Ok(()),
            }
        }
    }
    if !profile.join("orca-profile-index.json").is_file() {
        return Err("请先启动一次原版 Orca 并退出。".into());
    }
    runtime(original, &cache, bundle)
        .map_err(|e| format!("无法准备运行时，系统错误 {:?}", e.raw_os_error()))?;
    if install::digest(&exe).ok().as_deref() != supported["executableSha256"].as_str() {
        return Err("缓存的 Electron 摘要不匹配。".into());
    }
    let mut command = Command::new(exe);
    command.env("QQ_ORCA_INSTALL_DIR", original);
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
        Some(10) => Err("QQ 版程序、架构或 Electron 版本不匹配。".into()),
        Some(11) => Err("找不到选定的原版 Windows x64 程序。".into()),
        Some(12) => Err("选定的原版安装清单缺失或无法读取。".into()),
        Some(13) => Err("选定的原版版本或完整提交不匹配。".into()),
        Some(14) => Err("运行资源不完整或目录联接不可用。".into()),
        Some(15) => Err("无法使用当前 Orca Profile。".into()),
        Some(16) => {
            Err("手机页面资源缺失、损坏或无法连接。请修复同构建的原版 Orca 或重新构建 QQ。".into())
        }
        _ => Err(format!("QQ 版异常退出，退出码 {status}")),
    }
}

fn diagnostics(reason: &str, dir: Option<&Path>, supported: &Value) -> String {
    let release = dir
        .map(|root| json(&root.join(install::MANIFEST)))
        .unwrap_or_default();
    let current = release["version"]
        .as_str()
        .filter(|v| v.len() < 32 && v.chars().all(|c| c.is_ascii_digit() || c == '.'))
        .unwrap_or("未知");
    let revision = release["commit"]
        .as_str()
        .filter(|s| s.len() == 40 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        .unwrap_or("未知构建");
    format!(
        "{}\n\n当前 Orca {} ({})\n支持 Orca {} ({})\nOrca QQ {}  ·  Electron {}  ·  Windows x64",
        reason,
        current,
        revision,
        supported["version"].as_str().unwrap(),
        supported["commit"].as_str().unwrap(),
        env!("CARGO_PKG_VERSION"),
        supported["electronVersion"].as_str().unwrap()
    )
}

fn check_compatibility(selected: Option<&Path>, supported: &Value) -> Result<String, String> {
    let installed = selected
        .map(|root| json(&root.join(install::MANIFEST)))
        .unwrap_or_default();
    let executable_matches = selected
        .and_then(|root| install::digest(&root.join("Orca.exe")).ok())
        .as_deref()
        == supported["executableSha256"].as_str();
    compatibility::lookup(&installed, supported, executable_matches)
}

fn main() {
    let bundle = env::current_exe().unwrap().parent().unwrap().to_owned();
    let local = PathBuf::from(env::var_os("LOCALAPPDATA").unwrap_or_default());
    let profile = PathBuf::from(env::var_os("APPDATA").unwrap_or_default()).join("orca");
    let supported: Value = serde_json::from_str(include_str!("../../versions.json")).unwrap();
    let mut args: Vec<_> = env::args_os().skip(1).collect();
    if let [flag, select, file] = args.as_slice() {
        if flag == "--compatibility" && select == "--orca" {
            match install::manual(Path::new(file))
                .and_then(|dir| check_compatibility(Some(&dir), &supported))
            {
                Ok(detail) => println!("{detail}"),
                Err(reason) => {
                    eprintln!("{reason}");
                    std::process::exit(1);
                }
            }
            return;
        }
    }
    let diagnose = args.first().is_some_and(|a| a == "--diagnose");
    if diagnose {
        args.remove(0);
    }
    let mut selected = None;
    let mut choice = match args.as_slice() {
        [] => install::discover(
            install::candidates(&local),
            &supported,
            diagnose,
            &mut selected,
        ),
        [flag, file] if flag == "--orca" => install::manual(Path::new(file)).map(Some),
        [flag] if flag == "--select-orca" && !diagnose => install::select_file()
            .map(|p| install::manual(&p))
            .transpose(),
        _ => Err("用法：Orca QQ.exe [--diagnose] [--orca <Orca.exe>]、--select-orca 或 --compatibility --orca <Orca.exe>".into()),
    };
    'retry: loop {
        let mut verified = false;
        let result = choice.and_then(|picked| {
            let Some(original) = picked else {
                return Ok(());
            };
            selected = Some(original.clone());
            if !local.is_absolute() {
                return Err("无法定位本地应用目录。".into());
            }
            install::verify(&original, &supported)?;
            verified = true;
            if diagnose {
                return install::verify_mobile_files(&original);
            }
            launch(&bundle, &local, &profile, &original, &supported)
        });
        if !diagnose && result.is_ok() {
            return;
        }
        let summary = diagnostics(
            result
                .as_ref()
                .err()
                .map(String::as_str)
                .unwrap_or("原版安装和运行资源校验通过。"),
            selected.as_deref(),
            &supported,
        );
        let detail = match &selected {
            Some(path) => format!("{summary}\n\n{}", path.display()),
            None => summary.clone(),
        };
        let dir = local.join("OrcaQQ");
        let log = dir.join("launcher.log");
        if local.is_absolute() {
            let _ = fs::create_dir_all(dir);
            let _ = fs::write(&log, &detail);
        }
        if diagnose {
            println!("{detail}");
            std::process::exit(if result.is_ok() { 0 } else { 1 })
        }
        let mut actions = vec![
            "选择原版 Orca.exe",
            "查看兼容版本",
            "查看日志",
            "复制脱敏诊断信息",
        ];
        if verified {
            actions.push("返回原版")
        }
        loop {
            match dialog("Orca QQ 未启动", &detail, &actions, None) {
                100 => {
                    if let Some(file) = install::select_file() {
                        selected = None;
                        choice = install::manual(&file).map(Some);
                        continue 'retry;
                    }
                }
                101 => {
                    let result = check_compatibility(selected.as_deref(), &supported)
                        .unwrap_or_else(|reason| reason);
                    let guidance = format!(
                        "{}\n\n可继续使用已安装的原版 Orca 与 QQ 配色。QQ 启动时仍会校验完整构建及资源。", result
                    );
                    if dialog("公开 QQ 兼容版本", &guidance, &["打开 QQ 发布页"], None) == 100
                    {
                        let _ = Command::new(system("explorer.exe"))
                            .arg("https://github.com/Arukasaeled/QQ-Theme/releases")
                            .spawn();
                    }
                }
                102 => {
                    let _ = Command::new(system("notepad.exe")).arg(&log).spawn();
                }
                103 => {
                    let _ = copy_diagnostic(&summary);
                }
                104 if verified => {
                    if let Err(e) = return_original(selected.as_deref().unwrap(), &supported) {
                        choice = Err(e);
                        continue 'retry;
                    }
                    return;
                }
                _ => std::process::exit(1),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn active_lock_is_read_only() {
        let lock = env::temp_dir().join(format!("qq-lock-{}.json", std::process::id()));
        let value = serde_json::json!({"pid":std::process::id()}).to_string();
        fs::write(&lock, &value).unwrap();
        assert_eq!(
            owner(&lock).unwrap().canonicalize().unwrap(),
            env::current_exe().unwrap().canonicalize().unwrap()
        );
        assert_eq!(fs::read_to_string(&lock).unwrap(), value);
        fs::remove_file(lock).unwrap();
    }
}
