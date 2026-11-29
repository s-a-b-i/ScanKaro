/**
 * Web stand-in for expo-media-library (see metro.config.js). Browsers cannot list the
 * phone's photos, so the web preview reports "not available" and shows no device photos.
 */
const denied = { granted: false, status: 'denied', canAskAgain: false, accessPrivileges: 'none' };

export async function getPermissionsAsync() {
  return denied;
}

export async function requestPermissionsAsync() {
  return denied;
}

export async function getAssetsAsync() {
  return { assets: [], endCursor: '', hasNextPage: false, totalCount: 0 };
}

export async function getAssetInfoAsync() {
  return null;
}

export async function isAvailableAsync() {
  return false;
}

export const MediaType = { photo: 'photo', video: 'video', audio: 'audio', unknown: 'unknown' };
export const SortBy = { default: 'default', creationTime: 'creationTime', modificationTime: 'modificationTime' };

export default { getPermissionsAsync, requestPermissionsAsync, getAssetsAsync, getAssetInfoAsync, isAvailableAsync, MediaType, SortBy };
