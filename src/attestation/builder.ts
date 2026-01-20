/**
 * AttestationBuilder - Fluent API for creating attestations
 */

import type {
  HexString,
  Issuer,
  AttestationData,
  UnsignedAttestationData,
  Signature,
} from '../types/index.js';
import { ClaimDAG } from '../dag/claim-dag.js';
import { NumericClaim, ObjectClaim } from '../claims/index.js';
import { sign, hashObject, getPublicKey } from '../crypto/ecdsa.js';
import { GPOR_VERSION, GPOR_SCHEMA } from '../version.js';

/** Supported claim types */
type Claim = NumericClaim | ObjectClaim;

/** Options for initializing the attestation builder */
export interface AttestationBuilderOptions {
  /** Information about the issuer */
  issuer: Omit<Issuer, 'publicKey'>;
  /** URL where the issuer's public key can be independently verified */
  publicKeySource?: string;
  /** Expiration timestamp */
  expiresAt?: string;
}

/**
 * AttestationBuilder provides a fluent API for constructing attestations.
 * 
 * Usage:
 * ```typescript
 * const attestation = await new AttestationBuilder({ issuer: {...} })
 *   .addClaim(claim1)
 *   .addClaim(claim2)
 *   .sign(privateKey);
 * ```
 */
export class AttestationBuilder {
  private readonly issuer: Omit<Issuer, 'publicKey'>;
  private readonly publicKeySource?: string;
  private readonly expiresAt?: string;
  private readonly dag: ClaimDAG;

  constructor(options: AttestationBuilderOptions) {
    this.issuer = options.issuer;
    this.publicKeySource = options.publicKeySource;
    this.expiresAt = options.expiresAt;
    this.dag = new ClaimDAG();
  }

  /**
   * Add a claim to the attestation
   * @param claim - The claim to add
   * @returns this (for chaining)
   */
  addClaim(claim: Claim): this {
    this.dag.addClaim(claim);
    return this;
  }

  /**
   * Add multiple claims at once
   * @param claims - Array of claims to add
   * @returns this (for chaining)
   */
  addClaims(claims: Claim[]): this {
    for (const claim of claims) {
      this.addClaim(claim);
    }
    return this;
  }

  /**
   * Get the underlying DAG for inspection
   */
  getDAG(): ClaimDAG {
    return this.dag;
  }


  /**
   * Build the unsigned attestation data
   * Resolves all composite claims and prepares for signing
   */
  private buildUnsigned(publicKey: HexString): UnsignedAttestationData {
    // Resolve all claims (including source-backed claims from object claims)
    this.dag.resolve();

    const claims = this.dag.toClaimData();

    if (claims.length === 0) {
      throw new Error('Attestation must contain at least one claim');
    }

    const timestamp = new Date().toISOString();
    const attestationId = crypto.randomUUID();

    const unsigned: UnsignedAttestationData = {
      metadata: {
        version: GPOR_VERSION,
        schema: GPOR_SCHEMA,
        issuer: {
          ...this.issuer,
          publicKey,
        },
        timestamp,
        expiresAt: this.expiresAt,
        attestationId,
      },
      claims,
    };

    return unsigned;
  }

  /**
   * Sign the attestation with the issuer's private key
   * @param privateKey - Issuer's private key in hex format
   * @returns Complete signed attestation
   */
  sign(privateKey: HexString): Attestation {
    const publicKey = getPublicKey(privateKey);
    const unsigned = this.buildUnsigned(publicKey);

    // Create signature over the attestation content
    const signedDataHash = hashObject({
      metadata: unsigned.metadata,
      claims: unsigned.claims,
    });

    const signatureValue = sign(signedDataHash, privateKey);

    const signature: Signature = {
      algorithm: 'ECDSA_secp256k1',
      publicKey,
      publicKeySource: this.publicKeySource,
      signature: signatureValue,
      signedData: signedDataHash,
    };

    return new Attestation({
      ...unsigned,
      signature,
    });
  }
}

/**
 * Attestation represents a complete, signed attestation document.
 */
export class Attestation {
  private readonly data: AttestationData;

  constructor(data: AttestationData) {
    this.data = data;
  }

  /** Get attestation ID */
  get id(): string {
    return this.data.metadata.attestationId;
  }

  /** Get issuer information */
  get issuer(): Issuer {
    return this.data.metadata.issuer;
  }

  /** Get timestamp */
  get timestamp(): string {
    return this.data.metadata.timestamp;
  }

  /** Get expiration timestamp */
  get expiresAt(): string | undefined {
    return this.data.metadata.expiresAt;
  }

  /** Get all claims */
  get claims(): AttestationData['claims'] {
    return this.data.claims;
  }


  /** Get the raw attestation data */
  toData(): AttestationData {
    return this.data;
  }

  /** Serialize to JSON string */
  toJSON(): string {
    return JSON.stringify(this.data, null, 2);
  }

  /**
   * Export to a file
   * @param path - File path to write to
   */
  async exportToFile(path: string): Promise<void> {
    const fs = await import('fs/promises');
    await fs.writeFile(path, this.toJSON(), 'utf-8');
  }

  /**
   * Load an attestation from a file
   * @param path - File path to read from
   */
  static async fromFile(path: string): Promise<Attestation> {
    const fs = await import('fs/promises');
    const content = await fs.readFile(path, 'utf-8');
    return Attestation.fromJSON(content);
  }

  /**
   * Parse attestation from JSON string
   * @param json - JSON string
   */
  static fromJSON(json: string): Attestation {
    const data = JSON.parse(json) as AttestationData;
    return new Attestation(data);
  }
}
