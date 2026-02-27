// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.33;

/**
 * @title ISaveBaseRegistry
 * @notice Interface for SaveBaseRegistry contract
 * @dev Interface for attestation and verification registry with access control
 */
interface ISaveBaseRegistry {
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

    enum ProofFormat {
        SAVE,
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
    error ProofIdEmpty();
    error ProofIdAlreadyExists();
    error ProofIdDoesNotExist();
    error InvalidProofFormat();
    error ProofNameEmpty();
    error VerifiersArrayEmpty();
    error TooManyVerifiers();

    // ============ Constants ============

    function MAX_VERIFICATIONS_PER_ATTESTATION() external view returns (uint256);

    // ============ Events ============

    event AttestationSet(
        bytes32 indexed proofId, address indexed attestorAddress, bytes32 attestationHash, uint48 timestamp
    );

    event VerificationSet(
        bytes32 indexed proofId,
        address indexed verifierAddress,
        bytes32 indexed attestationHash,
        bytes32 previousVerificationHash,
        bytes32 newVerificationHash,
        uint48 timestamp
    );

    event AttestorSet(bytes32 indexed proofId, address oldAttestor, address indexed newAttestor);

    event VerifierAuthorized(bytes32 indexed proofId, address indexed verifier);

    event VerifierRevoked(bytes32 indexed proofId, address indexed verifier);

    event ProofIdAdded(bytes32 indexed proofId, string proofName, ProofFormat format);
    event ProofIdRemoved(bytes32 indexed proofId, string proofName, ProofFormat format);

    // ============ State Variable Getters ============

    function proofIdToLatestAttestation(bytes32 proofId)
        external
        view
        returns (bytes32 attestationHash, address attestor, uint48 timestamp);

    function proofIdToVerifications(bytes32 proofId, address verifier)
        external
        view
        returns (bytes32 verificationHash, address verifierAddress, uint48 timestamp);

    function proofIdToAuthorizedAttestor(bytes32 proofId) external view returns (address);

    function isVerifierAuthorized(bytes32 proofId, address verifier) external view returns (bool);

    function proofIdToFormat(bytes32 proofId) external view returns (ProofFormat);

    function proofIdToName(bytes32 proofId) external view returns (string memory);

    function proofIdToVerifiers(bytes32 proofId, uint256 index) external view returns (address);

    function proofIdToAuthorizedVerifiers(bytes32 proofId, uint256 index) external view returns (address);

    // ============ Access Control Functions ============

    /**
     * @notice Add a Proof ID with a specific format
     * @param proofName The Proof name (ID will be generated as SHA256 hash of the name)
     * @param format The Proof format: 0=SAVE, 1=INLINE, 2=OBJECT
     */
    function addProof(string calldata proofName, ProofFormat format) external;

    /**
     * @notice Remove a Proof ID
     * @param proofId The Proof ID to remove
     */
    function removeProof(bytes32 proofId) external;

    /**
     * @notice Set the attestor for a specific proofId (only one attestor per proofId)
     * @param proofId The Proof ID to set attestor for
     * @param attestor The address to authorize as the sole attestor
     */
    function setAttestor(bytes32 proofId, address attestor) external;

    /**
     * @notice Revoke the attestor for a specific proofId
     * @param proofId The Proof ID to revoke attestor for
     */
    function revokeAttestor(bytes32 proofId) external;

    /**
     * @notice Authorize addresses to verify attestations for a specific proofId
     * @param proofId The Proof ID to grant verification access for
     * @param verifiers Array of addresses to authorize (can be single address)
     */
    function authorizeVerifiers(bytes32 proofId, address[] calldata verifiers) external;

    /**
     * @notice Revoke addresses' ability to verify attestations for a specific proofId
     * @param proofId The Proof ID to revoke verification access for
     * @param verifiers Array of addresses to revoke (can be single address)
     */
    function revokeVerifiers(bytes32 proofId, address[] calldata verifiers) external;

    // ============ Attestation Functions ============

    /**
     * @notice Set attestation IPFS hash for a proofId
     * @param proofId The Proof ID this attestation is for
     * @param attestationHash The IPFS hash of the attestation data
     */
    function setAttestation(bytes32 proofId, bytes32 attestationHash) external;

    // ============ Verification Functions ============

    /**
     * @notice Set a verification for the latest attestation of a proofId
     * @dev Automatically handles both new verifications and updates to existing ones
     * @param proofId The Proof ID being verified
     * @param expectedAttestationHash The expected attestation hash to verify against (prevents race conditions)
     * @param verificationHash The IPFS hash of the verification data
     */
    function setVerification(bytes32 proofId, bytes32 expectedAttestationHash, bytes32 verificationHash) external;

    // ============ View Functions ============

    /**
     * @notice Check if a proofId exists
     * @param proofId The Proof ID to check
     * @return True if the proofId exists
     */
    function proofExists(bytes32 proofId) external view returns (bool);

    /**
     * @notice Check if an address is authorized to attest for a proofId
     * @param proofId The Proof ID
     * @param attestor The address to check
     * @return True if the address is the authorized attestor
     */
    function isAttestorAuthorized(bytes32 proofId, address attestor) external view returns (bool);

    /**
     * @notice Get all verification data for a proofId in a single call
     * @param proofId The Proof ID to query
     * @return Array of VerificationData structs
     */
    function getAllVerifications(bytes32 proofId) external view returns (VerificationData[] memory);
}

