/**
 * ClaimDAG - Directed Acyclic Graph for claims
 * 
 * Manages the dependency graph between claims and handles
 * topological resolution of composite claims.
 */

import type { ClaimId, ClaimData, NumericData, ObjectClaimData, StructuredTextData } from '../types/index.js';
import { NumericClaim } from '../claims/numeric.js';
import { ObjectClaim } from '../claims/object.js';
import { executeNumericAggregation } from '../aggregation/numeric.js';
import { isClaimPointer, isObjectClaim } from '../types/claim.js';
import { extractFromStructuredText } from '../claims/structured-text.js';

/** Union type for all claim types */
type Claim = NumericClaim | ObjectClaim;

/**
 * ClaimDAG manages a directed acyclic graph of claims.
 * 
 * Features:
 * - Detects cycles during claim addition
 * - Resolves composite claims in topological order
 * - Validates all dependencies are satisfied
 */
export class ClaimDAG {
  private readonly claims: Map<ClaimId, Claim> = new Map();
  private readonly dependents: Map<ClaimId, Set<ClaimId>> = new Map();
  private resolved: boolean = false;

  /**
   * Add a claim to the DAG
   * @param claim - The claim to add
   * @throws If claim ID already exists or would create a cycle
   */
  addClaim(claim: Claim): void {
    if (this.resolved) {
      throw new Error('Cannot add claims after DAG has been resolved');
    }

    if (this.claims.has(claim.id)) {
      throw new Error(`Claim with ID ${claim.id} already exists`);
    }

    // For composite claims, check for cycles
    if (claim.isComposite) {
      // Temporarily add the claim to check for cycles
      this.claims.set(claim.id, claim);
      
      if (this.hasCycle(claim.id)) {
        this.claims.delete(claim.id);
        throw new Error(`Adding claim ${claim.id} would create a cycle`);
      }

      // Register as dependent of sub-claims
      for (const depId of claim.dependencies) {
        if (!this.dependents.has(depId)) {
          this.dependents.set(depId, new Set());
        }
        this.dependents.get(depId)!.add(claim.id);
      }
    } else {
      this.claims.set(claim.id, claim);
    }
  }

  /**
   * Get a claim by ID
   */
  getClaim(id: ClaimId): Claim | undefined {
    return this.claims.get(id);
  }

  /**
   * Get all claims in the DAG
   */
  getAllClaims(): Claim[] {
    return Array.from(this.claims.values());
  }

  /**
   * Get leaf (primitive) claims
   */
  getLeafClaims(): Claim[] {
    return this.getAllClaims().filter(c => c.isPrimitive);
  }

  /**
   * Get composite claims
   */
  getCompositeClaims(): Claim[] {
    return this.getAllClaims().filter(c => c.isComposite);
  }

  /**
   * Check if a claim has all its dependencies satisfied
   */
  hasDependenciesSatisfied(id: ClaimId): boolean {
    const claim = this.claims.get(id);
    if (!claim) return false;
    
    if (claim.isPrimitive) return true;
    
    return claim.dependencies.every(depId => {
      const dep = this.claims.get(depId);
      return dep !== undefined && dep.isResolved;
    });
  }

  /**
   * Resolve all composite claims by computing their values
   * from their dependencies in topological order.
   * 
   * Source-backed claims are resolved by looking up object claims in the DAG.
   */
  resolve(): void {
    if (this.resolved) {
      return;
    }

    // Build object claim lookup map (for resolving pointers)
    const objectClaimMap = new Map<string, ObjectClaim>();
    for (const claim of this.claims.values()) {
      if (claim instanceof ObjectClaim) {
        objectClaimMap.set(claim.id, claim);
      }
    }

    // Validate all dependencies exist
    for (const claim of this.claims.values()) {
      if (claim.isComposite) {
        for (const depId of claim.dependencies) {
          if (!this.claims.has(depId)) {
            throw new Error(
              `Claim ${claim.id} depends on ${depId} which does not exist`
            );
          }
        }
      }
    }

    // Get topological order
    const order = this.topologicalSort();

    // Resolve claims in order
    const values = new Map<ClaimId, number>();

    for (const id of order) {
      const claim = this.claims.get(id)!;

      if (claim.isPrimitive) {
        // Handle inline claims (already have values with predefined structure)
        if (claim.isInline) {
          if (claim.value === undefined) {
            throw new Error(`Inline claim ${id} has no value`);
          }
          values.set(id, claim.value);
        }
        // Handle source-backed claims (need to resolve from object claim)
        else if (claim.isSourceBacked) {
          if (claim instanceof NumericClaim) {
            const pointer = claim.data;
            if (isClaimPointer(pointer)) {
              const resolvedData = this.resolvePointer(pointer, objectClaimMap);
              claim._resolveFromDataSource(resolvedData);
              values.set(id, resolvedData.value);
            } else {
              throw new Error(`Claim ${id} is marked as source-backed but data is not a pointer`);
            }
          }
        }
      } else {
        // Composite claims need computation
        if (claim instanceof NumericClaim && claim.aggregation) {
          const computedValue = executeNumericAggregation(
            claim.aggregation,
            values
          );
          claim._setComputedValue(computedValue);
          values.set(id, computedValue);
        }
      }
    }

    this.resolved = true;
  }

  /**
   * Resolve a pointer string to numeric data from an object claim
   * @param pointer - Pointer string in format:
   *   - JSON: "claimId#/json/pointer/path"
   *   - Structured text: "claimId#line:N", "claimId#char:START-END", "claimId#lines:START-END"
   * @param objectClaimMap - Map of object claim IDs to ObjectClaim instances
   * @returns The resolved NumericData
   */
  private resolvePointer(pointer: string, objectClaimMap: Map<string, ObjectClaim>): NumericData {
    const [claimId, pointerPath] = pointer.split('#');
    
    if (!claimId || !pointerPath) {
      throw new Error(`Invalid pointer format: ${pointer}. Expected "claimId#path"`);
    }

    const objectClaim = objectClaimMap.get(claimId);
    if (!objectClaim) {
      throw new Error(`Object claim ${claimId} not found for pointer ${pointer}`);
    }

    // Dispatch to appropriate resolver based on pointer type
    if (pointerPath.startsWith('/')) {
      return this.resolveJsonPointer(objectClaim, pointerPath, pointer);
    } else {
      return this.resolveStructuredTextPointer(objectClaim, pointerPath, pointer);
    }
  }

  /**
   * Resolve a JSON Pointer (RFC 6901) to numeric data
   * @param objectClaim - The object claim containing the data
   * @param pointerPath - JSON Pointer path (e.g., "/accounts/0/balance")
   * @param fullPointer - Full pointer string for error messages
   * @returns The resolved NumericData
   */
  private resolveJsonPointer(
    objectClaim: ObjectClaim,
    pointerPath: string,
    fullPointer: string
  ): NumericData {
    const value = this.getValueByJsonPointer(objectClaim.data, pointerPath);
    
    if (typeof value !== 'object' || value === null) {
      throw new Error(`Pointer ${fullPointer} does not resolve to an object`);
    }

    const numericData = value as any;
    if (typeof numericData.value !== 'number' || typeof numericData.unit !== 'string') {
      throw new Error(`Pointer ${fullPointer} does not resolve to valid NumericData (missing value or unit)`);
    }

    return {
      value: numericData.value,
      unit: numericData.unit,
      asset: numericData.asset
    };
  }

  /**
   * Resolve a structured text pointer to numeric data
   * @param objectClaim - The object claim containing structured text
   * @param pointerPath - Structured text pointer (e.g., "line:4", "char:10-20", "lines:4-6")
   * @param fullPointer - Full pointer string for error messages
   * @returns The resolved NumericData
   */
  private resolveStructuredTextPointer(
    objectClaim: ObjectClaim,
    pointerPath: string,
    fullPointer: string
  ): NumericData {
    if (objectClaim.format !== 'structured-text') {
      throw new Error(`Structured text pointer used on non-structured-text claim: ${fullPointer}`);
    }

    const structData = objectClaim.data as StructuredTextData;
    const lineContent = extractFromStructuredText(structData, pointerPath) as string;
    
    // Parse the line to extract numeric value
    // Expected format: "Key: Value"
    const colonIndex = lineContent.indexOf(':');
    if (colonIndex === -1) {
      throw new Error(`Cannot parse value from line: ${lineContent}`);
    }

    const valueStr = lineContent.substring(colonIndex + 1).trim();
    
    // Remove commas and parse as number
    const cleanedValue = valueStr.replace(/,/g, '');
    const numericValue = parseFloat(cleanedValue);
    
    if (isNaN(numericValue)) {
      throw new Error(`Cannot parse numeric value from: ${valueStr}`);
    }

    // For structured text, we assume USD as default unit
    // In a real implementation, you might want to parse this from the text as well
    return {
      value: numericValue,
      unit: 'USD',
    };
  }

  /**
   * Get value from an object using JSON Pointer (RFC 6901)
   * @param obj - The object to query
   * @param pointer - JSON Pointer string (e.g., "/accounts/0/balance")
   * @returns The value at the pointer path
   */
  private getValueByJsonPointer(obj: any, pointer: string): any {
    if (pointer === '') return obj;
    if (!pointer.startsWith('/')) {
      throw new Error(`JSON Pointer must start with /: ${pointer}`);
    }

    const parts = pointer.slice(1).split('/').map(part => 
      // Unescape JSON Pointer special characters
      part.replace(/~1/g, '/').replace(/~0/g, '~')
    );

    let current = obj;
    for (const part of parts) {
      if (current === null || current === undefined) {
        throw new Error(`Cannot resolve pointer ${pointer}: path not found`);
      }
      current = current[part];
    }

    return current;
  }

  /**
   * Check if the DAG has been resolved
   */
  isResolved(): boolean {
    return this.resolved;
  }

  /**
   * Export all claims to data format
   * @throws If DAG has not been resolved
   */
  toClaimData(): ClaimData[] {
    if (!this.resolved) {
      throw new Error('DAG must be resolved before exporting');
    }

    return this.getAllClaims().map(claim => claim.toData());
  }

  /**
   * Perform topological sort using Kahn's algorithm
   * @returns Claim IDs in topological order (dependencies before dependents)
   */
  private topologicalSort(): ClaimId[] {
    const inDegree = new Map<ClaimId, number>();
    const adjacency = new Map<ClaimId, ClaimId[]>();

    // Initialize
    for (const [id, claim] of this.claims) {
      inDegree.set(id, 0);
      adjacency.set(id, []);
    }

    // Build adjacency list and calculate in-degrees
    for (const [id, claim] of this.claims) {
      if (claim.isComposite && 'dependencies' in claim) {
        for (const depId of claim.dependencies) {
          adjacency.get(depId)!.push(id);
          inDegree.set(id, inDegree.get(id)! + 1);
        }
      }
    }

    // Start with nodes that have no dependencies
    const queue: ClaimId[] = [];
    for (const [id, degree] of inDegree) {
      if (degree === 0) {
        queue.push(id);
      }
    }

    const result: ClaimId[] = [];

    while (queue.length > 0) {
      const current = queue.shift()!;
      result.push(current);

      for (const dependent of adjacency.get(current)!) {
        const newDegree = inDegree.get(dependent)! - 1;
        inDegree.set(dependent, newDegree);
        if (newDegree === 0) {
          queue.push(dependent);
        }
      }
    }

    if (result.length !== this.claims.size) {
      throw new Error('Cycle detected in claim DAG');
    }

    return result;
  }

  /**
   * Check if adding the given claim creates a cycle
   * Uses DFS to detect back edges
   */
  private hasCycle(startId: ClaimId): boolean {
    const visited = new Set<ClaimId>();
    const recursionStack = new Set<ClaimId>();

    const dfs = (id: ClaimId): boolean => {
      visited.add(id);
      recursionStack.add(id);

      const claim = this.claims.get(id);
      if (claim?.isComposite && 'dependencies' in claim) {
        for (const depId of claim.dependencies) {
          if (!visited.has(depId)) {
            // Dependency might not exist yet, which is fine
            if (this.claims.has(depId) && dfs(depId)) {
              return true;
            }
          } else if (recursionStack.has(depId)) {
            return true;
          }
        }
      }

      recursionStack.delete(id);
      return false;
    };

    return dfs(startId);
  }
}

