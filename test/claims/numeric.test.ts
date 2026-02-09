import { describe, it, expect } from 'vitest';
import { NumericClaim, createNumericClaim } from '../../src/claims/numeric.js';
import { signClaim } from '../../src/proofs/signature.js';
import { generateKeyPair } from '../../src/crypto/ecdsa.js';
import { sum, subtract } from '../../src/aggregation/numeric.js';

const kp = generateKeyPair();

function makeInlineNumericClaim(id: string, value: number, unit = 'USD') {
  const content = createNumericClaim({ id, value, unit });
  const proof = signClaim(content, kp.privateKey, { signerIdentity: 'tester' });
  return NumericClaim.inline({ claim: content, proof });
}

describe('claims/numeric', () => {
  describe('createNumericClaim', () => {
    it('creates NumericClaimContent with correct fields', () => {
      const claim = createNumericClaim({ id: 'test', value: 100, unit: 'USD', description: 'desc' });
      expect(claim.id).toBe('test');
      expect(claim.claimType).toBe('inline');
      expect(claim.dataType).toBe('numeric');
      expect(claim.value).toBe(100);
      expect(claim.unit).toBe('USD');
      expect(claim.description).toBe('desc');
    });

    it('includes asset reference when provided', () => {
      const claim = createNumericClaim({
        id: 'test',
        value: 100,
        unit: 'USD',
        asset: { address: '0xABC' as any, chainId: 1 },
      });
      expect(claim.asset).toEqual({ address: '0xABC', chainId: 1 });
    });
  });

  describe('NumericClaim.inline', () => {
    it('creates an inline claim with data and proof', () => {
      const claim = makeInlineNumericClaim('asset', 500);
      expect(claim.id).toBe('asset');
      expect(claim.isInline).toBe(true);
      expect(claim.isSourceBacked).toBe(false);
      expect(claim.isAggregated).toBe(false);
      expect(claim.value).toBe(500);
      expect(claim.proof).toBeDefined();
      expect(claim.isPrimitive).toBe(true);
      expect(claim.isComposite).toBe(false);
      expect(claim.isResolved).toBe(true);
      expect(claim.dependencies).toEqual([]);
    });
  });

  describe('NumericClaim.sourceBacked', () => {
    it('creates a source-backed claim with a pointer', () => {
      const claim = NumericClaim.sourceBacked({
        id: 'cex_asset',
        dataPointer: 'cex_snapshot#/balance',
        unit: 'USD',
        description: 'CEX balance',
      });
      expect(claim.id).toBe('cex_asset');
      expect(claim.isSourceBacked).toBe(true);
      expect(claim.isInline).toBe(false);
      expect(claim.isAggregated).toBe(false);
      expect(claim.value).toBeUndefined();
      expect(claim.isResolved).toBe(false);
      expect(claim.dependencies).toEqual(['cex_snapshot']);
    });
  });

  describe('NumericClaim.aggregated', () => {
    it('creates an aggregated claim', () => {
      const claim = NumericClaim.aggregated({
        id: 'total',
        aggregation: sum('a', 'b'),
        description: 'sum of a and b',
      });
      expect(claim.id).toBe('total');
      expect(claim.isAggregated).toBe(true);
      expect(claim.isInline).toBe(false);
      expect(claim.isSourceBacked).toBe(false);
      expect(claim.isComposite).toBe(true);
      expect(claim.dependencies).toEqual(['a', 'b']);
    });

    it('throws without aggregation', () => {
      expect(() =>
        NumericClaim.aggregated({ id: 'bad', aggregation: undefined as any })
      ).toThrow();
    });

    it('throws with empty operands', () => {
      expect(() =>
        NumericClaim.aggregated({
          id: 'bad',
          aggregation: { function: 'sum', operands: [] },
        })
      ).toThrow();
    });
  });

  describe('toData()', () => {
    it('serializes inline claim correctly', () => {
      const claim = makeInlineNumericClaim('asset', 800);
      const data = claim.toData();
      expect(data.id).toBe('asset');
      expect(data.claimType).toBe('inline');
      expect(data.dataType).toBe('numeric');
      expect((data as any).data.value).toBe(800);
      expect((data as any).proof).toBeDefined();
    });

    it('serializes source-backed claim correctly', () => {
      const claim = NumericClaim.sourceBacked({
        id: 'sb',
        dataPointer: 'obj#/path',
        description: 'test',
      });
      const data = claim.toData();
      expect(data.claimType).toBe('source-backed');
      expect((data as any).pointer).toBe('obj#/path');
    });

    it('serializes aggregated claim correctly', () => {
      const claim = NumericClaim.aggregated({
        id: 'agg',
        aggregation: subtract('a', 'b'),
      });
      const data = claim.toData();
      expect(data.claimType).toBe('aggregation');
      expect((data as any).aggregation.function).toBe('subtract');
    });
  });

  describe('_setComputedValue / _resolveFromDataSource', () => {
    it('sets computed value on aggregated claim', () => {
      const claim = NumericClaim.aggregated({
        id: 'agg',
        aggregation: sum('a', 'b'),
      });
      claim._setComputedValue(42);
      expect(claim.value).toBe(42);
      expect(claim.isResolved).toBe(true);
    });

    it('throws when setting computed value on non-aggregated claim', () => {
      const claim = makeInlineNumericClaim('inline', 10);
      expect(() => claim._setComputedValue(10)).toThrow();
    });

    it('resolves source-backed claim from data source', () => {
      const claim = NumericClaim.sourceBacked({
        id: 'sb',
        dataPointer: 'obj#/balance',
      });
      claim._resolveFromDataSource({ value: 999, unit: 'USD' });
      expect(claim.value).toBe(999);
      expect(claim.isResolved).toBe(true);
    });

    it('throws when resolving non-source-backed claim', () => {
      const claim = makeInlineNumericClaim('inline', 10);
      expect(() => claim._resolveFromDataSource({ value: 10, unit: 'USD' })).toThrow();
    });
  });
});
