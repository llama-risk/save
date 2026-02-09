import { describe, it, expect } from 'vitest';
import {
  isSignatureProof,
  isZkTlsNotaryProof,
  isCreConsensusProof,
} from '../../src/types/proof.js';
import type { SignatureProofData, ZkTlsNotaryProofData, CreConsensusProofData } from '../../src/types/proof.js';

const sigProof: SignatureProofData = {
  trustModel: 'reputational',
  mechanism: 'signature',
  algorithm: 'ECDSA_secp256k1',
  signerPublicKey: '0xabc' as any,
  signerIdentity: 'test',
  signature: '0xdef' as any,
};

const zkProof: ZkTlsNotaryProofData = {
  trustModel: 'mathematical',
  mechanism: 'zk_tls_notary',
  platform: 'vlayer',
  proof: { data: '0x01', version: '0.1.0', meta: { notaryUrl: 'https://notary.example' } },
  verificationEndpoint: 'https://verify.example',
  serverDomain: 'example.com',
  notaryKeyFingerprint: 'abc123',
};

const creProof: CreConsensusProofData = {
  trustModel: 'computation',
  mechanism: 'cre_consensus',
};

describe('types/proof', () => {
  it('isSignatureProof', () => {
    expect(isSignatureProof(sigProof)).toBe(true);
    expect(isSignatureProof(zkProof)).toBe(false);
    expect(isSignatureProof(creProof)).toBe(false);
  });

  it('isZkTlsNotaryProof', () => {
    expect(isZkTlsNotaryProof(zkProof)).toBe(true);
    expect(isZkTlsNotaryProof(sigProof)).toBe(false);
  });

  it('isCreConsensusProof', () => {
    expect(isCreConsensusProof(creProof)).toBe(true);
    expect(isCreConsensusProof(sigProof)).toBe(false);
  });
});
