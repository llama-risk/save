// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

/**
 * @title IGporBaseRegistry
 * @notice Interface for GporBaseRegistry contract
 * @dev Interface for attestation and verification registry with access control
 */
interface IGporBaseRegistry {
    // ============ Structs ============

    struct AttestationData {
        bytes32 attestationHash;
        address attestor;
        uint48 timestamp;
    }

    struct VerificationData {
        bytes32 verificationHash;
        address verifier;
        uint48 timestamp;
    }

    enum PorFormat {
        GPOR,
        INLINE,
        OBJECT
    }

    // ============ Custom Errors ============

    error IPFSHashIsZero();
    error AttestorIsZeroAddress();
    error AttestorAlreadySet();
    error VerifierIsZeroAddress();
    error AttestationAlreadyExists();
    error AttestationDoesNotExist();
    error AttestationHashMismatch();
    error NoAttestorToRevoke();
    error NotAuthorizedToAttest();
    error NotAuthorizedToVerify();
    error PorIdEmpty();
    error PorIdAlreadyExists();
    error PorIdDoesNotExist();
    error InvalidPorFormat();
    error PorNameEmpty();
    error VerifiersArrayEmpty();
    error TooManyVerifiers();

    // ============ Constants ============

    function MAX_VERIFICATIONS_PER_ATTESTATION() external view returns (uint256);

    // ============ Events ============

    event AttestationSet(
        bytes32 indexed porId,
        address indexed attestorAddress,
        bytes32 attestationHash,
        uint48 timestamp
    );

    event VerificationSet(
        bytes32 indexed porId,
        address indexed verifierAddress,
        bytes32 indexed attestationHash,
        bytes32 previousVerificationHash,
        bytes32 newVerificationHash,
        uint48 timestamp
    );

    event AttestorSet(
        bytes32 indexed porId,
        address oldAttestor,
        address indexed newAttestor
    );

    event VerifierAuthorized(
        bytes32 indexed porId,
        address indexed verifier
    );

    event VerifierRevoked(
        bytes32 indexed porId,
        address indexed verifier
    );

    event PorIdAdded(bytes32 indexed porId, string porName, PorFormat format);
    event PorIdRemoved(bytes32 indexed porId, string porName, PorFormat format);

    // ============ State Variable Getters ============

    function porIdToLatestAttestation(bytes32 porId)
        external
        view
        returns (
            bytes32 attestationHash,
            address attestor,
            uint48 timestamp
        );

    function porIdToVerifications(bytes32 porId, address verifier)
        external
        view
        returns (
            bytes32 verificationHash,
            address verifierAddress,
            uint48 timestamp
        );

    function porIdToAuthorizedAttestor(bytes32 porId)
        external
        view
        returns (address);

    function isVerifierAuthorized(bytes32 porId, address verifier)
        external
        view
        returns (bool);

    function porIdToFormat(bytes32 porId) external view returns (PorFormat);

    function porIdToName(bytes32 porId) external view returns (string memory);

    function porIdToVerifiers(bytes32 porId, uint256 index) external view returns (address);

    function porIdToAuthorizedVerifiers(bytes32 porId, uint256 index) external view returns (address);

    // ============ Access Control Functions ============

    /**
     * @notice Add a POR ID with a specific format
     * @param porName The POR name (ID will be generated as SHA256 hash of the name)
     * @param format The POR format: 0=GPOR, 1=INLINE, 2=OBJECT
     */
    function addPor(string calldata porName, PorFormat format) external;

    /**
     * @notice Remove a POR ID
     * @param porId The POR ID to remove
     */
    function removePor(bytes32 porId) external;

    /**
     * @notice Set the attestor for a specific porId (only one attestor per porId)
     * @param porId The POR ID to set attestor for
     * @param attestor The address to authorize as the sole attestor
     */
    function setAttestor(bytes32 porId, address attestor) external;

    /**
     * @notice Revoke the attestor for a specific porId
     * @param porId The POR ID to revoke attestor for
     */
    function revokeAttestor(bytes32 porId) external;

    /**
     * @notice Authorize addresses to verify attestations for a specific porId
     * @param porId The POR ID to grant verification access for
     * @param verifiers Array of addresses to authorize (can be single address)
     */
    function authorizeVerifiers(bytes32 porId, address[] calldata verifiers)
        external;

    /**
     * @notice Revoke addresses' ability to verify attestations for a specific porId
     * @param porId The POR ID to revoke verification access for
     * @param verifiers Array of addresses to revoke (can be single address)
     */
    function revokeVerifiers(bytes32 porId, address[] calldata verifiers)
        external;

    // ============ Attestation Functions ============

    /**
     * @notice Set attestation IPFS hash for a porId
     * @param porId The POR ID this attestation is for
     * @param attestationHash The IPFS hash of the attestation data
     */
    function setAttestation(
        bytes32 porId,
        bytes32 attestationHash
    ) external;

    // ============ Verification Functions ============

    /**
     * @notice Set a verification for the latest attestation of a porId
     * @dev Automatically handles both new verifications and updates to existing ones
     * @param porId The POR ID being verified
     * @param expectedAttestationHash The expected attestation hash to verify against (prevents race conditions)
     * @param verificationHash The IPFS hash of the verification data
     */
    function setVerification(
        bytes32 porId,
        bytes32 expectedAttestationHash,
        bytes32 verificationHash
    ) external;

    // ============ View Functions ============

    /**
     * @notice Check if a porId exists
     * @param porId The POR ID to check
     * @return True if the porId exists
     */
    function porExists(bytes32 porId) external view returns (bool);

    /**
     * @notice Check if an address is authorized to attest for a porId
     * @param porId The POR ID
     * @param attestor The address to check
     * @return True if the address is the authorized attestor
     */
    function isAttestorAuthorized(bytes32 porId, address attestor)
        external
        view
        returns (bool);

    /**
     * @notice Get all verification data for a porId in a single call
     * @param porId The POR ID to query
     * @return Array of VerificationData structs
     */
    function getAllVerifications(bytes32 porId)
        external
        view
        returns (VerificationData[] memory);
}

