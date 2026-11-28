/**
 * Play Store promotion reaches every reported version code.
 * In-app APK updates still hide the popup for version 24 and newer.
 *
 *   node scripts/verify-app-update-playstore-all-versions.mjs
 */
import { applyAppUpdateClientDecision } from '../src/lib/appUpdateTargeting.js'
import { appUpdateToOtaPayload } from '../src/routes/appUpdate.js'

const STORE = 'https://play.google.com/store/apps/details?id=com.osmanitv.app'
const APK = 'https://osmanitv.b-cdn.net/uploads/apks/osmani-v24-1.8.2.apk'

const play = {
  decision: 'SOFT',
  source: 'play',
  version_code: 24,
  version_name: '1.8.2',
  package_name: 'com.osmanitv.app',
  playstore_url: STORE,
  apk_url: APK,
  apk_sha256: 'ab'.repeat(32),
  auto_download: true,
  update_title: 'Osmani TV Two',
  update_message: 'Get Osmani TV Two on Google Play.',
}

const apk = {
  decision: 'FORCE',
  source: 'apk',
  version_code: 24,
  apk_url: APK,
  playstore_url: '',
}

let failed = 0
function fail(msg) {
  console.error('FAIL', msg)
  failed += 1
}
function pass(msg) {
  console.log('OK', msg)
}

/**
 * Visibility rule compiled into Osmani TV 1.8.2 (versionCode 24).
 * installed >= 24 never shows the popup, even when the server says SOFT.
 */
function installedV24WouldShowPopup(payload, installed) {
  const latest = Number(payload.latest_version_code || payload.version_code || 0)
  const outdated = installed > 0 && latest > installed
  let decision = String(payload.decision || 'NONE').toUpperCase()
  if (!outdated) decision = 'NONE'
  if (installed >= 24 && decision !== 'NONE') decision = 'NONE'
  const visible =
    (decision === 'SOFT' || decision === 'FORCE' || decision === 'PLAY_STORE') &&
    outdated &&
    installed < 24
  const storeUrl = String(payload.playstore_url || '')
  const apkUrl = String(payload.apk_url || '')
  const opensStore = visible && !apkUrl && storeUrl.includes('play.google.com/')
  return { decision, visible, opensStore }
}

for (const version of [1, 14, 15, 16, 23, 24, 25, 30]) {
  const got = applyAppUpdateClientDecision(play, version)
  const ota = appUpdateToOtaPayload(got, 1)
  if (got.decision !== 'SOFT') fail(`play v${version} decision=${got.decision}`)
  else if (got.update_target_reason !== 'play_store_all_versions') {
    fail(`play v${version} reason=${got.update_target_reason}`)
  } else if (ota.playstore_url !== STORE) fail(`play v${version} url=${ota.playstore_url}`)
  else if (ota.apk_url) fail(`play v${version} apk_url=${ota.apk_url}`)
  else if (ota.auto_download !== false) fail(`play v${version} auto_download still on`)
  else if (Number(ota.latest_version_code) <= version) {
    fail(`play v${version} latest=${ota.latest_version_code}`)
  } else if (ota.version_code !== 24) fail(`play v${version} catalog version changed to ${ota.version_code}`)
  else pass(`play v${version} SOFT latest ${ota.latest_version_code} store only`)

  const shown = installedV24WouldShowPopup(ota, version)
  if (version >= 24) {
    if (shown.visible) fail(`v${version} installed app would show popup; shipped v24 hides it`)
    else pass(`v${version} API eligible; installed 1.8.2 app still hides the popup`)
  } else if (!shown.visible || !shown.opensStore) {
    fail(`v${version} popup/store ${JSON.stringify(shown)}`)
  } else pass(`v${version} popup opens ${STORE}`)
}

const unknown = applyAppUpdateClientDecision(play, 0)
if (unknown.decision !== 'NONE' || unknown.update_target_reason !== 'unknown_client_version') {
  fail(`missing version: ${unknown.decision} ${unknown.update_target_reason}`)
} else pass('missing version stays NONE')

for (const version of [15, 23, 24, 30]) {
  const got = applyAppUpdateClientDecision(apk, version)
  const want = version >= 24 ? 'NONE' : 'FORCE'
  if (got.decision !== want) fail(`apk v${version} decision=${got.decision}, want ${want}`)
  else if (version < 24 && got.apk_url !== APK) fail(`apk v${version} lost apk url`)
  else pass(`apk v${version} => ${got.decision}`)
}

const playIdle = applyAppUpdateClientDecision(
  { ...play, decision: 'NONE', softUpdate: false, forceUpdate: false },
  24,
)
if (playIdle.decision !== 'NONE') fail(`play toggles off v24 decision=${playIdle.decision}`)
else if (playIdle.update_target_reason !== 'play_store_all_versions') {
  fail(`play toggles off reason=${playIdle.update_target_reason}`)
} else if (!playIdle.apk_url) fail('play toggles off cleared the stored APK')
else pass('play toggles off keeps NONE and the stored APK')

if (failed > 0) {
  console.error(`\n${failed} check(s) failed`)
  process.exit(1)
}
console.log('\nPlay Store all-version checks passed.')
