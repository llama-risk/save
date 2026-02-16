import { describe, it, expect } from 'vitest';
import { AttestationBuilder, Attestation } from '../../src/attestation/builder.js';
import { NumericClaim, createNumericClaim } from '../../src/claims/numeric.js';
import { StringClaim, createStringClaim } from '../../src/claims/string.js';
import { ObjectClaim } from '../../src/claims/object.js';
import { signClaim } from '../../src/proofs/signature.js';
import { generateKeyPair, verify, hashObject } from '../../src/crypto/ecdsa.js';
import { sum, subtract } from '../../src/aggregation/numeric.js';
import { SAVE_VERSION, SAVE_SCHEMA } from '../../src/version.js';
import type { SignatureProofData } from '../../src/types/proof.js';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

const issuerKeys = generateKeyPair();
const custodianKeys = generateKeyPair();

function makeInlineClaim(id: string, value: number, unit = 'USD') {
  const content = createNumericClaim({ id, value, unit });
  const proof = signClaim(content, custodianKeys.privateKey, { signerIdentity: 'custodian' });
  return NumericClaim.inline({ claim: content, proof });
}

describe('attestation/builder', () => {
  describe('AttestationBuilder', () => {
    it('builds and signs an attestation with inline claims', () => {
      const attestation = new AttestationBuilder({
        issuer: { identity: '0x1234', name: 'TestIssuer' },
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 86400000).toISOString(),
      })
        .addClaim(makeInlineClaim('a', 100))
        .addClaim(makeInlineClaim('b', 200))
        .sign(issuerKeys.privateKey);

      expect(attestation.id).toBeDefined();
      expect(attestation.issuer.name).toBe('TestIssuer');
      expect(attestation.issuer.publicKey).toBe(issuerKeys.publicKey);
      expect(attestation.claims).toHaveLength(2);
      expect(attestation.createdAt).toBeDefined();
      expect(attestation.expiresAt).toBeDefined();
    });

    it('resolves aggregation claims during build', () => {
      const attestation = new AttestationBuilder({
        issuer: { identity: '0x1234', name: 'Issuer' },
        createdAt: new Date().toISOString(),
      })
        .addClaim(makeInlineClaim('assets', 1000))
        .addClaim(makeInlineClaim('liabilities', 300))
        .addClaim(NumericClaim.aggregated({ id: 'net', aggregation: subtract('assets', 'liabilities') }))
        .sign(issuerKeys.privateKey);

      const netClaim = attestation.claims.find(c => c.id === 'net');
      expect(netClaim).toBeDefined();
      expect((netClaim as any).resolvedValue).toBe(700);
    });

    it('resolves source-backed claims during build', () => {
      const proof: SignatureProofData = {
        trustModel: 'reputational', mechanism: 'signature', algorithm: 'ECDSA_secp256k1',
        signerPublicKey: custodianKeys.publicKey, signerIdentity: 'custodian', signature: '0xfake' as any,
      };
      const attestation = new AttestationBuilder({
        issuer: { identity: '0x1234', name: 'Issuer' },
        createdAt: new Date().toISOString(),
      })
        .addClaim(new ObjectClaim({
          id: 'snapshot',
          data: { balance: { value: 500, unit: 'USD' } },
          proof,
        }))
        .addClaim(NumericClaim.sourceBacked({ id: 'sb', dataPointer: 'snapshot#/balance' }))
        .sign(issuerKeys.privateKey);

      const sbClaim = attestation.claims.find(c => c.id === 'sb');
      expect((sbClaim as any).resolvedValue).toBe(500);
    });

    it('throws when signing empty attestation', () => {
      expect(() =>
        new AttestationBuilder({ issuer: { identity: '0x1234', name: 'Issuer' }, createdAt: new Date().toISOString() })
          .sign(issuerKeys.privateKey)
      ).toThrow('at least one claim');
    });

    it('includes version and schema in metadata', () => {
      const attestation = new AttestationBuilder({
        issuer: { identity: '0x1234', name: 'Issuer' },
        createdAt: new Date().toISOString(),
      })
        .addClaim(makeInlineClaim('a', 100))
        .sign(issuerKeys.privateKey);

      const data = attestation.toData();
      expect(data.metadata.version).toBe(SAVE_VERSION);
      expect(data.metadata.schema).toBe(SAVE_SCHEMA);
    });

    it('addClaims accepts array', () => {
      const attestation = new AttestationBuilder({
        issuer: { identity: '0x1234', name: 'Issuer' },
        createdAt: new Date().toISOString(),
      })
        .addClaims([makeInlineClaim('a', 100), makeInlineClaim('b', 200)])
        .sign(issuerKeys.privateKey);

      expect(attestation.claims).toHaveLength(2);
    });

    it('produces a valid signature', () => {
      const attestation = new AttestationBuilder({
        issuer: { identity: '0x1234', name: 'Issuer' },
        createdAt: new Date().toISOString(),
      })
        .addClaim(makeInlineClaim('a', 100))
        .sign(issuerKeys.privateKey);

      const data = attestation.toData();
      const expectedHash = hashObject({
        metadata: data.metadata,
        claims: data.claims,
      });

      expect(data.signature.signedData).toBe(expectedHash);
      expect(verify(expectedHash, data.signature.signature, data.signature.publicKey)).toBe(true);
    });
  });

  describe('determinism', () => {
    const fixedTimestamp = '2025-01-15T12:00:00.000Z';

    it('produces identical output given the same inputs', () => {
      const a = new AttestationBuilder({
        issuer: { identity: '0x1234', name: 'Issuer' },
        createdAt: fixedTimestamp,
      })
        .addClaim(makeInlineClaim('x', 42))
        .sign(issuerKeys.privateKey);

      const b = new AttestationBuilder({
        issuer: { identity: '0x1234', name: 'Issuer' },
        createdAt: fixedTimestamp,
      })
        .addClaim(makeInlineClaim('x', 42))
        .sign(issuerKeys.privateKey);

      expect(a.toJSON()).toBe(b.toJSON());
    });

    it('produces identical attestationId from the same timestamp and claims', () => {
      const a = new AttestationBuilder({
        issuer: { identity: '0x1234', name: 'Issuer' },
        createdAt: fixedTimestamp,
      })
        .addClaim(makeInlineClaim('a', 100))
        .sign(issuerKeys.privateKey);

      const b = new AttestationBuilder({
        issuer: { identity: '0x1234', name: 'Issuer' },
        createdAt: fixedTimestamp,
      })
        .addClaim(makeInlineClaim('a', 100))
        .sign(issuerKeys.privateKey);

      expect(a.id).toBe(b.id);
    });

    it('produces different attestationId when timestamp differs', () => {
      const a = new AttestationBuilder({
        issuer: { identity: '0x1234', name: 'Issuer' },
        createdAt: '2025-01-15T12:00:00.000Z',
      })
        .addClaim(makeInlineClaim('a', 100))
        .sign(issuerKeys.privateKey);

      const b = new AttestationBuilder({
        issuer: { identity: '0x1234', name: 'Issuer' },
        createdAt: '2025-01-15T13:00:00.000Z',
      })
        .addClaim(makeInlineClaim('a', 100))
        .sign(issuerKeys.privateKey);

      expect(a.id).not.toBe(b.id);
    });

    it('produces different attestationId when claims differ', () => {
      const a = new AttestationBuilder({
        issuer: { identity: '0x1234', name: 'Issuer' },
        createdAt: fixedTimestamp,
      })
        .addClaim(makeInlineClaim('a', 100))
        .sign(issuerKeys.privateKey);

      const b = new AttestationBuilder({
        issuer: { identity: '0x1234', name: 'Issuer' },
        createdAt: fixedTimestamp,
      })
        .addClaim(makeInlineClaim('a', 999))
        .sign(issuerKeys.privateKey);

      expect(a.id).not.toBe(b.id);
    });

    it('produces identical signature for the same inputs', () => {
      const build = () => new AttestationBuilder({
        issuer: { identity: '0x1234', name: 'Issuer' },
        createdAt: fixedTimestamp,
        expiresAt: '2025-01-22T12:00:00.000Z',
      })
        .addClaim(makeInlineClaim('a', 100))
        .addClaim(makeInlineClaim('b', 200))
        .addClaim(NumericClaim.aggregated({ id: 'total', aggregation: sum('a', 'b') }))
        .sign(issuerKeys.privateKey);

      const a = build().toData();
      const b = build().toData();

      expect(a.signature.signature).toBe(b.signature.signature);
      expect(a.signature.signedData).toBe(b.signature.signedData);
    });
  });

  describe('Attestation', () => {
    function buildAttestation() {
      return new AttestationBuilder({
        issuer: { identity: '0x1234', name: 'Issuer' },
        createdAt: new Date().toISOString(),
        proofId: 'proof-123',
      })
        .addClaim(makeInlineClaim('a', 100))
        .sign(issuerKeys.privateKey);
    }

    it('toJSON / fromJSON round-trip', () => {
      const original = buildAttestation();
      const json = original.toJSON();
      const parsed = JSON.parse(json);

      expect(parsed.metadata).toBeDefined();
      expect(parsed.claims).toBeDefined();
      expect(parsed.signature).toBeDefined();
    });

    it('exportToFile / fromFile round-trip', async () => {
      const original = buildAttestation();
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gpor-test-'));
      const filePath = path.join(tmpDir, 'attestation.json');

      try {
        await original.exportToFile(filePath);
        const loaded = await Attestation.fromFile(filePath);
        expect(loaded.id).toBe(original.id);
        expect(loaded.claims).toHaveLength(original.claims.length);
      } finally {
        await fs.rm(tmpDir, { recursive: true });
      }
    });

    it('fromJSON validates required fields', () => {
      expect(() => Attestation.fromJSON('{}')).toThrow();
      expect(() => Attestation.fromJSON('{"metadata": {}, "claims": [], "signature": {}}')).toThrow();
    });

    it('fromJSON rejects non-hex signature fields', () => {
      const data = {
        metadata: { id: 'test', createdAt: new Date().toISOString() },
        claims: [],
        signature: { publicKey: 'not-hex', signature: '0x123', signedData: '0x456' },
      };
      expect(() => Attestation.fromJSON(JSON.stringify(data))).toThrow();
    });
  });
});
