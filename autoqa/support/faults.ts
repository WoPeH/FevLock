// Save problems caused from outside the app (US-17; spikes SP5 and SP7).
import { adb } from './adb.ts';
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
