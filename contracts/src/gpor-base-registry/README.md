# GporBaseRegistry Smart Contract

On-chain registry for GPOR attestations and verifications.

## Overview

The GporBaseRegistry smart contract provides a secure, gas-efficient way to track attestation and verification hashes on-chain. It stores only the **latest attestation** per `porId` and its associated verifications. All data is stored as hashes (32 bytes each), keeping full documents off-chain in decentralized storage like IPFS.

**POR ID Generation**: Each POR is identified by a `bytes32` ID generated as the SHA256 hash of a human-readable `porName` string. This provides both uniqueness and off-chain verifiability.

## Key Features

✅ **Human-Readable POR Names**: POR IDs generated from names via SHA256  
✅ **Single Attestor Per POR**: Clear accountability - one entity per porId  
✅ **Verification Tracking**: Multiple verifiers can attest to attestations  
✅ **Per-POR Permissions**: Verifiers authorized per porId  
✅ **Auto-cleanup**: Overriding attestations automatically clears all verifications  
✅ **Two-Step Ownership Transfer**: Safe ownership changes using OpenZeppelin  
✅ **Event Emission**: All changes emit events for off-chain indexing  
✅ **Gas Optimized**: Minimal storage, no redundant wrapper functions  
✅ **Clean API**: Auto-generated getters for public mappings  

## Files

| File | Description |
|------|-------------|
| `BaseRegistry.sol` | Main smart contract |
| `IGporBaseRegistry.sol` | Interface definition |
| `BaseRegistry.test.sol` | Test contract demonstrating usage patterns |
| `DEPLOYMENT.md` | Deployment guide for various tools and networks |
| `README.md` | This file - complete documentation and API reference |

## Entity Relationship Diagram

```mermaid
erDiagram
    %% Owner manages everything
    OWNER ||--o{ POR : manages
    
    %% Core Reference (one-to-one relationship with attestation)
    POR ||--|| ATTESTOR : "has one"
    POR ||--o{ VERIFIER : "authorizes many"
    POR ||--|| ATTESTATION_DATA : "has latest"
    POR ||--o{ VERIFICATION_DATA : "has current"
    
    %% Authorization creates data
    ATTESTOR ||--|| ATTESTATION_DATA : creates
    VERIFIER ||--o{ VERIFICATION_DATA : creates
    
    %% Owner (contract owner)
    OWNER {
        address ownerAddress PK
    }
    
    %% POR (Proof of Reserves - base entity)
    POR {
        bytes32 porId PK "SHA256(porName)"
        string porName "Human-readable name"
        enum porFormat "GPOR, INLINE, or OBJECT"
    }
    
    %% Authorization: Attestor (one per porId)
    ATTESTOR {
        bytes32 porId PK,FK
        address attestorAddress PK
    }
    
    %% Authorization: Verifiers (many per porId)
    VERIFIER {
        bytes32 porId PK,FK
        address verifierAddress PK
    }
    
    %% Core: Latest Attestation (one per porId)
    ATTESTATION_DATA {
        bytes32 porId PK,FK
        bytes32 attestationHash PK
        address attestorAddress PK,FK
        uint48 timestamp
    }
    
    %% Core: Verifications (one per porId per verifier)
    VERIFICATION_DATA {
        bytes32 porId PK,FK
        address verifierAddress PK,FK
        bytes32 verificationHash PK
        uint48 timestamp
    }
```

---

## Access Control

| Role | Functions |
|------|-----------|
| **Owner** | • addPor()<br>• removePor()<br>• setAttestor()<br>• revokeAttestor()<br>• authorizeVerifiers()<br>• revokeVerifiers() |
| **Attestor** | • setAttestation() |
| **Verifier** | • setVerification() |
| **Public** | • View functions (auto-generated mappings)<br>• getAllVerifications()<br>• isAttestorAuthorized()<br>• porExists() |

---

## Storage Model

The contract uses a **latest-only** storage model for gas efficiency:

- **One attestation per `porId`**: Only the most recent attestation is stored
- **Verifications linked to porId**: Stored per (porId, verifier) pair
- **Auto-cleanup**: When an attestation is updated/overridden, all verifications are automatically cleared
- **No historical data**: Past attestations and verifications are not stored on-chain

This design prioritizes gas efficiency and simplicity over historical tracking. If you need historical data, use event logs or an off-chain indexer.

---

## Usage Examples

### 1. Creating a POR

```solidity
// Owner creates a new POR
registry.addPor("ethereum-mainnet-reserves", PorFormat.GPOR);

// Compute porId for later use
bytes32 porId = sha256(bytes("ethereum-mainnet-reserves"));
```

### 2. Setting Up Permissions

```solidity
// Owner sets attestor
registry.setAttestor(porId, attestorAddress);

// Owner authorizes verifiers (can pass multiple at once)
address[] memory verifiers = new address[](2);
verifiers[0] = verifier1Address;
verifiers[1] = verifier2Address;
registry.authorizeVerifiers(porId, verifiers);
```

### 3. Attestor Creates Attestation

```solidity
// Attestor pushes attestation hash
bytes32 attestationHash = keccak256(attestationData);
registry.setAttestation(porId, attestationHash);
```

### 4. Verifiers Verify Attestation

```solidity
// Each verifier submits their verification
// Must provide the expected attestation hash to prevent race conditions and frontrunning attacks
registry.setVerification(porId, attestationHash, verificationHash);
```

### 5. Reading Verification Data

```solidity
// Get all verifications in one call
VerificationData[] memory verifications = registry.getAllVerifications(porId);

for (uint i = 0; i < verifications.length; i++) {
    console.log("Verifier:", verifications[i].verifier);
    console.log("Hash:", verifications[i].verificationHash);
    console.log("Timestamp:", verifications[i].timestamp);
}
```