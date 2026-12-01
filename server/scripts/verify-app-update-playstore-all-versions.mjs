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
  else if (ota.playstore_url !== STORE) fail(`play v${version} url=${ota.playstore_url}`)
  else if (ota.auto_download !== false) fail(`play v${version} auto_download still on`)
  else if (ota.version_code !== 24) fail(`play v${version} catalog version changed to ${ota.version_code}`)
  else if (ota.install_mode !== 'cross_app') fail(`play v${version} mode=${ota.install_mode}`)
  else if (version >= 24) {
    if (ota.apk_url !== APK) fail(`play v${version} dropped promotional apk`)
    else if (ota.source !== 'apk') fail(`play v${version} source=${ota.source}`)
    else if (ota.update_target_reason !== 'cross_app_apk') {
      fail(`play v${version} reason=${ota.update_target_reason}`)
    } else if (Number(ota.latest_version_code) !== 24) {
      fail(`play v${version} latest=${ota.latest_version_code}`)
    } else pass(`play v${version} keeps promotional APK and Play fallback`)
  } else if (ota.apk_url) fail(`play v${version} exposed apk to an older One client`)
  else if (ota.source !== 'play' || ota.update_target_reason !== 'cross_app_promotion') {
    fail(`play v${version} source=${ota.source} reason=${ota.update_target_reason}`)
  } else if (Number(ota.latest_version_code) <= version) {
    fail(`play v${version} latest=${ota.latest_version_code}`)
  } else pass(`play v${version} SOFT latest ${ota.latest_version_code} store only`)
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

const crossApk = {
  decision: 'SOFT',
  source: 'apk',
  version_code: 9,
  version_name: '2.0.0',
  package_name: 'com.osmanitv.app',
  playstore_url: STORE,
  apk_url: 'https://osmanitv.b-cdn.net/uploads/apks/promo-com.osmanitv.app-v9-2.0.0.apk',
  apk_sha256: 'cd'.repeat(32),
  auto_download: true,
}
for (const version of [15, 23, 24, 30]) {
  const got = applyAppUpdateClientDecision(crossApk, version)
  const ota = appUpdateToOtaPayload(got, 1)
  if (got.decision !== 'SOFT') fail(`cross-app v${version} decision=${got.decision}`)
  else if (ota.install_mode !== 'cross_app' || ota.cross_app_promotion !== true) {
    fail(`cross-app v${version} mode=${ota.install_mode} promo=${ota.cross_app_promotion}`)
  } else if (ota.package_name !== 'com.osmanitv.app') fail(`cross-app v${version} package=${ota.package_name}`)
  else if (ota.playstore_url !== STORE) fail(`cross-app v${version} store=${ota.playstore_url}`)
  else if (ota.auto_download !== false) fail(`cross-app v${version} auto_download on`)
  else if (ota.version_code !== 9) fail(`cross-app v${version} catalog moved to ${ota.version_code}`)
  else if (version >= 24) {
    if (ota.apk_url !== crossApk.apk_url || ota.apk_sha256 !== crossApk.apk_sha256) {
      fail(`cross-app v${version} apk=${ota.apk_url}`)
    } else if (ota.source !== 'apk' || ota.update_target_reason !== 'cross_app_apk') {
      fail(`cross-app v${version} source=${ota.source} reason=${ota.update_target_reason}`)
    } else if (ota.cancelable !== false && ota.force_update === true) {
      fail(`cross-app v${version} force popup is cancellable`)
    } else pass(`cross-app v${version} keeps promotional APK, Play is fallback`)
  } else if (ota.apk_url || ota.apk_sha256) fail(`cross-app v${version} still exposes apk`)
  else if (ota.source !== 'play' || ota.update_target_reason !== 'cross_app_promotion') {
    fail(`cross-app v${version} source=${ota.source} reason=${ota.update_target_reason}`)
  } else pass(`cross-app v${version} opens Play Store, package ${ota.package_name}`)
}

const crossNoStore = applyAppUpdateClientDecision(
  { ...crossApk, playstore_url: '', decision: 'FORCE' },
  16,
)
if (crossNoStore.decision !== 'NONE' || crossNoStore.apk_url) {
  fail(`cross-app without store still installable: ${crossNoStore.decision} ${crossNoStore.apk_url}`)
} else if (crossNoStore.update_target_reason !== 'cross_app_not_inplace') {
  fail(`cross-app without store reason=${crossNoStore.update_target_reason}`)
} else pass('cross-app without Play URL is not an in-place install')

const oneStill = applyAppUpdateClientDecision(
  {
    decision: 'SOFT',
    source: 'apk',
    version_code: 24,
    package_name: 'com.burudanitv.app',
    apk_url: APK,
    apk_sha256: 'ab'.repeat(32),
  },
  16,
)
if (oneStill.decision !== 'SOFT' || oneStill.apk_url !== APK || oneStill.install_mode !== 'inplace') {
  fail(`One in-place changed: ${oneStill.decision} ${oneStill.install_mode} ${oneStill.apk_url}`)
} else pass('One in-place APK update still exposes its own URL')

const playIdle = applyAppUpdateClientDecision(
  { ...play, decision: 'NONE', softUpdate: false, forceUpdate: false },
  24,
)
if (playIdle.decision !== 'NONE') fail(`play toggles off v24 decision=${playIdle.decision}`)
else if (playIdle.update_target_reason !== 'cross_app_apk') {
  fail(`play toggles off reason=${playIdle.update_target_reason}`)
} else if (playIdle.apk_url !== APK) fail('play toggles off cleared the stored APK')
else if (playIdle.force_update === true) fail('toggles off became force')
else pass('toggles off keeps NONE and the stored promotional APK')

const forced = applyAppUpdateClientDecision(
  { ...crossApk, decision: 'FORCE', version_code: 24 },
  24,
)
if (forced.decision !== 'FORCE' || forced.cancelable !== false || forced.dismissible !== false) {
  fail(`forced v24 popup ${forced.decision} cancelable=${forced.cancelable}`)
} else if (forced.apk_url !== crossApk.apk_url || forced.install_mode !== 'cross_app') {
  fail(`forced v24 delivery ${forced.install_mode} ${forced.apk_url}`)
} else if (forced.playstore_url !== STORE) fail('forced v24 lost Play fallback')
else if (Number(forced.version_code) !== 24) fail(`forced v24 catalog ${forced.version_code}`)
else pass('forced v24 keeps the promotional APK and a non-cancellable popup')

if (failed > 0) {
  console.error(`\n${failed} check(s) failed`)
  process.exit(1)
}
console.log('\nPlay Store all-version checks passed.')
