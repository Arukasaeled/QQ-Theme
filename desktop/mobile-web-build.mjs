import { cpSync, lstatSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import mobileWeb from './mobile-web.cjs'
import config from './portable-config.cjs'

export async function verifyMobileWeb(checkout, root) {
  mobileWeb.assertMobileWebRelease(root, config)
  const fromCheckout = createRequire(join(checkout, 'package.json'))
  const { assertNotDarkBuild } = fromCheckout('./config/dark-build-switches.cjs')
  const { assertMobileWebBundleBuilt } = fromCheckout(
    './config/scripts/desktop-distribution/runtime-verification/verify-packaged-mobile-web-bundle.cjs'
  )
  assertNotDarkBuild([root])
  const manifest = assertMobileWebBundleBuilt(root)
  const scripts = join(checkout, 'config/scripts/build/mobile-web-app')
  const { readPageVersion, readProtocolWindow } =
    await import(pathToFileURL(join(scripts, 'mobile-web-bundle-manifest.mjs')))
  const { assertMobileWebManifestMatchesContract } =
    await import(pathToFileURL(join(scripts, 'mobile-web-manifest-contract.mjs')))
  const protocols = await readProtocolWindow()
  if (manifest.desktopVersion !== config.version || manifest.pageVersion !== await readPageVersion() ||
      manifest.runtimeProtocolVersion !== protocols.runtimeProtocolVersion ||
      manifest.minCompatibleRuntimeProtocolVersion !== protocols.minCompatibleRuntimeProtocolVersion ||
      !manifest.routes?.length) {
    throw new Error('Official mobile page version or protocol does not match the pinned host')
  }
  await assertMobileWebManifestMatchesContract(manifest)
  return manifest
}

export function copyMobileWeb(from, to) {
  if (!lstatSync(to, { throwIfNoEntry: false })) {
    mkdirSync(dirname(to), { recursive: true })
    cpSync(from, to, { recursive: true, force: false, errorOnExist: true })
  }
  // Existing files may belong to a running preview. Refuse mixed or stale output.
  mobileWeb.assertMobileWebRelease(to, config)
}
