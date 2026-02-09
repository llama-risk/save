import { describe, it, expect } from 'vitest';
import { ClaimDAG } from '../../src/dag/claim-dag.js';
import { NumericClaim, createNumericClaim } from '../../src/claims/numeric.js';
import { StringClaim, createStringClaim } from '../../src/claims/string.js';
import { ObjectClaim } from '../../src/claims/object.js';
import { signClaim } from '../../src/proofs/signature.js';
import { generateKeyPair } from '../../src/crypto/ecdsa.js';
import { sum, subtract } from '../../src/aggregation/numeric.js';
import type { SignatureProofData } from '../../src/types/proof.js';

const kp = generateKeyPair();

const sigProof: SignatureProofData = {
  trustModel: 'reputational',
  mechanism: 'signature',
  algorithm: 'ECDSA_secp256k1',
  signerPublicKey: kp.publicKey,
  signerIdentity: 'tester',
  signature: '0xfake' as any,
};

function inlineNumeric(id: string, value: number, unit = 'USD'): NumericClaim {
  const content = createNumericClaim({ id, value, unit });
  const proof = signClaim(content, kp.privateKey, { signerIdentity: 'tester' });
  return NumericClaim.inline({ claim: content, proof });
}

describe('dag/claim-dag', () => {
  describe('basic operations', () => {
    it('adds and retrieves claims', () => {
      const dag = new ClaimDAG();
      const claim = inlineNumeric('a', 100);
      dag.addClaim(claim);
      expect(dag.getClaim('a')).toBe(claim);
      expect(dag.getAllClaims()).toHaveLength(1);
    });

    it('rejects duplicate claim IDs', () => {
      const dag = new ClaimDAG();
      dag.addClaim(inlineNumeric('a', 100));
      expect(() => dag.addClaim(inlineNumeric('a', 200))).toThrow('already exists');
    });

    it('getLeafClaims returns primitive claims', () => {
      const dag = new ClaimDAG();
      dag.addClaim(inlineNumeric('a', 100));
      dag.addClaim(inlineNumeric('b', 200));
      dag.addClaim(NumericClaim.aggregated({ id: 'total', aggregation: sum('a', 'b') }));
      expect(dag.getLeafClaims()).toHaveLength(2);
    });

    it('getCompositeClaims returns aggregation claims', () => {
      const dag = new ClaimDAG();
      dag.addClaim(inlineNumeric('a', 100));
      dag.addClaim(inlineNumeric('b', 200));
      dag.addClaim(NumericClaim.aggregated({ id: 'total', aggregation: sum('a', 'b') }));
      expect(dag.getCompositeClaims()).toHaveLength(1);
    });
  });

  describe('aggregation resolution', () => {
    it('resolves sum aggregation on add', () => {
      const dag = new ClaimDAG();
      dag.addClaim(inlineNumeric('a', 100));
      dag.addClaim(inlineNumeric('b', 200));
      const total = NumericClaim.aggregated({ id: 'total', aggregation: sum('a', 'b') });
      dag.addClaim(total);
      expect(total.value).toBe(300);
    });

    it('resolves subtract aggregation on add', () => {
      const dag = new ClaimDAG();
      dag.addClaim(inlineNumeric('assets', 1000));
      dag.addClaim(inlineNumeric('liabilities', 300));
      const net = NumericClaim.aggregated({ id: 'net', aggregation: subtract('assets', 'liabilities') });
      dag.addClaim(net);
      expect(net.value).toBe(700);
    });

    it('resolves nested aggregations', () => {
      const dag = new ClaimDAG();
      dag.addClaim(inlineNumeric('a', 100));
      dag.addClaim(inlineNumeric('b', 50));
      const ab = NumericClaim.aggregated({ id: 'ab', aggregation: subtract('a', 'b') });
      dag.addClaim(ab);
      dag.addClaim(inlineNumeric('c', 200));
      dag.addClaim(inlineNumeric('d', 80));
      const cd = NumericClaim.aggregated({ id: 'cd', aggregation: subtract('c', 'd') });
      dag.addClaim(cd);
      const total = NumericClaim.aggregated({ id: 'total', aggregation: sum('ab', 'cd') });
      dag.addClaim(total);
      expect(total.value).toBe(170); // (100-50) + (200-80)
    });
  });

  describe('source-backed resolution', () => {
    it('resolves numeric pointer from object claim', () => {
      const dag = new ClaimDAG();

      const obj = new ObjectClaim({
        id: 'snapshot',
        data: { balance: { value: 500, unit: 'USD' } },
        proof: sigProof,
      });
      dag.addClaim(obj);

      const sb = NumericClaim.sourceBacked({
        id: 'sb_balance',
        dataPointer: 'snapshot#/balance',
      });
      dag.addClaim(sb);
      expect(sb.value).toBe(500);
    });

    it('resolves string pointer from object claim', () => {
      const dag = new ClaimDAG();
      const obj = new ObjectClaim({
        id: 'email',
        data: { from: 'alice@example.com', subject: 'Test' },
        proof: sigProof,
      });
      dag.addClaim(obj);

      const sb = StringClaim.sourceBacked({
        id: 'sender',
        dataPointer: 'email#/from',
        expectedValue: 'alice@example.com',
      });
      dag.addClaim(sb);
      expect(sb.value).toBe('alice@example.com');
      expect(sb.isResolved).toBe(true);
    });

    it('resolves numeric pointer with plain number and default unit', () => {
      const dag = new ClaimDAG();
      const obj = new ObjectClaim({
        id: 'data',
        data: { items: [{ amount: 42 }] },
        proof: sigProof,
      });
      dag.addClaim(obj);

      const sb = NumericClaim.sourceBacked({
        id: 'item_amount',
        dataPointer: 'data#/items/0/amount',
        unit: 'USD',
      });
      dag.addClaim(sb);
      expect(sb.value).toBe(42);
    });
  });

  describe('dependency validation', () => {
    it('rejects claim with missing dependency', () => {
      const dag = new ClaimDAG();
      const agg = NumericClaim.aggregated({ id: 'total', aggregation: sum('missing') });
      expect(() => dag.addClaim(agg)).toThrow('has not been added');
    });

    it('rejects source-backed claim with missing object claim', () => {
      const dag = new ClaimDAG();
      const sb = NumericClaim.sourceBacked({
        id: 'sb',
        dataPointer: 'missing#/path',
      });
      expect(() => dag.addClaim(sb)).toThrow('has not been added');
    });
  });

  describe('toClaimData', () => {
    it('exports all claims as serializable data', () => {
      const dag = new ClaimDAG();
      dag.addClaim(inlineNumeric('a', 100));
      dag.addClaim(inlineNumeric('b', 200));
      dag.addClaim(NumericClaim.aggregated({ id: 'total', aggregation: sum('a', 'b') }));

      const data = dag.toClaimData();
      expect(data).toHaveLength(3);
      expect(data[0].id).toBe('a');
      expect(data[2].id).toBe('total');
      expect((data[2] as any).resolvedValue).toBe(300);
    });
  });

  describe('hasDependenciesSatisfied', () => {
    it('returns true for leaf claims', () => {
      const dag = new ClaimDAG();
      dag.addClaim(inlineNumeric('a', 100));
      expect(dag.hasDependenciesSatisfied('a')).toBe(true);
    });

    it('returns false for unknown claim', () => {
      const dag = new ClaimDAG();
      expect(dag.hasDependenciesSatisfied('unknown')).toBe(false);
    });
  });
});
