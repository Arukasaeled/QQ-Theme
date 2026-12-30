// Run against a dedicated checkout of the tag matching the installed Windows app.
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { version, commit, electronVersion, installedRoot } from './portable-config.cjs'

const here = import.meta.dirname
const launcher = 'Orca (QQ UI).cmd'
const flags = new Set(['--renderer-only', '--preview'])
const paths = process.argv.slice(2).filter((arg) => !flags.has(arg))
const preview = process.argv.includes('--preview')
const source = resolve(paths[0] || join(here, '../../orca-' + version.split('.').at(-1)))
const dest = resolve(paths[1] || join(here, '../../QQ-Theme-Desktop'))
const installed = join(installedRoot(process.env.LOCALAPPDATA), 'resources')
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const run = (cmd, args) => execFileSync(cmd, args, { cwd: source, stdio: 'inherit', windowsHide: true })
const release = json(join(installed, 'app.asar.unpacked/out/package.json'))
const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: source, encoding: 'utf8' }).trim()
if (release.commit !== commit || release.version !== version || head !== commit ||
    json(join(source, 'package.json')).version !== version) {
  throw new Error('Checkout and installed Orca must both match v' + version)
}

const patches = join(here, 'patches')
const runtime = join(dest, 'runtime')
const electron = join(source, 'node_modules/electron')
if (!existsSync(join(runtime, 'electron.exe'))) {
  if (!existsSync(join(electron, 'dist/electron.exe'))) {
    throw new Error('A local Windows Electron runtime is required in ' + runtime)
  }
  cpSync(join(electron, 'dist'), runtime, { recursive: true })
}
const runtimeVersion = readFileSync(join(runtime, 'version'), 'utf8').trim()
const pinned = json(join(electron, 'package.json')).version
if (runtimeVersion !== electronVersion || pinned !== electronVersion) {
  throw new Error('Use the pinned Electron runtime ' + electronVersion)
}
if (existsSync(patches)) {
  const files = readdirSync(patches).filter((name) => name.endsWith('.patch')).sort()
  // Later patches edit earlier hunks. Git reverses the sequence in memory only for a single input.
  const pending = []
  let confirmed = ''
  for (const file of files.reverse()) {
    const path = join(patches, file)
    const input = readFileSync(path, 'utf8') + '\n' + confirmed
    const check = spawnSync('git', ['apply', '--reverse', '--check', '-'], { cwd: source, input, windowsHide: true })
    if (check.error) throw check.error
    if (check.status === 0) confirmed = input
    else pending.push(path)
  }
  for (const path of pending.reverse()) run('git', ['apply', path])
}
cpSync(join(here, 'main'), join(source, 'src/main/updater'), { recursive: true })
const overlay = join(here, 'src')
if (existsSync(overlay)) cpSync(overlay, join(source, 'src/renderer/src'), { recursive: true })

// Build one target at a time so local builds can run alongside a working desktop.
const node = (script, ...args) => run(process.execPath, ['config/scripts/' + script + '.mjs', ...args])
process.env.RAYON_NUM_THREADS ??= '1'
process.env.ROLLDOWN_WORKER_THREADS ??= '1'
process.env.GOMAXPROCS ??= '1'
process.env.GOMEMLIMIT ??= '900MiB'
node('workspace-package-build/build-workspace-packages')
const uiOnly = process.argv.includes('--renderer-only')
if (!uiOnly) {
  node('cli-build/build-cli')
  node('cli-build/verify-cli-bin', '--fix-executable', '--fix-package-json')
} else {
  const built = json(join(source, 'out/package.json'))
  if (built.commit !== commit || built.version !== version) throw new Error('Build the matching desktop first')
  node('cli-build/verify-cli-bin')
}
for (const target of uiOnly ? ['renderer'] : ['main', 'preload', 'renderer']) {
  node('development/launch/run-electron-vite-targets-in-parallel', '--targets=' + target, '--logLevel', 'warn')
}
node('development/web-client/project-renderer-web-client', '--manifest-only')

// Never replace files loaded by a running desktop while iterating in the isolated preview.
const app = join(dest, preview ? 'qq-preview' : 'qq')
mkdirSync(app, { recursive: true })
const previous = join(app, 'out/package.json')
const sameRelease = existsSync(previous) && json(previous).commit === commit
for (const file of ['resources', 'LICENSE', 'out/main', 'out/preload', 'out/renderer', 'out/cli', 'out/shared', 'out/package.json']) {
  cpSync(join(source, file), join(app, file), { recursive: true })
}
// A surviving Orca terminal can keep native modules loaded between UI builds.
cpSync(join(installed, 'node_modules'), join(app, 'node_modules'), {
  recursive: true, force: !sameRelease
})
writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'orca', version, private: true, main: 'index.cjs' }))
cpSync(join(here, 'index.cjs'), join(app, 'index.cjs'))
if (!preview) cpSync(join(here, launcher), join(dest, launcher))
console.log('Orca ' + version + ' / Electron ' + runtimeVersion + ' · ' + (preview ? app : join(dest, launcher)))
