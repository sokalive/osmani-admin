/**
 * Store one verified promotional APK for Osmani TV Two.
 * Keeps the Osmani TV One catalog version and the existing One APK file.
 * Turns Force Update on for the cross-app promotion and fills an empty Play
 * Store fallback. Does not delete osmani-v*.apk files.
 *
 *   node scripts/store-promotional-apk.mjs "/path/to/Osmani TV.apk"
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import '../src/loadEnv.js'
import { resolveHostedApkDownloadUrl } from '../src/lib/cdnAssets.js'
import { parseApkMetadata } from '../src/lib/apkMetadata.js'
import { APK_UPLOADS_DIR, ensureApkUploadsDir } from '../src/lib/apkUploadMulter.js'
import {
  stableVersionAfterUpload,
  validateApkUploadVersionCode,
  versionBaselineForApkUpload,
} from '../src/lib/appUpdateUploadValidation.js'

const PLAY_FALLBACK = 'https://play.google.com/store/apps/details?id=com.osmanitv.app'
const apkPath = process.argv[2]
if (!apkPath) {
  console.error('APK path is required')
  process.exit(1)
}

const databaseUrl = String(process.env.DATABASE_URL || '').trim()
if (!databaseUrl) {
  console.error('DATABASE_URL is not set')
  process.exit(1)
}

const meta = await parseApkMetadata(apkPath)
if (!meta || meta.packageName !== 'com.osmanitv.app') {
  console.error('Refusing file. Expected package com.osmanitv.app', meta)
  process.exit(1)
}

const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 })
const { rows } = await pool.query(
  `SELECT key, value FROM app_settings WHERE key LIKE 'update_%'`,
)
const current = Object.fromEntries(rows.map((row) => [row.key, String(row.value ?? '')]))
const baseline = versionBaselineForApkUpload({
  storedPackageName: current.update_package_name,
  storedVersionCode: current.update_version_code,
  storedStableVersionCode: current.update_stable_version_code,
})
const check = validateApkUploadVersionCode(meta, baseline)
if (!check.ok || check.crossApp !== true) {
  console.error('Promotional validation refused the APK', check)
  await pool.end()
  process.exit(1)
}

const safeName = String(meta.versionName || meta.versionCode)
  .replace(/[^\w.\-]+/g, '_')
  .slice(0, 48)
const finalFilename = `promo-${meta.packageName}-v${meta.versionCode}-${safeName}.apk`
if (!finalFilename.startsWith('promo-com.osmanitv.app-')) {
  console.error('Refusing unexpected filename', finalFilename)
  await pool.end()
  process.exit(1)
}

ensureApkUploadsDir()
const finalPath = path.join(APK_UPLOADS_DIR, finalFilename)
const oneApk = path.join(APK_UPLOADS_DIR, 'osmani-v24-1.8.2.apk')
if (!fs.existsSync(oneApk)) {
  console.error('Refusing to write. Existing Osmani TV One APK was not found in', APK_UPLOADS_DIR)
  await pool.end()
  process.exit(1)
}
const oneBefore = fs.statSync(oneApk).size
if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath)
fs.copyFileSync(apkPath, finalPath)

const sha256 = await new Promise((resolve, reject) => {
  const hash = crypto.createHash('sha256')
  const stream = fs.createReadStream(finalPath)
  stream.on('data', (chunk) => hash.update(chunk))
  stream.on('error', reject)
  stream.on('end', () => resolve(hash.digest('hex')))
})
const apkUrl = resolveHostedApkDownloadUrl(`/uploads/apks/${finalFilename}`)
if (!apkUrl || !apkUrl.startsWith('https://')) {
  console.error('Could not build a public APK URL')
  await pool.end()
  process.exit(1)
}

const stableVersion = stableVersionAfterUpload({
  crossApp: true,
  uploadedVersionCode: meta.versionCode,
  storedPackageName: current.update_package_name,
  storedVersionCode: current.update_version_code,
  storedStableVersionCode: current.update_stable_version_code,
})
const playstoreUrl = String(current.update_playstore_url || '').trim() || PLAY_FALLBACK
const title = String(current.update_title || '').trim() || 'Osmani TV Two'
const message =
  String(current.update_message || '').trim() ||
  'com.osmanitv.app is a separate app. Osmani TV One will not install it in place.'

const written = {
  update_apk_url: apkUrl,
  update_apk_hash: sha256,
  update_package_name: meta.packageName,
  update_source: 'apk',
  update_install_mode: 'cross_app',
  update_promo_version_code: String(meta.versionCode),
  update_promo_version_name: meta.versionName,
  update_playstore_url: playstoreUrl,
  update_force: 'true',
  update_title: title,
  update_message: message,
  ...(stableVersion > 0 ? { update_stable_version_code: String(stableVersion) } : {}),
}
for (const [key, value] of Object.entries(written)) {
  await pool.query(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, value],
  )
}

const oneAfter = fs.existsSync(oneApk) ? fs.statSync(oneApk).size : null
await pool.end()
console.log(
  JSON.stringify({
    ok: true,
    packageName: meta.packageName,
    versionName: meta.versionName,
    versionCode: meta.versionCode,
    sha256,
    apkUrl,
    filename: finalFilename,
    bytes: fs.statSync(finalPath).size,
    catalogVersionCode: current.update_version_code || '',
    stableVersionCode: stableVersion,
    forceUpdate: true,
    playstoreUrl,
    oneApkBytesBefore: oneBefore,
    oneApkBytesAfter: oneAfter,
  }),
)
