/**
 * NumericClaim - Represents a quantitative assertion
 * 
 * This module provides utilities for creating and working with numeric claims.
 * Claims can be:
 * - Inline: predefined structure (numeric data) with external proof
 * - Source-backed: pointer to data in an object claim that has a proof
 * - Aggregated: computed from other claims using aggregation functions
 */

import type {
  ClaimId,
  Timestamp,
  NumericClaimContent,
  NumericClaimData,
  NumericData,
  ClaimPointer,
  ClaimWithProof,
  ProofData,
  NumericAggregation,
  AssetReference,
} from '../types/index.js';
import { getReferencedClaimIds } from '../types/aggregation.js';
import { isNumericData, isClaimPointer } from '../types/claim.js';

/**
 * Create a numeric claim content object.
 * 
 * This is the standardized format that external parties should use
 * when creating claims to sign. The claim content includes the
 * timestamp which will be part of the signed data.
 */
export interface CreateNumericClaimOptions {
  /** Unique identifier for the claim */
  id: ClaimId;
  /** The numeric value */
  value: number;
  /** Unit of measurement */
  unit: string;
  /** On-chain asset reference (address and chainId must be provided together) */
  asset?: AssetReference;
  /** Human-readable description */
  description?: string;
  /** Timestamp (defaults to current time if not provided) */
  timestamp?: Timestamp;
}

/**
 * Create a numeric claim content object that can be signed.
 * 
 * Use this function to create standardized claim objects that
 * external parties can sign.
 * 
 * @example
 * ```typescript
 * const claim = createNumericClaim({
 *   id: 'eth_balance',
 *   value: 600000,
 *   unit: 'USDC',
 *   description: 'Ethereum holdings'
 * });
 * // External party signs this claim
 * const proof = signClaim(claim, privateKey);
 * ```
 */
export function createNumericClaim(options: CreateNumericClaimOptions): NumericClaimContent {
  return {
    id: options.id,
    type: 'numeric',
    value: options.value,
    unit: options.unit,
    asset: options.asset,
    timestamp: options.timestamp ?? new Date().toISOString(),
    description: options.description,
  };
}

/** Options for creating an inline numeric claim */
export interface InlineNumericClaimOptions {
  /** The signed claim content */
  claim: NumericClaimContent;
  /** The proof from the external attester */
  proof: ProofData;
}

/** Options for creating a source-backed numeric claim */
export interface SourceBackedNumericClaimOptions {
  /** Unique identifier for the claim */
  id: ClaimId;
  /** Pointer to object claim: "claimId#/json/pointer/path" */
  dataPointer: ClaimPointer;
  /** Human-readable description */
  description?: string;
  /** Timestamp (defaults to current time) */
  timestamp?: Timestamp;
}

/** Options for creating an aggregated numeric claim */
export interface AggregatedNumericClaimOptions {
  /** Unique identifier for the claim */
  id: ClaimId;
  /** Numeric data structure (value will be computed) */
  data: NumericData;
  /** Human-readable description */
  description?: string;
  /** Timestamp (defaults to current time) */
  timestamp?: Timestamp;
  /** Aggregation defining how value is derived from sub-claims */
  aggregation: NumericAggregation;
}

/**
 * NumericClaim manages numeric claims in the attestation builder.
 * 
 * Can represent:
 * - Inline: predefined structure (numeric data) with proof
 * - Source-backed: pointer to object claim that has a proof
 * - Aggregated: computed from other claims using aggregation functions
 */
export class NumericClaim {
  private readonly _id: ClaimId;
  private readonly _timestamp: Timestamp;
  private readonly _description?: string;
  private readonly _data: NumericData | ClaimPointer;
  private readonly _proof?: ProofData;
  private readonly _aggregation?: NumericAggregation;

  private constructor(
    id: ClaimId,
    timestamp: Timestamp,
    data: NumericData | ClaimPointer,
    description?: string,
    proof?: ProofData,
    aggregation?: NumericAggregation
  ) {
    this._id = id;
    this._timestamp = timestamp;
    this._data = data;
    this._description = description;
    this._proof = proof;
    this._aggregation = aggregation;
  }

  /**
   * Create an inline numeric claim from an externally signed claim.
   * 
   * Inline claims have a predefined structure (numeric data) and contain both
   * the data and the proof for it.
   * 
   * @example
   * ```typescript
   * // External party creates and signs a claim
   * const claimContent = createNumericClaim({
   *   id: 'eth_balance',
   *   value: 600000,
   *   unit: 'USDC'
   * });
   * const proof = signClaim(claimContent, custodianPrivateKey);
   * 
   * // Protocol receives and wraps the signed claim
   * const claim = NumericClaim.inline({
   *   claim: claimContent,
   *   proof: proof
   * });
   * ```
   */
  static inline(options: InlineNumericClaimOptions): NumericClaim {
    const { claim, proof } = options;
    
    const data: NumericData = {
      value: claim.value,
      unit: claim.unit,
      asset: claim.asset,
    };

    return new NumericClaim(
      claim.id,
      claim.timestamp,
      data,
      claim.description,
      proof,
      undefined
    );
  }

  /**
   * Create a source-backed numeric claim (pointer to object claim).
   * 
   * @example
   * ```typescript
   * const claim = NumericClaim.sourceBacked({
   *   id: 'cex_assets',
   *   dataPointer: 'cex_snapshot_001#/accounts/0/balance',
   *   description: 'CEX balance from snapshot'
   * });
   * ```
   */
  static sourceBacked(options: SourceBackedNumericClaimOptions): NumericClaim {
    return new NumericClaim(
      options.id,
      options.timestamp ?? new Date().toISOString(),
      options.dataPointer,
      options.description,
      undefined,
      undefined
    );
  }

  /**
   * Create an aggregated numeric claim.
   * Value will be computed when the claim is resolved in a DAG.
   * 
   * @example
   * ```typescript
   * const claim = NumericClaim.aggregated({
   *   id: 'net_position',
   *   data: { unit: 'USD', value: 0 },  // value will be computed
   *   aggregation: {
   *     function: 'subtract',
   *     operands: ['assets', 'liabilities']
   *   }
   * });
   * ```
   */
  static aggregated(options: AggregatedNumericClaimOptions): NumericClaim {
    if (!options.aggregation) {
      throw new Error('Aggregated claim must have an aggregation');
    }
    if (options.aggregation.operands.length === 0) {
      throw new Error('Aggregation must have at least one operand');
    }
    
    return new NumericClaim(
      options.id,
      options.timestamp ?? new Date().toISOString(),
      options.data,
      options.description,
      undefined,
      options.aggregation
    );
  }

  /** Unique identifier for this claim */
  get id(): ClaimId {
    return this._id;
  }

  /** Timestamp of the claim */
  get timestamp(): Timestamp {
    return this._timestamp;
  }

  /** Human-readable description */
  get description(): string | undefined {
    return this._description;
  }

  /** Check if this is an inline claim (predefined structure with proof) */
  get isInline(): boolean {
    return this._proof !== undefined;
  }

  /** Check if this is a source-backed (pointer) claim */
  get isSourceBacked(): boolean {
    return isClaimPointer(this._data);
  }

  /** Check if this is an aggregated claim */
  get isAggregated(): boolean {
    return this._aggregation !== undefined;
  }

  /** Get the proof (only for inline claims) */
  get proof(): ProofData | undefined {
    return this._proof;
  }

  /** Get the aggregation (only for aggregated claims) */
  get aggregation(): NumericAggregation | undefined {
    return this._aggregation;
  }

  /** Get the data (either NumericData or pointer string) */
  get data(): NumericData | ClaimPointer {
    return this._data;
  }

  /** Get IDs of all claims this claim depends on (including nested aggregations) */
  get dependencies(): ClaimId[] {
    if (!this._aggregation) return [];
    return getReferencedClaimIds(this._aggregation);
  }

  /** 
   * Get the value (for inline data or after DAG resolution)
   * Returns undefined for unresolved aggregated claims or unresolved pointer claims
   */
  get value(): number | undefined {
    if (isNumericData(this._data)) {
      return this._data.value;
    }
    // For pointer claims, value needs to be resolved by the DAG
    return undefined;
  }

  /**
   * Check if the claim has a resolved value
   */
  get isResolved(): boolean {
    return this.value !== undefined;
  }

  /** Primitive claims are leaf nodes: inline or source-backed (not aggregated) */
  get isPrimitive(): boolean {
    return this.isInline || this.isSourceBacked;
  }

  /** Composite claims are aggregated claims */
  get isComposite(): boolean {
    return this.isAggregated;
  }

  /**
   * Set the computed value (used by DAG resolver)
   * Works for aggregated claims (sets computed value) and source-backed claims (resolves pointer)
   * @internal
   */
  _setComputedValue(value: number): void {
    if (this.isAggregated) {
      // For aggregated claims, update the data object with computed value
      if (!isNumericData(this._data)) {
        throw new Error('Aggregated claim must have NumericData');
      }
      (this._data as NumericData).value = value;
    } else if (this.isSourceBacked) {
      // For source-backed claims, we need to replace the pointer with resolved data
      // This will be handled by storing the resolved value separately
      // For now, we'll convert the pointer to NumericData
      if (isClaimPointer(this._data)) {
        // Store resolved value by replacing pointer with NumericData
        // Note: unit and asset info should come from the object claim resolution
        throw new Error('Source-backed claims should be resolved with full NumericData, not just a value');
      }
    } else {
      throw new Error('Cannot set computed value on inline claim');
    }
  }

  /**
   * Resolve a source-backed claim with data from an object claim
   * @internal
   */
  _resolveFromDataSource(data: NumericData): void {
    if (!this.isSourceBacked) {
      throw new Error('Can only resolve source-backed claims');
    }
    // Replace the pointer string with the resolved NumericData
    (this._data as any) = data;
  }

  /**
   * Export claim to data format for attestation
   */
  toData(): NumericClaimData {
    const claimData: NumericClaimData = {
      id: this._id,
      type: 'numeric',
      data: this._data,
      timestamp: this._timestamp,
    };

    if (this._description) {
      claimData.description = this._description;
    }

    if (this._proof) {
      claimData.proof = this._proof;
    }

    if (this._aggregation) {
      claimData.aggregation = this._aggregation;
    }

    return claimData;
  }
}
