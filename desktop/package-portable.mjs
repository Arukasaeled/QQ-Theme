import { checkHost, entryFiles } from './build-inputs.mjs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync, createReadStream, lstatSync, mkdirSync, readFileSync, renameSync,
  writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import config from './portable-config.cjs'
import { verifyMobileWeb } from './mobile-web-build.mjs'
import mobileWeb from './mobile-web.cjs'

const usage = 'node desktop/package-portable.mjs <built-orca-checkout> <orca-dir> <electron-dist> <new-output-directory>'
const appFiles = [
  'LICENSE', 'resources', 'out/package.json', 'out/main', 'out/preload', 'out/renderer',
  'out/cli', 'out/shared'
]
const runtimeFiles = [config.executable, 'version', 'LICENSE', 'resources/default_app.asar']
const agentBrowserLicenses = [
  'LICENSE', 'cli/src/native/a11y/LICENSE-axe-core.txt',
  'cli/src/native/a11y/LICENSE-axe-core-THIRD-PARTY.txt'
]
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const stat = (file) => lstatSync(file, { throwIfNoEntry: false })

function requirePaths(root, paths) {
  for (const relative of paths) {
    if (!stat(join(root, relative))) throw new Error('Missing packaging input: ' + join(root, relative))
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

async function packagePortable(args) {
  if (args.length === 1 && args[0] === '--help') {
    console.log(usage)
    return
  }
  if (args.length !== 4 || args.some((arg) => arg.startsWith('--'))) throw new Error(usage)
  if (process.platform !== 'win32') throw new Error('Run Windows ZIP staging on Windows')
  const [source, original, electron, output] = args.map((arg) => resolve(arg))
  if (stat(output)) throw new Error('Use a new output directory: ' + output)
  const installed = await checkHost(original)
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
  requirePaths(source, [...appFiles, 'resources/licenses', 'out/main/index.js', 'out/preload/index.js',
    'out/renderer/index.html', 'out/renderer/.orca-web-client-files.json', 'out/cli/index.js'])
  await verifyMobileWeb(source, join(installed, mobileWeb.installedBundleRelativePath))
  await verifyMobileWeb(source, join(source, mobileWeb.bundleRelativePath))
  requirePaths(agentBrowser, agentBrowserLicenses)
  requirePaths(electron, runtimeFiles)
  if (readFileSync(join(electron, 'version'), 'utf8').trim() !== config.electronVersion) {
    throw new Error('The standalone runtime must be Electron ' + config.electronVersion)
  }
  config.requireWindowsX64(join(electron, config.executable))
  requireElectronVersion(join(electron, config.executable))

  const name = 'Orca-QQ-Theme-' + config.desktopVersion + '-win-x64'
  const stage = join(output, name)
  const target = resolve(process.env.CARGO_TARGET_DIR || join(import.meta.dirname, 'launcher/target'))
  execFileSync('cargo', ['build', '--manifest-path', join(import.meta.dirname, 'launcher/Cargo.toml'),
    '--target-dir', target, '--release', '--locked', '--jobs', process.env.CARGO_BUILD_JOBS || '1'], {
    env: { ...process.env, RUSTFLAGS: `${process.env.RUSTFLAGS ?? ''} -C target-feature=+crt-static` },
    stdio: 'inherit', windowsHide: true
  })
  const exe = join(target, 'release/orca-qq.exe')
  config.requireWindowsX64(exe)
  const app = join(stage, config.appDirectory)
  mkdirSync(output)
  mkdirSync(app, { recursive: true })
  cpSync(exe, join(stage, config.launcher))
  cpSync(join(electron, 'resources/default_app.asar'), join(stage, 'default_app.asar'))
  cpSync(join(electron, 'LICENSE'), join(stage, 'LICENSE-Electron.txt'))
  // The entry checks and links the official mobile page tree. Do not redistribute it.
  copy(source, app, appFiles)
  // Orca checks real paths for its Windows security and registry bindings.
  copy(installed, join(app, 'out'), ['node_modules/@orca'])
  copy(agentBrowser, join(app, 'resources/licenses/agent-browser'), agentBrowserLicenses)
  copy(import.meta.dirname, app, entryFiles)
  cpSync(join(import.meta.dirname, '../LICENSE'), join(stage, 'LICENSE-QQ-Theme.txt'))
  cpSync(join(import.meta.dirname, '../docs/INSTALL.md'), join(stage, 'INSTALL.md'))
  writeJson(join(app, 'package.json'), {
    name: config.packageName, productName: config.productName, version: config.version,
    private: true, main: 'index.cjs'
  })
  const metadata = {
    desktopVersion: config.desktopVersion, version: config.version, commit: config.commit,
    electronVersion: config.electronVersion, platform: 'win32', arch: 'x64'
  }
  writeJson(join(app, config.releaseManifest), metadata)

  const zip = join(output, name + '.zip')
  const partial = zip + '.partial'
  execFileSync('tar.exe', ['-c', '--format', 'zip', '-f', partial, '-C', output, name], {
    stdio: 'inherit', windowsHide: true
  })
  renameSync(partial, zip)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(zip)) hash.update(chunk)
  const digest = hash.digest('hex')
  writeFileSync(zip + '.sha256', digest + '  ' + name + '.zip\n')
  writeJson(join(output, config.releaseManifest), { ...metadata, zip: name + '.zip', sha256: digest })
  console.log('Staged ' + stage + '\nCreated ' + zip + '\nSHA-256 ' + digest)
}

try {
  await packagePortable(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
