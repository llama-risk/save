/**
 * Common types used throughout the GPOR library
 */

/** Unique identifier for a claim */
export type ClaimId = string;

/** Hexadecimal string representation */
export type HexString = `0x${string}`;

/** ISO 8601 timestamp string */
export type Timestamp = string;

/** Supported signature algorithms */
export type SignatureAlgorithm = 'ECDSA_secp256k1' | 'Ed25519' | 'BLS';

/** Issuer identity information */
export interface Issuer {
  /** Unique identifier for the issuer (e.g., address or DID) */
  identity: string;
  /** Public key in hex format */
  publicKey: HexString;
  /** Human-readable name */
  name: string;
}

/** Cryptographic signature */
export interface Signature {
  /** Algorithm used for signing */
  algorithm: SignatureAlgorithm;
  /** Public key of the signer */
  publicKey: HexString;
  /** URL where the public key can be independently verified */
  publicKeySource?: string;
  /** The signature value */
  signature: HexString;
  /** Hash of the signed data */
  signedData: HexString;
}

