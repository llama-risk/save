import { describe, it, expect, vi } from 'vitest';
import { createVlayerProof, verifyZkTlsNotaryProof } from '../../src/proofs/tls-notary.js';
import type { HttpClient } from '../../src/types/common.js';

describe('proofs/tls-notary', () => {
  describe('createVlayerProof', () => {
    it('creates a ZK-TLS Notary proof with correct fields', () => {
      const proof = createVlayerProof({
        proofData: {
          data: '0x01234',
          version: '0.1.0-alpha.12',
          meta: { notaryUrl: 'https://notary.vlayer.xyz/v0.1.0-alpha.12' },
        },
        serverDomain: 'gmail.googleapis.com',
        notaryKeyFingerprint: 'abc123',
      });

      expect(proof.trustModel).toBe('mathematical');
      expect(proof.mechanism).toBe('zk_tls_notary');
      expect(proof.platform).toBe('vlayer');
      expect(proof.proof.data).toBe('0x01234');
      expect(proof.serverDomain).toBe('gmail.googleapis.com');
      expect(proof.notaryKeyFingerprint).toBe('abc123');
      expect(proof.verificationEndpoint).toBe('https://web-prover.vlayer.xyz/api/v1/verify');
    });

    it('allows custom verification endpoint', () => {
      const proof = createVlayerProof({
        proofData: { data: '0x', version: '1.0', meta: { notaryUrl: 'https://custom' } },
        serverDomain: 'example.com',
        notaryKeyFingerprint: 'abc',
        verificationEndpoint: 'https://custom-verify.example.com',
      });
      expect(proof.verificationEndpoint).toBe('https://custom-verify.example.com');
    });
  });

  describe('verifyZkTlsNotaryProof', () => {
    const proof = createVlayerProof({
      proofData: { data: '0x01', version: '1.0', meta: { notaryUrl: 'https://notary.example' } },
      serverDomain: 'example.com',
      notaryKeyFingerprint: 'fingerprint',
    });

    it('fails without credentials', async () => {
      const result = await verifyZkTlsNotaryProof(proof);
      expect(result.success).toBe(false);
      expect(result.error).toContain('credentials');
    });

    it('succeeds with mock HTTP client returning valid response', async () => {
      const mockClient: HttpClient = {
        post: vi.fn().mockResolvedValue({
          status: 200,
          body: JSON.stringify({
            success: true,
            serverDomain: 'example.com',
            notaryKeyFingerprint: 'fingerprint',
            response: { body: '{"data": "ok"}' },
          }),
        }),
      };

      const result = await verifyZkTlsNotaryProof(proof, undefined, {
        clientId: 'client123',
        authToken: 'token456',
        httpClient: mockClient,
      });

      expect(result.success).toBe(true);
      expect(result.serverDomain).toBe('example.com');
    });

    it('fails when HTTP returns non-200 status', async () => {
      const mockClient: HttpClient = {
        post: vi.fn().mockResolvedValue({ status: 500, body: 'Internal error' }),
      };

      const result = await verifyZkTlsNotaryProof(proof, undefined, {
        clientId: 'c', authToken: 't', httpClient: mockClient,
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain('500');
    });

    it('fails when Vlayer returns success: false', async () => {
      const mockClient: HttpClient = {
        post: vi.fn().mockResolvedValue({
          status: 200,
          body: JSON.stringify({ success: false, error: 'invalid proof' }),
        }),
      };

      const result = await verifyZkTlsNotaryProof(proof, undefined, {
        clientId: 'c', authToken: 't', httpClient: mockClient,
      });

      expect(result.success).toBe(false);
      expect(result.error).toBe('invalid proof');
    });

    it('fails when expected data does not match', async () => {
      const mockClient: HttpClient = {
        post: vi.fn().mockResolvedValue({
          status: 200,
          body: JSON.stringify({
            success: true,
            serverDomain: 'example.com',
            response: { body: '{"data":"actual"}' },
          }),
        }),
      };

      const result = await verifyZkTlsNotaryProof(
        proof,
        { completely: 'different' },
        { clientId: 'c', authToken: 't', httpClient: mockClient },
      );

      expect(result.success).toBe(false);
      expect(result.error).toContain('does not match');
    });

    it('succeeds when Vlayer response has extra fields not in expectedData', async () => {
      const vlayerResponse = {
        success: true,
        serverDomain: 'example.com',
        notaryKeyFingerprint: 'fingerprint',
        response: { body: '{"data":"ok"}' },
        traceId: 'abc123',
      };

      const mockClient: HttpClient = {
        post: vi.fn().mockResolvedValue({
          status: 200,
          body: JSON.stringify(vlayerResponse),
        }),
      };

      // expectedData is the same but without traceId
      const expectedData = {
        success: true,
        serverDomain: 'example.com',
        notaryKeyFingerprint: 'fingerprint',
        response: { body: '{"data":"ok"}' },
      };

      const result = await verifyZkTlsNotaryProof(
        proof,
        expectedData,
        { clientId: 'c', authToken: 't', httpClient: mockClient },
      );

      expect(result.success).toBe(true);
    });

    it('fails when matching fields differ despite extra fields being present', async () => {
      const vlayerResponse = {
        success: true,
        serverDomain: 'wrong.com',
        notaryKeyFingerprint: 'fingerprint',
        response: { body: '{"data":"ok"}' },
        traceId: 'abc123',
      };

      const mockClient: HttpClient = {
        post: vi.fn().mockResolvedValue({
          status: 200,
          body: JSON.stringify(vlayerResponse),
        }),
      };

      const expectedData = {
        success: true,
        serverDomain: 'example.com',
        notaryKeyFingerprint: 'fingerprint',
        response: { body: '{"data":"ok"}' },
      };

      const result = await verifyZkTlsNotaryProof(
        proof,
        expectedData,
        { clientId: 'c', authToken: 't', httpClient: mockClient },
      );

      expect(result.success).toBe(false);
      expect(result.error).toContain('does not match');
    });
  });
});
