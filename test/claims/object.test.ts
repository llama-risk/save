import { describe, it, expect } from 'vitest';
import { ObjectClaim } from '../../src/claims/object.js';
import type { SignatureProofData } from '../../src/types/proof.js';

const proof: SignatureProofData = {
  trustModel: 'reputational',
  mechanism: 'signature',
  algorithm: 'ECDSA_secp256k1',
  signerPublicKey: '0x02abc' as any,
  signerIdentity: 'tester',
  signature: '0xdef' as any,
};

describe('claims/object', () => {
  describe('JSON format', () => {
    it('creates a JSON object claim', () => {
      const claim = new ObjectClaim({
        id: 'snapshot',
        data: { accounts: [{ balance: 100 }] },
        proof,
        description: 'test snapshot',
      });

      expect(claim.id).toBe('snapshot');
      expect(claim.format).toBe('json');
      expect(claim.isJSON).toBe(true);
      expect(claim.isStructuredText).toBe(false);
      expect(claim.description).toBe('test snapshot');
      expect(claim.proof).toBe(proof);

      // Leaf node properties
      expect(claim.isPrimitive).toBe(true);
      expect(claim.isComposite).toBe(false);
      expect(claim.isResolved).toBe(true);
      expect(claim.isInline).toBe(true);
      expect(claim.isSourceBacked).toBe(false);
      expect(claim.isAggregated).toBe(false);
      expect(claim.dependencies).toEqual([]);
      expect(claim.value).toBeUndefined();
    });

    it('extracts nested values via pointer', () => {
      const claim = new ObjectClaim({
        id: 'snap',
        data: { accounts: [{ balance: { value: 500, unit: 'USD' } }] },
        proof,
      });
      expect(claim.extract('/accounts/0/balance/value')).toBe(500);
      expect(claim.resolve('/accounts/0/balance/unit')).toBe('USD');
    });
  });

  describe('structured-text format', () => {
    it('creates a structured-text claim', () => {
      const claim = new ObjectClaim({
        id: 'text',
        format: 'structured-text',
        data: 'Line 1\nLine 2\nLine 3',
        proof,
      });

      expect(claim.format).toBe('structured-text');
      expect(claim.isStructuredText).toBe(true);
      expect(claim.isJSON).toBe(false);
    });
  });

  describe('toData()', () => {
    it('serializes correctly', () => {
      const claim = new ObjectClaim({
        id: 'obj',
        data: { key: 'val' },
        proof,
        description: 'test',
      });
      const data = claim.toData();
      expect(data.id).toBe('obj');
      expect(data.claimType).toBe('inline');
      expect(data.dataType).toBe('object');
      expect(data.format).toBe('json');
      expect(data.data).toEqual({ key: 'val' });
      expect(data.proof).toBe(proof);
      expect(data.description).toBe('test');
    });
  });
});
