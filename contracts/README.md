# SAVE Contracts

## Overview

On-chain registry system for managing attestations, verifications, and claims. Attestation/verification data is stored off-chain (IPFS), and content hashes are recorded on-chain with access control.

## Architecture

```
AbstractCreReceiver (abstract)
    └── SaveCreReceiverProxy ──forwards-calls-to──► SaveBaseRegistry
                                                        └── SaveRegistryWithClaim
```

## Contracts

### `SaveBaseRegistry`

**Path:** `src/save-base-registry/`

Core registry contract. Manages **Proofs**, each identified by a `proofId = sha256(proofName)` with a format (`SAVE`, `INLINE`, or `OBJECT`).

For each Proof:
- **One attestor** (authorized by owner) can submit an attestation hash (IPFS CID).
- **Up to 16 verifiers** (authorized by owner) can submit verification hashes against the latest attestation.
- When a new attestation is set, all previous verifications are cleared.
- Revoking an attestor or removing a proof clears all associated data.

Uses `Ownable2Step` for ownership. Provides internal hooks (`_afterSetAttestation`, `_afterRemoveProof`, etc.) for extensibility.

### `SaveRegistryWithClaim`

**Path:** `src/save-registry-with-claim/`

Extends `SaveBaseRegistry` with **claim management**. Claims are typed, provider-scoped data entries attached to a Proof.

- Owner authorizes **claim providers** per `(proofId, claimType)` pair (max 16 authorizations per proof).
- Claim types are identified by `claimTypeId = sha256(claimTypeName)`.
- Each provider can hold one claim per type per proof; submitting a new one auto-replaces the old one.
- Removing a proof or revoking a provider cleans up all associated claims and authorizations.

### `SaveCreReceiverProxy`

**Path:** `src/save-cre-receiver-proxy/`

Proxy that receives **Chainlink CRE (DON) consensus reports** and forwards `setAttestation` / `setVerification` calls to the registry.

- Routes calls based on function selector in the report payload.
- Supports multiple workflow configurations (workflow ID, forwarder, author, name).
- Workflow metadata validation can be toggled via `isReportWriteSecured` (immutable at deploy).
- Owner can update the target registry address and workflow configs at runtime.

### `AbstractCreReceiver`

**Path:** `src/abstracts/`

Abstract base for Chainlink CRE report receivers. Implements `IReceiver.onReport`:

- Decodes workflow metadata (ID, owner, name) from raw bytes.
- Validates forwarder address, workflow author, and workflow name against stored config.
- Delegates report processing to `_processReport()` (implemented by subclasses).
- Supports ERC-165 introspection.

## Data Model

### Proof

The top-level entity. Created by the contract owner.

- **ID:** `proofId = sha256(proofName)` — deterministic, derived from a human-readable name.
- **Format:** One of `SAVE` (0), `INLINE` (1), or `OBJECT` (2). Describes the structure of the off-chain data pointed to by attestation/verification hashes.
- **Lifecycle:** `addProof` → configure attestor/verifiers/claim providers → receive data → `removeProof` (cascading delete of all associated data).

Each Proof has its own independent access control lists for attestors, verifiers, and claim providers.

### Attestation

A content hash (e.g. IPFS CID) representing an attestor's signed statement about a Proof.

- **Cardinality:** One attestation per Proof at a time onchain (latest wins). Setting a new attestation replaces the previous one. History can be maintained using offchain indexing.
- **Access:** Exactly one authorized attestor per Proof (set by owner via `setAttestor`).
- **On-chain struct:**

```solidity
struct AttestationData {
    bytes32 attestationHash;  // IPFS CID of the attestation payload
    address attestor;         // address that submitted it
    uint48  timestamp;        // block.timestamp when set
}
```

- **Invalidation:** Cleared when the attestor is revoked or the Proof is removed. Setting a new attestation also clears all existing verifications (since they were for the old attestation).

### Verification

A content hash representing an independent verifier's confirmation (or challenge) of the latest attestation.

- **Cardinality:** Up to 16 verifiers per Proof. Each verifier holds one verification at a time (can be overridden).
- **Access:** Authorized by owner via `authorizeVerifiers`.
- **Race-condition protection:** `setVerification` requires an `expectedAttestationHash` parameter — the call reverts if the attestation changed between the verifier reading it and submitting the verification.
- **On-chain struct:**

```solidity
struct VerificationData {
    bytes32 verificationHash;  // IPFS CID of the verification payload
    address verifier;          // address that submitted it
    uint48  timestamp;         // block.timestamp when set
}
```

- **Invalidation:** All verifications for a Proof are cleared when:
  - A new attestation is set (verifications are for a specific attestation).
  - The attestor is revoked (attestation is deleted).
  - The Proof is removed.
  - Individual verifier revocation deletes that verifier's verification only.

### Claim

A typed, provider-scoped data entry attached to a Proof. They are a data input for generating attestations. Claims exist only in `SaveRegistryWithClaim`.

- **Claim type:** Identified by `claimTypeId = sha256(claimTypeName)`. Types are registered implicitly on first provider authorization.
- **Authorization:** Granular per `(proofId, claimTypeId, claimProvider)`. A provider can be authorized for multiple claim types on the same Proof. Max 16 authorization slots per Proof.
- **Cardinality:** Each provider holds one claim per type per Proof. Submitting a new claim of the same type auto-replaces the previous one (swap in array, delete old data, gas refund).
- **Claim hashes must be globally unique** — the same hash cannot be reused across any Proof or provider.
- **On-chain struct:**

```solidity
struct Claim {
    bytes32 proofId;        // the Proof this claim belongs to
    address claimProvider;  // address that submitted it
    bytes32 claimTypeId;    // sha256 of the claim type name
    uint48  timestamp;      // block.timestamp when set
}
```

- **Invalidation:** Claims are cleared when:
  - The claim provider is revoked for that `(proofId, claimTypeId)`.
  - The Proof is removed (cascading delete of all claims and authorizations).

### Relationships & Flow

Claims are **inputs** to attestations — claim providers publish claims first, then the attestor consumes them to produce an attestation, which verifiers then independently verify.

```
1. Claim Providers publish claims
        │
        ▼
Proof (proofId)
├── M Claim Providers (max 16 authorization slots)
│   └── each provider × each authorized claimType → 1 Claim (latest per type)
│
2. Attestor consumes claims, produces attestation
│       │
│       ▼
├── 1 Attestor → 1 AttestationData (latest)
│
3. Verifiers independently verify the attestation
│       │
│       ▼
└── N Verifiers (max 16) → N VerificationData (one per verifier, for the latest attestation)
```

### Access Control Summary

| Role | Scope | Set by | Max per Proof |
|---|---|---|---|
| **Owner** | Contract-wide. Manages proofs, attestors, verifiers, claim providers. | `Ownable2Step` | 1 |
| **Attestor** | Per Proof. Submits attestation hashes. | Owner via `setAttestor` | 1 |
| **Verifier** | Per Proof. Submits verification hashes against latest attestation. | Owner via `authorizeVerifiers` | 16 |
| **Claim Provider** | Per (Proof, ClaimType). Submits claim hashes. | Owner via `authorizeClaimProvider` | 16 slots total |
