use super::{dialog, matches, wide};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{self, Read},
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
    ptr,
};
use windows_sys::Win32::{System::Registry::*, UI::Controls::Dialogs::*};

const ID: &str = "2b325ec9-0ed1-575f-ad70-e08307aee879";
pub const MANIFEST: &str = "resources/app.asar.unpacked/out/package.json";
const MOBILE_MANIFEST: &str = "resources/app.asar.unpacked/out/mobile-web/manifest.json";

fn reg(hive: HKEY, view: u32, key: &str, name: &str) -> Option<String> {
    let mut buf = vec![0u16; 32768];
    let mut size = (buf.len() * 2) as u32;
    let status = unsafe {
        RegGetValueW(
            hive,
            wide(key).as_ptr(),
            wide(name).as_ptr(),
            view | RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ,
            ptr::null_mut(),
            buf.as_mut_ptr().cast(),
            &mut size,
        )
    };
    if status != 0 || size < 2 {
        return None;
    }
    String::from_utf16(&buf[..size as usize / 2 - 1]).ok()
}

// Parse only an absolute Orca.exe and an optional numeric icon index, never a command line.
fn exe_root(value: &str, icon: bool) -> Option<PathBuf> {
    let mut s = value.trim();
    if icon {
        if let Some((path, index)) = s.rsplit_once(',') {
            if index.trim().parse::<i32>().is_ok() {
                s = path.trim()
            }
        }
    }
    s = s
        .strip_prefix('"')
        .and_then(|p| p.strip_suffix('"'))
        .unwrap_or(s);
    let p = Path::new(s);
    if s.contains('"') || !p.is_absolute() || !p.file_name()?.eq_ignore_ascii_case("Orca.exe") {
        return None;
    }
    Some(p.parent()?.to_owned())
}

pub fn candidates(local: &Path) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    let install = format!(r"Software\{ID}");
    let uninstall = format!(r"Software\Microsoft\Windows\CurrentVersion\Uninstall\{ID}");
    for hive in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
        for view in [RRF_SUBKEY_WOW6464KEY, RRF_SUBKEY_WOW6432KEY] {
            for key in [&install, &uninstall] {
                if let Some(dir) = reg(hive, view, key, "InstallLocation") {
                    roots.push(PathBuf::from(dir.trim().trim_matches('"')));
                }
            }
            if let Some(dir) =
                reg(hive, view, &uninstall, "DisplayIcon").and_then(|s| exe_root(&s, true))
            {
                roots.push(dir)
            }
        }
    }
    roots.push(local.join("Programs/orca"));
    roots
}

pub fn select_file() -> Option<PathBuf> {
    let mut file = vec![0u16; 32768];
    let filter = wide("Orca.exe\0Orca.exe\0");
    let title = wide("选择原版 Orca.exe");
    let mut picker = OPENFILENAMEW {
        lStructSize: size_of::<OPENFILENAMEW>() as u32,
        lpstrFile: file.as_mut_ptr(),
        nMaxFile: file.len() as u32,
        lpstrFilter: filter.as_ptr(),
        lpstrTitle: title.as_ptr(),
        Flags: OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_DONTADDTORECENT,
        ..Default::default()
    };
    if unsafe { GetOpenFileNameW(&mut picker) } == 0 {
        return None;
    }
    Some(PathBuf::from(
        String::from_utf16(&file[..file.iter().position(|&x| x == 0)?]).ok()?,
    ))
}

pub fn manual(file: &Path) -> Result<PathBuf, String> {
    exe_root(&file.to_string_lossy(), false).ok_or("请选择原版 Orca.exe 的绝对路径。".into())
}

pub fn digest(path: &Path) -> io::Result<String> {
    let mut f = fs::File::open(path)?;
    let mut buf = vec![0; 256 * 1024];
    let mut sha = Sha256::new();
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        sha.update(&buf[..n]);
    }
    Ok(sha.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

pub fn files() -> Value {
    serde_json::from_str(include_str!("../../runtime-files.json")).unwrap()
}

// Match mobile-web.cjs before even inspecting the user's profile lock.
pub fn verify_mobile_files(dir: &Path) -> Result<(), String> {
    fn visit(
        root: &Path,
        current: &Path,
        entries: &mut Vec<(String, String)>,
        remaining: &mut u64,
        limit: usize,
    ) -> io::Result<()> {
        let metadata = fs::symlink_metadata(current)?;
        if metadata.file_attributes() & 0x400 != 0 {
            return Err(io::Error::other("unexpected mobile reparse point"));
        }
        if metadata.is_dir() {
            for entry in fs::read_dir(current)? {
                visit(root, &entry?.path(), entries, remaining, limit)?;
            }
        } else if metadata.is_file() && entries.len() < limit && metadata.len() <= *remaining {
            *remaining -= metadata.len();
            let name = current
                .strip_prefix(root)
                .unwrap()
                .to_string_lossy()
                .replace('\\', "/");
            entries.push((name, digest(current)?));
        } else {
            return Err(io::Error::other("unexpected mobile resource"));
        }
        Ok(())
    }
    let pinned: Value =
        serde_json::from_str(include_str!("../../mobile-web-release.json")).unwrap();
    let root = dir.join(MOBILE_MANIFEST);
    let root = root.parent().unwrap();
    let mut entries = Vec::new();
    let mut remaining = pinned["bytes"].as_u64().unwrap();
    let limit = pinned["files"].as_u64().unwrap() as usize;
    let error = "手机页面资源缺失或损坏。请修复同构建的原版 Orca。";
    visit(root, root, &mut entries, &mut remaining, limit).map_err(|_| error)?;
    entries.sort_unstable();
    let hash = Sha256::digest(serde_json::to_vec(&entries).unwrap());
    let hex: String = hash.iter().map(|b| format!("{b:02x}")).collect();
    if entries.len() != limit || remaining != 0 || hex != pinned["sha256"] {
        return Err(error.into());
    }
    Ok(())
}

pub fn path_key(dir: &Path) -> String {
    fs::canonicalize(dir)
        .unwrap_or_else(|_| dir.to_owned())
        .to_string_lossy()
        .to_lowercase()
}

pub fn verify(dir: &Path, supported: &Value) -> Result<(), String> {
    let exe = dir.join("Orca.exe");
    if !dir.is_absolute() || !exe.is_file() {
        return Err("未找到原版 Orca.exe，请安装或手动选择。".into());
    }
    let bytes = fs::read(dir.join(MANIFEST)).map_err(|err| {
        if err.kind() == io::ErrorKind::NotFound {
            "原版安装清单缺失。"
        } else {
            "无法读取原版安装清单。"
        }
    })?;
    let release: Value = serde_json::from_slice(&bytes).map_err(|_| "原版安装清单格式无效。")?;
    if !release["version"].is_string() || !release["commit"].is_string() {
        return Err("原版安装清单缺少版本或提交。".into());
    }
    if !matches(&release, supported) {
        return Err("原版版本或完整提交不匹配。请使用当前原版，勿降级 Profile。".into());
    }
    let resources = dir.join("resources");
    // Returning to Orca requires the original application as well as its runtime.
    if !resources.join("app.asar").is_file() {
        return Err("原版运行资源缺失或无法访问：app.asar".into());
    }
    let mobile = fs::read(dir.join(MOBILE_MANIFEST))
        .map_err(|_| "原版手机页面清单缺失或无法访问。请修复同构建的原版 Orca。")?;
    let page: Value = serde_json::from_slice(&mobile)
        .map_err(|_| "手机页面清单损坏。请修复同构建的原版 Orca。")?;
    let pinned: Value =
        serde_json::from_str(include_str!("../../mobile-web-release.json")).unwrap();
    if page["desktopVersion"] != supported["version"]
        || page["pageVersion"] != pinned["pageVersion"]
        || page["runtimeProtocolVersion"] != pinned["runtimeProtocolVersion"]
        || page["minCompatibleRuntimeProtocolVersion"]
            != pinned["minCompatibleRuntimeProtocolVersion"]
    {
        return Err("手机页面或协议版本不匹配。请核对原版构建并修复安装，勿降级 Profile。".into());
    }
    let files = files();
    for key in [
        "resourceDirs",
        "helpers",
        "nativePackages",
        "otherPackages",
        "runtimeFiles",
    ] {
        for file in files[key].as_array().unwrap() {
            let name = file.as_str().unwrap();
            let path = if key == "runtimeFiles" {
                dir
            } else {
                &resources
            }
            .join(name);
            let ok = if key == "resourceDirs" {
                path.is_dir()
            } else {
                path.is_file()
            };
            if !ok {
                return Err(format!("原版运行资源缺失或无法访问：{name}"));
            }
        }
    }
    // The pinned Windows x64 executable identifies the exact packaged Electron build.
    if digest(&exe).map_err(|_| "无法读取原版 Orca.exe。")? != supported["executableSha256"]
    {
        return Err("原版 Orca.exe 与固定的 Windows x64 / Electron 构建摘要不符。".into());
    }
    Ok(())
}

pub fn discover(
    roots: Vec<PathBuf>,
    supported: &Value,
    diagnose: bool,
    selected: &mut Option<PathBuf>,
) -> Result<Option<PathBuf>, String> {
    let mut seen = Vec::new();
    let mut valid = Vec::new();
    let mut failure = None;
    for dir in roots {
        if !dir.is_absolute() || !dir.join("Orca.exe").is_file() {
            continue;
        }
        let key = path_key(&dir);
        if seen.contains(&key) {
            continue;
        }
        seen.push(key);
        match verify(&dir, supported) {
            Ok(()) => valid.push(dir),
            Err(e) if failure.is_none() => {
                *selected = Some(dir);
                failure = Some(e)
            }
            Err(_) => {}
        }
    }
    match valid.len() {
        0 => Err(failure.unwrap_or_else(|| "未找到已安装的原版 Orca。请选择 Orca.exe。".into())),
        1 => Ok(valid.pop()),
        _ => {
            *selected = None;
            if diagnose {
                return Err("发现多个匹配安装，请通过 --orca 指定 Orca.exe。".into());
            }
            let labels: Vec<_> = valid.iter().map(|p| p.display().to_string()).collect();
            let mut actions: Vec<_> = labels.iter().map(String::as_str).collect();
            actions.push("选择其他 Orca.exe");
            let choice = dialog(
                "选择原版 Orca",
                "多个安装均已通过完整构建校验。",
                &actions,
                None,
            ) - 100;
            if choice == valid.len() as i32 {
                return select_file().map(|p| manual(&p)).transpose();
            }
            Ok(valid.get(choice as usize).cloned())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn icon_is_data_only() {
        for value in [
            r#""D:\工具, 软件\Orca\Orca.exe",-1"#,
            r"D:\工具, 软件\Orca\Orca.exe,0",
            r"D:\工具, 软件\Orca\Orca.exe",
        ] {
            assert_eq!(
                exe_root(value, true).unwrap(),
                PathBuf::from(r"D:\工具, 软件\Orca")
            );
        }
        for value in [
            r"Orca.exe",
            r"D:\Orca.exe /x",
            r#""C:\abc.exe" "D:\Orca.exe""#,
            r"D:\Orca.exe,0 & calc",
            r"C:\OrcaSetup.exe,0",
        ] {
            assert!(exe_root(value, true).is_none())
        }
    }
    #[test]
    fn isolated_candidates() {
        let tmp = std::env::temp_dir().join(format!("orca-安装测试-{}", std::process::id()));
        fs::create_dir(&tmp).unwrap();
        let mut supported = serde_json::json!({"version":"1","commit":"a".repeat(40)});
        let a = tmp.join("Programs/orca");
        let b = tmp.join("第二份");
        let mut selected = None;
        fs::write(tmp.join("OrcaSetup.exe"), []).unwrap();
        assert!(discover(vec![a.clone()], &supported, true, &mut selected).is_err());
        for dir in [&a, &b] {
            fs::create_dir_all(dir.join(MANIFEST).parent().unwrap()).unwrap();
            let exe = dir.join("Orca.exe");
            fs::write(&exe, b"fixture").unwrap();
            supported["executableSha256"] = digest(&exe).unwrap().into();
            assert!(verify(dir, &supported).unwrap_err().contains("清单缺失"));
            fs::write(dir.join(MANIFEST), "invalid").unwrap();
            assert!(verify(dir, &supported).unwrap_err().contains("格式"));
            let mut wrong = supported.clone();
            wrong["commit"] = format!("{}b", "a".repeat(39)).into();
            fs::write(dir.join(MANIFEST), wrong.to_string()).unwrap();
            assert!(verify(dir, &supported).unwrap_err().contains("完整提交"));
            fs::write(dir.join(MANIFEST), supported.to_string()).unwrap();
            assert!(verify(dir, &supported).unwrap_err().contains("app.asar"));
            fs::write(dir.join("resources/app.asar"), b"fixture").unwrap();
            assert!(verify(dir, &supported)
                .unwrap_err()
                .contains("手机页面清单"));
            let manifest = dir.join(MOBILE_MANIFEST);
            fs::create_dir_all(manifest.parent().unwrap()).unwrap();
            fs::write(&manifest, b"fixture").unwrap();
            assert!(verify(dir, &supported).unwrap_err().contains("清单损坏"));
            let mut page: Value =
                serde_json::from_str(include_str!("../../mobile-web-release.json")).unwrap();
            page["desktopVersion"] = supported["version"].clone();
            let mut incompatible = page.clone();
            incompatible["runtimeProtocolVersion"] = 0.into();
            fs::write(&manifest, incompatible.to_string()).unwrap();
            assert!(verify(dir, &supported)
                .unwrap_err()
                .contains("协议版本不匹配"));
            fs::write(manifest, page.to_string()).unwrap();
            assert!(verify_mobile_files(dir)
                .unwrap_err()
                .contains("手机页面资源缺失"));
            assert!(verify(dir, &supported).unwrap_err().contains("资源缺失"));
            for (key, list) in files().as_object().unwrap() {
                for name in list.as_array().unwrap() {
                    let p = if key == "runtimeFiles" {
                        dir.clone()
                    } else {
                        dir.join("resources")
                    }
                    .join(name.as_str().unwrap());
                    if key == "resourceDirs" {
                        fs::create_dir_all(p).unwrap()
                    } else {
                        fs::create_dir_all(p.parent().unwrap()).unwrap();
                        fs::write(p, []).unwrap()
                    }
                }
            }
        }
        let alias = tmp.join("PROGRAMS/Orca");
        assert_eq!(path_key(&alias), path_key(&a));
        assert_eq!(
            discover(vec![a.clone(), alias], &supported, true, &mut selected).unwrap(),
            Some(a.clone())
        );
        assert!(discover(vec![a, b], &supported, true, &mut selected)
            .unwrap_err()
            .contains("多个"));
        fs::remove_dir_all(tmp).unwrap();
    }
}
