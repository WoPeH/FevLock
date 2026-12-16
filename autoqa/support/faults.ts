// Save problems caused from outside the app (US-17; spikes SP5 and SP7).
import { adb } from './adb.ts';
import { DOWNLOADS } from './app.ts';
import { config } from './config.ts';

/** The files in a folder of the app's storage, by name ('' when the folder is not there). */
function appFolder(dir: string): string[] {
  return adb.runAs(config.appId, `ls -1 ${dir} 2>/dev/null || true`).split('\n').map((n) => n.trim()).filter(Boolean);
}

/** App storage: the `vaults/` folder read-only (SP5). A save cannot write its new file there,
 *  which is a write error (`io`); `false` makes the folder writable again. */
export function vaultFolderReadOnly(readOnly: boolean): void {
  adb.runAs(config.appId, `chmod ${readOnly ? 500 : 700} vaults`);
}

/** The files in the app's `vaults/` folder. */
export function vaultFolderFiles(): string[] {
  return appFolder('vaults');
}

/** The app's recovery copies (`recovery/<vault id>.fevlock`, TD-02), by file name. */
export function recoveryCopies(): string[] {
  return appFolder('recovery');
}

/** A vault's recovery copy, as a path relative to the app's folder (for `pullAppFile`). */
export const recoveryCopyOf = (vaultId: string) => `recovery/${vaultId}.fevlock`;

/** Removes a file from the app's storage (a path relative to its folder). */
export function removeAppFile(relPath: string): void {
  adb.runAs(config.appId, `rm '${relPath}'`);
}

/** Deletes a file in Downloads by its path, as another app can. On Android 10 and later the
 *  picked address ends with the file; FevLock's permission may end with it too (SP7) or stay
 *  for an address that no longer exists (seen in the US-18 work). */
export function removeFromDownloads(fileName: string): void {
  adb.shell(`rm '${DOWNLOADS}/${fileName}'`);
}

/** Writes other bytes into an existing file in Downloads, in place, as a sync app writes a
 *  version from another device (SP7). `adb push` would replace the file with a new one,
 *  which on Android 10 and later is a different file for the picker. */
export function rewriteInDownloads(fileName: string, data: string | Buffer): void {
  const tmp = `/data/local/tmp/rewrite-${Date.now()}`;
  adb.pushBytes(data, tmp);
  try {
    adb.shell(`cat ${tmp} > '${DOWNLOADS}/${fileName}'`);
  } finally {
    adb.shell(`rm -f ${tmp}`);
  }
}
