import { handleApk } from './_lib/apk.js';

export function onRequest(context) {
  return handleApk(context);
}
