// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import "@openzeppelin/contracts/access/Ownable2Step.sol";
import "./IGporBaseRegistry.sol";

/**
 * @title GporBaseRegistry
 * @notice Registry for attestations and their verifications with access control
 * @dev Manages attestation hashes and verification hashes with proper relationships and permissions
 */
contract GporBaseRegistry is Ownable2Step, IGporBaseRegistry {
    // ============ Constants ============
    
    /// @notice Maximum number of verifications allowed per attestation
    uint256 public constant override MAX_VERIFICATIONS_PER_ATTESTATION = 16;

    // ============ State Variables ============

    /// @notice Mapping from porId to latest attestation data
    mapping(bytes32 => IGporBaseRegistry.AttestationData) public porIdToLatestAttestation;

    /// @notice Mapping from (porId, verifier) to verification data
    mapping(bytes32 => mapping(address => IGporBaseRegistry.VerificationData)) public porIdToVerifications;

    /// @notice Mapping from porId to list of verifiers who have verified the latest attestation
    mapping(bytes32 => address[]) public porIdToVerifiers;

    /// @notice Mapping from porId to list of authorized verifiers
    mapping(bytes32 => address[]) public porIdToAuthorizedVerifiers;

    /// @notice Mapping from porId to the single authorized attestor
    mapping(bytes32 => address) public porIdToAuthorizedAttestor;

    /// @notice Mapping to check if an address can verify for a specific porId in O(1)
    mapping(bytes32 => mapping(address => bool)) public isVerifierAuthorized;

    /// @notice Mapping from porId to format
    mapping(bytes32 => IGporBaseRegistry.PorFormat) public porIdToFormat;

    /// @notice Mapping from porId to porName
    mapping(bytes32 => string) public porIdToName;


    // ============ Modifiers ============

    modifier canAttest(bytes32 porId) {
        _canAttest(porId);
        _;
    }

    modifier canVerify(bytes32 porId) {
        _canVerify(porId);
        _;
    }

    // ============ Constructor ============

    constructor() Ownable(msg.sender) {}

    // ============ Access Control Functions ============

    /**
     * @notice Add a POR ID with a specific format
     * @param porName The POR name (ID will be generated as SHA256 hash of the name)
     * @param format The POR format: 0=GPOR, 1=INLINE, 2=OBJECT
     */
    function addPor(string calldata porName, IGporBaseRegistry.PorFormat format) external onlyOwner {
        require(bytes(porName).length > 0, PorNameEmpty());
        require(uint8(format) <= uint8(IGporBaseRegistry.PorFormat.OBJECT), InvalidPorFormat());
        
        // Generate porId as SHA256 hash of the name
        bytes32 porId = sha256(bytes(porName));
        
        // Check if the generated ID already exists
        require(!porExists(porId), PorIdAlreadyExists());
        
        porIdToFormat[porId] = format;
        porIdToName[porId] = porName;
        
        emit PorIdAdded(porId, porName, format);
    }

    /**
     * @notice Remove a POR ID
     * @param porId The POR ID to remove
     */
    function removePor(bytes32 porId) external onlyOwner {
        require(porExists(porId), PorIdDoesNotExist());
        
        // Cache values before deletion for event
        string memory porName = porIdToName[porId];
        IGporBaseRegistry.PorFormat format = porIdToFormat[porId];
        
        _clearVerifications(porId);
        
        // Clear authorized verifiers
        address[] storage authVerifiers = porIdToAuthorizedVerifiers[porId];
        for (uint256 i = 0; i < authVerifiers.length;) {
            delete isVerifierAuthorized[porId][authVerifiers[i]];
            unchecked { ++i; }
        }
        delete porIdToAuthorizedVerifiers[porId];
        
        delete porIdToLatestAttestation[porId];
        delete porIdToAuthorizedAttestor[porId];
        delete porIdToFormat[porId];
        delete porIdToName[porId];
        
        emit PorIdRemoved(porId, porName, format);
    }

    /**
     * @notice Set the attestor for a specific porId (only one attestor per porId)
     * @param porId The POR ID to set attestor for
     * @param attestor The address to authorize as the sole attestor
     */
    function setAttestor(bytes32 porId, address attestor) external onlyOwner {
        require(attestor != address(0), AttestorIsZeroAddress());
        require(porExists(porId), PorIdDoesNotExist());
        address oldAttestor = porIdToAuthorizedAttestor[porId];
        require(oldAttestor != attestor, AttestorAlreadySet());
        porIdToAuthorizedAttestor[porId] = attestor;
        emit AttestorSet(porId, oldAttestor, attestor);
    }

    /**
     * @notice Revoke the attestor for a specific porId
     * @param porId The POR ID to revoke attestor for
     */
    function revokeAttestor(bytes32 porId) external onlyOwner {
        require(porExists(porId), PorIdDoesNotExist());
        address oldAttestor = porIdToAuthorizedAttestor[porId];
        require(oldAttestor != address(0), NoAttestorToRevoke());
        delete porIdToAuthorizedAttestor[porId];
        emit AttestorSet(porId, oldAttestor, address(0));
    }

    /**
     * @notice Authorize addresses to verify attestations for a specific porId
     * @param porId The POR ID to grant verification access for
     * @param verifiers Array of addresses to authorize (can be single address)
     */
    function authorizeVerifiers(bytes32 porId, address[] calldata verifiers) external onlyOwner {
        require(verifiers.length > 0, VerifiersArrayEmpty());
        require(porExists(porId), PorIdDoesNotExist());
        
        // Count how many new verifiers we're adding (not already authorized)
        uint256 newVerifiersCount = 0;
        for (uint256 i = 0; i < verifiers.length;) {
            require(verifiers[i] != address(0), VerifierIsZeroAddress());
            if (!isVerifierAuthorized[porId][verifiers[i]]) {
                unchecked { ++newVerifiersCount; }
            }
            unchecked { ++i; }
        }
        
        // Check that current + new doesn't exceed max
        require(
            porIdToAuthorizedVerifiers[porId].length + newVerifiersCount <= MAX_VERIFICATIONS_PER_ATTESTATION,
            TooManyVerifiers()
        );
        
        // Authorize verifiers
        for (uint256 i = 0; i < verifiers.length;) {
            if (!isVerifierAuthorized[porId][verifiers[i]]) {
                isVerifierAuthorized[porId][verifiers[i]] = true;
                porIdToAuthorizedVerifiers[porId].push(verifiers[i]);
                emit VerifierAuthorized(porId, verifiers[i]);
            }
            unchecked { ++i; }
        }
    }

    /**
     * @notice Revoke addresses' ability to verify attestations for a specific porId
     * @param porId The POR ID to revoke verification access for
     * @param verifiers Array of addresses to revoke (can be single address)
     */
    function revokeVerifiers(bytes32 porId, address[] calldata verifiers) external onlyOwner {
        require(verifiers.length > 0, VerifiersArrayEmpty());
        require(porExists(porId), PorIdDoesNotExist());
        
        // Mark verifiers for revocation and emit events
        for (uint256 i = 0; i < verifiers.length;) {
            if (isVerifierAuthorized[porId][verifiers[i]]) {
                isVerifierAuthorized[porId][verifiers[i]] = false;
                emit VerifierRevoked(porId, verifiers[i]);
            }
            unchecked { ++i; }
        }
        
        // Single pass: compact array by filtering out revoked verifiers
        address[] storage authVerifiers = porIdToAuthorizedVerifiers[porId];
        uint256 writeIndex = 0;
        for (uint256 readIndex = 0; readIndex < authVerifiers.length;) {
            // Keep verifiers that are still authorized
            if (isVerifierAuthorized[porId][authVerifiers[readIndex]]) {
                if (writeIndex != readIndex) {
                    authVerifiers[writeIndex] = authVerifiers[readIndex];
                }
                unchecked { ++writeIndex; }
            }
            unchecked { ++readIndex; }
        }
        
        // Trim array to new size
        while (authVerifiers.length > writeIndex) {
            authVerifiers.pop();
        }
    }

    // ============ Attestation Functions ============

    /**
     * @notice Set attestation IPFS hash for a porId
     * @param porId The POR ID this attestation is for
     * @param attestationHash The IPFS hash of the attestation data
     */
    function setAttestation(
        bytes32 porId,
        bytes32 attestationHash
    ) external canAttest(porId) {
        // Validate input
        require(attestationHash != bytes32(0), IPFSHashIsZero());
        
        // Check if attestation already exists for this porId
        IGporBaseRegistry.AttestationData storage existing = porIdToLatestAttestation[porId];
        require(existing.attestationHash != attestationHash, AttestationAlreadyExists());

        // Cache timestamp
        uint48 currentTime = uint48(block.timestamp);

        // Clear all verifications if overriding
        if (existing.attestationHash != bytes32(0)) {
            _clearVerifications(porId);
        }

        // Store new attestation
        porIdToLatestAttestation[porId] = IGporBaseRegistry.AttestationData({
            attestationHash: attestationHash,
            attestor: msg.sender,
            timestamp: currentTime
        });

        emit AttestationSet(porId, msg.sender, attestationHash, currentTime);
    }

    // ============ Verification Functions ============

    /**
     * @notice Set a verification for the latest attestation of a porId
     * @dev Automatically handles both new verifications and updates to existing ones
     * @param porId The POR ID being verified
     * @param expectedAttestationHash The expected attestation hash to verify against (prevents race conditions and frontrunning attacks)
     * @param verificationHash The IPFS hash of the verification data
     */
    function setVerification(
        bytes32 porId,
        bytes32 expectedAttestationHash,
        bytes32 verificationHash
    ) external canVerify(porId) {
        // Validate input
        require(verificationHash != bytes32(0), IPFSHashIsZero());

        // Check attestation exists
        IGporBaseRegistry.AttestationData storage attestation = porIdToLatestAttestation[porId];
        require(attestation.attestationHash != bytes32(0), AttestationDoesNotExist());

        // Verify the expected attestation hash matches the current latest attestation
        require(attestation.attestationHash == expectedAttestationHash, AttestationHashMismatch());

        // Check if verifier already has a verification
        IGporBaseRegistry.VerificationData storage existing = porIdToVerifications[porId][msg.sender];
        bool isUpdate = existing.verificationHash != bytes32(0);

        // Cache previous hash for event
        bytes32 previousVerificationHash = existing.verificationHash;

        // Cache timestamp
        uint48 currentTime = uint48(block.timestamp);

        // Store verification
        porIdToVerifications[porId][msg.sender] = IGporBaseRegistry.VerificationData({
            verificationHash: verificationHash,
            verifier: msg.sender,
            timestamp: currentTime
        });

        // Track verifier if this is a new verification
        if (!isUpdate) {
            porIdToVerifiers[porId].push(msg.sender);
        }

        emit VerificationSet(
            porId,
            msg.sender,
            attestation.attestationHash,
            previousVerificationHash,
            verificationHash,
            currentTime
        );
    }

    // ============ Internal Functions ============

    /**
     * @notice Internal function to check if caller can attest
     * @param porId The POR ID to check
     */
    function _canAttest(bytes32 porId) internal view {
        require(porExists(porId), PorIdDoesNotExist());
        require(porIdToAuthorizedAttestor[porId] == msg.sender, NotAuthorizedToAttest());
    }

    /**
     * @notice Internal function to check if caller can verify
     * @param porId The POR ID to check
     */
    function _canVerify(bytes32 porId) internal view {
        require(porExists(porId), PorIdDoesNotExist());
        require(isVerifierAuthorized[porId][msg.sender], NotAuthorizedToVerify());
    }

    /**
     * @notice Clear all verifications for a porId
     * @param porId The POR ID to clear verifications for
     */
    function _clearVerifications(bytes32 porId) internal {
        address[] storage verifierList = porIdToVerifiers[porId];
        for (uint256 i = 0; i < verifierList.length;) {
            delete porIdToVerifications[porId][verifierList[i]];
            unchecked { ++i; }
        }
        delete porIdToVerifiers[porId];
    }

    // ============ View Functions ============

    /**
     * @notice Check if a porId exists
     * @param porId The POR ID to check
     * @return True if the porId exists
     */
    function porExists(bytes32 porId) public view returns (bool) {
        return bytes(porIdToName[porId]).length > 0;
    }

    /**
     * @notice Check if an address is authorized to attest for a porId
     * @param porId The POR ID
     * @param attestor The address to check
     * @return True if the address is the authorized attestor
     */
    function isAttestorAuthorized(bytes32 porId, address attestor) 
        external 
        view 
        returns (bool) 
    {
        return porIdToAuthorizedAttestor[porId] == attestor;
    }

    /**
     * @notice Get all verification data for a porId in a single call
     * @param porId The POR ID to query
     * @return Array of VerificationData structs
     */
    function getAllVerifications(bytes32 porId) 
        external 
        view 
        returns (IGporBaseRegistry.VerificationData[] memory) 
    {
        address[] storage verifierList = porIdToVerifiers[porId];
        uint256 len = verifierList.length;
        
        IGporBaseRegistry.VerificationData[] memory verifications = 
            new IGporBaseRegistry.VerificationData[](len);
        
        for (uint256 i = 0; i < len;) {
            address verifier = verifierList[i];
            verifications[i] = porIdToVerifications[porId][verifier];
            
            unchecked { ++i; }
        }
        
        return verifications;
    }

}
