# Claims

A **claim** is a structured assertion about a piece of data. It is the atomic unit of a SAVE attestation.

Every claim carries two orthogonal descriptors:

| Field | Purpose | Values |
|-------|---------|--------|
| `claimType` | **How** the claim obtains its value | `inline`, `source-backed`, `aggregation` |
| `dataType` | **What kind** of value the claim holds | `numeric`, `string`, `object` |

Together with an `id` and an optional `description`, these fields form the common envelope that every claim shares.

---

## Claims as a DAG

Claims in an attestation are not flat -- they form a **Directed Acyclic Graph (DAG)**.

```
onchain_asset ──────────┐
  (inline numeric)      ├──▶ onchain_net ──────────┐
  800,000 USD           │      (aggregation)        │
  Proof: signature      │      subtract(...)        │
onchain_liability ──────┘                           │
  (inline numeric)                                  │
  200,000 USD                                       ├──▶ total_net_position
  Proof: signature                                  │      (aggregation)
                                                    │      sum(...)
cex_snapshot_001 ───┐                               │
  (inline object)   ├──▶ cex_asset ────────┐        │
  CEX balances      │     (source-backed)  ├──▶ cex_net ───┘
  Proof: signature  │                      │     (aggregation)
                    └──▶ cex_liability ────┘     subtract(...)
                          (source-backed)
```

**Edges represent dependencies.** Before the attestation is finalized the DAG is resolved in topological order: inline claims (leaf nodes with no dependencies) first, then source-backed claims (by dereferencing pointers into object claims), and finally aggregation claims (by computing over resolved operands).

Key rules:
- The graph must be acyclic -- cycles are rejected at insertion time.
- Every dependency must be satisfiable: a referenced claim ID must exist in the DAG.
- Inline claims are **always** leaves; they are self-contained and cannot depend on other claims.

---

## Claim Types (`claimType`)

The `claimType` field determines how a claim obtains its value. Each type has specific constraints on which other fields are allowed.

### `inline`

An inline claim carries **both its data and its proof** directly. It is self-contained and does not depend on any other claim.

| Constraint | Rule |
|------------|------|
| `data` | Required |
| `proof` | Required |
| `pointer` | Forbidden |
| `aggregation` | Forbidden |
| DAG role | Always a leaf node |

Inline claims are the primary way external attesters contribute data: they create and sign the claim content, and the resulting proof is bundled alongside it.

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
  "description": "On-chain asset holdings",
  "proof": {
    "trustModel": "reputational",
    "mechanism": "signature",
    "algorithm": "ECDSA_secp256k1",
    "signerPublicKey": "0x02...",
    "signerIdentity": "Custodian - Secure Holdings Inc",
    "publicKeySource": "https://custodian.example/.well-known/save-keys.json",
    "signature": "0x..."
  }
}
```

### `source-backed`

A source-backed claim does **not** carry data or a proof itself. Instead it holds a `pointer` that references a field inside an existing **object claim**. The proof of the referenced object claim transitively covers this claim.

| Constraint | Rule |
|------------|------|
| `data` | Forbidden |
| `proof` | Forbidden |
| `pointer` | Required -- format `claimId#/path` |
| `aggregation` | Forbidden |
| `resolvedValue` | Optional -- populated after DAG resolution |
| DAG role | Internal node -- depends on the referenced object claim |

The pointer syntax supports JSON navigation, array indexing, and inline transformations:

| Syntax | Meaning |
|--------|---------|
| `/field/sub` | Navigate into a JSON object |
| `/array/0` | Index into an array |
| `/@parseJson(field)` | Parse JSON from a named field |
| `/@parseJson(.)` | Parse JSON from the current value |
| `/@decodeBase64(field)` | Decode base64 from a named field |
| `/@decodeBase64(.)` | Decode base64 from the current value |
| `/@parseTable(field)` | Parse key-value table from a named field |
| `/@parseTable(.)` | Parse key-value table from the current value |
| `/field#line:3` | After JSON navigation, extract line 3 from structured text |

**Note:** The `.` in transformations means "apply to the current value" (the result of the previous navigation step). Use a field name to apply the transformation to a specific field instead.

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

### `aggregation`

An aggregation claim **computes** its value from one or more other numeric claims. It has no proof of its own; its correctness derives from the correctness of its operands and the deterministic aggregation function.

| Constraint | Rule |
|------------|------|
| `data` | Forbidden |
| `proof` | Forbidden |
| `pointer` | Forbidden |
| `aggregation` | Required |
| `resolvedValue` | Optional -- populated after DAG resolution |
| DAG role | Internal (composite) node -- depends on its operands |

Supported aggregation functions:

| Function | Semantics |
|----------|-----------|
| `sum` | `operand_1 + operand_2 + ...` |
| `subtract` | `operand_1 - operand_2 - ...` |

Operands can be claim IDs (strings) or nested aggregation expressions, allowing arbitrary composition.

```json
{
  "id": "onchain_net",
  "claimType": "aggregation",
  "dataType": "numeric",
  "resolvedValue": 600000,
  "description": "Net on-chain position",
  "aggregation": {
    "function": "subtract",
    "operands": ["onchain_asset", "onchain_liability"]
  }
}
```

Nested aggregation example (combining multiple computations):

```json
{
  "id": "total_net_position",
  "claimType": "aggregation",
  "dataType": "numeric",
  "resolvedValue": 1000000,
  "description": "Total net position across all sources",
  "aggregation": {
    "function": "sum",
    "operands": ["onchain_net", "cex_net"]
  }
}
```

---

## Data Types (`dataType`)

The `dataType` field describes what kind of value the claim represents. Not every combination of `claimType` and `dataType` is valid.

### `numeric`

A quantitative assertion: a number with a unit.

**Data shape** (for inline claims):
```json
{
  "data": {
    "value": 83235987,
    "unit": "USD",
    "asset": {                        
      "address": "0xa0b8...f4e",
      "chainId": 1
    }
  }
}
```

- `value` (number) -- the numeric value.
- `unit` (string) -- unit of measurement (`"USD"`, `"ETH"`, `"USDC"`, ...).
- `asset` (optional) -- on-chain asset reference linking to a specific token contract and chain. When present, both `address` and `chainId` are required.

**Resolved value shape** (for source-backed and aggregation claims, populated after DAG resolution):
```json
{
  "resolvedValue": 83235987
}
```

- `resolvedValue` (number) -- the resolved numeric value from pointer resolution or aggregation computation.

**Allowed claim types:** `inline`, `source-backed`, `aggregation`.

### `string`

A textual assertion with an optional equality constraint.

**Data shape** (for inline claims):
```json
{
  "data": {
    "value": "artur@vlayer.xyz"
  },
  "expectedValue": "artur@vlayer.xyz"
}
```

- `value` (string) -- the actual text.
- `expectedValue` (optional, top-level field) -- when present, verification asserts that the resolved value equals this string exactly.

**Allowed claim types:** `inline`, `source-backed`. (String claims cannot be aggregated.)

### `object`

A proven data container. Object claims hold complex structured data that other claims can reference via pointers.

**Data shape:**
```json
{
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
  }
}
```

- `format` -- either `"json"` or `"structured-text"`.
  - **json**: `data` is an arbitrary JSON object. May contain string fields that hold structured text (mixed format).
  - **structured-text**: `data` is a plain string that can be sliced by line or character position.

**TODO**: Add `schemaId` and `schemaHash` fields for validation and version pinning.

**Allowed claim type:** `inline` only. Object claims are always leaf nodes -- they must have a proof, cannot reference other claims, and cannot be aggregated.

**Structured text pointers** (used when `format` is `"structured-text"`, or when navigating into a string field of a JSON object):

| Pointer | Meaning |
|---------|---------|
| `line:3` | Entire line 3 |
| `lines:1-3` | Lines 1 through 3 |
| `char:10-20` | Characters 10 through 20 |

These can be combined with JSON paths using `#`: `/field#line:5` navigates to the JSON field first, then extracts line 5 from its string value.

---

## Proofs

Every inline claim must carry a proof. The proof system is two-dimensional:

**Trust model** -- what you ultimately rely on for correctness:

| Trust Model | Meaning |
|-------------|---------|
| `reputational` | A specific identity asserts the claim (signature, oracle, API) |
| `mathematical` | Correctness is mathematically verifiable (ZK proofs, TLS notary) |
| `computation` | An execution environment guarantees correctness (TEE, CRE consensus) |

Trust models are informative only, but required.

**Mechanism** -- how the evidence is produced:

| Mechanism | Trust Model | Description |
|-----------|-------------|-------------|
| `signature` | reputational | A trusted party signs the claim content |
| `zk_tls_notary` | mathematical | ZK proof of a TLS session (e.g. Vlayer) |
| `cre_consensus` | computation | Chainlink Runtime Environment multi-node consensus |

```json
{
  "trustModel": "mathematical",
  "mechanism": "zk_tls_notary",
  "platform": "vlayer",
  "proof": {
    "data": "0x...",
    "version": "0.1.0-alpha.12",
    "meta": { "notaryUrl": "https://notary.vlayer.xyz/v0.1.0-alpha.12" }
  },
  "verificationEndpoint": "https://web-prover.vlayer.xyz/api/v1/verify",
  "serverDomain": "gmail.googleapis.com",
  "notaryKeyFingerprint": "a7e62d7f..."
}
```

---

## Full Examples

Based on `examples/basic-attestation.ts` - a comprehensive scenario showing on-chain and CEX positions.

### 1. Inline numeric claims (leaf nodes)

Custodian signs on-chain asset and liability claims:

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
  "description": "On-chain asset holdings",
  "proof": {
    "trustModel": "reputational",
    "mechanism": "signature",
    "algorithm": "ECDSA_secp256k1",
    "signerPublicKey": "0x02...",
    "signerIdentity": "Custodian - Secure Holdings Inc",
    "publicKeySource": "https://custodian.example/.well-known/save-keys.json",
    "signature": "0x..."
  }
}
```

```json
{
  "id": "onchain_liability",
  "claimType": "inline",
  "dataType": "numeric",
  "data": {
    "value": 200000,
    "unit": "USD"
  },
  "description": "On-chain liabilities",
  "proof": {
    "trustModel": "reputational",
    "mechanism": "signature",
    "algorithm": "ECDSA_secp256k1",
    "signerPublicKey": "0x02...",
    "signerIdentity": "Custodian - Secure Holdings Inc",
    "signature": "0x..."
  }
}
```

### 2. Object claim (CEX snapshot)

CEX custodian signs a balance snapshot:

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
          "assets": {
            "value": 500000,
            "unit": "USD"
          },
          "liabilities": {
            "value": 100000,
            "unit": "USD"
          }
        }
      }
    ],
    "timestamp": "2025-11-14T12:00:00Z",
    "provider": "ExampleCEX"
  },
  "description": "CEX balance snapshot verified by custodian",
  "proof": {
    "trustModel": "reputational",
    "mechanism": "signature",
    "algorithm": "ECDSA_secp256k1",
    "signerPublicKey": "0x02...",
    "signerIdentity": "CEX Custodian - ExampleCEX Attestation Service",
    "publicKeySource": "https://examplecex.com/.well-known/save-keys.json",
    "signature": "0x..."
  }
}
```

### 3. Source-backed claims (pointing into object)

Extract individual values from the CEX snapshot:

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

```json
{
  "id": "cex_liability",
  "claimType": "source-backed",
  "dataType": "numeric",
  "pointer": "cex_snapshot_001#/accounts/0/balances/liabilities",
  "resolvedValue": 100000,
  "description": "CEX liabilities from snapshot"
}
```

### 4. Aggregation claims (computed)

Calculate net positions:

```json
{
  "id": "onchain_net",
  "claimType": "aggregation",
  "dataType": "numeric",
  "resolvedValue": 600000,
  "description": "Net on-chain position",
  "aggregation": {
    "function": "subtract",
    "operands": ["onchain_asset", "onchain_liability"]
  }
}
```

```json
{
  "id": "cex_net",
  "claimType": "aggregation",
  "dataType": "numeric",
  "resolvedValue": 400000,
  "description": "Net CEX position",
  "aggregation": {
    "function": "subtract",
    "operands": ["cex_asset", "cex_liability"]
  }
}
```

```json
{
  "id": "total_net_position",
  "claimType": "aggregation",
  "dataType": "numeric",
  "resolvedValue": 1000000,
  "description": "Total net position across all sources",
  "aggregation": {
    "function": "sum",
    "operands": ["onchain_net", "cex_net"]
  }
}
```

---

## Summary

### Allowed combinations

| `dataType` | `inline` | `source-backed` | `aggregation` |
|------------|----------|-----------------|---------------|
| `numeric` | Yes | Yes | Yes |
| `string` | Yes | Yes | No |
| `object` | Yes | No | No |

### Claim type constraints

| `claimType` | `data` | `proof` | `pointer` | `aggregation` | `resolvedValue` | DAG role |
|-------------|--------|---------|-----------|---------------|-----------------|----------|
| `inline` | Required | Required | -- | -- | -- | Leaf (no dependencies) |
| `source-backed` | -- | -- | Required | -- | After resolution | Internal node (depends on referenced claim) |
| `aggregation` | -- | -- | -- | Required | After resolution | Internal node (depends on operand claims) |
