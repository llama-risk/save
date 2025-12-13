# GPOR Claims, Aggregations, and Proofs

This document explains the three core concepts in GPOR attestations: **Claims**, **Aggregations**, and **Proofs**.

## Table of Contents

- [Overview](#overview)
- [Claims](#claims)
  - [Numeric Claims](#numeric-claims)
  - [Three Types of Claims](#three-types-of-claims)
- [DataSources](#datasources)
- [Aggregations](#aggregations)
- [Proofs](#proofs)
- [Complete Examples](#complete-examples)

---

## Overview

A GPOR attestation is a cryptographically signed document containing:
- **Claims**: Assertions about verifiable facts (e.g., "balance is 500,000 USD")
- **Proofs**: Evidence backing each claim
- **Aggregations**: Functions that compute claim values from other claims

---

## Claims

A **claim** is a standardized assertion about a verifiable fact. Currently, GPOR supports **numeric claims** (quantitative assertions with value + unit).

### Numeric Claims

All numeric claims have this base structure:

```json
{
  "id": "unique_claim_id",
  "type": "numeric",
  "data": { ... },  // or pointer string
  "timestamp": "2025-11-14T12:00:00Z",
  "description": "Human-readable description"
}
```

The `data` field contains either:
- **Inline data** (`{ value, unit, asset? }`) for inline or aggregated claims
- **Pointer string** (`"claimId#/json/pointer"`) for source-backed claims

---

### Three Types of Claims

GPOR supports three types of claims, distinguished by **how they're proven/computed**:

#### 1. Inline Claims (predefined structure + proof)

These are self-contained claims with a predefined structure (e.g., numeric claims) that contain both the data and an external proof (signature, zk_proof, etc.). The attestor can enforce the structure.

**Structure:**
```json
{
  "id": "manual_liability",
  "type": "numeric",
  "data": {
    "value": 200000,
    "unit": "USD",
    "asset": {
      "address": "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
      "chainId": 1
    }
  },
  "timestamp": "2025-11-14T12:00:00Z",
  "description": "Manually attested liability",
  "proof": {
    "trustModel": "reputational",
    "mechanism": "signature",
    "algorithm": "ECDSA_secp256k1",
    "signerPublicKey": "0x...",
    "signerIdentity": "Auditor Inc",
    "signature": "0x..."
  }
}
```

**Use cases:**
- Manual attestations from custodians, auditors
- Values signed by trusted parties
- Individual measurements/observations with enforced structure

---

#### 2. Source-Backed Claims (pointer to object claim)

These claims reference data in an **object claim** via a pointer. Many different source-backed claims can reference the same object. The proof comes from the object claim, not the individual numeric claim.

**Structure:**
```json
{
  "id": "cex_assets",
  "type": "numeric",
  "data": "cex_snapshot_001#/accounts/0/balance",
  "timestamp": "2025-11-14T12:00:00Z",
  "description": "CEX balance from snapshot"
}
```

**Pointer format:** `claimId#/json/pointer/path`
- `claimId`: ID of the object claim in the attestation's `claims` array
- `#`: Separator (URI fragment syntax)
- `/json/pointer/path`: JSON Pointer (RFC 6901) path into the object claim's `data`

**Example pointer resolution:**

Given object claim:
```json
{
  "id": "cex_snapshot_001",
  "data": {
    "accounts": [
      {
        "balance": { "value": 500000, "unit": "USD" }
      }
    ]
  }
}
```

Pointer `"cex_snapshot_001#/accounts/0/balance"` resolves to:
```json
{ "value": 500000, "unit": "USD" }
```

**Use cases:**
- Multiple claims from one proven payload (e.g., CEX snapshot, email, API response)
- Sharing a single proof across many values
- Reference external data without duplication

---

#### 3. Aggregated Claims (computed from other claims)

These claims compute their value from other claims using aggregation functions. They can combine inline and source-backed claims.

**Structure:**
```json
{
  "id": "net_position",
  "type": "numeric",
  "data": {
    "value": 300000,
    "unit": "USD"
  },
  "timestamp": "2025-11-14T12:00:00Z",
  "description": "Net position (assets - liabilities)",
  "aggregation": {
    "function": "subtract",
    "operands": ["total_assets", "total_liabilities"]
  }
}
```

**Verification rules:**
- Resolve all operand claims
- Check all operands have the same `unit` as declared in `data.unit`
- If `asset` is present, all operands must have the same `asset` (or none)
- Compute `data.value` using the aggregation function
- Verify computed value matches the declared `data.value`

**Use cases:**
- Computing totals, nets, ratios from inline and source-backed claims
- Combining values from multiple sources
- Transparent on-chain calculations

---

## Object Claims (Type: "object")

**Object claims** are proven data containers that other claims can reference. They allow you to:
- Share a single proof across many values
- Store complex structured data (JSON)
- Reference external payloads (emails, API responses, snapshots)

**Key constraint:** Object claims are ALWAYS leaf nodes - they cannot contain pointers or aggregations.

### Object Claim Structure

```json
{
  "id": "cex_snapshot_001",
  "type": "object",
  "data": {
    "accounts": [
      {
        "id": "acct_1",
        "balance": {
          "value": 500000,
          "unit": "USD"
        }
      }
    ]
  },
  "schemaId": "https://schemas.gpor.xyz/cex-snapshot-v1.json",
  "schemaHash": "0xabc123...",
  "timestamp": "2025-11-14T12:00:00Z",
  "description": "CEX balance snapshot",
  "proof": {
    "trustModel": "computation",
    "mechanism": "cre_workflow",
    "workflowId": "...",
    "executionAttestation": "0x..."
  }
}
```

### Schema and Validation

Both `schemaId` and `schemaHash` are **required** for object claims to ensure security and interoperability.

- **`schemaId`** (required): URI identifying the data structure
  - Tells verifiers what the data means
  - References a JSON Schema for validation
  - Example: `"https://schemas.gpor.xyz/cex-snapshot-v1.json"`

- **`schemaHash`** (required): Hash of the exact schema version
  - Prevents schema drift attacks
  - Allows verifiers to pin specific schema versions
  - Example: `"0xabc123def456..."`

**Why required?** Without `schemaId` and `schemaHash`:
- Verifiers cannot validate data structure
- Schema drift attacks become possible
- Source-backed claims may resolve to wrong types
- Ecosystem interoperability breaks down

- **`data`**: Arbitrary JSON payload
  - Structure defined by `schemaId`
  - Stored as-is (no normalization)
  - Can contain nested objects, arrays, etc.

### DataSource vs Inline Claims

| Aspect | DataSource + Claims | Inline Claims |
|--------|-------------------|---------------|
| **Proof overhead** | One proof, many claims | One proof per claim |
| **Duplication** | No duplication | May duplicate units/metadata |
| **Flexibility** | Complex structures, pointers | Simple, self-contained |
| **Use case** | Bulk data (snapshots, emails) | Individual values |

---

## Aggregations

Aggregations compute claim values from other claims using mathematical functions.

### Supported Functions

#### `sum`
Adds multiple operands together.

```json
{
  "function": "sum",
  "operands": ["claim_1", "claim_2", "claim_3"]
}
```

**Requirements:**
- All operands must have the same `unit`
- Result inherits the unit

---

#### `subtract`
Subtracts one operand from another.

```json
{
  "function": "subtract",
  "operands": ["minuend", "subtrahend"]
}
```

**Requirements:**
- Exactly 2 operands
- Both must have the same `unit`
- Result inherits the unit

---

#### Nested Aggregations

Aggregations can reference other aggregated claims, creating a Directed Acyclic Graph (DAG):

```json
{
  "function": "sum",
  "operands": [
    {
      "function": "subtract",
      "operands": ["onchain_assets", "onchain_liabilities"]
    },
    {
      "function": "subtract",
      "operands": ["cex_assets", "cex_liabilities"]
    }
  ]
}
```

**Verification:**
- GPOR resolves the DAG in topological order
- Detects and rejects cycles
- Ensures all dependencies are resolved before computing a value

---

## Proofs

Proofs provide evidence that a claim is valid. GPOR organizes proofs using a **dual taxonomy**:

### Trust Model + Mechanism

- **Trust model** (`trustModel`): What you ultimately trust for correctness
- **Mechanism** (`mechanism`): How the claim is evidenced/verified

Trust models and mechanisms are composed together. The trust model is informational, but should make sense with respect to the mechanism, whereas the actual mechanism used implies different proof fields that must match the indicated mechanism. 

### Trust Models

| Trust model | What you trust |
|-------------|----------------|
| **reputational** | A specific identity's assertion |
| **mathematical** | Mathematical verification |
| **computation** | An execution environment or process |

### Mechanisms

Mechanisms describe **how** a claim is evidenced or verified, independent of what you ultimately trust.

| Mechanism | Description |
|-----------|-------------|
| **signature** | Cryptographic signatures (ECDSA, Ed25519, BLS) |
| **multisig** | Threshold signatures from multiple parties |
| **api** | Data retrieved from an API endpoint |
| **document** | Certified or signed documents |
| **zk_proof** | Zero-knowledge proofs (Groth16, PLONK, STARKs) |
| **merkle_inclusion** | Merkle tree inclusion proofs |
| **state_proof** | Blockchain state/storage proofs |
| **range_proof** | Range proofs (Bulletproofs) for confidential values |
| **tee** | Trusted Execution Environment attestations (SGX, Nitro, SEV) |
| **cre_workflow** | Confidential Reproducible Execution workflow receipts |
| **on_chain** | Smart contract execution with blockchain consensus |

### Proof Structure Examples

Proofs combine a `trustModel` (what you trust) with a `mechanism` (how it's verified):

#### Example 1: Signature + Reputational Trust
```json
{
  "trustModel": "reputational",
  "mechanism": "signature",
  "algorithm": "ECDSA_secp256k1",
  "signerPublicKey": "0x...",
  "signerIdentity": "Custodian Inc",
  "publicKeySource": "https://custodian.example/.well-known/gpor-keys.json",
  "signature": "0x..."
}
```
*Trust assumption: The identity "Custodian Inc" is honest and accurate.*

#### Example 2: ZK Proof + Mathematical Trust
```json
{
  "trustModel": "mathematical",
  "mechanism": "zk_proof",
  "proofSystem": "Groth16",
  "verifierContract": "0x...",
  "verifierChainId": 1,
  "proofBytes": "0x...",
  "publicInputs": "0x..."
}
```
*Trust assumption: The mathematics of the proof system are sound.*

#### Example 3: CRE Workflow + Computation Trust
```json
{
  "trustModel": "computation",
  "mechanism": "cre_workflow",
  "workflowId": "00057ba9...",
  "executionAttestation": "0x...",
  "workflowSource": "https://github.com/org/workflows/blob/v1.0.0/balance.yaml"
}
```
*Trust assumption: The execution environment correctly ran the workflow.*

---

## Complete Examples

### Example 1: Simple Proof-Backed Claims

```json
{
  "metadata": { ... },
  "claims": [
    {
      "id": "eth_balance",
      "type": "numeric",
      "data": {
        "value": 600000,
        "unit": "USDC",
        "asset": {
          "address": "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
          "chainId": 1
        }
      },
      "timestamp": "2025-11-14T12:00:00Z",
      "proof": {
        "trustModel": "reputational",
        "mechanism": "signature",
        "signerIdentity": "Custodian A",
        ...
      }
    }
  ],
  "signature": { ... }
}
```

---

### Example 2: Object Claim with Multiple References

```json
{
  "metadata": { ... },
  "claims": [
    {
      "id": "cex_snapshot",
      "type": "object",
      "data": {
        "accounts": [
          {
            "assets": { "value": 500000, "unit": "USD" },
            "liabilities": { "value": 100000, "unit": "USD" }
          }
        ]
      },
      "schemaId": "https://schemas.gpor.xyz/cex-snapshot-v1",
      "schemaHash": "0xabc123...",
      "timestamp": "2025-11-14T12:00:00Z",
      "description": "CEX balance snapshot",
      "proof": {
        "trustModel": "computation",
        "mechanism": "cre_workflow",
        ...
      }
    },
    {
      "id": "cex_assets",
      "type": "numeric",
      "data": "cex_snapshot#/accounts/0/assets",
      "timestamp": "2025-11-14T12:00:00Z"
    },
    {
      "id": "cex_liabilities",
      "type": "numeric",
      "data": "cex_snapshot#/accounts/0/liabilities",
      "timestamp": "2025-11-14T12:00:00Z"
    },
    {
      "id": "cex_net",
      "type": "numeric",
      "data": {
        "value": 400000,
        "unit": "USD"
      },
      "timestamp": "2025-11-14T12:00:00Z",
      "aggregation": {
        "function": "subtract",
        "operands": ["cex_assets", "cex_liabilities"]
      }
    }
  ],
  "signature": { ... }
}
```

---

### Example 3: Complex Aggregation DAG

```json
{
  "metadata": { ... },
  "claims": [
    {
      "id": "onchain_assets",
      "type": "numeric",
      "data": { "value": 800000, "unit": "USD" },
      "proof": { ... }
    },
    {
      "id": "onchain_liabilities",
      "type": "numeric",
      "data": { "value": 200000, "unit": "USD" },
      "proof": { ... }
    },
    {
      "id": "cex_assets",
      "type": "numeric",
      "data": { "value": 500000, "unit": "USD" },
      "proof": { ... }
    },
    {
      "id": "cex_liabilities",
      "type": "numeric",
      "data": { "value": 100000, "unit": "USD" },
      "proof": { ... }
    },
    {
      "id": "onchain_net",
      "type": "numeric",
      "data": { "value": 600000, "unit": "USD" },
      "aggregation": {
        "function": "subtract",
        "operands": ["onchain_assets", "onchain_liabilities"]
      }
    },
    {
      "id": "cex_net",
      "type": "numeric",
      "data": { "value": 400000, "unit": "USD" },
      "aggregation": {
        "function": "subtract",
        "operands": ["cex_assets", "cex_liabilities"]
      }
    },
    {
      "id": "total_net_position",
      "type": "numeric",
      "data": { "value": 1000000, "unit": "USD" },
      "aggregation": {
        "function": "sum",
        "operands": ["onchain_net", "cex_net"]
      }
    }
  ],
  "signature": { ... }
}
```

**Dependency graph:**
```
onchain_assets ─┐
                ├─> onchain_net ─┐
onchain_liabs  ─┘                 │
                                  ├─> total_net_position
cex_assets ─────┐                 │
                ├─> cex_net ──────┘
cex_liabs ──────┘
```

---

## Best Practices

### When to use each claim type

**Inline:**
- Simple, self-contained values
- Claims created by the attestor
- Attestor has control over the external party creating the claim

**Source-backed:**
- Bulk data from a single source
- Lack of control over external party creating the claim
- API responses, CEX snapshots, emails
- When many values share one proof

**Aggregated:**
- Computing totals, nets, ratios
- When relationships between values matter
- Arbitrary complex claims

---

## Future Extensions

GPOR is designed to be extensible. Planned claim types:

- **`boolean`**: True/false assertions (e.g., compliance checks)
- **`string`**: Text/identifier claims
- **`address`**: Wallet/contract references

All follow the same three-type pattern: inline, source-backed, or aggregated.
