/**
 * Verify update-check: APK source keeps v24+ on NONE.
 * Play Store source offers the admin decision to every reported version.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseApkMetadata } from '../src/lib/apkMetadata.js'
import {
  APP_UPDATE_NEVER_MIN,
  applyAppUpdateClientDecision,
} from '../src/lib/appUpdateTargeting.js'
import {
  assertSettingsVersionAllowed,
  stableVersionAfterUpload,
  validateApkUploadVersionCode,
  versionBaselineForApkUpload,
} from '../src/lib/appUpdateUploadValidation.js'

const VPS_API = String(process.env.VPS_API || 'https://api.osmanitv.com').replace(/\/+$/, '')
const RENDER_API = String(
  process.env.RENDER_API || 'https://osmani-admin-api.onrender.com',
).replace(/\/+$/, '')

const HOSTS = [
  { label: 'VPS', base: VPS_API },
  { label: 'Render', base: RENDER_API },
]

async function fetchUpdateCheck(base, versionCode) {
  const res = await fetch(`${base}/api/update-check?version_code=${versionCode}`, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`${base} v${versionCode}: HTTP ${res.status}`)
  return body
}

let failed = 0
function fail(msg) {
  console.error('FAIL', msg)
  failed += 1
}
function pass(msg) {
  console.log('OK', msg)
}

const baseSoft = { decision: 'SOFT', source: 'apk', version_code: 24 }

for (const c of [
  { v: 15, want: 'SOFT' },
  { v: 16, want: 'SOFT' },
  { v: 20, want: 'SOFT' },
  { v: 23, want: 'SOFT' },
  { v: APP_UPDATE_NEVER_MIN, want: 'NONE' },
  { v: 14, want: 'SOFT' },
]) {
  const got = applyAppUpdateClientDecision(baseSoft, c.v)
  if (got.decision !== c.want) {
    fail(`simulated apk v${c.v}: decision=${got.decision}, want ${c.want}`)
  } else {
    pass(`simulated apk v${c.v} => ${got.decision} (${got.update_target_reason})`)
  }
}

const playSoft = {
  decision: 'SOFT',
  source: 'play',
  version_code: 24,
  playstore_url: 'https://play.google.com/store/apps/details?id=com.osmanitv.app',
  apk_url: 'https://example.com/osmani-v24.apk',
}
for (const v of [14, 15, 23, 24, 30]) {
  const got = applyAppUpdateClientDecision(playSoft, v)
  if (got.decision !== 'SOFT' || got.update_target_reason !== 'play_store_all_versions') {
    fail(`simulated play v${v}: decision=${got.decision} reason=${got.update_target_reason}`)
  } else if (got.apk_url) {
    fail(`simulated play v${v}: apk_url still set`)
  } else if (Number(got.latest_version_code) <= v) {
    fail(`simulated play v${v}: latest_version_code=${got.latest_version_code}`)
  } else {
    pass(`simulated play v${v} => SOFT latest ${got.latest_version_code}`)
  }
}

for (const c of [
  {
    label: 'reupload v24 stable package',
    meta: { versionCode: 24, packageName: 'com.burudanitv.app' },
    stored: 24,
    wantOk: true,
    wantReupload: true,
  },
  {
    label: 'downgrade v23',
    meta: { versionCode: 23, packageName: 'com.burudanitv.app' },
    stored: 24,
    wantOk: false,
  },
  {
    label: 'reupload v24 wrong package',
    meta: { versionCode: 24, packageName: 'com.other.app' },
    stored: 24,
    wantOk: false,
  },
  {
    label: 'upgrade v25',
    meta: { versionCode: 25, packageName: 'com.burudanitv.app' },
    stored: 24,
    wantOk: true,
    wantReupload: false,
    wantCrossApp: false,
  },
  {
    label: 'upgrade v25 arbitrary package',
    meta: { versionCode: 25, packageName: 'com.other.app' },
    stored: 24,
    wantOk: false,
  },
  {
    label: 'promo same version',
    meta: { versionCode: 24, packageName: 'com.osmanitv.app' },
    stored: 24,
    wantOk: true,
    wantReupload: false,
    wantCrossApp: true,
  },
  {
    label: 'promo lower version',
    meta: { versionCode: 3, packageName: 'com.osmanitv.app' },
    stored: 24,
    wantOk: true,
    wantReupload: false,
    wantCrossApp: true,
  },
  {
    label: 'promo higher version',
    meta: { versionCode: 40, packageName: 'com.osmanitv.app' },
    stored: 24,
    wantOk: true,
    wantReupload: false,
    wantCrossApp: true,
  },
]) {
  const got = validateApkUploadVersionCode(c.meta, c.stored)
  if (got.ok !== c.wantOk) {
    fail(`${c.label}: ok=${got.ok}, want ${c.wantOk} (${got.error || ''})`)
  } else if (got.ok && Boolean(got.reupload) !== Boolean(c.wantReupload)) {
    fail(`${c.label}: reupload=${got.reupload}, want ${c.wantReupload}`)
  } else if (got.ok && Boolean(got.crossApp) !== Boolean(c.wantCrossApp)) {
    fail(`${c.label}: crossApp=${got.crossApp}, want ${c.wantCrossApp}`)
  } else {
    pass(
      `${c.label} => ${got.ok ? (got.crossApp ? 'cross-app' : got.reupload ? 'reupload' : 'upgrade') : 'rejected'}`,
    )
  }
}

const preserved = stableVersionAfterUpload({
  crossApp: true,
  uploadedVersionCode: 3,
  storedPackageName: 'com.burudanitv.app',
  storedVersionCode: 24,
  storedStableVersionCode: 0,
})
if (preserved !== 24) fail(`promo upload preserved stable version ${preserved}, want 24`)
else pass('promo upload keeps Osmani TV One version 24')

const fallbackBaseline = versionBaselineForApkUpload({
  storedPackageName: 'com.osmanitv.app',
  storedVersionCode: 24,
  storedStableVersionCode: 0,
})
if (fallbackBaseline !== 24) fail(`missing stable baseline fell through to ${fallbackBaseline}`)
else pass('promo catalog without a saved baseline still protects version 24')

const baseline = versionBaselineForApkUpload({
  storedPackageName: 'com.osmanitv.app',
  storedVersionCode: 3,
  storedStableVersionCode: preserved,
})
const oneAgain = validateApkUploadVersionCode(
  { versionCode: 24, packageName: 'com.burudanitv.app' },
  baseline,
)
if (!oneAgain.ok || !oneAgain.reupload) fail(`One reupload after promo: ${JSON.stringify(oneAgain)}`)
else pass('One v24 still reuploads against preserved version 24')

const downgradeBlocked = assertSettingsVersionAllowed({
  incomingPackageName: 'com.burudanitv.app',
  incomingVersionCode: 23,
  storedPackageName: 'com.burudanitv.app',
  storedVersionCode: 24,
  storedStableVersionCode: 24,
})
if (downgradeBlocked.ok) fail('One downgrade was allowed')
else pass('One downgrade still rejected')

const promoSave = assertSettingsVersionAllowed({
  incomingPackageName: 'com.osmanitv.app',
  incomingVersionCode: 3,
  storedPackageName: 'com.burudanitv.app',
  storedVersionCode: 24,
  storedStableVersionCode: 24,
})
if (!promoSave.ok) fail(`promo settings save rejected: ${promoSave.error}`)
else pass('promo settings save is not a One downgrade')

const oneApkPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../tmp-apk/osmani-v24-1.8.2.apk',
)
if (!fs.existsSync(oneApkPath)) {
  fail(`missing genuine APK fixture ${oneApkPath}`)
} else {
  const oneMeta = await parseApkMetadata(oneApkPath)
  const oneHash = crypto.createHash('sha256').update(fs.readFileSync(oneApkPath)).digest('hex')
  if (!oneMeta) fail('could not parse genuine Osmani TV One APK')
  else if (oneMeta.packageName !== 'com.burudanitv.app') {
    fail(`One APK package=${oneMeta.packageName}`)
  } else if (!/^[a-f0-9]{64}$/.test(oneHash)) fail('One APK sha256 invalid')
  else {
    const same = validateApkUploadVersionCode(oneMeta, oneMeta.versionCode)
    const older = validateApkUploadVersionCode(oneMeta, oneMeta.versionCode + 1)
    const newerSlot = validateApkUploadVersionCode(oneMeta, Math.max(1, oneMeta.versionCode - 1))
    if (!same.ok || !same.reupload || same.crossApp) fail(`One same-version upload: ${JSON.stringify(same)}`)
    else if (older.ok) fail('One downgrade was accepted')
    else if (!newerSlot.ok || newerSlot.crossApp) fail(`One upgrade slot: ${JSON.stringify(newerSlot)}`)
    else {
      pass(
        `genuine One APK ${oneMeta.packageName} v${oneMeta.versionName} (${oneMeta.versionCode}) sha256 ${oneHash.slice(0, 12)}…`,
      )
    }
  }
}

console.log('\n=== Live hosts ===')
for (const host of HOSTS) {
  const health = await fetch(`${host.base}/api/health`, { cache: 'no-store' })
    .then((r) => r.json())
    .catch(() => ({}))
  if (health?.commit) pass(`${host.label} commit ${String(health.commit).slice(0, 7)}`)

  for (let v = 15; v <= 24; v++) {
    const data = await fetchUpdateCheck(host.base, v).catch((e) => {
      fail(`${host.label} v${v}: ${e.message}`)
      return null
    })
    if (!data) continue
    const playSource = String(data.source || '') === 'play'
    const wantNone = !playSource && v >= APP_UPDATE_NEVER_MIN
    if (playSource && data.update_target_reason === 'version_24_plus') {
      fail(`${host.label} v${v}: Play Store source still excluded (${data.update_target_reason})`)
    } else if (wantNone && data.decision !== 'NONE') {
      fail(`${host.label} v${v}: decision=${data.decision}, want NONE`)
    } else if (!wantNone && data.decision === 'NONE' && data.update_target_reason === 'vps_ota_migration_cohort') {
      fail(`${host.label} v${v}: still blocked by vps_ota_migration_cohort`)
    } else if (!wantNone && !['NONE', 'SOFT', 'FORCE'].includes(String(data.decision))) {
      fail(`${host.label} v${v}: invalid decision=${data.decision}`)
    } else {
      pass(`${host.label} v${v} => ${data.decision}${data.update_target_reason ? ` (${data.update_target_reason})` : ''}`)
    }
  }
}

if (failed > 0) {
  console.error(`\n${failed} check(s) failed`)
  process.exit(1)
}
console.log('\nAll app update targeting checks passed.')
