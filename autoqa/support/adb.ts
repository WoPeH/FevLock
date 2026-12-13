// adb wrapper. Every call targets one serial; nothing here guesses a device.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { config, AUTOQA_DIR } from './config.ts';

export function adbPath(): string {
  const exe = process.platform === 'win32' ? 'adb.exe' : 'adb';
  const fromSdk = config.androidHome && join(config.androidHome, 'platform-tools', exe);
  return fromSdk && existsSync(fromSdk) ? fromSdk : exe;
}

export class Adb {
  constructor(readonly serial: string) {}

  /** Runs `adb -s <serial> <args>` and returns stdout as text (CR removed). */
  run(args: string[], timeoutMs = 60_000): string {
    return execFileSync(adbPath(), ['-s', this.serial, ...args], { encoding: 'utf8', maxBuffer: 1 << 26, timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'] })
      .replace(/\r/g, '');
  }

  /** Runs `adb exec-out <args>` and returns raw bytes (screenshots). */
  runBinary(args: string[]): Buffer {
    return execFileSync(adbPath(), ['-s', this.serial, 'exec-out', ...args], { maxBuffer: 1 << 26, timeout: 60_000 });
  }

  shell(command: string): string {
    return this.run(['shell', command]);
  }

  /** Runs a shell command as the app's user (debuggable builds only). */
  runAs(appId: string, command: string): string {
    return this.shell(`run-as ${appId} sh -c '${command.replace(/'/g, `'\\''`)}'`);
  }

  install(apk: string): void {
    this.run(['install', '-r', '-t', apk], 300_000);
  }

  push(hostPath: string, devicePath: string): void {
    this.run(['push', hostPath, devicePath]);
  }

  /** Pushes a host file or buffer to a device path. */
  pushBytes(data: string | Buffer, devicePath: string): void {
    if (!Buffer.isBuffer(data)) return this.push(data, devicePath);
    const tmpDir = join(AUTOQA_DIR, '.artifacts', 'tmp');
    mkdirSync(tmpDir, { recursive: true });
    const hostTmp = join(tmpDir, `push-${process.pid}-${Date.now()}`);
    writeFileSync(hostTmp, data);
    try { this.push(hostTmp, devicePath); } finally { rmSync(hostTmp, { force: true }); }
  }

  /** Copies a host file or buffer into the app's private folder, byte-exact on API 28+.
   *  `adb exec-in` writes nothing on API 28 and piping through `adb shell` alters binary data,
   *  so the file goes through /data/local/tmp and `run-as cp`. */
  pushToApp(appId: string, data: string | Buffer, relPath: string): void {
    const tmpDir = join(AUTOQA_DIR, '.artifacts', 'tmp');
    mkdirSync(tmpDir, { recursive: true });
    const hostTmp = join(tmpDir, `push-${process.pid}-${Date.now()}`);
    writeFileSync(hostTmp, Buffer.isBuffer(data) ? data : readFileSync(data));
    const deviceTmp = `/data/local/tmp/${basename(hostTmp)}`;
    try {
      this.push(hostTmp, deviceTmp);
      this.shell(`chmod 644 ${deviceTmp}`);
      const dir = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')) : '.';
      this.runAs(appId, `umask 077; mkdir -p ${dir} && cp ${deviceTmp} ${relPath}`);
    } finally {
      this.shell(`rm -f ${deviceTmp}`);
      rmSync(hostTmp, { force: true });
    }
  }

  screencap(): Buffer {
    return this.runBinary(['screencap', '-p']);
  }

  /** Device clock in logcat's `-T` format; pass it to `logcatSince` later. */
  logcatMark(): string {
    return this.shell("date +'%m-%d %H:%M:%S.000'").trim();
  }

  logcatSince(mark: string): string {
    return this.run(['logcat', '-d', '-v', 'threadtime', '-T', mark]);
  }

  getprop(name: string): string {
    return this.shell(`getprop ${name}`).trim();
  }

  /** AVD name of an emulator (the emulator console's `avd name`), or '' for a physical device. */
  avdName(): string {
    if (!this.serial.startsWith('emulator-')) return '';
    return this.run(['emu', 'avd', 'name']).split('\n')[0].trim();
  }

  isBooted(): boolean {
    try { return this.getprop('sys.boot_completed') === '1'; } catch { return false; }
  }
}

/** Serials adb lists in the `device` state. */
export function connectedSerials(): string[] {
  const out = execFileSync(adbPath(), ['devices'], { encoding: 'utf8' });
  return out.split(/\r?\n/).slice(1).map((l) => l.split(/\s+/)).filter((p) => p[1] === 'device').map((p) => p[0]);
}

/** The target device of this run. */
export const adb = new Adb(config.device);

export function fileStamp(path: string): string {
  const s = statSync(path);
  return `${s.size}-${Math.round(s.mtimeMs)}`;
}
