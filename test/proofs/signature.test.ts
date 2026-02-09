import { describe, it, expect } from 'vitest';
import { signClaim, createSignatureProof, getClaimSigningData } from '../../src/proofs/signature.js';
import { createNumericClaim } from '../../src/claims/numeric.js';
import { createStringClaim } from '../../src/claims/string.js';
import { generateKeyPair, verify } from '../../src/crypto/ecdsa.js';
import { canonicalizeClaimForSigning } from '../../src/types/claim.js';

describe('proofs/signature', () => {
  const kp = generateKeyPair();

  describe('signClaim', () => {
    it('returns a valid SignatureProofData', () => {
      const claim = createNumericClaim({ id: 'test', value: 100, unit: 'USD' });
      const proof = signClaim(claim, kp.privateKey, {
        signerIdentity: 'Test Signer',
        publicKeySource: 'https://example.com/keys.json',
      });

      expect(proof.trustModel).toBe('reputational');
      expect(proof.mechanism).toBe('signature');
      expect(proof.algorithm).toBe('ECDSA_secp256k1');
      expect(proof.signerPublicKey).toBe(kp.publicKey);
      expect(proof.signerIdentity).toBe('Test Signer');
      expect(proof.publicKeySource).toBe('https://example.com/keys.json');
      expect(proof.signature).toMatch(/^0x[0-9a-f]+$/);
    });

    it('produces a signature that verifies against canonical claim data', () => {
      const claim = createNumericClaim({ id: 'bal', value: 500, unit: 'ETH' });
      const proof = signClaim(claim, kp.privateKey, { signerIdentity: 'signer' });

      const canonicalData = canonicalizeClaimForSigning(claim);
      expect(verify(canonicalData, proof.signature, proof.signerPublicKey)).toBe(true);
    });

    it('works with string claims', () => {
      const claim = createStringClaim({ id: 'email', value: 'test@test.com' });
      const proof = signClaim(claim, kp.privateKey, { signerIdentity: 'signer' });
      expect(proof.signature).toMatch(/^0x[0-9a-f]+$/);
    });

    it('signature is deterministic for same claim and key', () => {
      const claim = createNumericClaim({ id: 'det', value: 42, unit: 'USD' });
      const p1 = signClaim(claim, kp.privateKey, { signerIdentity: 's' });
      const p2 = signClaim(claim, kp.privateKey, { signerIdentity: 's' });
      expect(p1.signature).toBe(p2.signature);
    });
  });

  describe('createSignatureProof', () => {
    it('creates a proof from externally provided signature', () => {
      const proof = createSignatureProof({
        signerPublicKey: '0x02abc' as any,
        signerIdentity: 'External',
        signature: '0xdef' as any,
        publicKeySource: 'https://keys.example.com',
      });
      expect(proof.trustModel).toBe('reputational');
      expect(proof.mechanism).toBe('signature');
      expect(proof.signerPublicKey).toBe('0x02abc');
    });
  });

  describe('getClaimSigningData', () => {
    it('returns the same canonical data as canonicalizeClaimForSigning', () => {
      const claim = createNumericClaim({ id: 'test', value: 100, unit: 'USD' });
      expect(getClaimSigningData(claim)).toBe(canonicalizeClaimForSigning(claim));
    });
  });
});
