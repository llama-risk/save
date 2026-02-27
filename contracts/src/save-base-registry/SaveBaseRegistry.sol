// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.33;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "./ISaveBaseRegistry.sol";

/**
 * @title SaveBaseRegistry
 * @notice Registry for attestations and their verifications with access control
 * @dev Manages attestation hashes and verification hashes with proper relationships and permissions
 */
contract SaveBaseRegistry is Ownable2Step, ISaveBaseRegistry {
    // ============ Constants ============

    /// @notice Maximum number of verifications allowed per attestation
    uint256 public constant override MAX_VERIFICATIONS_PER_ATTESTATION = 16;

    // ============ State Variables ============

    /// @notice Mapping from proofId to latest attestation data
    mapping(bytes32 => ISaveBaseRegistry.AttestationData) public proofIdToLatestAttestation;

    /// @notice Mapping from (proofId, verifier) to verification data
    mapping(bytes32 => mapping(address => ISaveBaseRegistry.VerificationData)) public proofIdToVerifications;

    /// @notice Mapping from proofId to list of verifiers who have verified the latest attestation
    mapping(bytes32 => address[]) public proofIdToVerifiers;

    /// @notice Mapping from proofId to list of authorized verifiers
    mapping(bytes32 => address[]) public proofIdToAuthorizedVerifiers;

    /// @notice Mapping from proofId to the single authorized attestor
    mapping(bytes32 => address) public proofIdToAuthorizedAttestor;

    /// @notice Mapping to check if an address can verify for a specific proofId in O(1)
    mapping(bytes32 => mapping(address => bool)) public isVerifierAuthorized;

    /// @notice Mapping from proofId to format
    mapping(bytes32 => ISaveBaseRegistry.ProofFormat) public proofIdToFormat;

    /// @notice Mapping from proofId to proofName
    mapping(bytes32 => string) public proofIdToName;

    // ============ Modifiers ============

    modifier canAttest(bytes32 proofId) {
        _canAttest(proofId);
        _;
    }

    modifier canVerify(bytes32 proofId) {
        _canVerify(proofId);
        _;
    }

    // ============ Constructor ============

    constructor() Ownable(msg.sender) {}

    // ============ Access Control Functions ============

    /**
     * @notice Add a Proof ID with a specific format
     * @param proofName The Proof name (ID will be generated as SHA256 hash of the name)
     * @param format The Proof format: 0=SAVE, 1=INLINE, 2=OBJECT
     */
    function addProof(string calldata proofName, ISaveBaseRegistry.ProofFormat format) external onlyOwner {
        require(bytes(proofName).length > 0, ProofNameEmpty());
        require(uint8(format) <= uint8(ISaveBaseRegistry.ProofFormat.OBJECT), InvalidProofFormat());

        // Generate proofId as SHA256 hash of the name
        bytes32 proofId = sha256(bytes(proofName));

        // Check if the generated ID already exists
        require(!proofExists(proofId), ProofIdAlreadyExists());

        proofIdToFormat[proofId] = format;
        proofIdToName[proofId] = proofName;

        emit ProofIdAdded(proofId, proofName, format);
    }

    /**
     * @notice Remove a Proof ID
     * @param proofId The Proof ID to remove
     */
    function removeProof(bytes32 proofId) external onlyOwner {
        require(proofExists(proofId), ProofIdDoesNotExist());

        // Cache values before deletion for event
        string memory proofName = proofIdToName[proofId];
        ISaveBaseRegistry.ProofFormat format = proofIdToFormat[proofId];

        // Clear authorized verifiers
        address[] storage authVerifiers = proofIdToAuthorizedVerifiers[proofId];
        for (uint256 i = 0; i < authVerifiers.length;) {
            delete isVerifierAuthorized[proofId][authVerifiers[i]];
            unchecked {
                ++i;
            }
        }
        delete proofIdToAuthorizedVerifiers[proofId];

        delete proofIdToAuthorizedAttestor[proofId];
        delete proofIdToFormat[proofId];
        delete proofIdToName[proofId];

        // Hook: clear attestation, verifications, and derived contract data
        _afterRemoveProof(proofId);

        emit ProofIdRemoved(proofId, proofName, format);
    }

    /**
     * @notice Set the attestor for a specific proofId (only one attestor per proofId)
     * @param proofId The Proof ID to set attestor for
     * @param attestor The address to authorize as the sole attestor
     */
    function setAttestor(bytes32 proofId, address attestor) external onlyOwner {
        require(attestor != address(0), AttestorIsZeroAddress());
        require(proofExists(proofId), ProofIdDoesNotExist());
        address oldAttestor = proofIdToAuthorizedAttestor[proofId];
        require(oldAttestor != attestor, AttestorAlreadySet());
        proofIdToAuthorizedAttestor[proofId] = attestor;
        emit AttestorSet(proofId, oldAttestor, attestor);
    }

    /**
     * @notice Revoke the attestor for a specific proofId
     * @param proofId The Proof ID to revoke attestor for
     */
    function revokeAttestor(bytes32 proofId) external onlyOwner {
        require(proofExists(proofId), ProofIdDoesNotExist());
        address oldAttestor = proofIdToAuthorizedAttestor[proofId];
        require(oldAttestor != address(0), NoAttestorToRevoke());
        delete proofIdToAuthorizedAttestor[proofId];

        // Hook: clear attestation and verifications when attestor is revoked
        _afterRevokeAttestor(proofId);

        emit AttestorSet(proofId, oldAttestor, address(0));
    }

    /**
     * @notice Authorize addresses to verify attestations for a specific proofId
     * @param proofId The Proof ID to grant verification access for
     * @param verifiers Array of addresses to authorize (can be single address)
     */
    function authorizeVerifiers(bytes32 proofId, address[] calldata verifiers) external onlyOwner {
        require(verifiers.length > 0, VerifiersArrayEmpty());
        require(proofExists(proofId), ProofIdDoesNotExist());

        // Count how many new verifiers we're adding (not already authorized)
        uint256 newVerifiersCount = 0;
        for (uint256 i = 0; i < verifiers.length;) {
            require(verifiers[i] != address(0), VerifierIsZeroAddress());
            if (!isVerifierAuthorized[proofId][verifiers[i]]) {
                unchecked {
                    ++newVerifiersCount;
                }
            }
            unchecked {
                ++i;
            }
        }

        // Check that current + new doesn't exceed max
        require(
            proofIdToAuthorizedVerifiers[proofId].length + newVerifiersCount <= MAX_VERIFICATIONS_PER_ATTESTATION,
            TooManyVerifiers()
        );

        // Authorize verifiers
        for (uint256 i = 0; i < verifiers.length;) {
            if (!isVerifierAuthorized[proofId][verifiers[i]]) {
                isVerifierAuthorized[proofId][verifiers[i]] = true;
                proofIdToAuthorizedVerifiers[proofId].push(verifiers[i]);
                emit VerifierAuthorized(proofId, verifiers[i]);
            }
            unchecked {
                ++i;
            }
        }
    }

    /**
     * @notice Revoke addresses' ability to verify attestations for a specific proofId
     * @param proofId The Proof ID to revoke verification access for
     * @param verifiers Array of addresses to revoke (can be single address)
     */
    function revokeVerifiers(bytes32 proofId, address[] calldata verifiers) external onlyOwner {
        require(verifiers.length > 0, VerifiersArrayEmpty());
        require(proofExists(proofId), ProofIdDoesNotExist());

        // Mark verifiers for revocation and emit events
        for (uint256 i = 0; i < verifiers.length;) {
            if (isVerifierAuthorized[proofId][verifiers[i]]) {
                isVerifierAuthorized[proofId][verifiers[i]] = false;
                emit VerifierRevoked(proofId, verifiers[i]);
            }
            unchecked {
                ++i;
            }
        }

        // Single pass: compact array by filtering out revoked verifiers
        address[] storage authVerifiers = proofIdToAuthorizedVerifiers[proofId];
        uint256 writeIndex = 0;
        for (uint256 readIndex = 0; readIndex < authVerifiers.length;) {
            // Keep verifiers that are still authorized
            if (isVerifierAuthorized[proofId][authVerifiers[readIndex]]) {
                if (writeIndex != readIndex) {
                    authVerifiers[writeIndex] = authVerifiers[readIndex];
                }
                unchecked {
                    ++writeIndex;
                }
            }
            unchecked {
                ++readIndex;
            }
        }

        // Trim array to new size
        while (authVerifiers.length > writeIndex) {
            authVerifiers.pop();
        }

        // Hook: clear verifications from revoked verifiers
        _afterRevokeVerifiers(proofId, verifiers);
    }

    // ============ Attestation Functions ============

    /**
     * @notice Set attestation IPFS hash for a proofId
     * @param proofId The Proof ID this attestation is for
     * @param attestationHash The IPFS hash of the attestation data
     */
    function setAttestation(bytes32 proofId, bytes32 attestationHash) external canAttest(proofId) {
        // Validate input
        require(attestationHash != bytes32(0), IPFSHashIsZero());

        // Check if attestation already exists for this proofId
        ISaveBaseRegistry.AttestationData storage existing = proofIdToLatestAttestation[proofId];
        require(existing.attestationHash != attestationHash, AttestationAlreadyExists());

        // Cache timestamp
        uint48 currentTime = uint48(block.timestamp);

        // Store new attestation
        proofIdToLatestAttestation[proofId] = ISaveBaseRegistry.AttestationData({
            attestationHash: attestationHash, attestor: msg.sender, timestamp: currentTime
        });

        // Hook: clear verifications and derived contract data
        // (No-op on first attestation when there's nothing to clear)
        _afterSetAttestation(proofId, attestationHash);

        emit AttestationSet(proofId, msg.sender, attestationHash, currentTime);
    }

    // ============ Verification Functions ============

    /**
     * @notice Set a verification for the latest attestation of a proofId
     * @dev Automatically handles both new verifications and updates to existing ones
     * @param proofId The Proof ID being verified
     * @param expectedAttestationHash The expected attestation hash to verify against (prevents race conditions and frontrunning attacks)
     * @param verificationHash The IPFS hash of the verification data
     */
    function setVerification(bytes32 proofId, bytes32 expectedAttestationHash, bytes32 verificationHash)
        external
        canVerify(proofId)
    {
        // Validate input
        require(verificationHash != bytes32(0), IPFSHashIsZero());

        // Check attestation exists
        ISaveBaseRegistry.AttestationData storage attestation = proofIdToLatestAttestation[proofId];
        require(attestation.attestationHash != bytes32(0), AttestationDoesNotExist());

        // Verify the expected attestation hash matches the current latest attestation
        require(attestation.attestationHash == expectedAttestationHash, AttestationHashMismatch());

        // Check if verifier already has a verification
        ISaveBaseRegistry.VerificationData storage existing = proofIdToVerifications[proofId][msg.sender];
        bool isOverride = existing.verificationHash != bytes32(0);

        // Cache previous hash for event
        bytes32 previousVerificationHash = existing.verificationHash;

        // Cache timestamp
        uint48 currentTime = uint48(block.timestamp);

        // Store verification
        proofIdToVerifications[proofId][msg.sender] = ISaveBaseRegistry.VerificationData({
            verificationHash: verificationHash, verifier: msg.sender, timestamp: currentTime
        });

        // Track verifier if this is a new verification
        if (!isOverride) {
            proofIdToVerifiers[proofId].push(msg.sender);
        }

        // Hook for derived contracts to add custom logic when verification is set
        _afterSetVerification(proofId, expectedAttestationHash, verificationHash);

        emit VerificationSet(
            proofId, msg.sender, attestation.attestationHash, previousVerificationHash, verificationHash, currentTime
        );
    }

    // ============ Internal Functions ============

    /**
     * @notice Internal function to check if caller can attest
     * @param proofId The Proof ID to check
     */
    function _canAttest(bytes32 proofId) internal view {
        require(proofExists(proofId), ProofIdDoesNotExist());
        require(proofIdToAuthorizedAttestor[proofId] == msg.sender, NotAuthorizedToAttest());
    }

    /**
     * @notice Internal function to check if caller can verify
     * @param proofId The Proof ID to check
     */
    function _canVerify(bytes32 proofId) internal view {
        require(proofExists(proofId), ProofIdDoesNotExist());
        require(isVerifierAuthorized[proofId][msg.sender], NotAuthorizedToVerify());
    }

    /**
     * @notice Clear all verifications for a proofId
     * @param proofId The Proof ID to clear verifications for
     */
    function _clearVerifications(bytes32 proofId) internal {
        address[] storage verifierList = proofIdToVerifiers[proofId];
        for (uint256 i = 0; i < verifierList.length;) {
            delete proofIdToVerifications[proofId][verifierList[i]];
            unchecked {
                ++i;
            }
        }
        delete proofIdToVerifiers[proofId];
    }

    // ============ View Functions ============

    /**
     * @notice Check if a proofId exists
     * @param proofId The Proof ID to check
     * @return True if the proofId exists
     */
    function proofExists(bytes32 proofId) public view returns (bool) {
        return bytes(proofIdToName[proofId]).length > 0;
    }

    /**
     * @notice Check if an address is authorized to attest for a proofId
     * @param proofId The Proof ID
     * @param attestor The address to check
     * @return True if the address is the authorized attestor
     */
    function isAttestorAuthorized(bytes32 proofId, address attestor) external view returns (bool) {
        return proofIdToAuthorizedAttestor[proofId] == attestor;
    }

    /**
     * @notice Get all verification data for a proofId in a single call
     * @param proofId The Proof ID to query
     * @return Array of VerificationData structs
     */
    function getAllVerifications(bytes32 proofId) external view returns (ISaveBaseRegistry.VerificationData[] memory) {
        address[] storage verifierList = proofIdToVerifiers[proofId];
        uint256 len = verifierList.length;

        ISaveBaseRegistry.VerificationData[] memory verifications = new ISaveBaseRegistry.VerificationData[](len);

        for (uint256 i = 0; i < len;) {
            address verifier = verifierList[i];
            verifications[i] = proofIdToVerifications[proofId][verifier];

            unchecked {
                ++i;
            }
        }

        return verifications;
    }

    // ============ Internal Hooks ============

    /**
     * @notice Hook called after setAttestation completes
     * @dev Always clears verifications (no-op on first attestation).
     *      Override in derived contracts to add custom logic.
     *      Call super._afterSetAttestation() in overrides to preserve verification clearing.
     *      The attestationHash is provided for derived contracts that may need it.
     * @param proofId The Proof ID that received the attestation
     */
    function _afterSetAttestation(
        bytes32 proofId,
        bytes32 /* attestationHash */
    )
        internal
        virtual
    {
        _clearVerifications(proofId);
    }

    /**
     * @notice Hook called after setVerification completes
     * @dev Override in derived contracts to add custom logic when verifications are set
     * @param proofId The Proof ID that received the verification
     * @param expectedAttestationHash The attestation hash this verification is for
     * @param verificationHash The verification hash that was set
     */
    function _afterSetVerification(bytes32 proofId, bytes32 expectedAttestationHash, bytes32 verificationHash)
        internal
        virtual {}

    /**
     * @notice Hook called after removeProof cleanup, before event emission
     * @dev Clears attestation and verifications. Override in derived contracts to add custom cleanup.
     *      Call super._afterRemoveProof() in overrides to preserve attestation/verification clearing.
     * @param proofId The Proof ID being removed
     */
    function _afterRemoveProof(bytes32 proofId) internal virtual {
        delete proofIdToLatestAttestation[proofId];
        _clearVerifications(proofId);
    }

    /**
     * @notice Hook called after revokeAttestor, before event emission
     * @dev Clears attestation and verifications when attestor is revoked.
     *      Override in derived contracts to add custom cleanup.
     *      Call super._afterRevokeAttestor() in overrides to preserve attestation/verification clearing.
     * @param proofId The Proof ID whose attestor was revoked
     */
    function _afterRevokeAttestor(bytes32 proofId) internal virtual {
        delete proofIdToLatestAttestation[proofId];
        _clearVerifications(proofId);
    }

    /**
     * @notice Hook called after revokeVerifiers
     * @dev Clears verifications from revoked verifiers.
     *      Override in derived contracts to add custom cleanup.
     *      Call super._afterRevokeVerifiers() in overrides to preserve verification clearing.
     *      This function will loop over an array of 16 verifiers maximum to revoke them.
     * @param proofId The Proof ID whose verifiers were revoked
     * @param verifiers Array of revoked verifier addresses
     */
    function _afterRevokeVerifiers(bytes32 proofId, address[] calldata verifiers) internal virtual {
        // Clear verifications from each revoked verifier
        for (uint256 i = 0; i < verifiers.length;) {
            address verifier = verifiers[i];

            // Check if this verifier had a verification
            if (proofIdToVerifications[proofId][verifier].verificationHash != bytes32(0)) {
                // Delete the verification
                delete proofIdToVerifications[proofId][verifier];

                // Remove from verifier list
                address[] storage verifierList = proofIdToVerifiers[proofId];
                for (uint256 j = 0; j < verifierList.length;) {
                    if (verifierList[j] == verifier) {
                        // Replace with last element and pop
                        verifierList[j] = verifierList[verifierList.length - 1];
                        verifierList.pop();
                        break;
                    }
                    unchecked {
                        ++j;
                    }
                }
            }

            unchecked {
                ++i;
            }
        }
    }
}
