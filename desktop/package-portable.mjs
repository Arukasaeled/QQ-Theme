import { execFileSync } from 'node:child_process'
import {
  closeSync, cpSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, renameSync,
  writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import config from './portable-config.cjs'

const usage = 'node desktop/package-portable.mjs <built-orca-checkout> <electron-dist> <new-output-directory>'
const appFiles = [
  'LICENSE', 'resources', 'out/package.json', 'out/main', 'out/preload', 'out/renderer',
  'out/cli', 'out/shared'
]
const runtimeFiles = [
  config.executable, 'version', 'LICENSE', 'LICENSES.chromium.html', 'locales',
  'resources/default_app.asar', 'chrome_100_percent.pak', 'chrome_200_percent.pak',
  'd3dcompiler_47.dll', 'dxcompiler.dll', 'ffmpeg.dll', 'icudtl.dat', 'resources.pak',
  'snapshot_blob.bin', 'v8_context_snapshot.bin', 'vk_swiftshader_icd.json', 'vk_swiftshader.dll',
  'vulkan-1.dll'
]
const optionalRuntimeFiles = ['dxil.dll', 'electron_wer.dll', 'libEGL.dll', 'libGLESv2.dll']
const agentBrowserLicenses = [
  'LICENSE', 'cli/src/native/a11y/LICENSE-axe-core.txt',
  'cli/src/native/a11y/LICENSE-axe-core-THIRD-PARTY.txt'
]
// Match the fixed upstream version's Windows extra resources. Its updater, installer,
// app.asar and machine-local caches are intentionally outside this list.
const installedFiles = [
  'node_modules', 'bin/journal-file-lock.exe', 'bin/orca-agent-hook.exe', 'bin/orca-sidecar.exe',
  'bin/orca-terminal-host.exe', 'computer-use-windows', 'native-chat-visuals', 'onboarding',
  'orcad-template', 'plugins', 'relay', 'ripgrep', 'runtime', 'skill-data', 'skills',
  'agent-browser-win32-x64.exe'
]
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const stat = (file) => lstatSync(file, { throwIfNoEntry: false })

function requirePaths(root, paths) {
  for (const relative of paths) {
    if (!stat(join(root, relative))) throw new Error('Missing packaging input: ' + join(root, relative))
  }
}

// Inspect the PE machine field without starting either executable.
function requireWindowsX64(exe) {
  const fd = openSync(exe, 'r')
  try {
    const dos = Buffer.alloc(64)
    const pe = Buffer.alloc(6)
    if (readSync(fd, dos, 0, dos.length, 0) !== dos.length || dos.toString('ascii', 0, 2) !== 'MZ' ||
        readSync(fd, pe, 0, pe.length, dos.readUInt32LE(60)) !== pe.length ||
        pe.readUInt32LE(0) !== 0x4550 || pe.readUInt16LE(4) !== 0x8664) {
      throw new Error('Expected a Windows x64 executable: ' + exe)
    }
  } finally {
    closeSync(fd)
  }
}

function requireElectronVersion(exe) {
  const nativeVersion = execFileSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command',
    '(Get-Item -LiteralPath $env:QQ_PACKAGE_ELECTRON -ErrorAction Stop).VersionInfo.ProductVersion'
  ], {
    env: { ...process.env, QQ_PACKAGE_ELECTRON: exe }, encoding: 'utf8', windowsHide: true
  }).trim()
  if (nativeVersion !== config.electronVersion) {
    throw new Error('Expected Electron executable ' + config.electronVersion + ', found ' + nativeVersion)
  }
}

function copy(root, dest, files) {
  for (const file of files) {
    cpSync(join(root, file), join(dest, file), {
      recursive: true,
      filter: (from) => {
        // A junction or symlink would leave the ZIP dependent on the staging machine.
        if (lstatSync(from).isSymbolicLink()) throw new Error('Unexpected link in packaging input: ' + from)
        return true
      }
    })
  }
}

function writeJson(file, data) {
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n')
}

function packagePortable(args) {
  if (args.length === 1 && args[0] === '--help') {
    console.log(usage)
    return
  }
  if (args.length !== 3 || args.some((arg) => arg.startsWith('--'))) throw new Error(usage)
  if (process.platform !== 'win32') throw new Error('Run Windows ZIP staging on Windows')
  const [source, electron, output] = args.map((arg) => resolve(arg))
  if (stat(output)) throw new Error('Use a new output directory: ' + output)
  const local = process.env.LOCALAPPDATA
  if (!local) throw new Error('LOCALAPPDATA is required to locate the matching Orca install')
  const original = config.installedRoot(local)
  const installed = join(original, 'resources')
  const agentBrowser = join(source, 'node_modules/agent-browser')
  const head = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: source, encoding: 'utf8', windowsHide: true
  }).trim()
  const upstream = json(join(source, 'package.json'))
  if (head !== config.commit || upstream.version !== config.version ||
      upstream.devDependencies?.electron !== config.electronVersion ||
      !config.matchesOrca(json(join(source, 'out/package.json')))) {
    throw new Error('The checkout and compiled output must match Orca ' + config.version + ' at ' + config.commit)
  }
  if (!config.matchesOrca(json(join(original, config.installedManifest)))) {
    throw new Error('The installed Orca build must match ' + config.version + ' at ' + config.commit)
  }
  requirePaths(source, [...appFiles, 'resources/licenses', 'out/main/index.js', 'out/preload/index.js',
    'out/renderer/index.html', 'out/renderer/.orca-web-client-files.json', 'out/cli/index.js'])
  requirePaths(installed, [...installedFiles, 'node_modules/node-pty/package.json',
    'node_modules/@orca/process-host/package.json', 'node_modules/@vscode/windows-process-tree/package.json'])
  requirePaths(agentBrowser, agentBrowserLicenses)
  requirePaths(electron, runtimeFiles)
  if (readFileSync(join(electron, 'version'), 'utf8').trim() !== config.electronVersion) {
    throw new Error('The standalone runtime must be Electron ' + config.electronVersion)
  }
  requireWindowsX64(join(original, 'Orca.exe'))
  requireWindowsX64(join(electron, config.executable))
  requireElectronVersion(join(electron, config.executable))

  const name = 'Orca-QQ-Theme-' + config.desktopVersion + '-win-x64'
  const stage = join(output, name)
  const runtime = join(stage, 'runtime')
  const resources = join(runtime, 'resources')
  const app = join(resources, config.appDirectory)
  mkdirSync(output)
  mkdirSync(app, { recursive: true })
  copy(electron, runtime, [...runtimeFiles, ...optionalRuntimeFiles.filter((file) => stat(join(electron, file)))])
  copy(installed, resources, installedFiles)
  copy(source, app, appFiles)
  copy(agentBrowser, join(app, 'resources/licenses/agent-browser'), agentBrowserLicenses)
  copy(import.meta.dirname, app, ['index.cjs', 'portable-config.cjs'])
  cpSync(join(import.meta.dirname, 'portable-launch.cmd'), join(stage, config.launcher))
  cpSync(join(import.meta.dirname, config.recovery), join(stage, config.recovery))
  cpSync(join(import.meta.dirname, '../LICENSE'), join(stage, 'LICENSE-QQ-Theme.txt'))
  cpSync(join(import.meta.dirname, '../docs/INSTALL.md'), join(stage, 'INSTALL.md'))
  writeJson(join(app, 'package.json'), {
    name: config.packageName, productName: config.productName, version: config.version,
    private: true, main: 'index.cjs'
  })
  writeJson(join(app, config.releaseManifest), {
    desktopVersion: config.desktopVersion, version: config.version, commit: config.commit,
    electronVersion: config.electronVersion, platform: 'win32', arch: 'x64'
  })

  const zip = join(output, name + '.zip')
  const partial = zip + '.partial'
  execFileSync('tar.exe', ['-c', '--format', 'zip', '-f', partial, '-C', output, name], {
    stdio: 'inherit', windowsHide: true
  })
  renameSync(partial, zip)
  console.log('Staged ' + stage + '\nCreated ' + zip)
}

try {
  packagePortable(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
