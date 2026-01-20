/**
 * Object claims for GPOR
 * 
 * Object claims are proven data containers that other claims can reference.
 * They are ALWAYS leaf nodes in the DAG:
 * - MUST have inline data (JSON or structured text)
 * - MUST have a proof
 * - CANNOT have aggregation
 * - CANNOT contain pointers
 */

import type { ClaimId, Timestamp } from '../types/common.js';
import type { ObjectClaimData } from '../types/claim.js';
import type { ProofData } from '../types/proof.js';
import type {
  ObjectClaimFormat,
  StructuredTextData,
  StructuredTextTemplate,
} from '../types/object-format.js';
import {
  parseStructuredText,
  validateStructuredText,
  extractFromStructuredText,
  createStructuredTextAccessor,
} from './structured-text.js';

/** Options for creating an object claim with JSON data */
export interface ObjectClaimOptions {
  /** Unique identifier for the claim */
  id: ClaimId;
  /** Format (defaults to 'json') */
  format?: 'json';
  /** Arbitrary JSON data */
  data: Record<string, unknown>;
  /** Schema ID for validation (required) */
  schemaId: string;
  /** Hash of the schema for version pinning (required) */
  schemaHash: string;
  /** Human-readable description */
  description?: string;
  /** Timestamp (defaults to current time) */
  timestamp?: Timestamp;
  /** Proof attesting to this data (required) */
  proof: ProofData;
}

/** Options for creating an object claim with structured text */
export interface StructuredTextClaimOptions {
  /** Unique identifier for the claim */
  id: ClaimId;
  /** Format must be 'structured-text' */
  format: 'structured-text';
  /** Raw text content to parse */
  rawText: string;
  /** Template for validation */
  template: StructuredTextTemplate;
  /** Schema ID for validation (required) */
  schemaId: string;
  /** Hash of the schema for version pinning (required) */
  schemaHash: string;
  /** Human-readable description */
  description?: string;
  /** Timestamp (defaults to current time) */
  timestamp?: Timestamp;
  /** Proof attesting to this data (required) */
  proof: ProofData;
}

/**
 * ObjectClaim represents a proven data container.
 * 
 * Object claims serve as data sources that other claims can reference using ClaimPointers.
 * They are always leaf nodes in the dependency graph - they cannot aggregate or reference other claims.
 */
export class ObjectClaim {
  private readonly _id: ClaimId;
  private readonly _format: ObjectClaimFormat;
  private readonly _data: Record<string, unknown> | StructuredTextData;
  private readonly _schemaId: string;
  private readonly _schemaHash: string;
  private readonly _description?: string;
  private readonly _timestamp: Timestamp;
  private readonly _proof: ProofData;

  constructor(options: ObjectClaimOptions | StructuredTextClaimOptions) {
    this._id = options.id;
    this._schemaId = options.schemaId;
    this._schemaHash = options.schemaHash;
    this._description = options.description;
    this._timestamp = options.timestamp ?? new Date().toISOString();
    this._proof = options.proof;

    // Handle different formats
    if (options.format === 'structured-text') {
      // Parse and validate structured text
      const parsed = parseStructuredText(
        options.rawText,
        options.template
      );

      const validation = validateStructuredText(parsed, options.template);
      if (!validation.valid) {
        const errors = validation.errors.map(e => `${e.field}: ${e.message}`).join(', ');
        throw new Error(`Structured text validation failed: ${errors}`);
      }

      this._format = 'structured-text';
      this._data = parsed;
    } else {
      // JSON format (default)
      this._format = 'json';
      this._data = options.data;
    }

    // Validate that this is a leaf claim
    this.validateLeafNode();
  }

  /**
   * Validate that this is a proper leaf node (no aggregations or pointers)
   */
  private validateLeafNode(): void {
    // Object claims cannot contain pointers as values
    // This is a basic check - more thorough validation would recursively check all values
    if (this._format === 'json') {
      const dataStr = JSON.stringify(this._data);
      if (dataStr.includes('#/')) {
        console.warn(`Object claim ${this._id} may contain pointer-like strings. Object claims should not reference other claims.`);
      }
    }
    // Structured text is already validated in constructor
  }

  /** Get claim ID */
  get id(): ClaimId {
    return this._id;
  }

  /** Get format */
  get format(): ObjectClaimFormat {
    return this._format;
  }

  /** Get data */
  get data(): Record<string, unknown> | StructuredTextData {
    return this._data;
  }

  /** Get schema ID */
  get schemaId(): string {
    return this._schemaId;
  }

  /** Get schema hash */
  get schemaHash(): string {
    return this._schemaHash;
  }

  /** Get description */
  get description(): string | undefined {
    return this._description;
  }

  /** Get timestamp */
  get timestamp(): Timestamp {
    return this._timestamp;
  }

  /** Get proof */
  get proof(): ProofData {
    return this._proof;
  }

  /** Object claims are always leaf nodes */
  get isPrimitive(): boolean {
    return true;
  }

  /** Object claims cannot be composite */
  get isComposite(): boolean {
    return false;
  }

  /** Object claims are always resolved (they have inline data) */
  get isResolved(): boolean {
    return true;
  }

  /** Object claims have no dependencies (they're leaf nodes) */
  get dependencies(): string[] {
    return [];
  }

  /** Object claims don't have a numeric value */
  get value(): undefined {
    return undefined;
  }

  /** Object claims are not inline in the numeric claim sense (different structure) */
  get isInline(): boolean {
    return false;
  }

  /** Object claims are not source-backed */
  get isSourceBacked(): boolean {
    return false;
  }

  /** Object claims are not aggregated */
  get isAggregated(): boolean {
    return false;
  }

  /**
   * Check if this is a structured text claim
   */
  get isStructuredText(): boolean {
    return this._format === 'structured-text';
  }

  /**
   * Check if this is a JSON claim
   */
  get isJSON(): boolean {
    return this._format === 'json';
  }

  /**
   * Get structured text accessor (only for structured text claims)
   */
  getStructuredTextAccessor() {
    if (this._format !== 'structured-text') {
      throw new Error('Cannot get structured text accessor for non-structured-text claim');
    }
    return createStructuredTextAccessor(this._data as StructuredTextData);
  }

  /**
   * Extract value using a pointer (structured text only)
   * Supported formats: line:N, char:START-END, lines:START-END
   */
  extract(pointer: string): unknown {
    if (this._format === 'structured-text') {
      return extractFromStructuredText(this._data as StructuredTextData, pointer);
    } else {
      throw new Error('Extract only supported for structured-text format. For JSON, access data directly.');
    }
  }

  /**
   * Export claim to data format for attestation
   */
  toData(): ObjectClaimData {
    const claimData: ObjectClaimData = {
      id: this._id,
      type: 'object',
      format: this._format,
      data: this._data,
      timestamp: this._timestamp,
      schemaId: this._schemaId,
      schemaHash: this._schemaHash,
      proof: this._proof,
    };

    if (this._description) {
      claimData.description = this._description;
    }

    return claimData;
  }
}
