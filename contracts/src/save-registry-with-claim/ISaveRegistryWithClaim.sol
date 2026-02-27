// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.33;

import {ISaveBaseRegistry} from "../save-base-registry/ISaveBaseRegistry.sol";

/**
 * @title ISaveRegistryWithClaim
 * @notice Interface for SaveRegistryWithClaim contract
 * @dev Extends base registry interface with claim management
 */
interface ISaveRegistryWithClaim is ISaveBaseRegistry {
    // ============ Structs ============

    /**
     * @notice Claim data structure
     * @param proofId The Proof ID this claim is associated with
     * @param claimProvider The address that submitted the claim
     * @param claimTypeId The claim type ID (sha256 of claim type name)
     * @param timestamp When the claim was created
     */
    struct Claim {
        bytes32 proofId;
        address claimProvider;
        bytes32 claimTypeId;
        uint48 timestamp;
    }

    // ============ Custom Errors ============

    /// @notice Thrown when attempting to add a claim with a zero hash
    error ClaimHashIsZero();

    /// @notice Thrown when attempting to reuse a claim hash that already exists
    error ClaimAlreadyExists();

    /// @notice Thrown when a non-authorized provider attempts to add a claim
    error ClaimProviderNotAuthorized();

    /// @notice Thrown when attempting to authorize a zero address as a claim provider
    error ClaimProviderIsZeroAddress();

    /// @notice Thrown when a claim type is empty or invalid
    error ClaimTypeEmpty();

    /// @notice Thrown when attempting to revoke a provider that is not authorized
    error ClaimProviderNotAuthorizedForRevoke();

    /// @notice Thrown when attempting to authorize a provider that is already authorized
    error ClaimProviderAlreadyAuthorized();

    /// @notice Thrown when a claim type ID is not registered
    error ClaimTypeNotRegistered();

    /// @notice Thrown when too many claim provider authorizations exist for a Proof
    error TooManyAuthorizations();

    // ============ Constants ============

    /// @notice Maximum number of (provider, claimType) authorizations per Proof
    function MAX_AUTHORIZATIONS_PER_PROOF() external view returns (uint256);

    // ============ Events ============

    /**
     * @notice Emitted when a claim is added or updated
     * @param proofId The Proof ID the claim is for
     * @param claimProvider The provider who submitted the claim
     * @param claimTypeId The claim type ID
     * @param previousClaimHash The hash of the previous claim (bytes32(0) if new)
     * @param claimHash The hash of the new claim
     * @param timestamp When the claim was created
     */
    event NewClaim(
        bytes32 indexed proofId,
        address indexed claimProvider,
        bytes32 indexed claimTypeId,
        bytes32 previousClaimHash,
        bytes32 claimHash,
        uint48 timestamp
    );

    /**
     * @notice Emitted when a claim is deleted
     * @param proofId The Proof ID the claim was for
     * @param claimProvider The provider who owned the claim
     * @param claimTypeId The claim type ID
     * @param claimHash The hash of the deleted claim
     * @param timestamp When the claim was deleted
     */
    event ClaimDeleted(
        bytes32 indexed proofId,
        address indexed claimProvider,
        bytes32 indexed claimTypeId,
        bytes32 claimHash,
        uint48 timestamp
    );

    /**
     * @notice Emitted when a claim provider is authorized
     * @param proofId The Proof ID the authorization is for
     * @param claimTypeName The claim type name the provider is authorized for
     * @param claimProvider The provider being authorized
     */
    event ClaimProviderAuthorized(bytes32 indexed proofId, string indexed claimTypeName, address indexed claimProvider);

    /**
     * @notice Emitted when a claim provider's authorization is revoked
     * @dev Revocation only removes authorization - existing claims remain in the system
     * @param proofId The Proof ID the revocation is for
     * @param claimTypeId The claim type ID being revoked
     * @param claimProvider The provider being revoked
     */
    event ClaimProviderRevoked(bytes32 indexed proofId, bytes32 indexed claimTypeId, address indexed claimProvider);

    // ============ State Variable Getters ============

    /**
     * @notice Get claim data by claim hash
     * @param claimHash The hash of the claim to retrieve
     * @return proofId The Proof ID the claim is for
     * @return claimProvider The address that submitted the claim
     * @return claimTypeId The claim type ID (sha256 of claim type name)
     * @return timestamp When the claim was created
     */
    function claims(bytes32 claimHash)
        external
        view
        returns (bytes32 proofId, address claimProvider, bytes32 claimTypeId, uint48 timestamp);

    /**
     * @notice Get claim type name from claim type ID
     * @dev Auto-generated getter for the claimTypeNames mapping
     * @param claimTypeId The claim type ID (sha256 of claim type name)
     * @return The claim type name string
     */
    function claimTypeNames(bytes32 claimTypeId) external view returns (string memory);

    /**
     * @notice Get a specific claim hash from a Proof ID's claim array
     * @dev This is automatically provided by the public proofIdToClaims mapping
     * @param proofId The Proof ID to query
     * @param index The index in the claims array
     * @return The claim hash at the specified index
     */
    function proofIdToClaims(bytes32 proofId, uint256 index) external view returns (bytes32);

    /**
     * @notice Check if a provider is authorized for a specific Proof ID and claim type ID
     * @param proofId The Proof ID to check
     * @param claimTypeId The claim type ID to check (sha256 of claim type name)
     * @param claimProvider The provider address to check
     * @return True if the provider is authorized, false otherwise
     */
    function authorizedClaimProviders(bytes32 proofId, bytes32 claimTypeId, address claimProvider)
        external
        view
        returns (bool);

    /**
     * @notice Get the current claim hash for a provider and claim type ID
     * @param proofId The Proof ID to query
     * @param claimProvider The provider address
     * @param claimTypeId The claim type ID (sha256 of claim type name)
     * @return The current claim hash, or bytes32(0) if none exists
     */
    function currentClaimLookup(bytes32 proofId, address claimProvider, bytes32 claimTypeId)
        external
        view
        returns (bytes32);

    // ============ Access Control Functions ============

    /**
     * @notice Authorize a claim provider for a specific proofId and claimType
     * @param proofId The Proof ID to grant claim provider access for
     * @param claimTypeName The claim type name the provider is authorized for
     * @param claimProvider The address to authorize
     */
    function authorizeClaimProvider(bytes32 proofId, string calldata claimTypeName, address claimProvider) external;

    /**
     * @notice Revoke a claim provider's authorization for a specific proofId and claimType
     * @dev Removes authorization and deletes the provider's current claim for this type.
     *      Follows the same pattern as revokeAttestor/revokeVerifiers which clear produced data.
     * @param proofId The Proof ID to revoke claim provider access for
     * @param claimTypeId The claim type ID to revoke authorization for
     * @param claimProvider The address to revoke
     */
    function revokeClaimProvider(bytes32 proofId, bytes32 claimTypeId, address claimProvider) external;

    // ============ Claim Functions ============

    /**
     * @notice Add or update a claim for a proofId
     * @dev Automatically overrides previous claim if provider already has one for this type
     * @param proofId The Proof ID to add the claim for
     * @param claimHash The IPFS hash of the claim data
     * @param claimTypeId The claim type ID of the claim being added
     */
    function addClaim(bytes32 proofId, bytes32 claimHash, bytes32 claimTypeId) external;

    // ============ View Functions ============

    /**
     * @notice Get all current claim hashes for a proofId
     * @param proofId The Proof ID to query
     * @return Array of claim hashes
     */
    function getClaimsForProofId(bytes32 proofId) external view returns (bytes32[] memory);
}
