import { describe, it, expect } from 'vitest';
import {
  isNumericClaimContent,
  isStringClaimContent,
  isObjectClaimContent,
  isInlineClaim,
  isSourceBackedClaim,
  isAggregatedClaim,
  isNumericData,
  isStringData,
  isClaimPointer,
  isObjectClaim,
  isNumericClaim,
  isStringClaim,
  canonicalizeClaimForSigning,
} from '../../src/types/claim.js';
import type {
  NumericClaimContent,
  StringClaimContent,
  ObjectClaimContent,
  InlineNumericClaimData,
  SourceBackedNumericClaimData,
  AggregatedNumericClaimData,
  ObjectClaimData,
  InlineStringClaimData,
} from '../../src/types/claim.js';

const numericContent: NumericClaimContent = {
  id: 'n1',
  claimType: 'inline',
  dataType: 'numeric',
  value: 100,
  unit: 'USD',
};

const stringContent: StringClaimContent = {
  id: 's1',
  claimType: 'inline',
  dataType: 'string',
  value: 'hello',
};

const objectContent: ObjectClaimContent = {
  id: 'o1',
  claimType: 'inline',
  dataType: 'object',
  format: 'json',
  data: { key: 'val' },
};

describe('types/claim', () => {
  describe('ClaimContent type guards', () => {
    it('isNumericClaimContent', () => {
      expect(isNumericClaimContent(numericContent)).toBe(true);
      expect(isNumericClaimContent(stringContent)).toBe(false);
      expect(isNumericClaimContent(objectContent)).toBe(false);
    });

    it('isStringClaimContent', () => {
      expect(isStringClaimContent(stringContent)).toBe(true);
      expect(isStringClaimContent(numericContent)).toBe(false);
    });

    it('isObjectClaimContent', () => {
      expect(isObjectClaimContent(objectContent)).toBe(true);
      expect(isObjectClaimContent(numericContent)).toBe(false);
    });
  });

  describe('ClaimData type guards', () => {
    const inlineNumeric: InlineNumericClaimData = {
      id: 'n1',
      claimType: 'inline',
      dataType: 'numeric',
      data: { value: 100, unit: 'USD' },
      proof: { trustModel: 'reputational', mechanism: 'signature', algorithm: 'ECDSA_secp256k1', signerPublicKey: '0xabc' as any, signerIdentity: 'test', signature: '0xdef' as any },
    };

    const sourceBacked: SourceBackedNumericClaimData = {
      id: 'sb1',
      claimType: 'source-backed',
      dataType: 'numeric',
      pointer: 'obj#/field',
    };

    const aggregated: AggregatedNumericClaimData = {
      id: 'agg1',
      claimType: 'aggregation',
      dataType: 'numeric',
      aggregation: { function: 'sum', operands: ['n1', 'sb1'] },
    };

    const objectClaim: ObjectClaimData = {
      id: 'o1',
      claimType: 'inline',
      dataType: 'object',
      format: 'json',
      data: { foo: 'bar' },
      proof: { trustModel: 'reputational', mechanism: 'signature', algorithm: 'ECDSA_secp256k1', signerPublicKey: '0xabc' as any, signerIdentity: 'test', signature: '0xdef' as any },
    };

    it('isInlineClaim', () => {
      expect(isInlineClaim(inlineNumeric)).toBe(true);
      expect(isInlineClaim(sourceBacked)).toBe(false);
      expect(isInlineClaim(aggregated)).toBe(false);
      expect(isInlineClaim(objectClaim)).toBe(true);
    });

    it('isSourceBackedClaim', () => {
      expect(isSourceBackedClaim(sourceBacked)).toBe(true);
      expect(isSourceBackedClaim(inlineNumeric)).toBe(false);
    });

    it('isAggregatedClaim', () => {
      expect(isAggregatedClaim(aggregated)).toBe(true);
      expect(isAggregatedClaim(inlineNumeric)).toBe(false);
    });

    it('isObjectClaim', () => {
      expect(isObjectClaim(objectClaim)).toBe(true);
      expect(isObjectClaim(inlineNumeric)).toBe(false);
    });

    it('isNumericClaim', () => {
      expect(isNumericClaim(inlineNumeric)).toBe(true);
      expect(isNumericClaim(objectClaim)).toBe(false);
    });

    it('isStringClaim', () => {
      const inlineString: InlineStringClaimData = {
        id: 's1', claimType: 'inline', dataType: 'string',
        data: { value: 'hello' },
        proof: { trustModel: 'reputational', mechanism: 'signature', algorithm: 'ECDSA_secp256k1', signerPublicKey: '0xabc' as any, signerIdentity: 'test', signature: '0xdef' as any },
      };
      expect(isStringClaim(inlineString)).toBe(true);
      expect(isStringClaim(inlineNumeric)).toBe(false);
    });
  });

  describe('data type guards', () => {
    it('isNumericData', () => {
      expect(isNumericData({ value: 10, unit: 'USD' })).toBe(true);
      expect(isNumericData('pointer#/path')).toBe(false);
      expect(isNumericData(undefined)).toBe(false);
    });

    it('isStringData', () => {
      expect(isStringData({ value: 'hello' })).toBe(true);
      expect(isStringData({ value: 123 })).toBe(false);
      expect(isStringData(undefined)).toBe(false);
    });

    it('isClaimPointer', () => {
      expect(isClaimPointer('obj#/path')).toBe(true);
      expect(isClaimPointer({ value: 10 })).toBe(false);
    });
  });

  describe('canonicalizeClaimForSigning', () => {
    it('produces deterministic output for numeric claims', () => {
      const a = canonicalizeClaimForSigning({ ...numericContent, description: 'desc' });
      const b = canonicalizeClaimForSigning({ ...numericContent, description: 'desc' });
      expect(a).toBe(b);
    });

    it('includes asset when present', () => {
      const claim: NumericClaimContent = {
        ...numericContent,
        asset: { address: '0xABC' as any, chainId: 1 },
      };
      const canonical = canonicalizeClaimForSigning(claim);
      expect(canonical).toContain('"asset"');
      expect(canonical).toContain('"chainId"');
    });

    it('includes expectedValue for string claims', () => {
      const claim: StringClaimContent = {
        ...stringContent,
        expectedValue: 'expected',
      };
      const canonical = canonicalizeClaimForSigning(claim);
      expect(canonical).toContain('"expectedValue"');
    });

    it('includes format and data for object claims', () => {
      const canonical = canonicalizeClaimForSigning(objectContent);
      expect(canonical).toContain('"format"');
      expect(canonical).toContain('"data"');
    });

    it('sorts keys alphabetically', () => {
      const canonical = canonicalizeClaimForSigning(numericContent);
      const parsed = JSON.parse(canonical);
      const keys = Object.keys(parsed);
      expect(keys).toEqual([...keys].sort());
    });
  });
});
