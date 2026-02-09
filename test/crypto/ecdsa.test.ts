import { describe, it, expect } from 'vitest';
import {
  generateKeyPair,
  getPublicKey,
  hashData,
  sign,
  verify,
  canonicalize,
  sortObjectKeys,
  hashObject,
  randomUUID,
} from '../../src/crypto/ecdsa.js';

describe('crypto/ecdsa', () => {
  describe('generateKeyPair', () => {
    it('returns private and public keys as hex strings', () => {
      const kp = generateKeyPair();
      expect(kp.privateKey).toMatch(/^0x[0-9a-f]+$/);
      expect(kp.publicKey).toMatch(/^0x[0-9a-f]+$/);
    });

    it('generates unique key pairs', () => {
      const a = generateKeyPair();
      const b = generateKeyPair();
      expect(a.privateKey).not.toBe(b.privateKey);
    });

    it('produces compressed public key (33 bytes = 66 hex chars + 0x)', () => {
      const kp = generateKeyPair();
      // 0x prefix (2) + 66 hex chars = 68
      expect(kp.publicKey.length).toBe(68);
    });
  });

  describe('getPublicKey', () => {
    it('derives the same public key from a private key', () => {
      const kp = generateKeyPair();
      const derived = getPublicKey(kp.privateKey);
      expect(derived).toBe(kp.publicKey);
    });
  });

  describe('hashData', () => {
    it('returns a 0x-prefixed SHA-256 hash', () => {
      const hash = hashData('hello');
      expect(hash).toMatch(/^0x[0-9a-f]{64}$/);
    });

    it('is deterministic', () => {
      expect(hashData('test')).toBe(hashData('test'));
    });

    it('differs for different inputs', () => {
      expect(hashData('a')).not.toBe(hashData('b'));
    });

    it('accepts Uint8Array input', () => {
      const bytes = new TextEncoder().encode('hello');
      expect(hashData(bytes)).toBe(hashData('hello'));
    });
  });

  describe('sign + verify', () => {
    it('creates a valid signature that verifies', () => {
      const kp = generateKeyPair();
      const sig = sign('test message', kp.privateKey);
      expect(sig).toMatch(/^0x[0-9a-f]+$/);
      expect(verify('test message', sig, kp.publicKey)).toBe(true);
    });

    it('rejects tampered data', () => {
      const kp = generateKeyPair();
      const sig = sign('original', kp.privateKey);
      expect(verify('tampered', sig, kp.publicKey)).toBe(false);
    });

    it('rejects wrong public key', () => {
      const kp1 = generateKeyPair();
      const kp2 = generateKeyPair();
      const sig = sign('data', kp1.privateKey);
      expect(verify('data', sig, kp2.publicKey)).toBe(false);
    });

    it('accepts Uint8Array data', () => {
      const kp = generateKeyPair();
      const bytes = new TextEncoder().encode('binary data');
      const sig = sign(bytes, kp.privateKey);
      expect(verify(bytes, sig, kp.publicKey)).toBe(true);
    });

    it('verify returns false for invalid signature format', () => {
      const kp = generateKeyPair();
      expect(verify('data', '0xinvalid' as any, kp.publicKey)).toBe(false);
    });
  });

  describe('canonicalize / sortObjectKeys', () => {
    it('sorts object keys alphabetically', () => {
      const result = canonicalize({ b: 2, a: 1 });
      expect(result).toBe('{"a":1,"b":2}');
    });

    it('deep-sorts nested objects', () => {
      const result = canonicalize({ z: { b: 2, a: 1 }, a: 0 });
      expect(result).toBe('{"a":0,"z":{"a":1,"b":2}}');
    });

    it('preserves array order', () => {
      const result = canonicalize({ arr: [3, 1, 2] });
      expect(result).toBe('{"arr":[3,1,2]}');
    });

    it('sorts objects inside arrays', () => {
      const result = sortObjectKeys([{ b: 1, a: 2 }]);
      expect(JSON.stringify(result)).toBe('[{"a":2,"b":1}]');
    });

    it('handles null and primitives', () => {
      expect(sortObjectKeys(null)).toBe(null);
      expect(sortObjectKeys(42)).toBe(42);
      expect(sortObjectKeys('str')).toBe('str');
    });
  });

  describe('hashObject', () => {
    it('returns consistent hash for same object regardless of key order', () => {
      const a = hashObject({ x: 1, y: 2 });
      const b = hashObject({ y: 2, x: 1 });
      expect(a).toBe(b);
    });

    it('returns different hash for different values', () => {
      const a = hashObject({ x: 1 });
      const b = hashObject({ x: 2 });
      expect(a).not.toBe(b);
    });
  });

  describe('randomUUID', () => {
    it('returns a valid UUID v4 format', () => {
      const uuid = randomUUID();
      expect(uuid).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
      );
    });

    it('generates unique values', () => {
      const uuids = new Set(Array.from({ length: 50 }, () => randomUUID()));
      expect(uuids.size).toBe(50);
    });
  });
});
