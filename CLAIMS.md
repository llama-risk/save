# SAVE Claims, Aggregations, and Proofs

This document explains the three core concepts in SAVE attestations: **Claims**, **Aggregations**, and **Proofs**.

## Table of Contents

- [Overview](#overview)
- [Claims](#claims)
  - [Data Types](#data-types)
  - [Three Claim Types](#three-claim-types)
- [Object Claims](#object-claims)
- [Aggregations](#aggregations)
- [Proofs](#proofs)
- [Complete Examples](#complete-examples)

---

## Overview

A SAVE attestation is a cryptographically signed document containing:
- **Claims**: Assertions about verifiable facts (e.g., "balance is 500,000 USD")
- **Proofs**: Evidence backing each claim
- **Aggregations**: Functions that compute claim values from other claims

Every claim has two discriminant fields:
- **`claimType`**: How the claim is proven/computed (`inline`, `source-backed`, or `aggregation`)
- **`dataType`**: What kind of data it holds (`numeric`, `string`, or `object`)

---

## Claims

A **claim** is a standardized assertion about a verifiable fact.

### Data Types

| `dataType` | Description | Supported `claimType` values |
|------------|-------------|------------------------------|
| `numeric` | Quantitative assertion (value + unit) | `inline`, `source-backed`, `aggregation` |
| `string` | Textual assertion with optional equality check | `inline`, `source-backed` |
| `object` | Proven data container (JSON or structured text) | `inline` only |

---

### Three Claim Types

#### 1. Inline Claims (`claimType: "inline"`)

Self-contained claims with data and an attached proof. The attestor controls the structure.

**Inline numeric claim:**
```json
{
  "id": "onchain_asset",
  "claimType": "inline",
  "dataType": "numeric",
  "data": {
    "value": 800000,
    "unit": "USD",
    "asset": {
      "address": "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
      "chainId": 1
    }
  },
  "proof": {
    "trustModel": "reputational",
    "mechanism": "signature",
    "algorithm": "ECDSA_secp256k1",
    "signerPublicKey": "0x...",
    "signerIdentity": "Custodian Inc",
    "signature": "0x..."
  },
  "description": "On-chain asset holdings"
}
```

**Inline string claim:**
```json
{
  "id": "wallet_label",
  "claimType": "inline",
  "dataType": "string",
  "data": {
    "value": "treasury-multisig"
  },
  "expectedValue": "treasury-multisig",
  "proof": { ... },
  "description": "Wallet label"
}
```

**Use cases:**
- Manual attestations from custodians, auditors
- Values signed by trusted parties
- Individual measurements/observations with enforced structure

---

#### 2. Source-Backed Claims (`claimType: "source-backed"`)

These claims reference data in an **object claim** via a pointer. The proof comes from the object claim, not the individual claim.

**Structure:**
```json
{
  "id": "cex_asset",
  "claimType": "source-backed",
  "dataType": "numeric",
  "pointer": "cex_snapshot_001#/accounts/0/balances/assets",
  "resolvedValue": 500000,
  "description": "CEX asset holdings from snapshot"
}
```

**Pointer format:** `claimId#/json/pointer/path`
- `claimId`: ID of the object claim in the attestation's `claims` array
- `#`: Separator (URI fragment syntax)
- `/json/pointer/path`: JSON Pointer (RFC 6901) path into the object claim's `data`

Additional pointer formats for structured-text object claims:
- Line: `claimId#line:5`
- Character range: `claimId#char:10-20`
- Line range: `claimId#lines:1-7`
- Mixed (JSON field containing structured text): `claimId#/field#line:5`

**Example pointer resolution:**

Given object claim:
```json
{
  "id": "cex_snapshot_001",
  "data": {
    "accounts": [
      {
        "balances": {
          "assets": { "value": 500000, "unit": "USD" }
        }
      }
    ]
  }
}
```

Pointer `"cex_snapshot_001#/accounts/0/balances/assets"` resolves to:
```json
{ "value": 500000, "unit": "USD" }
```

**Use cases:**
- Multiple claims from one proven payload (e.g., CEX snapshot, email, API response)
- Sharing a single proof across many values
- Reference external data without duplication

---

#### 3. Aggregated Claims (`claimType: "aggregation"`)

These claims compute their value from other claims using aggregation functions. The `resolvedValue` stores the computed result.

**Structure:**
```json
{
  "id": "net_position",
  "claimType": "aggregation",
  "dataType": "numeric",
  "aggregation": {
    "function": "subtract",
    "operands": ["total_assets", "total_liabilities"]
  },
  "resolvedValue": 300000,
  "description": "Net position (assets - liabilities)"
}
```

**Verification rules:**
- Resolve all operand claims (recursively for nested aggregations)
- Compute `resolvedValue` using the aggregation function
- Verify computed value matches the declared `resolvedValue`

**Use cases:**
- Computing totals, nets, ratios from inline and source-backed claims
- Combining values from multiple sources
- Transparent on-chain calculations

---

## Object Claims (`dataType: "object"`)

**Object claims** are proven data containers that other claims can reference. They allow you to:
- Share a single proof across many values
- Store complex structured data (JSON or structured text)
- Reference external payloads (emails, API responses, snapshots)

**Key constraint:** Object claims are ALWAYS leaf nodes — they are always `claimType: "inline"` and cannot contain pointers or aggregations.

### Object Claim Structure

```json
{
  "id": "cex_snapshot_001",
  "claimType": "inline",
  "dataType": "object",
  "format": "json",
  "data": {
    "accounts": [
      {
        "id": "protocol_account",
        "balances": {
          "assets": { "value": 500000, "unit": "USD" },
          "liabilities": { "value": 100000, "unit": "USD" }
        }
      }
    ],
    "timestamp": "2025-11-14T12:00:00Z",
    "provider": "ExampleCEX"
  },
  "proof": {
    "trustModel": "reputational",
    "mechanism": "signature",
    "algorithm": "ECDSA_secp256k1",
    "signerPublicKey": "0x...",
    "signerIdentity": "CEX Custodian - ExampleCEX Attestation Service",
    "signature": "0x..."
  },
  "description": "CEX balance snapshot verified by custodian"
}
```

### Data Formats

Object claims support two formats via the `format` field:

| Format | `data` type | Description |
|--------|------------|-------------|
| `json` | `Record<string, unknown>` | Arbitrary JSON payload |
| `structured-text` | `string` | Plain text addressable by line/char pointers |

### DataSource vs Inline Claims

| Aspect | Object + Source-Backed | Inline Claims |
|--------|------------------------|---------------|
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

---

#### `subtract`
Subtracts subsequent operands from the first. Computes: `operand1 - operand2 - operand3 - ...`

```json
{
  "function": "subtract",
  "operands": ["minuend", "subtrahend"]
}
```

---

#### Nested Aggregations

Operands can be either claim IDs (strings) or nested aggregation expressions:

```json
{
  "function": "sum",
  "operands": [
    "direct_claim",
    {
      "function": "subtract",
      "operands": ["onchain_assets", "onchain_liabilities"]
    }
  ]
}
```

**Verification:**
- SAVE resolves the DAG in topological order
- Detects and rejects cycles
- Ensures all dependencies are resolved before computing a value

---

## Proofs

Proofs provide evidence that a claim is valid. SAVE organizes proofs using a **dual taxonomy**:

### Trust Model + Mechanism

- **Trust model** (`trustModel`): What you ultimately trust for correctness
- **Mechanism** (`mechanism`): How the claim is evidenced/verified

### Trust Models

| Trust model | What you trust |
|-------------|----------------|
| **reputational** | A specific identity's assertion |
| **mathematical** | Mathematical verification |
| **computation** | An execution environment or process |

### Implemented Mechanisms

| Mechanism | Trust Model | Description |
|-----------|-------------|-------------|
| **signature** | reputational | ECDSA signature from a trusted party |
| **zk_tls_notary** | mathematical | ZK-TLS Notary proof of web data (via Vlayer) |
| **cre_consensus** | computation | Chainlink Runtime Environment consensus |

### Proof Structure Examples

#### Signature (reputational)
```json
{
  "trustModel": "reputational",
  "mechanism": "signature",
  "algorithm": "ECDSA_secp256k1",
  "signerPublicKey": "0x...",
  "signerIdentity": "Custodian Inc",
  "publicKeySource": "https://custodian.example/.well-known/save-keys.json",
  "signature": "0x..."
}
```
*Trust assumption: The identity "Custodian Inc" is honest and accurate.*

#### ZK-TLS Notary (mathematical)
```json
{
  "trustModel": "mathematical",
  "mechanism": "zk_tls_notary",
  "platform": "vlayer",
  "proof": {
    "data": "...",
    "version": "...",
    "meta": {
      "notaryUrl": "https://notary.vlayer.xyz"
    }
  },
  "verificationEndpoint": "https://web-prover.vlayer.xyz/api/v1/verify",
  "serverDomain": "mail.google.com",
  "notaryKeyFingerprint": "0x..."
}
```
*Trust assumption: The ZK proof system and TLS notary are cryptographically sound.*

#### CRE Consensus (computation)
```json
{
  "trustModel": "computation",
  "mechanism": "cre_consensus"
}
```
*Trust assumption: The Chainlink DON nodes correctly executed the workflow and reached consensus.*

---

## Complete Examples

### Example 1: Simple Inline Claim

```json
{
  "metadata": { ... },
  "claims": [
    {
      "id": "eth_balance",
      "claimType": "inline",
      "dataType": "numeric",
      "data": {
        "value": 600000,
        "unit": "USDC",
        "asset": {
          "address": "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
          "chainId": 1
        }
      },
      "proof": {
        "trustModel": "reputational",
        "mechanism": "signature",
        "algorithm": "ECDSA_secp256k1",
        "signerPublicKey": "0x...",
        "signerIdentity": "Custodian A",
        "signature": "0x..."
      },
      "description": "On-chain USDC balance"
    }
  ],
  "signature": { ... }
}
```

---

### Example 2: Object Claim with Source-Backed References

```json
{
  "metadata": { ... },
  "claims": [
    {
      "id": "cex_snapshot",
      "claimType": "inline",
      "dataType": "object",
      "format": "json",
      "data": {
        "accounts": [
          {
            "balances": {
              "assets": { "value": 500000, "unit": "USD" },
              "liabilities": { "value": 100000, "unit": "USD" }
            }
          }
        ]
      },
      "proof": {
        "trustModel": "computation",
        "mechanism": "cre_consensus"
      },
      "description": "CEX balance snapshot"
    },
    {
      "id": "cex_assets",
      "claimType": "source-backed",
      "dataType": "numeric",
      "pointer": "cex_snapshot#/accounts/0/balances/assets",
      "resolvedValue": 500000,
      "description": "CEX asset holdings"
    },
    {
      "id": "cex_liabilities",
      "claimType": "source-backed",
      "dataType": "numeric",
      "pointer": "cex_snapshot#/accounts/0/balances/liabilities",
      "resolvedValue": 100000,
      "description": "CEX liabilities"
    },
    {
      "id": "cex_net",
      "claimType": "aggregation",
      "dataType": "numeric",
      "aggregation": {
        "function": "subtract",
        "operands": ["cex_assets", "cex_liabilities"]
      },
      "resolvedValue": 400000,
      "description": "Net CEX position"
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
      "claimType": "inline",
      "dataType": "numeric",
      "data": { "value": 800000, "unit": "USD" },
      "proof": { ... }
    },
    {
      "id": "onchain_liabilities",
      "claimType": "inline",
      "dataType": "numeric",
      "data": { "value": 200000, "unit": "USD" },
      "proof": { ... }
    },
    {
      "id": "cex_assets",
      "claimType": "inline",
      "dataType": "numeric",
      "data": { "value": 500000, "unit": "USD" },
      "proof": { ... }
    },
    {
      "id": "cex_liabilities",
      "claimType": "inline",
      "dataType": "numeric",
      "data": { "value": 100000, "unit": "USD" },
      "proof": { ... }
    },
    {
      "id": "onchain_net",
      "claimType": "aggregation",
      "dataType": "numeric",
      "aggregation": {
        "function": "subtract",
        "operands": ["onchain_assets", "onchain_liabilities"]
      },
      "resolvedValue": 600000,
      "description": "Net on-chain position"
    },
    {
      "id": "cex_net",
      "claimType": "aggregation",
      "dataType": "numeric",
      "aggregation": {
        "function": "subtract",
        "operands": ["cex_assets", "cex_liabilities"]
      },
      "resolvedValue": 400000,
      "description": "Net CEX position"
    },
    {
      "id": "total_net_position",
      "claimType": "aggregation",
      "dataType": "numeric",
      "aggregation": {
        "function": "sum",
        "operands": ["onchain_net", "cex_net"]
      },
      "resolvedValue": 1000000,
      "description": "Total net position across all sources"
    }
  ],
  "signature": { ... }
}
```

**Dependency graph:**
```
onchain_assets ─┐
                ├─> onchain_net ─┐
onchain_liabs  ─┘                │
                                 ├─> total_net_position
cex_assets ─────┐                │
                ├─> cex_net ─────┘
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

SAVE is designed to be extensible. Planned additions:

**Additional proof mechanisms** (type definitions exist but are not yet fully implemented):
- `multisig`: Threshold signatures from multiple parties
- `oracle`: Oracle-provided data
- `api`: Data retrieved from an API endpoint
- `document`: Certified or signed documents

**Additional data types:**
- `boolean`: True/false assertions (e.g., compliance checks)
- `address`: Wallet/contract references

All follow the same three-type pattern: inline, source-backed, or aggregated.
