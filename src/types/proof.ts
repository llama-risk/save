/**
 * Proof types for GPOR
 * 
 * Proofs provide evidence that a claim's value is valid.
 *
 * GPOR separates:
 *
 * 1. **Trust model** (`trustModel`) - what you ultimately trust for correctness
 *    - `reputational`: Trust a specific identity's assertion (person, organization, API operator)
 *    - `mathematical`: Trust mathematical verification (ZK proofs, Merkle trees, state proofs)
 *    - `computation`: Trust an execution environment or process (TEE, CRE workflows, blockchain consensus)
 *
 * 2. **Assurance mechanism** (`mechanism`) - how the claim is evidenced / verified
 * 
 * @see README.md for the full proof hierarchy
 */

import type { HexString, SignatureAlgorithm } from './common.js';

// =============================================================================
// Trust Model (what you ultimately trust)
// =============================================================================

/** Canonical trust model */
export type TrustModel =
  | 'reputational'
  | 'mathematical'
  | 'computation';

// =============================================================================
// Assurance Mechanisms (how evidence is provided)
// =============================================================================

/** Mechanisms typically used with the reputational trust model */
export type ReputationalMechanism = 'signature' | 'multisig' | 'oracle' | 'api' | 'document';

/**
 * Signature proof - a trusted party signs the claim
 */
interface SignatureProofCommon {
  /** Algorithm used for the signature */
  algorithm: SignatureAlgorithm;
  /** Public key of the signer (used to verify signature) */
  signerPublicKey: HexString;
  /** URL where the public key can be independently verified */
  publicKeySource?: string;
  /** Human-readable identity of the signer */
  signerIdentity: string;
  /** The signature over the canonicalized claim */
  signature: HexString;
}

// =============================================================================
// Mathematical Proofs - Verifiable mathematical properties
// =============================================================================

/** Mechanisms typically used with the mathematical trust model */
export type MathematicalMechanism = 
  | 'zk_proof'           // Zero-knowledge proofs (Groth16, PLONK, STARKs)
  | 'merkle_inclusion'   // Merkle tree membership proofs
  | 'state_proof'        // Blockchain state proofs (Patricia trees, etc.)
  | 'range_proof'        // Bulletproofs, range proofs
  | 'polynomial_commitment'; // KZG, FRI commitments

// =============================================================================
// Computation Proofs - Verifiable execution / workflows
// =============================================================================

/** Mechanisms typically used with the computation trust model */
export type ComputationMechanism = 
  | 'tee'          // Trusted Execution Environments (SGX, Nitro, SEV)
  | 'cre_workflow' // Confidential Reproducible Execution workflows
  | 'on_chain';    // Smart contract execution (trust blockchain consensus)

/** TEE platforms */
export type TeePlatform = 'aws_nitro' | 'intel_sgx' | 'amd_sev';

/** Union of known mechanisms (used for tagging) */
export type ProofMechanism =
  | ReputationalMechanism
  | MathematicalMechanism
  | ComputationMechanism;

// =============================================================================
// Concrete Proof Types
// =============================================================================

export interface SignatureProofData extends SignatureProofCommon {
  trustModel: 'reputational';
  mechanism: 'signature';
}

// =============================================================================
// Union of All Proof Types
// =============================================================================

/** Union of all supported proof types (currently only signature is implemented) */
export type ProofData = SignatureProofData;

// =============================================================================
// Type Guards
// =============================================================================

/** Type guard for signature proof */
export function isSignatureProof(proof: ProofData): proof is SignatureProofData {
  return proof.trustModel === 'reputational' && proof.mechanism === 'signature';
}
