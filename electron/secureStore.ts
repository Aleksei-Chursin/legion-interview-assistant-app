// Encrypted JSON files on the member's computer (prep packs, interview sessions).
// Uses Electron's safeStorage (Keychain on macOS, DPAPI on Windows, the keyring on Linux).
import fs from "node:fs"
import path from "node:path"

export interface Cipher {
  available(): boolean
  encrypt(plain: string): Buffer
  decrypt(data: Buffer): string
}

/** Wraps Electron's safeStorage. */
export function safeStorageCipher(safeStorage: {
  isEncryptionAvailable(): boolean
  encryptString(s: string): Buffer
  decryptString(b: Buffer): string
}): Cipher {
  return {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (s) => safeStorage.encryptString(s),
    decrypt: (b) => safeStorage.decryptString(b)
  }
}

const MAGIC_ENC = Buffer.from("LGE1")
const MAGIC_PLAIN = Buffer.from("LGP1")

export class EncryptedStore {
  constructor(private readonly dir: string, private readonly cipher: Cipher) {}

  /** False when the system offers no encryption (some Linux setups); files are then plain JSON. */
  get encrypted(): boolean {
    return this.cipher.available()
  }

  private file(id: string): string {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new Error(`bad id: ${id}`)
    return path.join(this.dir, `${id}.bin`)
  }

  write(id: string, value: unknown): void {
    fs.mkdirSync(this.dir, { recursive: true })
    const json = JSON.stringify(value)
    const body = this.cipher.available()
      ? Buffer.concat([MAGIC_ENC, this.cipher.encrypt(json)])
      : Buffer.concat([MAGIC_PLAIN, Buffer.from(json, "utf8")])
    const target = this.file(id)
    const tmp = `${target}.tmp`
    fs.writeFileSync(tmp, body, { mode: 0o600 })
    fs.renameSync(tmp, target)
  }

  read<T>(id: string): T | null {
    let buf: Buffer
    try {
      buf = fs.readFileSync(this.file(id))
    } catch {
      return null
    }
    try {
      const magic = buf.subarray(0, 4)
      const rest = buf.subarray(4)
      const json = magic.equals(MAGIC_ENC) ? this.cipher.decrypt(rest) : magic.equals(MAGIC_PLAIN) ? rest.toString("utf8") : null
      return json === null ? null : (JSON.parse(json) as T)
    } catch (err) {
      console.warn(`[store] could not read ${id}:`, err)
      return null
    }
  }

  delete(id: string): void {
    try {
      fs.unlinkSync(this.file(id))
    } catch {
      /* already gone */
    }
  }

  ids(): string[] {
    try {
      return fs
        .readdirSync(this.dir)
        .filter((f) => f.endsWith(".bin"))
        .map((f) => f.slice(0, -4))
    } catch {
      return []
    }
  }
}
