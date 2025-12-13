# GPOR - General Proof of Reserves

A TypeScript library for creating cryptographically signed attestations with verifiable claims organized in a DAG structure.

## Overview

GPOR enables organizations to create transparent, verifiable proof-of-reserves attestations. It supports:

- **Multi-party attestations**: Aggregate claims from diverse sources (on-chain balances, custodians, auditors, CEXs, etc.).
- **Composite claims**: Derive values from other claims using aggregation functions.
- **On-chain asset references**: Link claims to specific token balances on specific chains.
- **Cryptographic verification**: Claims and attestations can be signed cryptographically (e.g. ECDSA secp256k1).

## Installation

```bash
npm install @gpor/core
```

Requires Node.js >= 18.0.0

## Quick Start

```typescript
import {
  createNumericClaim,
  NumericClaim,
  signClaim,
  sum,
  subtract,
  AttestationBuilder,
  generateKeyPair,
} from '@gpor/core';

// Generate keys (in production, use existing keys)
const issuerKeys = generateKeyPair();
const custodianKeys = generateKeyPair();

// 1. External party creates and signs a claim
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

// 2. Protocol wraps the signed claim
const wrappedClaim = NumericClaim.fromSignedClaim({
  claim: balanceClaim,
  proof: balanceProof,
});

// 3. Build and sign the attestation
const attestation = new AttestationBuilder({
  issuer: {
    identity: '0x1234...5678',
    name: 'Protocol X',
  },
  expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
})
  .addClaim(wrappedClaim)
  .sign(issuerKeys.privateKey);

// Export
console.log(attestation.toJSON());
```

## Core Concepts

### Claims

Claims are standardized assertions about verifiable facts. Currently supported:

- **Numeric claims**: Quantitative assertions with a value and unit

```typescript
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
```

### Signing Claims

External parties (custodians, auditors) sign claims to attest to their validity:

```typescript
const proof = signClaim(claim, privateKey, {
  signerIdentity: 'Custodian A',
  publicKeySource: 'https://custodian.example/.well-known/gpor-keys.json',
});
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

- `createNumericClaim(options)` - Create a numeric claim
- `NumericClaim.fromSignedClaim({ claim, proof })` - Wrap a signed claim
- `NumericClaim.composite({ id, unit, aggregation, ... })` - Create a composite claim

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

## Example

See [`examples/basic-attestation.ts`](examples/basic-attestation.ts) for a complete example demonstrating:

- Multi-party claim signing
- Asset references with chain IDs
- Composite claims with aggregations
- Attestation building and export

Run it with:

```bash
npm run example
```

## License

TODO