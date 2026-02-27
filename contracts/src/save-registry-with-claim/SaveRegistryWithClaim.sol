// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.33;

import {SaveBaseRegistry} from "../save-base-registry/SaveBaseRegistry.sol";
import {ISaveRegistryWithClaim} from "./ISaveRegistryWithClaim.sol";

/**
 * @title SaveRegistryWithClaim
 * @notice Extended registry with claim management for Proof IDs
 * @dev Adds claim tracking with provider authorization, claims auto-override on update
 */
contract SaveRegistryWithClaim is ISaveRegistryWithClaim, SaveBaseRegistry {
    // ============ State Variables ============

    /**
     * @notice Mapping from claim hash to Claim data
     * @dev Stores the full claim information for each claim hash
     */
    mapping(bytes32 => Claim) public claims;

    /**
     * @notice Mapping from proofId to array of claim hashes
     * @dev Tracks all current claims for each Proof ID across all providers and types
     */
    mapping(bytes32 => bytes32[]) public proofIdToClaims;

    /**
     * @notice Mapping from claim type ID to claim type name
     * @dev Allows on-chain lookup of claim type names from their IDs
     *      Claim type ID = sha256(claimTypeName)
     */
    mapping(bytes32 => string) public claimTypeNames;

    /**
     * @notice Mapping from (proofId, claimTypeId, claimProvider) to authorization status
     * @dev Three-level mapping: proofId -> claimTypeId -> claimProvider -> bool
     *      Allows granular authorization per Proof ID and claim type
     */
    mapping(bytes32 => mapping(bytes32 => mapping(address => bool))) public authorizedClaimProviders;

    /**
     * @notice Mapping from (proofId, claimProvider, claimTypeId) to claim hash
     * @dev Three-level mapping: proofId -> claimProvider -> claimTypeId -> claimHash
     *      Used to track current claim per provider per type (enables auto-overrides)
     *      When a provider submits a new claim of the same type, the old one is replaced
     */
    mapping(bytes32 => mapping(address => mapping(bytes32 => bytes32))) public currentClaimLookup;

    /**
     * @notice Struct to track an authorization record for cleanup on Proof removal
     * @param claimTypeId The claim type ID
     * @param claimProvider The authorized provider address
     */
    struct AuthorizationRecord {
        bytes32 claimTypeId;
        address claimProvider;
    }

    /**
     * @notice Mapping from proofId to array of authorization records
     * @dev Used to track all authorizations for cleanup when Proof is removed
     */
    mapping(bytes32 => AuthorizationRecord[]) internal authorizationRecords;

    /**
     * @notice Maximum number of (provider, claimType) authorizations per Proof
     */
    uint256 public constant MAX_AUTHORIZATIONS_PER_PROOF = 16;

    // ============ Constructor ============

    constructor() SaveBaseRegistry() {}

    // ============ Access Control Functions ============

    /**
     * @notice Authorize a claim provider for a specific proofId and claimType
     * @dev Only callable by contract owner
     *      Provider authorization is granular - specific to both Proof ID and claim type
     *      A provider can be authorized for multiple claim types on the same Proof ID
     *      Claim type ID is computed as sha256(claimTypeName)
     * @param proofId The Proof ID to grant claim provider access for
     * @param claimTypeName The claim type name (will be hashed to get claimTypeId)
     * @param claimProvider The address to authorize
     */
    function authorizeClaimProvider(bytes32 proofId, string calldata claimTypeName, address claimProvider)
        external
        onlyOwner
    {
        require(claimProvider != address(0), ClaimProviderIsZeroAddress());
        require(bytes(claimTypeName).length > 0, ClaimTypeEmpty());
        require(proofId != bytes32(0), ProofIdEmpty());
        require(proofExists(proofId), ProofIdDoesNotExist());

        // Compute claim type ID
        bytes32 claimTypeId = sha256(bytes(claimTypeName));

        // Revert if already authorized
        require(!authorizedClaimProviders[proofId][claimTypeId][claimProvider], ClaimProviderAlreadyAuthorized());

        // Check authorization limit
        require(authorizationRecords[proofId].length < MAX_AUTHORIZATIONS_PER_PROOF, TooManyAuthorizations());

        // Store claim type name if not already stored
        if (bytes(claimTypeNames[claimTypeId]).length == 0) {
            claimTypeNames[claimTypeId] = claimTypeName;
        }

        authorizedClaimProviders[proofId][claimTypeId][claimProvider] = true;

        // Track for cleanup on Proof removal
        authorizationRecords[proofId].push(
            AuthorizationRecord({claimTypeId: claimTypeId, claimProvider: claimProvider})
        );

        emit ClaimProviderAuthorized(proofId, claimTypeName, claimProvider);
    }

    /**
     * @notice Revoke a claim provider's authorization for a specific proofId and claimType
     * @dev Only callable by contract owner
     *      Revocation removes authorization AND deletes the provider's current claim for this type
     *      This follows the same pattern as revokeAttestor/revokeVerifiers which clear produced data
     *      Revocation is specific to the Proof ID and claim type - other authorizations remain intact
     * @param proofId The Proof ID to revoke claim provider access for
     * @param claimTypeId The claim type ID to revoke authorization for
     * @param claimProvider The address to revoke
     */
    function revokeClaimProvider(bytes32 proofId, bytes32 claimTypeId, address claimProvider) external onlyOwner {
        require(proofId != bytes32(0), ProofIdEmpty());
        require(proofExists(proofId), ProofIdDoesNotExist());
        require(claimTypeId != bytes32(0), ClaimTypeEmpty());
        require(bytes(claimTypeNames[claimTypeId]).length > 0, ClaimTypeNotRegistered());
        require(authorizedClaimProviders[proofId][claimTypeId][claimProvider], ClaimProviderNotAuthorizedForRevoke());

        // Revoke authorization
        authorizedClaimProviders[proofId][claimTypeId][claimProvider] = false;

        // Remove from authorization records (simple linear search since max 16)
        AuthorizationRecord[] storage records = authorizationRecords[proofId];
        uint256 len = records.length;
        for (uint256 i = 0; i < len;) {
            if (records[i].claimTypeId == claimTypeId && records[i].claimProvider == claimProvider) {
                // Swap with last element and pop
                records[i] = records[len - 1];
                records.pop();
                break;
            }
            unchecked {
                ++i;
            }
        }

        // Clear the provider's current claim for this type (if any)
        _clearProviderClaim(proofId, claimProvider, claimTypeId);

        emit ClaimProviderRevoked(proofId, claimTypeId, claimProvider);
    }

    // ============ Claim Functions ============

    /**
     * @notice Add or update a claim for a proofId
     * @dev Caller must be authorized for the specified Proof ID and claim type
     *      Auto-override behavior: If provider already has a claim for this type:
     *        - Old claim is replaced in the proofIdToClaims array
     *        - Old claim data is deleted (gas refund)
     *        - New claim takes its place
     *      Claim hashes must be unique across the entire system
     *      Each provider can have one current claim per claim type per Proof ID
     * @param proofId The Proof ID to add the claim for
     * @param claimHash The IPFS hash of the claim data (must be unique)
     * @param claimTypeId The claim type ID of the claim being added
     */
    function addClaim(bytes32 proofId, bytes32 claimHash, bytes32 claimTypeId) external {
        // Validate inputs
        require(proofId != bytes32(0), ProofIdEmpty());
        require(proofExists(proofId), ProofIdDoesNotExist());
        require(claimTypeId != bytes32(0), ClaimTypeEmpty());
        require(bytes(claimTypeNames[claimTypeId]).length > 0, ClaimTypeNotRegistered());
        require(claimHash != bytes32(0), ClaimHashIsZero());
        require(claims[claimHash].timestamp == 0, ClaimAlreadyExists());

        // Check claim provider is authorized for this proofId and claimTypeId
        require(authorizedClaimProviders[proofId][claimTypeId][msg.sender], ClaimProviderNotAuthorized());

        // Get previous claim hash if exists
        bytes32 previousClaimHash = currentClaimLookup[proofId][msg.sender][claimTypeId];

        // Cache timestamp
        uint48 currentTime = uint48(block.timestamp);

        // Create claim
        claims[claimHash] =
            Claim({proofId: proofId, claimProvider: msg.sender, claimTypeId: claimTypeId, timestamp: currentTime});

        // Update type's claims array
        if (previousClaimHash != bytes32(0)) {
            // Replace old claim in array
            // Note: Previous claim must exist in array since currentClaimLookup and proofIdToClaims
            //       are always updated together atomically in addClaim() and cleared together in _clearClaims()
            bytes32[] storage claimArray = proofIdToClaims[proofId];
            uint256 length = claimArray.length;

            for (uint256 i = 0; i < length;) {
                if (claimArray[i] == previousClaimHash) {
                    claimArray[i] = claimHash;
                    break;
                }
                unchecked {
                    ++i;
                }
            }

            // Remove old claim data (gas refund)
            delete claims[previousClaimHash];
        } else {
            // Add new claim to array
            proofIdToClaims[proofId].push(claimHash);
        }

        // Update current claim lookup
        currentClaimLookup[proofId][msg.sender][claimTypeId] = claimHash;

        emit NewClaim(proofId, msg.sender, claimTypeId, previousClaimHash, claimHash, currentTime);
    }

    // ============ Internal Functions ============

    /**
     * @notice Clear a single provider's claim for a specific type
     * @dev Removes the claim from claims mapping, proofIdToClaims array, and currentClaimLookup
     *      No-op if the provider has no current claim for this type
     * @param proofId The Proof ID
     * @param claimProvider The provider whose claim to clear
     * @param claimTypeId The claim type ID
     */
    function _clearProviderClaim(bytes32 proofId, address claimProvider, bytes32 claimTypeId) internal {
        bytes32 claimHash = currentClaimLookup[proofId][claimProvider][claimTypeId];
        if (claimHash == bytes32(0)) return;

        // Clear lookup
        delete currentClaimLookup[proofId][claimProvider][claimTypeId];

        // Delete claim data
        delete claims[claimHash];

        // Remove from proofIdToClaims array (swap-and-pop)
        bytes32[] storage claimArray = proofIdToClaims[proofId];
        uint256 length = claimArray.length;
        for (uint256 i = 0; i < length;) {
            if (claimArray[i] == claimHash) {
                claimArray[i] = claimArray[length - 1];
                claimArray.pop();
                break;
            }
            unchecked {
                ++i;
            }
        }

        emit ClaimDeleted(proofId, claimProvider, claimTypeId, claimHash, uint48(block.timestamp));
    }

    /**
     * @notice Clear all claims for a proofId
     * @dev Internal function used by hooks to remove all claims
     *      Clears claim data, lookups, and the claim array for the specified Proof ID
     * @param proofId The Proof ID to clear claims for
     */
    function _clearClaims(bytes32 proofId) internal {
        bytes32[] storage claimList = proofIdToClaims[proofId];
        uint256 len = claimList.length;
        for (uint256 i = 0; i < len;) {
            bytes32 claimHash = claimList[i];

            // Cache values before deletion to avoid extra storage reads
            Claim storage claim = claims[claimHash];
            address provider = claim.claimProvider;
            bytes32 typeId = claim.claimTypeId;

            // Clear the current claim lookup
            delete currentClaimLookup[proofId][provider][typeId];

            // Delete claim data
            delete claims[claimHash];

            // Emit deletion event
            emit ClaimDeleted(proofId, provider, typeId, claimHash, uint48(block.timestamp));

            unchecked {
                ++i;
            }
        }
        delete proofIdToClaims[proofId];
    }

    /**
     * @notice Clear all claim provider authorizations for a proofId
     * @dev Internal function used by hooks to remove all authorizations
     * @param proofId The Proof ID to clear authorizations for
     */
    function _clearAuthorizations(bytes32 proofId) internal {
        AuthorizationRecord[] storage records = authorizationRecords[proofId];
        uint256 len = records.length;
        for (uint256 i = 0; i < len;) {
            AuthorizationRecord storage record = records[i];
            delete authorizedClaimProviders[proofId][record.claimTypeId][record.claimProvider];
            unchecked {
                ++i;
            }
        }
        delete authorizationRecords[proofId];
    }

    // ============ Hook Overrides ============

    /**
     * @notice Hook override: Clear claims and authorizations when Proof is removed
     * @dev Calls parent to clear attestation and verifications, then clears claims and authorizations
     * @param proofId The Proof ID being removed
     */
    function _afterRemoveProof(bytes32 proofId) internal override {
        // Call parent to clear attestation and verifications
        super._afterRemoveProof(proofId);

        // Clear claims specific to this registry
        _clearClaims(proofId);

        // Clear all claim provider authorizations
        _clearAuthorizations(proofId);
    }

    // ============ View Functions ============

    /**
     * @notice Get all current claim hashes for a proofId
     * @dev Returns all claims across all providers and claim types for the specified Proof ID
     *      Array may contain claims from multiple providers and claim types
     * @param proofId The Proof ID to query
     * @return Array of claim hashes currently associated with the Proof ID
     */
    function getClaimsForProofId(bytes32 proofId) external view returns (bytes32[] memory) {
        return proofIdToClaims[proofId];
    }
}
