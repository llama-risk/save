import { describe, it, expect } from 'vitest';
import { StringClaim, createStringClaim } from '../../src/claims/string.js';
import { signClaim } from '../../src/proofs/signature.js';
import { generateKeyPair } from '../../src/crypto/ecdsa.js';

const kp = generateKeyPair();

function makeInlineStringClaim(id: string, value: string, expectedValue?: string) {
  const content = createStringClaim({ id, value, expectedValue });
  const proof = signClaim(content, kp.privateKey, { signerIdentity: 'tester' });
  return StringClaim.inline({ claim: content, proof });
}

describe('claims/string', () => {
  describe('createStringClaim', () => {
    it('creates StringClaimContent with correct fields', () => {
      const claim = createStringClaim({ id: 'email', value: 'test@test.com', expectedValue: 'test@test.com' });
      expect(claim.id).toBe('email');
      expect(claim.claimType).toBe('inline');
      expect(claim.dataType).toBe('string');
      expect(claim.value).toBe('test@test.com');
      expect(claim.expectedValue).toBe('test@test.com');
    });
  });

  describe('StringClaim.inline', () => {
    it('creates an inline string claim', () => {
      const claim = makeInlineStringClaim('sender', 'alice@example.com');
      expect(claim.id).toBe('sender');
      expect(claim.isInline).toBe(true);
      expect(claim.isSourceBacked).toBe(false);
      expect(claim.isPrimitive).toBe(true);
      expect(claim.isComposite).toBe(false);
      expect(claim.isResolved).toBe(true);
      expect(claim.value).toBe('alice@example.com');
      expect(claim.dependencies).toEqual([]);
    });
  });

  describe('StringClaim.sourceBacked', () => {
    it('creates a source-backed string claim', () => {
      const claim = StringClaim.sourceBacked({
        id: 'sender',
        dataPointer: 'email_data#/from',
        expectedValue: 'alice@example.com',
      });
      expect(claim.isSourceBacked).toBe(true);
      expect(claim.isInline).toBe(false);
      expect(claim.hasEqualityConstraint).toBe(true);
      expect(claim.expectedValue).toBe('alice@example.com');
      expect(claim.isResolved).toBe(false);
      expect(claim.dependencies).toEqual(['email_data']);
    });
  });

  describe('getValue', () => {
    it('returns value for inline claims', () => {
      const claim = makeInlineStringClaim('test', 'hello');
      expect(claim.getValue()).toBe('hello');
    });

    it('throws for source-backed claims', () => {
      const claim = StringClaim.sourceBacked({ id: 'sb', dataPointer: 'obj#/val' });
      expect(() => claim.getValue()).toThrow('source-backed');
    });
  });

  describe('verifyEquality', () => {
    it('returns true when no expected value is set', () => {
      const claim = makeInlineStringClaim('test', 'anything');
      expect(claim.verifyEquality()).toBe(true);
    });

    it('returns true when value matches expected', () => {
      const claim = makeInlineStringClaim('test', 'match', 'match');
      expect(claim.verifyEquality()).toBe(true);
    });

    it('returns false when value does not match expected', () => {
      const claim = makeInlineStringClaim('test', 'actual', 'expected');
      expect(claim.verifyEquality()).toBe(false);
    });

    it('accepts explicit value for source-backed claims', () => {
      const claim = StringClaim.sourceBacked({
        id: 'sb',
        dataPointer: 'obj#/val',
        expectedValue: 'expected',
      });
      expect(claim.verifyEquality('expected')).toBe(true);
      expect(claim.verifyEquality('wrong')).toBe(false);
    });
  });

  describe('_resolveFromDataSource', () => {
    it('resolves source-backed claim', () => {
      const claim = StringClaim.sourceBacked({ id: 'sb', dataPointer: 'obj#/val' });
      claim._resolveFromDataSource('resolved_value');
      expect(claim.value).toBe('resolved_value');
      expect(claim.isResolved).toBe(true);
    });

    it('throws when resolving non-source-backed claim', () => {
      const claim = makeInlineStringClaim('test', 'hello');
      expect(() => claim._resolveFromDataSource('val')).toThrow();
    });
  });

  describe('toData()', () => {
    it('serializes inline claim', () => {
      const claim = makeInlineStringClaim('test', 'hello', 'hello');
      const data = claim.toData();
      expect(data.claimType).toBe('inline');
      expect(data.dataType).toBe('string');
      expect((data as any).data.value).toBe('hello');
      expect((data as any).expectedValue).toBe('hello');
      expect((data as any).proof).toBeDefined();
    });

    it('serializes source-backed claim', () => {
      const claim = StringClaim.sourceBacked({
        id: 'sb',
        dataPointer: 'obj#/val',
        expectedValue: 'exp',
        description: 'desc',
      });
      const data = claim.toData();
      expect(data.claimType).toBe('source-backed');
      expect((data as any).pointer).toBe('obj#/val');
      expect((data as any).expectedValue).toBe('exp');
    });
  });
});
