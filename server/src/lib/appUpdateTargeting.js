/**
 * App update popup targeting.
 *
 * In-app APK updates stay version-gated: only clients below APP_UPDATE_NEVER_MIN
 * (version 24) receive the admin SOFT/FORCE decision. Version 24 and newer stay on
 * the installed build.
 *
 * Play Store source is a promotion, not a version rollout. Every reported
 * version code receives the admin decision. The saved version code does not
 * include or exclude anyone. The download URL sent to the app is the Play Store
 * listing, so the update action cannot sideload an Osmani TV One APK.
 *
 * A configured cross-app package (Osmani TV Two) is a separate Android application.
 * Version 24 and newer can download that APK through the system installer. It is
 * never an in-place Osmani TV One update. The Play Store URL is only the fallback.
 * Older One versions are not given that APK.
 */

/** Osmani TV One. In-place APK updates are allowed only for this package. */
export const APP_UPDATE_STABLE_PACKAGE = 'com.burudanitv.app'

/** Osmani TV Two. Allowed as an explicit promotional upload, never as an in-place update. */
const DEFAULT_PROMOTIONAL_PACKAGES = ['com.osmanitv.app']

/**
 * Explicit promotional packages. The default is Osmani TV Two.
 * APP_UPDATE_PROMOTIONAL_PACKAGES may add more package ids (comma-separated).
 * It cannot allow every package, and it cannot turn Osmani TV One into a cross-app upload.
 */
export function promotionalPackageAllowlist() {
  const raw = String(process.env.APP_UPDATE_PROMOTIONAL_PACKAGES ?? '').trim()
  const extra = raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  const merged = []
  for (const pkg of [...DEFAULT_PROMOTIONAL_PACKAGES, ...extra]) {
    if (!pkg || pkg === APP_UPDATE_STABLE_PACKAGE || merged.includes(pkg)) continue
    merged.push(pkg)
  }
  return merged
}

export function isPromotionalApkPackage(packageName) {
  const pkg = String(packageName ?? '').trim()
  if (!pkg || pkg === APP_UPDATE_STABLE_PACKAGE) return false
  return promotionalPackageAllowlist().includes(pkg)
}

export function isAllowedApkPackage(packageName) {
  const pkg = String(packageName ?? '').trim()
  return pkg === APP_UPDATE_STABLE_PACKAGE || isPromotionalApkPackage(pkg)
}

function packageModeFields(data) {
  const pkg = String(data?.package_name ?? data?.packageName ?? '').trim()
  const crossApp = isPromotionalApkPackage(pkg)
  return {
    install_mode: crossApp ? 'cross_app' : 'inplace',
    cross_app_promotion: crossApp,
  }
}

export function parseVersionCode(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return 0
  return Math.trunc(n)
}

/** v24+ never see update popup. */
export const APP_UPDATE_NEVER_MIN = Math.max(
  1,
  parseVersionCode(process.env.APP_UPDATE_NEVER_MIN) || 24,
)

export const CHANNEL_PLAYBACK_BLOCK_TITLE =
  'Huwezi kutazama channel hii hadi ufanye update'
export const CHANNEL_PLAYBACK_BLOCK_MESSAGE =
  'Bonyeza UPDATE kupata toleo jipya. Baada ya update, utaendelea kutumia Osmani TV kwenye mfumo mpya.'

/**
 * When admin enables channel gate, only clients below APP_UPDATE_NEVER_MIN receive block flags.
 * @param {Record<string, unknown>} data
 * @param {unknown} clientVersionInput
 */
export function applyChannelPlaybackGate(data, clientVersionInput) {
  const base = data && typeof data === 'object' ? data : {}
  const client = parseVersionCode(clientVersionInput)
  const adminEnabled =
    base.requireUpdateBeforeChannelPlayback === true ||
    base.require_update_before_channel_playback === true
  const active = adminEnabled && client > 0 && client < APP_UPDATE_NEVER_MIN
  return {
    ...base,
    require_update_before_channel_playback: active,
    channel_playback_block_title: active ? CHANNEL_PLAYBACK_BLOCK_TITLE : '',
    channel_playback_block_message: active ? CHANNEL_PLAYBACK_BLOCK_MESSAGE : '',
  }
}

/**
 * Admin flags → public decision. Auto Download is non-cancelable (same as Force Update).
 * @param {{ soft?: boolean, force?: boolean, autoDownload?: boolean, versionCode?: number, hasAnyUrl?: boolean }} opts
 */
export function resolveAppUpdateDecision(opts = {}) {
  const soft = opts.soft === true
  const force = opts.force === true
  const autoDownload = opts.autoDownload === true
  const versionCode = parseVersionCode(opts.versionCode)
  const hasAnyUrl = opts.hasAnyUrl === true

  let decision = 'NONE'
  if (force) decision = 'FORCE'
  else if (soft) decision = 'SOFT'

  if (autoDownload) {
    if (decision !== 'NONE') {
      decision = 'FORCE'
    } else if (versionCode > 0 && hasAnyUrl) {
      decision = 'FORCE'
    }
  }
  return decision
}

/** Client-facing mirrors for legacy APKs (cancel / force / soft). */
export function enrichAppUpdateClientFields(data) {
  const base = data && typeof data === 'object' ? data : {}
  const decision = String(base.decision ?? 'NONE').toUpperCase()
  const forceUpdate = decision === 'FORCE'
  const softUpdate = decision === 'SOFT'
  return {
    ...base,
    decision,
    cancelable: softUpdate,
    dismissible: softUpdate,
    force_update: forceUpdate,
    soft_update: softUpdate,
    update_mode: decision.toLowerCase(),
    force: forceUpdate,
  }
}

export function isPlayStoreUpdateSource(data) {
  return String(data?.source ?? '').trim().toLowerCase() === 'play'
}

export const OSMANI_TV_TWO_PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.osmanitv.app'

export function isPlayStoreUrl(value) {
  const url = String(value ?? '').trim().toLowerCase()
  return url.includes('play.google.com/') || url.startsWith('market://')
}

function promotionalApkUrl(data) {
  const url = String(data?.apk_url ?? data?.apkUrl ?? '').trim()
  if (!url || isPlayStoreUrl(url)) return ''
  return url
}

/**
 * Catalog version is kept for normal APK releases. Play Store clients compare
 * installed < latest, so the offered code must sit above the caller or an
 * equal or newer install is treated as already updated.
 * @param {unknown} catalogVersionCode
 * @param {unknown} clientVersionCode
 */
export function playStoreOfferVersionCode(catalogVersionCode, clientVersionCode) {
  const catalog = parseVersionCode(catalogVersionCode)
  const client = parseVersionCode(clientVersionCode)
  if (client <= 0) return catalog
  return Math.max(catalog, client + 1)
}

/**
 * @param {Record<string, unknown>} data — output of toPublicConfig()
 * @param {unknown} clientVersionInput
 * @returns {Record<string, unknown>}
 */
export function applyAppUpdateClientDecision(data, clientVersionInput) {
  const client = parseVersionCode(clientVersionInput)
  const out = enrichAppUpdateClientFields({
    ...(data && typeof data === 'object' ? data : {}),
    decision: String(data?.decision ?? 'NONE').toUpperCase(),
  })

  if (client <= 0) {
    const blockSideload =
      packageModeFields(out).cross_app_promotion && !isPlayStoreUpdateSource(out)
    return enrichAppUpdateClientFields({
      ...out,
      ...packageModeFields(out),
      decision: 'NONE',
      update_target_reason: 'unknown_client_version',
      ...(blockSideload
        ? {
            apk_url: '',
            apkUrl: '',
            apk_sha256: '',
            sha256: '',
            auto_download: false,
            autoDownload: false,
          }
        : {}),
    })
  }

  // Different package: never an in-place Osmani TV One install.
  // Version 24+ receives the stored promotional APK. Play Store stays the fallback.
  // Older clients are not given that APK.
  if (packageModeFields(out).cross_app_promotion) {
    const storeUrl = String(out.playstore_url ?? out.playstoreUrl ?? '').trim()
    const apkUrl = promotionalApkUrl(out)
    const decision = String(out.decision ?? 'NONE').toUpperCase()
    const catalog = parseVersionCode(out.version_code ?? out.versionCode)
    const base = {
      ...out,
      ...packageModeFields(out),
      auto_download: false,
      autoDownload: false,
    }
    if (client >= APP_UPDATE_NEVER_MIN && apkUrl) {
      const fallbackStore = storeUrl || OSMANI_TV_TWO_PLAY_STORE_URL
      return enrichAppUpdateClientFields({
        ...base,
        source: 'apk',
        playstore_url: fallbackStore,
        playstoreUrl: fallbackStore,
        apk_url: apkUrl,
        apkUrl: apkUrl,
        latest_version_code: catalog,
        latestVersionCode: catalog,
        update_target_reason: 'cross_app_apk',
      })
    }
    if ((decision === 'SOFT' || decision === 'FORCE') && storeUrl) {
      const offered = playStoreOfferVersionCode(catalog, client)
      return enrichAppUpdateClientFields({
        ...base,
        source: 'play',
        latest_version_code: offered,
        latestVersionCode: offered,
        apk_url: '',
        apkUrl: '',
        apk_sha256: '',
        sha256: '',
        update_target_reason: 'cross_app_promotion',
      })
    }
    return enrichAppUpdateClientFields({
      ...base,
      decision: 'NONE',
      apk_url: '',
      apkUrl: '',
      apk_sha256: '',
      sha256: '',
      update_target_reason: 'cross_app_not_inplace',
    })
  }

  if (isPlayStoreUpdateSource(out)) {
    const catalog = parseVersionCode(out.version_code ?? out.versionCode)
    const offered = playStoreOfferVersionCode(catalog, client)
    const storeUrl = String(out.playstore_url ?? out.playstoreUrl ?? '').trim()
    const decision = String(out.decision ?? 'NONE').toUpperCase()
    const promoted = {
      ...out,
      ...packageModeFields(out),
      latest_version_code: offered,
      latestVersionCode: offered,
      update_target_reason: 'play_store_all_versions',
    }
    if ((decision === 'SOFT' || decision === 'FORCE') && storeUrl) {
      promoted.apk_url = ''
      promoted.apkUrl = ''
      promoted.apk_sha256 = ''
      promoted.sha256 = ''
      promoted.auto_download = false
      promoted.autoDownload = false
    }
    return enrichAppUpdateClientFields(promoted)
  }

  if (client >= APP_UPDATE_NEVER_MIN) {
    return enrichAppUpdateClientFields({
      ...out,
      ...packageModeFields(out),
      decision: 'NONE',
      update_target_reason: 'version_24_plus',
    })
  }
  return { ...out, ...packageModeFields(out), update_target_reason: 'below_catalog_version' }
}

export function clientVersionFromRequest(req) {
  const b = req?.body && typeof req.body === 'object' ? req.body : {}
  const q = req?.query && typeof req.query === 'object' ? req.query : {}
  return parseVersionCode(
    b.version_code ?? b.versionCode ?? q.version_code ?? q.versionCode ?? 0,
  )
}
