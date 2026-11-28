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
 */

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
    return enrichAppUpdateClientFields({
      ...out,
      decision: 'NONE',
      update_target_reason: 'unknown_client_version',
    })
  }

  if (isPlayStoreUpdateSource(out)) {
    const catalog = parseVersionCode(out.version_code ?? out.versionCode)
    const offered = playStoreOfferVersionCode(catalog, client)
    const storeUrl = String(out.playstore_url ?? out.playstoreUrl ?? '').trim()
    const decision = String(out.decision ?? 'NONE').toUpperCase()
    const promoted = {
      ...out,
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
      decision: 'NONE',
      update_target_reason: 'version_24_plus',
    })
  }
  return { ...out, update_target_reason: 'below_catalog_version' }
}

export function clientVersionFromRequest(req) {
  const b = req?.body && typeof req.body === 'object' ? req.body : {}
  const q = req?.query && typeof req.query === 'object' ? req.query : {}
  return parseVersionCode(
    b.version_code ?? b.versionCode ?? q.version_code ?? q.versionCode ?? 0,
  )
}
