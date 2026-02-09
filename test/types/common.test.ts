import { describe, it, expect } from 'vitest';
import { assertHexString, isHexString } from '../../src/types/common.js';

describe('types/common', () => {
  describe('assertHexString', () => {
    it('accepts valid hex strings', () => {
      expect(() => assertHexString('0x1234abcdef')).not.toThrow();
      expect(() => assertHexString('0xABCDEF')).not.toThrow();
      expect(() => assertHexString('0x')).not.toThrow();
    });

    it('rejects non-string values', () => {
      expect(() => assertHexString(42)).toThrow('must be a string');
      expect(() => assertHexString(null)).toThrow('must be a string');
    });

    it('rejects strings without 0x prefix', () => {
      expect(() => assertHexString('1234')).toThrow("must start with '0x'");
    });

    it('rejects invalid hex characters', () => {
      expect(() => assertHexString('0xGHIJ')).toThrow('invalid hex characters');
    });

    it('includes field name in error', () => {
      expect(() => assertHexString(42, 'myKey')).toThrow('myKey must be a string');
    });
  });

  describe('isHexString', () => {
    it('returns true for valid hex strings', () => {
      expect(isHexString('0xabcdef')).toBe(true);
      expect(isHexString('0x')).toBe(true);
    });

    it('returns false for invalid values', () => {
      expect(isHexString('not hex')).toBe(false);
      expect(isHexString(42)).toBe(false);
      expect(isHexString(null)).toBe(false);
    });
  });
});
