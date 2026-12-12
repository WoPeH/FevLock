// Bad vault files for US-02 AC 5–7, made from a valid vault by changing header bytes.
// Generated at test time rather than committed, so they follow the format
// (crates/fevlock-core/src/header.rs, version 1 layout).

const VERSION_AT = 8; // u16 LE
const KDF_ID_AT = 26; // 1 = Argon2id
const KDF_MEMORY_AT = 27; // u32 LE, KiB; the limit is 8 MiB..1 GiB
const CIPHER_ID_AT = 71; // 1 = XChaCha20-Poly1305

/** Returns a changed copy of a valid vault file. */
const patched = (change: (b: Buffer) => unknown) => (valid: Buffer) => {
  const copy = Buffer.from(valid);
  change(copy);
  return copy;
};

/** Each entry: how the file is broken, and the open error the app must show. */
export const badVaults = {
  /** AC 5: the magic bytes are wrong. */
  brokenHeader: { expect: 'NotAVault', make: patched((b) => b.write('X', 0, 'latin1')) },
  /** AC 5: the file ends inside the header. */
  truncated: { expect: 'NotAVault', make: (valid: Buffer) => Buffer.from(valid.subarray(0, 60)) },
  /** AC 5: KDF memory above the safe limit (2 GiB). */
  kdfOutOfLimits: { expect: 'NotAVault', make: patched((b) => b.writeUInt32LE(2 * 1024 * 1024, KDF_MEMORY_AT)) },
  /** AC 6: format version 2. */
  newerVersion: { expect: 'NewerVersion', make: patched((b) => b.writeUInt16LE(2, VERSION_AT)) },
  /** AC 7: an unknown key-derivation id. */
  unknownKdf: { expect: 'UnsupportedSettings', make: patched((b) => b.writeUInt8(2, KDF_ID_AT)) },
  /** AC 7: an unknown cipher id. */
  unknownCipher: { expect: 'UnsupportedSettings', make: patched((b) => b.writeUInt8(2, CIPHER_ID_AT)) },
} as const;

export type BadVaultKind = keyof typeof badVaults;

/** Returns a broken copy of `valid` (the bytes of a valid vault file). */
export function makeBadVault(valid: Buffer, kind: BadVaultKind): Buffer {
  return badVaults[kind].make(valid);
}
