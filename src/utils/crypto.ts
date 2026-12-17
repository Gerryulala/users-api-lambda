import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

export interface EncryptedField {
  /** Version de la llave usada para cifrar. */
  v: number;
  /** Vector de inicializacion (12 bytes, base64). */
  iv: string;
  /** Etiqueta de autenticacion GCM (16 bytes, base64). */
  tag: string;
  /** Texto cifrado (base64). */
  ct: string;
}

export interface Keyring {
  currentVersion: number;
  keys: Map<number, Buffer>;
}

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32;

/**
 * Acepta una llave de 32 bytes codificada en hexadecimal (64 chars)
 * o en base64. Lanza un error si no cumple el tamano requerido.
 */
export function parseEncryptionKey(raw: string): Buffer {
  const value = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(value)) {
    return Buffer.from(value, 'hex');
  }
  const decoded = Buffer.from(value, 'base64');
  if (decoded.length === KEY_LENGTH) {
    return decoded;
  }
  throw new Error(
    'La llave de cifrado debe tener 32 bytes (64 caracteres hexadecimales o base64 valido)',
  );
}

/**
 * Cifra/descifra con AES-256-GCM usando el modulo nativo crypto.
 * Cada valor cifrado guarda version de llave, IV y tag de autenticacion,
 * por lo que es autocontenido para descifrar y verificar integridad.
 */
export class CryptoService {
  private readonly keyring: Keyring;
  private readonly blindIndexKey: Buffer;

  constructor(keyring: Keyring, blindIndexKey: Buffer) {
    if (blindIndexKey.length < KEY_LENGTH) {
      throw new Error('La llave del indice ciego debe tener al menos 32 bytes');
    }
    const currentKey = keyring.keys.get(keyring.currentVersion);
    if (!currentKey || currentKey.length !== KEY_LENGTH) {
      throw new Error('La llave de cifrado actual no esta configurada o es invalida');
    }
    this.keyring = keyring;
    this.blindIndexKey = blindIndexKey;
  }

  /**
   * @param plaintext valor a cifrar
   * @param aad datos adicionales autenticados (p. ej. nombre del campo) para
   *            impedir que un valor cifrado se reutilice en otro campo
   */
  encrypt(plaintext: string, aad?: string): EncryptedField {
    const key = this.keyring.keys.get(this.keyring.currentVersion);
    if (!key) {
      throw new Error('La llave de cifrado actual no esta configurada');
    }
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv(ALGORITHM, key, iv, {
      authTagLength: AUTH_TAG_LENGTH,
    });
    if (aad !== undefined) {
      cipher.setAAD(Buffer.from(aad, 'utf8'));
    }
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    return {
      v: this.keyring.currentVersion,
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ct: ct.toString('base64'),
    };
  }

  decrypt(payload: EncryptedField, aad?: string): string {
    const key = this.keyring.keys.get(payload.v);
    if (!key) {
      throw new Error(`Version de llave de cifrado desconocida: ${payload.v}`);
    }
    try {
      const iv = Buffer.from(payload.iv, 'base64');
      const tag = Buffer.from(payload.tag, 'base64');
      const ct = Buffer.from(payload.ct, 'base64');

      const decipher = createDecipheriv(ALGORITHM, key, iv, {
        authTagLength: AUTH_TAG_LENGTH,
      });
      if (aad !== undefined) {
        decipher.setAAD(Buffer.from(aad, 'utf8'));
      }
      decipher.setAuthTag(tag);

      return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
    } catch {
      // No se expone el detalle criptografico para no filtrar informacion.
      throw new Error('No se pudo descifrar el valor: integridad o llave invalida');
    }
  }

  /**
   * Indice ciego determinista (HMAC-SHA256) para buscar por un valor cifrado
   * sin revelar el valor en claro. Se usa para la unicidad y el login por email.
   */
  blindIndex(value: string): string {
    return createHmac('sha256', this.blindIndexKey).update(value, 'utf8').digest('hex');
  }
}
