# SaveBaseRegistry Smart Contract

On-chain registry for SAVE attestations and verifications.

## Overview

The SaveBaseRegistry smart contract provides a secure, gas-efficient way to track attestation and verification hashes on-chain. It stores only the **latest attestation** per `proofId` and its associated verifications. All data is stored as hashes (32 bytes each), keeping full documents off-chain in decentralized storage like IPFS.

**Proof ID Generation**: Each Proof is identified by a `bytes32` ID generated as the SHA256 hash of a human-readable `proofName` string. This provides both uniqueness and off-chain verifiability.

## Key Features

✅ **Human-Readable Proof Names**: Proof IDs generated from names via SHA256  
✅ **Single Attestor Per Proof**: Clear accountability - one entity per proofId  
✅ **Verification Tracking**: Multiple verifiers can attest to attestations  
✅ **Per-Proof Permissions**: Verifiers authorized per proofId  
✅ **Auto-cleanup**: Overriding attestations automatically clears all verifications  
✅ **Two-Step Ownership Transfer**: Safe ownership changes using OpenZeppelin  
✅ **Event Emission**: All changes emit events for off-chain indexing  
✅ **Gas Optimized**: Minimal storage, no redundant wrapper functions  
✅ **Clean API**: Auto-generated getters for public mappings  

## Files

| File | Description |
|------|-------------|
| `SaveBaseRegistry.sol` | Main smart contract |
| `ISaveBaseRegistry.sol` | Interface definition |
| `SaveBaseRegistry.test.sol` | Test contract demonstrating usage patterns |
| `DEPLOYMENT.md` | Deployment guide for various tools and networks |
| `README.md` | This file - complete documentation and API reference |

## Entity Relationship Diagram

```mermaid
erDiagram
    %% Owner manages everything
    OWNER ||--o{ PROOF : manages
    
    %% Core Reference (one-to-one relationship with attestation)
    PROOF ||--|| ATTESTOR : "has one"
    PROOF ||--o{ VERIFIER : "authorizes many"
    PROOF ||--|| ATTESTATION_DATA : "has latest"
    PROOF ||--o{ VERIFICATION_DATA : "has current"
    
    %% Authorization creates data
    ATTESTOR ||--|| ATTESTATION_DATA : creates
    VERIFIER ||--o{ VERIFICATION_DATA : creates
    
    %% Owner (contract owner)
    OWNER {
        address ownerAddress PK
    }
    
    %% PROOF (Proof of Reserves - base entity)
    PROOF {
        bytes32 proofId PK "SHA256(proofName)"
        string proofName "Human-readable name"
        enum proofFormat "SAVE, INLINE, or OBJECT"
    }
    
    %% Authorization: Attestor (one per proofId)
    ATTESTOR {
        bytes32 proofId PK,FK
        address attestorAddress PK
    }
    
    %% Authorization: Verifiers (many per proofId)
    VERIFIER {
        bytes32 proofId PK,FK
        address verifierAddress PK
    }
    
    %% Core: Latest Attestation (one per proofId)
    ATTESTATION_DATA {
        bytes32 proofId PK,FK
        bytes32 attestationHash PK
        address attestorAddress PK,FK
        uint48 timestamp
    }
    
    %% Core: Verifications (one per proofId per verifier)
    VERIFICATION_DATA {
        bytes32 proofId PK,FK
        address verifierAddress PK,FK
        bytes32 verificationHash PK
        uint48 timestamp
    }
```

---

## Access Control

| Role | Functions |
|------|-----------|
| **Owner** | • addProof()<br>• removeProof()<br>• setAttestor()<br>• revokeAttestor()<br>• authorizeVerifiers()<br>• revokeVerifiers() |
| **Attestor** | • setAttestation() |
| **Verifier** | • setVerification() |
| **Public** | • View functions (auto-generated mappings)<br>• getAllVerifications()<br>• isAttestorAuthorized()<br>• proofExists() |

---

## Storage Model

The contract uses a **latest-only** storage model for gas efficiency:

- **One attestation per `proofId`**: Only the most recent attestation is stored
- **Verifications linked to proofId**: Stored per (proofId, verifier) pair
- **Auto-cleanup**: When an attestation is updated/overridden, all verifications are automatically cleared
- **No historical data**: Past attestations and verifications are not stored on-chain

This design prioritizes gas efficiency and simplicity over historical tracking. If you need historical data, use event logs or an off-chain indexer.

---

## Usage Examples

### 1. Creating a Proof

```solidity
// Owner creates a new Proof
registry.addProof("ethereum-mainnet-reserves", ProofFormat.SAVE);

// Compute proofId for later use
bytes32 proofId = sha256(bytes("ethereum-mainnet-reserves"));
```

### 2. Setting Up Permissions

```solidity
// Owner sets attestor
registry.setAttestor(proofId, attestorAddress);

// Owner authorizes verifiers (can pass multiple at once)
address[] memory verifiers = new address[](2);
verifiers[0] = verifier1Address;
verifiers[1] = verifier2Address;
registry.authorizeVerifiers(proofId, verifiers);
```

### 3. Attestor Creates Attestation

```solidity
// Attestor pushes attestation hash
bytes32 attestationHash = keccak256(attestationData);
registry.setAttestation(proofId, attestationHash);
```

### 4. Verifiers Verify Attestation

```solidity
// Each verifier submits their verification
// Must provide the expected attestation hash to prevent race conditions and frontrunning attacks
registry.setVerification(proofId, attestationHash, verificationHash);
```

### 5. Reading Verification Data

```solidity
// Get all verifications in one call
VerificationData[] memory verifications = registry.getAllVerifications(proofId);

for (uint i = 0; i < verifications.length; i++) {
    console.log("Verifier:", verifications[i].verifier);
    console.log("Hash:", verifications[i].verificationHash);
    console.log("Timestamp:", verifications[i].timestamp);
}
```