import {
  CryptoService,
  parseEncryptionKey,
  type Keyring,
} from '../../src/utils/crypto.js';

const KEY_V1_HEX = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const KEY_V2_HEX = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const BLIND_KEY_HEX = 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc';
const OTHER_BLIND_KEY_HEX = 'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd';

function makeKeyring(currentVersion: number, entries: [number, string][]): Keyring {
  return {
    currentVersion,
    keys: new Map(entries.map(([version, hex]) => [version, parseEncryptionKey(hex)])),
  };
}

describe('parseEncryptionKey', () => {
  it('acepta llaves de 32 bytes en hex y base64', () => {
    const fromHex = parseEncryptionKey(KEY_V1_HEX);
    expect(fromHex).toHaveLength(32);
    const fromBase64 = parseEncryptionKey(fromHex.toString('base64'));
    expect(fromBase64.equals(fromHex)).toBe(true);
  });

  it('rechaza llaves con tamano invalido', () => {
    expect(() => parseEncryptionKey('abc')).toThrow(/32 bytes/);
    expect(() => parseEncryptionKey('aa'.repeat(31))).toThrow(/32 bytes/);
  });
});

describe('CryptoService AES-256-GCM', () => {
  const keyring = makeKeyring(1, [[1, KEY_V1_HEX]]);
  const crypto = new CryptoService(keyring, parseEncryptionKey(BLIND_KEY_HEX));

  it('cifra y descifra correctamente incluyendo caracteres unicode', () => {
    const plaintext = 'correo.especial+ñandú@example.com';
    const encrypted = crypto.encrypt(plaintext, 'email');

    expect(encrypted.v).toBe(1);
    expect(encrypted.iv.length).toBeGreaterThan(0);
    expect(encrypted.tag.length).toBeGreaterThan(0);
    expect(encrypted.ct).not.toContain(plaintext);
    expect(JSON.stringify(encrypted)).not.toContain(plaintext);
    expect(crypto.decrypt(encrypted, 'email')).toBe(plaintext);
  });

  it('usa un IV aleatorio por cifrado (mismo texto produce cifrados distintos)', () => {
    const first = crypto.encrypt('mismo-valor', 'email');
    const second = crypto.encrypt('mismo-valor', 'email');

    expect(first.iv).not.toBe(second.iv);
    expect(first.ct).not.toBe(second.ct);
    expect(first.tag).not.toBe(second.tag);
    expect(crypto.decrypt(first, 'email')).toBe('mismo-valor');
    expect(crypto.decrypt(second, 'email')).toBe('mismo-valor');
  });

  it('detecta alteraciones en texto cifrado, tag, iv o version de llave', () => {
    const encrypted = crypto.encrypt('5551234567', 'telefono');

    const tamperedCt = {
      ...encrypted,
      ct: Buffer.from('otro-texto-cifrado').toString('base64'),
    };
    expect(() => crypto.decrypt(tamperedCt, 'telefono')).toThrow(/No se pudo descifrar/);

    const tamperedTag = {
      ...encrypted,
      tag: Buffer.alloc(16, 0).toString('base64'),
    };
    expect(() => crypto.decrypt(tamperedTag, 'telefono')).toThrow(/No se pudo descifrar/);

    const tamperedIv = {
      ...encrypted,
      iv: Buffer.alloc(12, 1).toString('base64'),
    };
    expect(() => crypto.decrypt(tamperedIv, 'telefono')).toThrow(/No se pudo descifrar/);

    const unknownVersion = { ...encrypted, v: 99 };
    expect(() => crypto.decrypt(unknownVersion, 'telefono')).toThrow(/Version de llave/);
  });

  it('valida AAD: el mismo cifrado no se descifra con otro campo/contexto', () => {
    const encrypted = crypto.encrypt('GODE561231HDFRRN09', 'curp');
    expect(crypto.decrypt(encrypted, 'curp')).toBe('GODE561231HDFRRN09');
    expect(() => crypto.decrypt(encrypted, 'email')).toThrow(/No se pudo descifrar/);
    expect(() => crypto.decrypt(encrypted)).toThrow(/No se pudo descifrar/);
  });

  it('usa la llave correcta al descifrar una llave sin AAD', () => {
    const encrypted = crypto.encrypt('sin-contexto');
    expect(crypto.decrypt(encrypted)).toBe('sin-contexto');
  });

  it('soporta rotacion de llave usando la version guardada en el dato cifrado', () => {
    const oldService = new CryptoService(
      makeKeyring(1, [[1, KEY_V1_HEX]]),
      parseEncryptionKey(BLIND_KEY_HEX),
    );
    const encryptedWithV1 = oldService.encrypt('dato-antiguo', 'email');

    const rotatedService = new CryptoService(
      makeKeyring(2, [
        [1, KEY_V1_HEX],
        [2, KEY_V2_HEX],
      ]),
      parseEncryptionKey(BLIND_KEY_HEX),
    );

    // Los datos nuevos usan la version 2 y los antiguos siguen siendo legibles.
    const encryptedWithV2 = rotatedService.encrypt('dato-nuevo', 'email');
    expect(encryptedWithV2.v).toBe(2);
    expect(rotatedService.decrypt(encryptedWithV2, 'email')).toBe('dato-nuevo');
    expect(rotatedService.decrypt(encryptedWithV1, 'email')).toBe('dato-antiguo');

    // Si se retira la llave v1, el dato antiguo ya no puede descifrarse.
    const withoutOldKey = new CryptoService(
      makeKeyring(2, [[2, KEY_V2_HEX]]),
      parseEncryptionKey(BLIND_KEY_HEX),
    );
    expect(() => withoutOldKey.decrypt(encryptedWithV1, 'email')).toThrow(/Version de llave/);
  });

  it('rechaza una llave de indice ciego demasiado corta', () => {
    expect(() => new CryptoService(keyring, Buffer.from('corta'))).toThrow(/al menos 32 bytes/);
  });
});

describe('CryptoService.blindIndex', () => {
  const crypto = new CryptoService(
    makeKeyring(1, [[1, KEY_V1_HEX]]),
    parseEncryptionKey(BLIND_KEY_HEX),
  );

  it('es determinista para el mismo valor y distingue valores distintos', () => {
    const first = crypto.blindIndex('user@example.com');
    const second = crypto.blindIndex('user@example.com');
    const other = crypto.blindIndex('other@example.com');

    expect(first).toBe(second);
    expect(first).not.toBe(other);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toContain('user@example.com');
  });

  it('depende de la llave HMAC configurada', () => {
    const otherCrypto = new CryptoService(
      makeKeyring(1, [[1, KEY_V1_HEX]]),
      parseEncryptionKey(OTHER_BLIND_KEY_HEX),
    );
    expect(crypto.blindIndex('user@example.com')).not.toBe(
      otherCrypto.blindIndex('user@example.com'),
    );
  });
});
