# GPOR - General Proof of Reserves

A TypeScript library for creating cryptographically signed attestations with verifiable claims organized in a DAG structure.

## Overview

GPOR enables organizations to create transparent, verifiable proof-of-reserves attestations. It supports:

- **Three types of claims**: Inline (predefined structure + proof), source-backed (pointers to object claims), and aggregated (computed from other claims)
- **Object claims**: Proven data containers that other claims can reference via JSON Pointers
- **Multi-party attestations**: Aggregate claims from diverse sources (on-chain balances, custodians, auditors, CEXs, etc.)
- **Flexible proof system**: Support for signatures, ZK proofs, TEE attestations, workflow proofs, and more
- **On-chain asset references**: Link claims to specific token balances on specific chains

📖 **[Read the detailed Claims, Aggregations, and Proofs guide →](CLAIMS.md)**

## Installation

```bash
npm install @gpor/core
```

Requires Node.js >= 18.0.0

## Proof Taxonomy

GPOR separates proof metadata into **two orthogonal dimensions**:

- **Trust model (`trustModel`)**: what you ultimately trust for correctness
- **Mechanism (`mechanism`)**: how the claim is evidenced or verified

### Trust Models

| Trust model | What you trust |
|------------|----------------|
| **reputational** | A specific identity's assertion |
| **mathematical** | Mathematical verification |
| **computation** | An execution environment or process |

### Mechanisms

Mechanisms are independent of trust models and describe how evidence is provided:

| Mechanism | Description |
|----------|-------------|
| **signature** | Cryptographic signatures (ECDSA, Ed25519, BLS) |
| **multisig** | Threshold signatures from multiple parties |
| **api** | Data retrieved from an API endpoint |
| **document** | Certified or signed documents |
| **zk_proof** | Zero-knowledge proofs (Groth16, PLONK, STARKs) |
| **merkle_inclusion** | Merkle tree inclusion proofs |
| **state_proof** | Blockchain state/storage proofs |
| **range_proof** | Range proofs for confidential values |
| **tee** | Trusted Execution Environment attestations (SGX, Nitro, SEV) |
| **cre_workflow** | Confidential Reproducible Execution workflows |
| **on_chain** | Smart contract execution with blockchain consensus |

Trust models and mechanisms are **composed together** in proofs. For example, a `signature` mechanism with `reputational` trust means trusting the signer's identity, while a `zk_proof` mechanism with `mathematical` trust means trusting the math.

## Quick Start

```typescript
import {
  createNumericClaim,
  NumericClaim,
  ObjectClaim,
  signClaim,
  sum,
  subtract,
  AttestationBuilder,
  generateKeyPair,
} from '@gpor/core';

// Generate keys (in production, use existing keys)
const issuerKeys = generateKeyPair();
const custodianKeys = generateKeyPair();

// 1. External party creates and signs a claim (inline)
const balanceClaim = createNumericClaim({
  id: 'eth_balance',
  value: 1_000_000,
  unit: 'USDC',
  asset: {
    address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    chainId: 1, // Ethereum mainnet
  },
  description: 'Holdings on Ethereum',
});

const balanceProof = signClaim(balanceClaim, custodianKeys.privateKey, 'Custodian Inc');

const wrappedClaim = NumericClaim.inline({
  claim: balanceClaim,
  proof: balanceProof,
});

// 2. Create an object claim with proven data (many claims can reference this)
const cexObjectClaim = new ObjectClaim({
  id: 'cex_snapshot',
  schemaId: 'https://schemas.example.com/cex-snapshot-v1',
  schemaHash: '0xabc123def456...',
  data: {
    accounts: [{ balance: { value: 500000, unit: 'USDC' } }]
  },
  timestamp: new Date().toISOString(),
  proof: { /* proof from custodian */ }
});

// 3. Create a source-backed claim (pointer to object claim)
const cexClaim = NumericClaim.sourceBacked({
  id: 'cex_balance',
  dataPointer: 'cex_snapshot#/accounts/0/balance',
  description: 'CEX holdings'
});

// 4. Create an aggregated claim (combines inline and source-backed claims)
const totalClaim = NumericClaim.aggregated({
  id: 'total_reserves',
  data: { value: 1500000, unit: 'USDC' },
  aggregation: sum('eth_balance', 'cex_balance')
});

// 5. Build and sign the attestation
const attestation = new AttestationBuilder({
  issuer: {
    identity: '0x1234...5678',
    name: 'Protocol X',
  },
  expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
})
  .addClaim(cexObjectClaim)
  .addClaim(wrappedClaim)
  .addClaim(cexClaim)
  .addClaim(totalClaim)
  .sign(issuerKeys.privateKey);

// Export
console.log(attestation.toJSON());
```

## Core Concepts

> **📖 [Full documentation on Claims, Aggregations, and Proofs →](CLAIMS.md)**

### Claims

Claims are standardized assertions about verifiable facts. GPOR supports **three types** of claims:

1. **Inline**: Predefined structure (e.g., numeric claims) with both data and proof
2. **Source-backed**: Pointer to data in an object claim that has a proof
3. **Aggregated**: Computed from other claims using aggregation functions (can combine inline and source-backed claims)

**Numeric claims** are currently supported (quantitative assertions with value + unit):

```typescript
// Inline claim (predefined structure with proof)
const claim = createNumericClaim({
  id: 'treasury_balance',
  value: 500_000,
  unit: 'USDC',
  asset: {
    address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    chainId: 1,
  },
  description: 'Treasury holdings',
});

// Source-backed claim (pointer to object claim)
const sourceClaim = NumericClaim.sourceBacked({
  id: 'cex_balance',
  dataPointer: 'dataSourceId#/path/to/value'
});

// Aggregated claim (combines other claims)
const totalClaim = NumericClaim.aggregated({
  id: 'total',
  data: { value: 500000, unit: 'USDC' },
  aggregation: sum('claim1', 'claim2')
});
```

### Object Claims

Object claims are proven data containers that other claims can reference:

```typescript
const cexSnapshot = new ObjectClaim({
  id: 'cex_snapshot_001',
  schemaId: 'https://schemas.example.com/cex-snapshot-v1',
  schemaHash: '0xabc123def456...',
  data: {
    accounts: [
      { balance: { value: 500000, unit: 'USD' } }
    ]
  },
  timestamp: '2025-11-14T12:00:00Z',
  proof: { /* proof object */ }
});
```

Claims can then reference this data using JSON Pointers:
```typescript
const claim = NumericClaim.sourceBacked({
  id: 'balance',
  dataPointer: 'cex_snapshot_001#/accounts/0/balance'
});
```

### Signing Claims

External parties (custodians, auditors) sign claims to attest to their validity:

```typescript
const proof = signClaim(claim, privateKey, {
  signerIdentity: 'Custodian A',
  publicKeySource: 'https://custodian.example/.well-known/gpor-keys.json',
});

// Proof structure:
// {
//   trustModel: 'reputational',
//   mechanism: 'signature',
//   algorithm: 'ECDSA_secp256k1',
//   signerPublicKey: '0x...',
//   signerIdentity: 'Custodian A',
//   signature: '0x...'
// }
```

### Composite Claims

Derive values from other claims using aggregation functions:

```typescript
// Sum multiple claims
const totalReserves = NumericClaim.composite({
  id: 'total_reserves',
  unit: 'USDC',
  description: 'Total reserves across all chains',
  aggregation: sum('eth_balance', 'arb_balance'),
});

// Subtract claims
const netPosition = NumericClaim.composite({
  id: 'net_position',
  unit: 'USDC',
  description: 'Net reserves after liabilities',
  aggregation: subtract('total_reserves', 'liabilities'),
});

// Nested aggregations
const netInline = NumericClaim.composite({
  id: 'net_inline',
  unit: 'USDC',
  aggregation: subtract(
    sum('eth_balance', 'arb_balance'),
    'liabilities'
  ),
});
```

### Attestations

Attestations bundle multiple claims into a signed document:

```typescript
const attestation = new AttestationBuilder({
  issuer: {
    identity: '0x1234...5678',
    name: 'Protocol X',
  },
  publicKeySource: 'https://protocol.example/.well-known/gpor-keys.json',
  expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
})
  .addClaim(claim1)
  .addClaim(claim2)
  .addClaim(compositeClaim)
  .sign(privateKey);
```

### File Operations

```typescript
// Export to file
await attestation.exportToFile('attestation.json');

// Load from file
const loaded = await Attestation.fromFile('attestation.json');
```

## API Reference

### Claim Creation

- `createNumericClaim(options)` - Create a numeric claim content
- `NumericClaim.inline({ claim, proof })` - Create an inline claim from signed content
- `NumericClaim.sourceBacked({ id, dataPointer, ... })` - Create a source-backed claim
- `NumericClaim.aggregated({ id, data, aggregation, ... })` - Create an aggregated claim

### Signing

- `signClaim(claim, privateKey, signerInfo?)` - Sign a claim
- `createSignatureProof(claim, privateKey, signerInfo?)` - Create a signature proof

### Aggregation Functions

- `sum(...operands)` - Sum multiple claims
- `subtract(minuend, subtrahend)` - Subtract one claim from another

### Attestation Building

- `new AttestationBuilder(options)` - Create a builder
- `.addClaim(claim)` - Add a claim (chainable)
- `.addClaims(claims)` - Add multiple claims (chainable)
- `.sign(privateKey)` - Sign and finalize the attestation

### Cryptographic Utilities

- `generateKeyPair()` - Generate a new secp256k1 key pair
- `getPublicKey(privateKey)` - Derive public key from private key
- `sign(data, privateKey)` - Sign data
- `verify(signature, data, publicKey)` - Verify a signature
- `hashData(data)` - Hash data using SHA-256
- `hashObject(obj)` - Hash a JSON object deterministically

## Exchange Integrations

GPOR includes integrations with cryptocurrency exchanges to fetch balance data for attestations:

### Supported Exchanges

- **OKX** - Trading and funding accounts
- **Binance** - Spot, margin, and futures accounts
- **Bybit** - Unified, spot, and funding accounts

### Usage

```typescript
import { Exchanges } from '@gpor/core';

// OKX
const okxSnapshot = await Exchanges.OKX.fetchBalanceSnapshot({
  apiKey: process.env.OKX_API_KEY,
  apiSecret: process.env.OKX_API_SECRET,
  passphrase: process.env.OKX_PASSPHRASE,
});

// Binance
const binanceSnapshot = await Exchanges.Binance.fetchBalanceSnapshot({
  apiKey: process.env.BINANCE_API_KEY,
  apiSecret: process.env.BINANCE_API_SECRET,
});

// Bybit
const bybitSnapshot = await Exchanges.Bybit.fetchBalanceSnapshot({
  apiKey: process.env.BYBIT_API_KEY,
  apiSecret: process.env.BYBIT_API_SECRET,
});

// Format for claims
const claimData = Exchanges.OKX.formatForClaim(okxSnapshot);
```

See [Exchange Integrations Documentation](src/exchanges/README.md) for detailed API documentation and examples.

## Examples

### Basic Attestation

[`examples/basic-attestation.ts`](examples/basic-attestation.ts) demonstrates:

- Multi-party claim signing
- Asset references with chain IDs
- Composite claims with aggregations
- Attestation building and export

```bash
npm run example
```

### Exchange Integrations

- [`examples/okx-balance-attestation.ts`](examples/okx-balance-attestation.ts) - OKX balance attestations
- [`examples/binance-balance-attestation.ts`](examples/binance-balance-attestation.ts) - Binance balance attestations
- [`examples/bybit-balance-attestation.ts`](examples/bybit-balance-attestation.ts) - Bybit balance attestations

```bash
# With real credentials (OKX example)
export OKX_API_KEY="..." OKX_API_SECRET="..." OKX_PASSPHRASE="..."
npx tsx examples/okx-balance-attestation.ts

# With mock data (no credentials needed - works for all exchanges)
npx tsx examples/okx-balance-attestation.ts
npx tsx examples/binance-balance-attestation.ts
npx tsx examples/bybit-balance-attestation.ts
```

## License

TODO
