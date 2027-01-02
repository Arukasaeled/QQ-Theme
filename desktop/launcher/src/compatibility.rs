use semver::Version;
use serde_json::Value;
use std::cmp::Ordering;
use std::time::{Duration, Instant};
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

const RELEASES: &str = "https://api.github.com/repos/Arukasaeled/QQ-Theme/releases";
const ATTACHMENTS: &str = "https://github.com/Arukasaeled/QQ-Theme/releases/download";
const MANIFEST: &str = "qq-desktop.json";
const ALPHA_BETA_OFFSET: u128 = 8;

fn version(value: &str) -> Option<Version> {
    let parsed = Version::parse(value).ok()?;
    (parsed.to_string() == value).then_some(parsed)
}

fn release_track(version: &Version) -> Option<(bool, u64)> {
    let mut parts = version.pre.as_str().split('.');
    let channel = parts.next()?;
    let number = parts.next()?.parse().ok()?;
    if parts.next().is_some() {
        return None;
    }
    match channel {
        "alpha" => Some((true, number)),
        "beta" => Some((false, number)),
        _ => None,
    }
}

fn desktop_version_order(left: &Version, right: &Version) -> Ordering {
    let core = (left.major, left.minor, left.patch).cmp(&(right.major, right.minor, right.patch));
    if core != Ordering::Equal {
        return core;
    }
    match (release_track(left), release_track(right)) {
        (Some((left_alpha, left_number)), Some((right_alpha, right_number))) => {
            let left_order = left_number as u128 + if left_alpha { ALPHA_BETA_OFFSET } else { 0 };
            let right_order =
                right_number as u128 + if right_alpha { ALPHA_BETA_OFFSET } else { 0 };
            left_order
                .cmp(&right_order)
                .then_with(|| left_alpha.cmp(&right_alpha))
        }
        _ => left.cmp_precedence(right),
    }
}

fn is_beta_track(version: &Version) -> bool {
    release_track(version).is_some_and(|(alpha, _)| !alpha)
}

fn is_alpha_track(version: &Version) -> bool {
    release_track(version).is_some_and(|(alpha, _)| alpha)
}

fn stable_release(version: &Version, prerelease: bool) -> bool {
    !prerelease && (version.pre.is_empty() || is_alpha_track(version))
}

fn lower_hex(value: &str, len: usize) -> bool {
    value.len() == len
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn tuple_matches(manifest: &Value, installed: &Value, electron: Option<&str>) -> bool {
    let Some(installed_version) = installed["version"].as_str().and_then(version) else {
        return false;
    };
    let Some(commit) = installed["commit"].as_str().filter(|c| lower_hex(c, 40)) else {
        return false;
    };
    let Some(electron) = electron.and_then(version) else {
        return false;
    };
    manifest["version"] == installed_version.to_string()
        && manifest["commit"] == commit
        && manifest["electronVersion"] == electron.to_string()
}

fn catalog(
    get: &mut impl FnMut(&str) -> Result<Value, String>,
    installed: &Value,
    electron: Option<&str>,
    beta: bool,
) -> Result<String, String> {
    let mut entries = Vec::new();
    for page in 1.. {
        let data = get(&format!("{RELEASES}?per_page=100&page={page}"))?;
        let releases = data.as_array().ok_or("无法识别公开发布目录。")?;
        for release in releases {
            let Some(tag) = release["tag_name"].as_str() else {
                continue;
            };
            let Some(parsed) = tag.strip_prefix("desktop-v").and_then(version) else {
                continue;
            };
            let Some(prerelease) = release["prerelease"].as_bool() else {
                continue;
            };
            if release["draft"] != false || (!beta && !stable_release(&parsed, prerelease)) {
                continue;
            }
            let Some(assets) = release["assets"].as_array() else {
                continue;
            };
            let name = format!("Orca-QQ-Theme-{parsed}-win-x64.zip");
            let uploaded = |name: &str| {
                assets
                    .iter()
                    .find(|asset| asset["state"] == "uploaded" && asset["name"] == name)
            };
            if let Some(zip) = uploaded(&name) {
                entries.push((
                    parsed,
                    name,
                    zip["digest"].as_str().map(str::to_owned),
                    uploaded(MANIFEST).is_some(),
                ));
            }
        }
        if releases.len() < 100 {
            break;
        }
    }
    entries.sort_by(|a, b| desktop_version_order(&b.0, &a.0));
    let Some((latest, ..)) = entries.first() else {
        return Err("未找到适用的公开 QQ 桌面包。".into());
    };
    let mut lines = vec![format!("QQ 公开发布 {latest}")];
    let mut complete = true;
    let mut found = false;
    for (release, name, digest, has_manifest) in &entries {
        if !*has_manifest {
            complete = false;
            continue;
        }
        let Ok(metadata) = get(&format!("{ATTACHMENTS}/desktop-v{release}/{MANIFEST}")) else {
            complete = false;
            continue;
        };
        let expected = metadata["sha256"]
            .as_str()
            .filter(|s| lower_hex(s, 64))
            .map(|s| format!("sha256:{s}"));
        if expected.is_none()
            || *digest != expected
            || metadata["desktopVersion"] != release.to_string()
            || metadata["zip"] != name.as_str()
            || metadata["arch"] != "x64"
            || metadata["platform"] != "win32"
            || metadata["version"].as_str().and_then(version).is_none()
            || metadata["commit"]
                .as_str()
                .is_none_or(|c| !lower_hex(c, 40))
            || metadata["electronVersion"]
                .as_str()
                .and_then(version)
                .is_none()
        {
            complete = false;
            continue;
        }
        if !found && tuple_matches(&metadata, installed, electron) {
            lines.push(format!("最高已确认匹配版本 QQ {release}"));
            found = true;
        } else if !found
            && electron.is_none()
            && metadata["version"] == installed["version"]
            && metadata["commit"] == installed["commit"]
            && !lines.iter().any(|line| line.contains("待核对 Electron"))
        {
            lines.push(format!(
                "QQ {release} 的原版版本和完整提交一致，待核对 Electron {}。",
                metadata["electronVersion"].as_str().unwrap()
            ));
        }
    }
    if !found {
        lines.push("暂无确认匹配的公开 QQ 包。".into());
    }
    if !complete {
        lines.push("部分发布缺少可用清单或 ZIP 摘要，无法确认兼容。".into());
    }
    Ok(lines.join("\n"))
}

pub fn lookup(
    installed: &Value,
    supported: &Value,
    installed_digest_matches: bool,
) -> Result<String, String> {
    let beta = supported["desktopVersion"]
        .as_str()
        .and_then(version)
        .is_some_and(|v| is_beta_track(&v));
    // The embedded version is authoritative only when the selected executable matches its pinned digest.
    let electron = installed_digest_matches
        .then(|| supported["electronVersion"].as_str())
        .flatten();
    let deadline = Instant::now() + Duration::from_secs(12);
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .https_only(true)
        .max_redirects(3)
        .http_status_as_error(false)
        .tls_config(
            TlsConfig::builder()
                .provider(TlsProvider::NativeTls)
                .root_certs(RootCerts::PlatformVerifier)
                .build(),
        )
        .build()
        .into();
    catalog(
        &mut |url| {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err("公开发布查询超时。".into());
            }
            let mut response = agent
                .get(url)
                .header("User-Agent", "Orca-QQ-Compatibility")
                .config()
                .timeout_global(Some(remaining))
                .build()
                .call()
                .map_err(|error| match error {
                    ureq::Error::Timeout(_) => "公开发布查询超时。",
                    _ => "无法连接公开发布服务，请检查网络或代理。",
                })?;
            match response.status().as_u16() {
                200 => response
                    .body_mut()
                    .with_config()
                    .limit(2 * 1024 * 1024)
                    .read_json()
                    .map_err(|_| "无法读取公开发布数据。".into()),
                403 | 429
                    if response
                        .headers()
                        .get("x-ratelimit-remaining")
                        .is_some_and(|v| v == "0")
                        || response.status().as_u16() == 429 =>
                {
                    Err("GitHub 请求限流，请稍后重试。".into())
                }
                407 => Err("代理需要认证。".into()),
                code => Err(format!("公开发布服务返回 HTTP {code}。")),
            }
        },
        installed,
        electron,
        beta,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn stable_alpha_track_pairs_with_beta_and_sorts_after_its_counterpart() {
        let beta9 = version("1.0.0-beta.9").unwrap();
        let beta10 = version("1.0.0-beta.10").unwrap();
        let alpha1 = version("1.0.0-alpha.1").unwrap();
        let alpha2 = version("1.0.0-alpha.2").unwrap();
        assert!(is_beta_track(&beta9));
        assert!(is_alpha_track(&alpha1));
        assert!(!is_beta_track(&alpha1));
        assert!(stable_release(&alpha1, false));
        assert!(!stable_release(&alpha1, true));
        assert!(!stable_release(&beta9, true));
        assert!(stable_release(&version("1.0.0").unwrap(), false));
        assert_eq!(desktop_version_order(&alpha1, &beta9), Ordering::Greater);
        assert_eq!(desktop_version_order(&beta10, &alpha1), Ordering::Greater);
        assert_eq!(desktop_version_order(&alpha2, &beta10), Ordering::Greater);
    }

    #[test]
    fn filters_draft_versions_and_checks_assets_before_matching() {
        let commit = "a".repeat(40);
        let digest = "b".repeat(64);
        let installed = json!({"version":"1.4.326","commit":commit});
        let release = |v: &str, draft, digest: &str| {
            json!({
                "tag_name":format!("desktop-v{v}"), "draft":draft, "prerelease":false,
                "assets":[
                    {"name":format!("Orca-QQ-Theme-{v}-win-x64.zip"),"state":"uploaded","digest":format!("sha256:{digest}")},
                    {"name":MANIFEST,"state":"uploaded"}
                ]
            })
        };
        let mut read = |url: &str| {
            if url.starts_with(RELEASES) {
                return Ok(json!([
                    release("2.0.0", true, &digest),
                    release("1.1.0", false, "wrong"),
                    release("1.0.0", false, &digest)
                ]));
            }
            let v = if url.contains("desktop-v1.1.0") {
                "1.1.0"
            } else {
                "1.0.0"
            };
            Ok(
                json!({"desktopVersion":v, "zip":format!("Orca-QQ-Theme-{v}-win-x64.zip"),
                "sha256":digest, "platform":"win32","arch":"x64","version":"1.4.326",
                "commit":commit,"electronVersion":"45.8.2"}),
            )
        };
        let known = catalog(&mut read, &installed, Some("45.8.2"), false).unwrap();
        assert!(known.contains("最高已确认匹配版本 QQ 1.0.0"));
        assert!(known.contains("部分发布"));
        assert!(!known.contains("2.0.0"));
        let unknown = catalog(&mut read, &installed, None, false).unwrap();
        assert!(unknown.contains("待核对 Electron 45.8.2"));
        assert!(!unknown.contains("最高已确认匹配版本"));
        let wrong = catalog(&mut read, &installed, Some("45.8.3"), false).unwrap();
        assert!(wrong.contains("暂无确认匹配"));
    }
}
