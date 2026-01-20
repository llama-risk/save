/**
 * Claim types for GPOR
 * 
 * Claims are standardized assertions that can be:
 * 1. Inline: predefined structure (e.g., numeric claims) with data and proof
 * 2. Source-backed: pointer to data in an object claim that has a proof
 * 3. Aggregated: computed from other claims using aggregation functions
 * 
 * The claim structure is canonical to ensure consistent signing/verification.
 */

import type { ClaimId, Timestamp, HexString } from './common.js';
import type { ProofData } from './proof.js';
import type { Aggregation } from './aggregation.js';
import type { ObjectClaimFormat, StructuredTextData } from './object-format.js';

/** Supported claim types */
export type ClaimType = 'numeric' | 'object';

/**
 * Pointer to data in an object claim.
 * Format: "claimId#/json/pointer/path"
 * Example: "cex_snapshot#/accounts/0/balance"
 */
export type ClaimPointer = string;

/**
 * On-chain asset reference.
 * Links a claim to a specific token contract on a specific chain.
 * Both fields are required together.
 */
export interface AssetReference {
  /** ERC20 token contract address */
  address: HexString;
  /** Chain ID (e.g., 1 for Ethereum mainnet, 42161 for Arbitrum) */
  chainId: number;
}

/**
 * Base claim structure - the core assertion data that gets signed.
 * This is what external parties create and sign.
 */
export interface BaseClaim {
  /** Unique identifier for this claim */
  id: ClaimId;
  /** Type of the claim */
  type: ClaimType;
  /** When the claim was made (included in signature) */
  timestamp: Timestamp;
  /** Human-readable description */
  description?: string;
}

/**
 * Numeric claim - a quantitative assertion
 * 
 * This is the standardized format that external parties use
 * to create claims that they will sign.
 */
export interface NumericClaimContent extends BaseClaim {
  type: 'numeric';
  /** The numeric value being claimed */
  value: number;
  /** Unit of measurement (e.g., 'USDC', 'ETH', 'USD') */
  unit: string;
  /** On-chain asset reference (optional, but address and chainId must be together) */
  asset?: AssetReference;
}

/** Union of all claim content types */
export type ClaimContent = NumericClaimContent;

/**
 * An inline claim with its proof.
 * 
 * This represents a claim with predefined structure that has been attested
 * by an external party and includes their cryptographic proof (signature).
 */
export interface ClaimWithProof<T extends ClaimContent = ClaimContent> {
  /** The claim content that was signed */
  claim: T;
  /** The proof attesting to this claim */
  proof: ProofData;
}

/**
 * Aggregation reference for composite claims.
 * Composite claims derive their value from other claims.
 */
export interface AggregationRef {
  /** The aggregation function and sub-claim references */
  aggregation: Aggregation;
}

/**
 * Numeric data structure for inline or aggregated claims
 */
export interface NumericData {
  /** The numeric value */
  value: number;
  /** Unit of measurement */
  unit: string;
  /** On-chain asset reference (optional) */
  asset?: AssetReference;
}

/**
 * Full numeric claim data as stored in an attestation.
 * 
 * Three forms:
 * 1. Inline: data is NumericData with predefined structure, has proof field
 * 2. Source-backed: data is ClaimPointer string (points to object claim)
 * 3. Aggregated: data is NumericData, has aggregation field
 */
export interface NumericClaimData {
  /** Unique identifier for this claim */
  id: ClaimId;
  /** Type of the claim */
  type: 'numeric';
  /** Numeric data (inline) or pointer to object claim */
  data: NumericData | ClaimPointer;
  /** When the claim was made */
  timestamp: Timestamp;
  /** Human-readable description */
  description?: string;
  /** Proof for inline claims (mutually exclusive with aggregation) */
  proof?: ProofData;
  /** Aggregation for aggregated claims (mutually exclusive with proof) */
  aggregation?: Aggregation;
}

/**
 * Object claim data as stored in an attestation.
 * 
 * Object claims are ALWAYS leaf nodes:
 * - MUST have inline data (JSON object or structured text)
 * - MUST have a proof
 * - MUST have schemaId and schemaHash for security
 * - CANNOT have aggregation
 * - CANNOT contain pointers
 * 
 * Other claims can reference into object claims using ClaimPointers.
 */
export interface ObjectClaimData {
  /** Unique identifier for this claim */
  id: ClaimId;
  /** Type of the claim */
  type: 'object';
  /** Format of the data (json or structured-text) */
  format: ObjectClaimFormat;
  /** Data: JSON object or structured text */
  data: Record<string, unknown> | StructuredTextData;
  /** When the claim was made */
  timestamp: Timestamp;
  /** Schema ID for validation (required) */
  schemaId: string;
  /** Hash of the schema for version pinning (required) */
  schemaHash: string;
  /** Human-readable description */
  description?: string;
  /** Proof (required for object claims) */
  proof: ProofData;
}

/** Union of all claim data types */
export type ClaimData = NumericClaimData | ObjectClaimData;

/** Type guard for numeric claim content */
export function isNumericClaimContent(claim: ClaimContent): claim is NumericClaimContent {
  return claim.type === 'numeric';
}

/** Check if claim data is an inline claim (predefined structure with proof) */
export function isInlineClaim(claim: ClaimData): boolean {
  if (claim.type === 'object') return false;
  return claim.proof !== undefined && claim.aggregation === undefined;
}

/** Check if claim data is a source-backed (pointer) claim */
export function isSourceBackedClaim(claim: ClaimData): boolean {
  if (claim.type === 'object') return false;
  return typeof claim.data === 'string' && claim.proof === undefined && claim.aggregation === undefined;
}

/** Check if claim data is an aggregated claim */
export function isAggregatedClaim(claim: ClaimData): boolean {
  if (claim.type === 'object') return false;
  return claim.aggregation !== undefined;
}

/** Type guard for NumericData */
export function isNumericData(data: NumericData | ClaimPointer): data is NumericData {
  return typeof data === 'object';
}

/** Type guard for ClaimPointer */
export function isClaimPointer(data: NumericData | ClaimPointer): data is ClaimPointer {
  return typeof data === 'string';
}

/** Type guard for ObjectClaimData */
export function isObjectClaim(claim: ClaimData): claim is ObjectClaimData {
  return claim.type === 'object';
}

/** Type guard for NumericClaimData */
export function isNumericClaim(claim: ClaimData): claim is NumericClaimData {
  return claim.type === 'numeric';
}
/**
 * Create the canonical representation of a claim for signing.
 * This ensures all parties produce the same bytes when signing.
 */
export function canonicalizeClaimForSigning(claim: ClaimContent): string {
  // Sort keys and stringify for canonical representation
  const canonical: Record<string, unknown> = {
    id: claim.id,
    type: claim.type,
    timestamp: claim.timestamp,
  };

  // Add type-specific fields in deterministic order
  if (claim.type === 'numeric') {
    canonical.value = claim.value;
    canonical.unit = claim.unit;
    // Asset reference is optional but included if present
    if (claim.asset !== undefined) {
      canonical.asset = {
        address: claim.asset.address,
        chainId: claim.asset.chainId,
      };
    }
  }

  // Description is optional but included if present
  if (claim.description !== undefined) {
    canonical.description = claim.description;
  }

  return JSON.stringify(canonical);
}

