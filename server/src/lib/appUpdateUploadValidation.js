import {
  APP_UPDATE_STABLE_PACKAGE,
  isAllowedApkPackage,
  isPromotionalApkPackage,
  parseVersionCode,
  promotionalPackageAllowlist,
} from './appUpdateTargeting.js'

export { APP_UPDATE_STABLE_PACKAGE }

/**
 * Validate APK upload versionCode against the Osmani TV One catalog.
 * Same-version re-upload is allowed only for Osmani TV One.
 * Osmani TV Two (and any other configured promotional package) is accepted at
 * any positive versionCode because that version belongs to a different app.
 * Every other package is rejected.
 *
 * @param {{ versionCode?: unknown, packageName?: unknown }} meta — parsed APK metadata
 * @param {unknown} storedVersionCode — Osmani TV One baseline, not a promotional version
 * @returns {{ ok: true, reupload: boolean, crossApp: boolean, currentVersionCode: number, uploadedVersionCode: number } | { ok: false, error: string, currentVersionCode: number, uploadedVersionCode: number }}
 */
export function validateApkUploadVersionCode(meta, storedVersionCode) {
  const uploaded = parseVersionCode(meta?.versionCode)
  const current = parseVersionCode(storedVersionCode)
  const pkg = String(meta?.packageName ?? '').trim()

  if (uploaded <= 0) {
    return {
      ok: false,
      error: 'APK versionCode is missing or invalid',
      currentVersionCode: current,
      uploadedVersionCode: uploaded,
    }
  }

  if (!isAllowedApkPackage(pkg)) {
    const allowed = [APP_UPDATE_STABLE_PACKAGE, ...promotionalPackageAllowlist()].join(', ')
    return {
      ok: false,
      error: `APK package is not permitted. Allowed: ${allowed}. Uploaded package: ${pkg || '(unknown)'}`,
      currentVersionCode: current,
      uploadedVersionCode: uploaded,
    }
  }

  if (isPromotionalApkPackage(pkg)) {
    return {
      ok: true,
      reupload: false,
      crossApp: true,
      currentVersionCode: current,
      uploadedVersionCode: uploaded,
    }
  }

  if (uploaded < current) {
    return {
      ok: false,
      error: `APK versionCode must not be less than current (${current}). Uploaded: ${uploaded}`,
      currentVersionCode: current,
      uploadedVersionCode: uploaded,
    }
  }

  if (uploaded === current) {
    if (pkg !== APP_UPDATE_STABLE_PACKAGE) {
      return {
        ok: false,
        error: `Re-upload of versionCode ${current} requires package ${APP_UPDATE_STABLE_PACKAGE}. Uploaded package: ${pkg || '(unknown)'}`,
        currentVersionCode: current,
        uploadedVersionCode: uploaded,
      }
    }
    return {
      ok: true,
      reupload: true,
      crossApp: false,
      currentVersionCode: current,
      uploadedVersionCode: uploaded,
    }
  }

  return {
    ok: true,
    reupload: false,
    crossApp: false,
    currentVersionCode: current,
    uploadedVersionCode: uploaded,
  }
}

/**
 * Baseline used when the next upload is an Osmani TV One APK.
 * A stored promotional package must not make One look like a downgrade.
 */
export function versionBaselineForApkUpload({
  storedPackageName,
  storedVersionCode,
  storedStableVersionCode,
}) {
  if (isPromotionalApkPackage(storedPackageName)) {
    const stable = parseVersionCode(storedStableVersionCode)
    if (stable > 0) return stable
    return parseVersionCode(storedVersionCode)
  }
  return parseVersionCode(storedVersionCode)
}

/**
 * Osmani TV One version preserved across a promotional upload.
 * @returns {number}
 */
export function stableVersionAfterUpload({
  crossApp,
  uploadedVersionCode,
  storedPackageName,
  storedVersionCode,
  storedStableVersionCode,
}) {
  if (!crossApp) return parseVersionCode(uploadedVersionCode)
  const existing = parseVersionCode(storedStableVersionCode)
  if (existing > 0) return existing
  if (!isPromotionalApkPackage(storedPackageName)) return parseVersionCode(storedVersionCode)
  return 0
}

export function stableVersionAfterSettingsSave({
  incomingPackageName,
  incomingVersionCode,
  storedPackageName,
  storedVersionCode,
  storedStableVersionCode,
}) {
  const incomingCode = parseVersionCode(incomingVersionCode)
  const storedCode = parseVersionCode(storedVersionCode)
  const stable = parseVersionCode(storedStableVersionCode)
  if (!isPromotionalApkPackage(incomingPackageName)) {
    return incomingCode > 0 ? incomingCode : stable || storedCode
  }
  if (stable > 0) return stable
  if (!isPromotionalApkPackage(storedPackageName)) return storedCode
  return 0
}

/**
 * Settings save must not treat a promotional version as the Osmani TV One catalog.
 */
export function assertSettingsVersionAllowed({
  incomingPackageName,
  incomingVersionCode,
  storedPackageName,
  storedVersionCode,
  storedStableVersionCode,
}) {
  const incoming = parseVersionCode(incomingVersionCode)
  if (incoming <= 0) return { ok: true }
  if (isPromotionalApkPackage(incomingPackageName)) return { ok: true }
  const baseline = isPromotionalApkPackage(storedPackageName)
    ? parseVersionCode(storedStableVersionCode)
    : parseVersionCode(storedVersionCode)
  if (baseline > 0 && incoming < baseline) {
    return {
      ok: false,
      error: `versionCode must not be less than current (${baseline})`,
    }
  }
  return { ok: true }
}
