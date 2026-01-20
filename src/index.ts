/**
 * GPOR - General Proof of Reserves
 * 
 * A library for creating cryptographically signed attestations
 * with verifiable claims organized in a DAG structure.
 */

// Version info
export { GPOR_VERSION, GPOR_SCHEMA } from './version.js';

// Core types
export * from './types/index.js';

// Claim types and utilities
export {
  NumericClaim,
  createNumericClaim,
  ObjectClaim,
  parseStructuredText,
  validateStructuredText,
  extractFromStructuredText,
  createStructuredTextAccessor,
} from './claims/index.js';
export type {
  CreateNumericClaimOptions,
  InlineNumericClaimOptions,
  SourceBackedNumericClaimOptions,
  AggregatedNumericClaimOptions,
  ObjectClaimOptions,
  StructuredTextClaimOptions,
} from './claims/index.js';

// Proof utilities
export {
  signClaim,
  createSignatureProof,
  getClaimSigningData,
} from './proofs/index.js';
export type { SignClaimOptions } from './proofs/index.js';

// Aggregation functions
export { sum, subtract, executeNumericAggregation } from './aggregation/index.js';

// DAG
export { ClaimDAG } from './dag/index.js';

// Attestation builder
export { AttestationBuilder, Attestation } from './attestation/index.js';
export type { AttestationBuilderOptions } from './attestation/index.js';

// Cryptographic utilities
export {
  generateKeyPair,
  getPublicKey,
  hashData,
  sign,
  verify,
  hashObject,
} from './crypto/index.js';