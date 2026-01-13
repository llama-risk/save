// SPDX-License-Identifier: MIT
pragma solidity 0.8.33;

import "../src/gpor-base-registry/GporBaseRegistry.sol";

/**
 * @title GporBaseRegistryTest
 * @notice Test contract demonstrating GporBaseRegistry usage patterns
 * @dev This is a reference implementation showing how to interact with GporBaseRegistry
 */
contract GporBaseRegistryTest {
    GporBaseRegistry public registry;

    event TestResult(string testName, bool passed);

    // Helper to compute porId from porName (sha256)
    function computePorId(string memory porName) internal pure returns (bytes32) {
        return sha256(bytes(porName));
    }

    // Add a POR ID using a string name
    function addPorWithName(string memory porName) internal returns (bytes32) {
        registry.addPor(porName, IGporBaseRegistry.PorFormat.GPOR);
        return computePorId(porName);
    }

    // Helper to convert uint256 to string
    function uint2str(uint256 value) internal pure returns (string memory) {
        if (value == 0) {
            return "0";
        }
        uint256 temp = value;
        uint256 digits;
        while (temp != 0) {
            digits++;
            temp /= 10;
        }
        bytes memory buffer = new bytes(digits);
        while (value != 0) {
            digits -= 1;
            buffer[digits] = bytes1(uint8(48 + uint256(value % 10)));
            value /= 10;
        }
        return string(buffer);
    }

    // Legacy helper for backward compatibility - generates porName from any input
    function addPor(bytes32 seed) internal returns (bytes32) {
        // Generate a unique porName from the seed
        string memory porName = string(abi.encodePacked("test-por-", uint2str(uint256(seed))));
        return addPorWithName(porName);
    }

    // Helper to create single-element array
    function singleAddress(address addr) internal pure returns (address[] memory) {
        address[] memory arr = new address[](1);
        arr[0] = addr;
        return arr;
    }

    constructor() {
        registry = new GporBaseRegistry();
    }

    /**
     * @notice Test basic attestation flow
     */
    function testBasicAttestationFlow() external {
        bytes32 porId = addPorWithName("protocol-x-reserves");
        bytes32 attestationHash = keccak256("attestation-data-1");
        
        // Set this contract as the attestor
        registry.setAttestor(porId, address(this));
        
        // Push attestation
        registry.setAttestation(porId, attestationHash);
        
        // Verify attestation was created
        (
            bytes32 storedHash,
            address attestor,
            uint48 timestamp
        ) = registry.porIdToLatestAttestation(porId);
        
        bool passed = (storedHash == attestationHash && attestor == address(this) && timestamp > 0);
        emit TestResult("testBasicAttestationFlow", passed);
    }

    /**
     * @notice Test attestation override flow
     */
    function testAttestationOverride() external {
        bytes32 porId = addPorWithName("protocol-y-reserves");
        bytes32 oldHash = keccak256("old-attestation");
        bytes32 newHash = keccak256("new-attestation");
        
        // Setup
        registry.setAttestor(porId, address(this));
        registry.setAttestation(porId, oldHash);
        
        // Override with new push
        registry.setAttestation(porId, newHash);
        
        // Verify new is the latest
        (bytes32 latest, , ) = registry.porIdToLatestAttestation(porId);
        
        bool passed = (latest == newHash);
        emit TestResult("testAttestationOverride", passed);
    }

    /**
     * @notice Test verification flow
     */
    function testVerificationFlow() external {
        bytes32 porId = addPorWithName("protocol-z-reserves");
        bytes32 attestationHash = keccak256("attestation-v1");
        bytes32 verificationHash = keccak256("verification-v1");
        
        // Setup
        registry.setAttestor(porId, address(this));
        registry.authorizeVerifiers(porId, singleAddress(address(this)));
        
        // Push attestation
        registry.setAttestation(porId, attestationHash);
        
        // Push verification
        registry.setVerification(porId, attestationHash, verificationHash);
        
        // Verify
        IGporBaseRegistry.VerificationData[] memory verifications = registry.getAllVerifications(porId);
        
        bool passed = (verifications.length == 1 && verifications[0].verificationHash == verificationHash);
        emit TestResult("testVerificationFlow", passed);
    }

    /**
     * @notice Test verification override
     */
    function testVerificationOverride() external {
        bytes32 porId = addPorWithName("protocol-w-reserves");
        bytes32 attestationHash = keccak256("attestation-v2");
        bytes32 oldVerificationHash = keccak256("verification-old");
        bytes32 newVerificationHash = keccak256("verification-new");
        
        // Setup
        registry.setAttestor(porId, address(this));
        registry.authorizeVerifiers(porId, singleAddress(address(this)));
        
        // Push attestation and verification
        registry.setAttestation(porId, attestationHash);
        registry.setVerification(porId, attestationHash, oldVerificationHash);
        
        // Override verification
        registry.setVerification(porId, attestationHash, newVerificationHash);
        
        // Verify new verification is present
        IGporBaseRegistry.VerificationData[] memory verifications = registry.getAllVerifications(porId);
        bool foundNew = false;
        for (uint256 i = 0; i < verifications.length; i++) {
            if (verifications[i].verificationHash == newVerificationHash) {
                foundNew = true;
                break;
            }
        }
        
        bool passed = foundNew;
        emit TestResult("testVerificationOverride", passed);
    }

    /**
     * @notice Test that attestation override clears all verifications
     */
    function testAttestationOverrideClearsVerifications() external {
        bytes32 porId = addPorWithName("protocol-multi-verify");
        bytes32 oldAttestationHash = keccak256("attestation-old");
        bytes32 newAttestationHash = keccak256("attestation-new");
        bytes32 verification1Hash = keccak256("verification-1");
        
        // Setup
        registry.setAttestor(porId, address(this));
        registry.authorizeVerifiers(porId, singleAddress(address(this)));
        
        // Push attestation and verification
        registry.setAttestation(porId, oldAttestationHash);
        registry.setVerification(porId, oldAttestationHash, verification1Hash);
        
        // Verify verification exists
        IGporBaseRegistry.VerificationData[] memory verificationsBefore = registry.getAllVerifications(porId);
        bool hadVerificationBefore = verificationsBefore.length > 0;
        
        // Push new attestation (replaces old one)
        registry.setAttestation(porId, newAttestationHash);
        
        // Verify verifications list is now empty (auto-cleared)
        IGporBaseRegistry.VerificationData[] memory verificationsAfter = registry.getAllVerifications(porId);
        bool noVerificationsAfter = verificationsAfter.length == 0;
        
        bool passed = (hadVerificationBefore && noVerificationsAfter);
        emit TestResult("testAttestationOverrideClearsVerifications", passed);
    }

    /**
     * @notice Test latest attestation tracking
     */
    function testLatestAttestationTracking() external {
        bytes32 porId = addPorWithName("protocol-versioned");
        bytes32 hash1 = keccak256("v1");
        bytes32 hash2 = keccak256("v2");
        bytes32 hash3 = keccak256("v3");
        
        // Setup
        registry.setAttestor(porId, address(this));
        
        // Push first attestation
        registry.setAttestation(porId, hash1);
        (bytes32 latest1, , ) = registry.porIdToLatestAttestation(porId);
        
        // Push second (replaces first)
        registry.setAttestation(porId, hash2);
        (bytes32 latest2, , ) = registry.porIdToLatestAttestation(porId);
        
        // Push third (replaces second)
        registry.setAttestation(porId, hash3);
        (bytes32 latest3, , ) = registry.porIdToLatestAttestation(porId);
        
        bool passed = (latest1 == hash1 && latest2 == hash2 && latest3 == hash3);
        emit TestResult("testLatestAttestationTracking", passed);
    }

    /**
     * @notice Test that verification override replaces old verification
     */
    function testVerificationReplacement() external {
        bytes32 porId = addPorWithName("protocol-filter-test");
        bytes32 attestationHash = keccak256("attestation-filter");
        bytes32 verification1 = keccak256("verification-v1");
        bytes32 verification2 = keccak256("verification-v2");
        
        // Setup
        registry.setAttestor(porId, address(this));
        registry.authorizeVerifiers(porId, singleAddress(address(this)));
        
        // Push attestation and first verification
        registry.setAttestation(porId, attestationHash);
        registry.setVerification(porId, attestationHash, verification1);
        
        // Verify we have 1 verification
        IGporBaseRegistry.VerificationData[] memory verifications1 = registry.getAllVerifications(porId);
        bool step1 = (verifications1.length == 1 && verifications1[0].verificationHash == verification1);
        
        // Override the verification
        registry.setVerification(porId, attestationHash, verification2);
        
        // getAllVerifications now returns only current (old is replaced)
        IGporBaseRegistry.VerificationData[] memory verifications2 = registry.getAllVerifications(porId);
        bool onlyCurrent = (verifications2.length == 1 && verifications2[0].verificationHash == verification2);
        
        bool passed = (step1 && onlyCurrent);
        emit TestResult("testVerificationReplacement", passed);
    }

    /**
     * @notice Test unauthorized attestation reverts
     */
    function testUnauthorizedAttestationReverts() external {
        bytes32 porId = addPorWithName("protocol-unauthorized");
        bytes32 attestationHash = keccak256("attestation-data");
        

        // Don't set any attestor, attempt to push directly
        bool reverted = false;
        try registry.setAttestation(porId, attestationHash) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testUnauthorizedAttestationReverts", reverted);
    }

    /**
     * @notice Test unauthorized verification reverts
     */
    function testUnauthorizedVerificationReverts() external {
        bytes32 porId = addPorWithName("protocol-unauth-verify");
        bytes32 attestationHash = keccak256("attestation-data");
        bytes32 verificationHash = keccak256("verification-data");
        
        // Setup attestation without authorizing verifier
        registry.setAttestor(porId, address(this));
        registry.setAttestation(porId, attestationHash);
        
        // Attempt to verify without authorization
        bool reverted = false;
        try registry.setVerification(porId, attestationHash, verificationHash) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testUnauthorizedVerificationReverts", reverted);
    }

    /**
     * @notice Test zero hash attestation reverts
     */
    function testSetAttestationZeroHashReverts() external {
        bytes32 porId = addPorWithName("protocol-zero-hash");
        
        registry.setAttestor(porId, address(this));
        
        bool reverted = false;
        try registry.setAttestation(porId, bytes32(0)) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testSetAttestationZeroHashReverts", reverted);
    }

    /**
     * @notice Test zero hash verification reverts
     */
    function testPushVerificationZeroHashReverts() external {
        bytes32 porId = addPorWithName("protocol-zero-verify");
        bytes32 attestationHash = keccak256("attestation-data");
        
        registry.setAttestor(porId, address(this));
        registry.authorizeVerifiers(porId, singleAddress(address(this)));
        registry.setAttestation(porId, attestationHash);
        
        bool reverted = false;
        try registry.setVerification(porId, attestationHash, bytes32(0)) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testPushVerificationZeroHashReverts", reverted);
    }

    /**
     * @notice Test duplicate attestation reverts
     */
    function testSetDuplicateAttestationReverts() external {
        bytes32 porId = addPorWithName("protocol-duplicate");
        bytes32 attestationHash = keccak256("attestation-data");
        
        registry.setAttestor(porId, address(this));
        registry.setAttestation(porId, attestationHash);
        
        // Try to push same hash again
        bool reverted = false;
        try registry.setAttestation(porId, attestationHash) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testSetDuplicateAttestationReverts", reverted);
    }

    /**
     * @notice Test canAttest returns correct values
     */
    function testCanAttestPermissions() external {
        bytes32 porId = addPorWithName("protocol-can-attest");
        address authorizedAddress = address(0x1234);
        address unauthorizedAddress = address(0x5678);
        
        // Before setting attestor
        bool canAttestBefore = registry.isAttestorAuthorized(porId, authorizedAddress);
        
        // Set attestor
        registry.setAttestor(porId, authorizedAddress);
        
        // After setting attestor
        bool canAttestAuthorized = registry.isAttestorAuthorized(porId, authorizedAddress);
        bool canAttestUnauthorized = registry.isAttestorAuthorized(porId, unauthorizedAddress);
        
        bool passed = (!canAttestBefore && canAttestAuthorized && !canAttestUnauthorized);
        emit TestResult("testCanAttestPermissions", passed);
    }

    /**
     * @notice Test canVerify returns correct values
     */
    function testCanVerifyPermissions() external {
        bytes32 porId = addPorWithName("protocol-can-verify");
        address authorizedAddress = address(0xABCD);
        address unauthorizedAddress = address(0xEF01);
        
        // Before authorization
        bool canVerifyBefore = registry.isVerifierAuthorized(porId, authorizedAddress);
        
        // Authorize verifier
        registry.authorizeVerifiers(porId, singleAddress(authorizedAddress));
        
        // After authorization
        bool canVerifyAuthorized = registry.isVerifierAuthorized(porId, authorizedAddress);
        bool canVerifyUnauthorized = registry.isVerifierAuthorized(porId, unauthorizedAddress);
        
        bool passed = (!canVerifyBefore && canVerifyAuthorized && !canVerifyUnauthorized);
        emit TestResult("testCanVerifyPermissions", passed);
    }

    /**
     * @notice Test authorizing zero address as verifier reverts
     */
    function testAuthorizeZeroAddressVerifierReverts() external {
        bytes32 porId = addPorWithName("protocol-zero-verifier");
        
        
        bool reverted = false;
        try registry.authorizeVerifiers(porId, singleAddress(address(0))) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testAuthorizeZeroAddressVerifierReverts", reverted);
    }

    /**
     * @notice Test batch authorize verifiers
     */
    function testAuthorizeVerifiersBatch() external {
        bytes32 porId = addPorWithName("protocol-batch-verifiers");
        
        
        address[] memory verifiers = new address[](3);
        verifiers[0] = address(0xABCD);
        verifiers[1] = address(0xDEF0);
        verifiers[2] = address(0x1234);
        
        registry.authorizeVerifiers(porId, verifiers);
        
        bool passed = registry.isVerifierAuthorized(porId, verifiers[0]) &&
                      registry.isVerifierAuthorized(porId, verifiers[1]) &&
                      registry.isVerifierAuthorized(porId, verifiers[2]);
        
        emit TestResult("testAuthorizeVerifiersBatch", passed);
    }

    /**
     * @notice Test batch revoke verifiers
     */
    function testRevokeVerifiersBatch() external {
        bytes32 porId = addPorWithName("protocol-batch-revoke");
        
        
        address[] memory verifiers = new address[](3);
        verifiers[0] = address(0xABCD);
        verifiers[1] = address(0xDEF0);
        verifiers[2] = address(0x1234);
        
        // First authorize all
        registry.authorizeVerifiers(porId, verifiers);
        
        // Then revoke all
        registry.revokeVerifiers(porId, verifiers);
        
        bool passed = !registry.isVerifierAuthorized(porId, verifiers[0]) &&
                      !registry.isVerifierAuthorized(porId, verifiers[1]) &&
                      !registry.isVerifierAuthorized(porId, verifiers[2]);
        
        emit TestResult("testRevokeVerifiersBatch", passed);
    }

    /**
     * @notice Test batch authorize with empty array reverts
     */
    function testAuthorizeVerifiersEmptyArrayReverts() external {
        bytes32 porId = addPorWithName("protocol-empty-array");
        
        
        address[] memory verifiers = new address[](0);
        
        bool reverted = false;
        try registry.authorizeVerifiers(porId, verifiers) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testAuthorizeVerifiersEmptyArrayReverts", reverted);
    }

    /**
     * @notice Test batch authorize with too many verifiers reverts
     */
    function testAuthorizeVerifiersTooManyReverts() external {
        bytes32 porId = addPorWithName("protocol-too-many");
        
        
        // Create array with more than MAX_VERIFICATIONS_PER_ATTESTATION (16)
        address[] memory verifiers = new address[](17);
        for (uint256 i = 0; i < 17; i++) {
            verifiers[i] = address(uint160(0x1000 + i));
        }
        
        bool reverted = false;
        try registry.authorizeVerifiers(porId, verifiers) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testAuthorizeVerifiersTooManyReverts", reverted);
    }

    /**
     * @notice Test adding verifiers that would exceed limit when combined with existing
     */
    function testAuthorizeVerifiersExceedingLimitWithExistingReverts() external {
        bytes32 porId = addPorWithName("protocol-exceed-limit");
        
        
        // First, add 10 verifiers
        address[] memory firstBatch = new address[](10);
        for (uint256 i = 0; i < 10; i++) {
            firstBatch[i] = address(uint160(0x2000 + i));
        }
        registry.authorizeVerifiers(porId, firstBatch);
        
        // Try to add 7 more (10 + 7 = 17 > 16)
        address[] memory secondBatch = new address[](7);
        for (uint256 i = 0; i < 7; i++) {
            secondBatch[i] = address(uint160(0x3000 + i));
        }
        
        bool reverted = false;
        try registry.authorizeVerifiers(porId, secondBatch) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testAuthorizeVerifiersExceedingLimitWithExistingReverts", reverted);
    }

    /**
     * @notice Test re-authorizing existing verifiers doesn't count against limit
     */
    function testReauthorizeExistingVerifiersDoesNotExceedLimit() external {
        bytes32 porId = addPorWithName("protocol-reauthorize");
        
        
        // Add 15 verifiers
        address[] memory verifiers = new address[](15);
        for (uint256 i = 0; i < 15; i++) {
            verifiers[i] = address(uint160(0x4000 + i));
        }
        registry.authorizeVerifiers(porId, verifiers);
        
        // Try to re-authorize first 10 and add 1 new (should succeed as only 1 new)
        address[] memory mixedBatch = new address[](11);
        for (uint256 i = 0; i < 10; i++) {
            mixedBatch[i] = address(uint160(0x4000 + i)); // Existing
        }
        mixedBatch[10] = address(uint160(0x5000)); // New one
        
        bool succeeded = true;
        try registry.authorizeVerifiers(porId, mixedBatch) {
            // Should succeed
        } catch {
            succeeded = false;
        }
        
        emit TestResult("testReauthorizeExistingVerifiersDoesNotExceedLimit", succeeded);
    }

    /**
     * @notice Test batch authorize with zero address reverts
     */
    function testAuthorizeVerifiersWithZeroAddressReverts() external {
        bytes32 porId = addPorWithName("protocol-batch-zero");
        
        
        address[] memory verifiers = new address[](3);
        verifiers[0] = address(0xABCD);
        verifiers[1] = address(0);  // Zero address
        verifiers[2] = address(0x1234);
        
        bool reverted = false;
        try registry.authorizeVerifiers(porId, verifiers) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testAuthorizeVerifiersWithZeroAddressReverts", reverted);
    }

    /**
     * @notice Test multiple verifiers for same attestation
     */
    function testMultipleVerifiersSameAttestation() external {
        bytes32 porId = addPorWithName("protocol-multi-verifiers");
        bytes32 attestationHash = keccak256("attestation-multi");
        address verifier1 = address(0x1111);
        address verifier2 = address(0x2222);
        
        // Setup
        registry.setAttestor(porId, address(this));
        registry.authorizeVerifiers(porId, singleAddress(verifier1));
        registry.authorizeVerifiers(porId, singleAddress(verifier2));
        registry.setAttestation(porId, attestationHash);
        
        // Get verifications list
        IGporBaseRegistry.VerificationData[] memory verifications = registry.getAllVerifications(porId);
        
        bool passed = (verifications.length == 0); // Empty before any verifications
        emit TestResult("testMultipleVerifiersSameAttestation", passed);
    }

    /**
     * @notice Test attestation type isolation
     */
    function testMultipleAttestationTypesIsolation() external {
        bytes32 type1 = addPorWithName("protocol-type1");
        bytes32 type2 = addPorWithName("protocol-type2");
        bytes32 hash1 = keccak256("hash1");
        bytes32 hash2 = keccak256("hash2");
        
        // Setup different attestors for different types
        registry.setAttestor(type1, address(this));
        registry.setAttestor(type2, address(this));
        
        // Push different attestations
        registry.setAttestation(type1, hash1);
        registry.setAttestation(type2, hash2);
        
        // Verify isolation
        (bytes32 stored1, , ) = registry.porIdToLatestAttestation(type1);
        (bytes32 stored2, , ) = registry.porIdToLatestAttestation(type2);
        
        bool passed = (stored1 == hash1 && stored2 == hash2);
        emit TestResult("testMultipleAttestationTypesIsolation", passed);
    }

    /**
     * @notice Test revoking attestor
     */
    function testRevokeAttestor() external {
        bytes32 porId = addPorWithName("protocol-revoke-attestor");
        bytes32 attestationHash = keccak256("attestation-revoke");
        
        // Set and use attestor
        registry.setAttestor(porId, address(this));
        registry.setAttestation(porId, attestationHash);
        
        // Revoke attestor
        registry.revokeAttestor(porId);
        
        // Try to attest after revocation
        bool reverted = false;
        try registry.setAttestation(porId, keccak256("new-attestation")) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testRevokeAttestor", reverted);
    }

    /**
     * @notice Test revoking verifier
     */
    function testRevokeVerifiers() external {
        bytes32 porId = addPorWithName("protocol-revoke-verifier");
        bytes32 attestationHash = keccak256("attestation-revoke-v");
        bytes32 verificationHash = keccak256("verification-revoke");
        
        // Setup
        registry.setAttestor(porId, address(this));
        registry.authorizeVerifiers(porId, singleAddress(address(this)));
        registry.setAttestation(porId, attestationHash);
        
        // Use verifier
        registry.setVerification(porId, attestationHash, verificationHash);
        
        // Revoke verifier (need new attestation first to reset verifications)
        bytes32 newAttestationHash = keccak256("new-attestation");
        registry.setAttestation(porId, newAttestationHash);
        registry.revokeVerifiers(porId, singleAddress(address(this)));
        
        // Try to verify after revocation
        bool reverted = false;
        try registry.setVerification(porId, newAttestationHash, keccak256("new-verification")) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testRevokeVerifiers", reverted);
    }

    /**
     * @notice Test verification without attestation reverts
     */
    function testPushVerificationWithoutAttestationReverts() external {
        bytes32 porId = addPorWithName("protocol-no-attestation");
        bytes32 verificationHash = keccak256("verification-orphan");
        
        registry.authorizeVerifiers(porId, singleAddress(address(this)));
        
        bool reverted = false;
        try registry.setVerification(porId, bytes32(0), verificationHash) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testPushVerificationWithoutAttestationReverts", reverted);
    }

    /**
     * @notice Test setVerification can create new verification
     */
    function testSetVerificationCanCreate() external {
        bytes32 porId = addPorWithName("protocol-create-verify");
        bytes32 attestationHash = keccak256("attestation-create");
        bytes32 verificationHash = keccak256("verification-create");
        
        registry.setAttestor(porId, address(this));
        registry.authorizeVerifiers(porId, singleAddress(address(this)));
        registry.setAttestation(porId, attestationHash);
        
        // Should be able to create new verification
        bool succeeded = false;
        try registry.setVerification(porId, attestationHash, verificationHash) {
            succeeded = true;
        } catch {
            // Should not revert
        }
        
        emit TestResult("testSetVerificationCanCreate", succeeded);
    }

    /**
     * @notice Test that setVerification can update existing verification
     */
    function testSetVerificationAllowsUpdate() external {
        bytes32 porId = addPorWithName("protocol-update-verify");
        bytes32 attestationHash = keccak256("attestation-update");
        bytes32 verificationHash1 = keccak256("verification-1");
        bytes32 verificationHash2 = keccak256("verification-2");
        
        registry.setAttestor(porId, address(this));
        registry.authorizeVerifiers(porId, singleAddress(address(this)));
        registry.setAttestation(porId, attestationHash);
        registry.setVerification(porId, attestationHash, verificationHash1);
        
        // Should be able to update verification without error
        bool succeeded = false;
        try registry.setVerification(porId, attestationHash, verificationHash2) {
            succeeded = true;
        } catch {
            // Should not revert
        }
        
        emit TestResult("testSetVerificationAllowsUpdate", succeeded);
    }

    /**
     * @notice Test get verifiers returns empty for new type
     */
    function testGetVerifiersEmptyForNewType() external {
        bytes32 porId = addPorWithName("protocol-new-type");
        
        IGporBaseRegistry.VerificationData[] memory verifications = registry.getAllVerifications(porId);
        
        bool passed = (verifications.length == 0);
        emit TestResult("testGetVerifiersEmptyForNewType", passed);
    }

    /**
     * @notice Test removePor successfully removes a POR and cleans up all data
     */
    function testRemovePorSuccess() external {
        bytes32 porId = addPorWithName("protocol-to-remove");
        
        // Setup: add attestor, verifiers, attestation, and verification
        registry.setAttestor(porId, address(this));
        registry.authorizeVerifiers(porId, singleAddress(address(this)));
        bytes32 attestationHash = keccak256("attestation");
        registry.setAttestation(porId, attestationHash);
        registry.setVerification(porId, attestationHash, keccak256("verification"));
        
        // Verify POR exists
        bool existsBefore = registry.porExists(porId);
        
        // Remove POR
        registry.removePor(porId);
        
        // Verify POR no longer exists
        bool existsAfter = registry.porExists(porId);
        
        // Verify all data cleaned up
        IGporBaseRegistry.VerificationData[] memory verifications = registry.getAllVerifications(porId);
        (bytes32 storedAttestationHash, , ) = registry.porIdToLatestAttestation(porId);
        
        bool passed = (
            existsBefore && 
            !existsAfter && 
            verifications.length == 0 && 
            storedAttestationHash == bytes32(0)
        );
        emit TestResult("testRemovePorSuccess", passed);
    }

    /**
     * @notice Test removePor reverts when POR doesn't exist
     */
    function testRemovePorNonExistentReverts() external {
        bytes32 nonExistentPorId = keccak256("non-existent");
        
        bool reverted = false;
        try registry.removePor(nonExistentPorId) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testRemovePorNonExistentReverts", reverted);
    }

    /**
     * @notice Test addPor reverts with empty porName
     */
    function testAddPorEmptyNameReverts() external {
        bool reverted = false;
        try registry.addPor("", IGporBaseRegistry.PorFormat.GPOR) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testAddPorEmptyNameReverts", reverted);
    }

    /**
     * @notice Test addPor reverts when porId already exists (duplicate porName)
     */
    function testAddPorDuplicateNameReverts() external {
        string memory porName = "duplicate-por";
        registry.addPor(porName, IGporBaseRegistry.PorFormat.GPOR);
        
        bool reverted = false;
        try registry.addPor(porName, IGporBaseRegistry.PorFormat.INLINE) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testAddPorDuplicateNameReverts", reverted);
    }

    /**
     * @notice Test porIdToName returns correct name
     */
    function testGetPorName() external {
        string memory porName = "test-por-name";
        bytes32 porId = addPorWithName(porName);
        
        string memory retrievedName = registry.porIdToName(porId);
        
        bool passed = keccak256(bytes(retrievedName)) == keccak256(bytes(porName));
        emit TestResult("testGetPorName", passed);
    }

    /**
     * @notice Test porExists returns true for existing POR
     */
    function testPorExistsTrue() external {
        bytes32 porId = addPorWithName("existing-por");
        
        bool exists = registry.porExists(porId);
        
        emit TestResult("testPorExistsTrue", exists);
    }

    /**
     * @notice Test porExists returns false for non-existing POR
     */
    function testPorExistsFalse() external {
        bytes32 nonExistentPorId = keccak256("non-existent");
        
        bool exists = registry.porExists(nonExistentPorId);
        
        emit TestResult("testPorExistsFalse", !exists);
    }

    /**
     * @notice Test setAttestor reverts with zero address
     */
    function testSetAttestorZeroAddressReverts() external {
        bytes32 porId = addPorWithName("test-por");
        
        bool reverted = false;
        try registry.setAttestor(porId, address(0)) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testSetAttestorZeroAddressReverts", reverted);
    }

    /**
     * @notice Test setAttestor reverts when POR doesn't exist
     */
    function testSetAttestorNonExistentPorReverts() external {
        bytes32 nonExistentPorId = keccak256("non-existent");
        
        bool reverted = false;
        try registry.setAttestor(nonExistentPorId, address(this)) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testSetAttestorNonExistentPorReverts", reverted);
    }

    /**
     * @notice Test revokeAttestor reverts when no attestor is set
     */
    function testRevokeAttestorWhenNoneSetReverts() external {
        bytes32 porId = addPorWithName("test-por");
        
        bool reverted = false;
        try registry.revokeAttestor(porId) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testRevokeAttestorWhenNoneSetReverts", reverted);
    }

    /**
     * @notice Test authorizeVerifiers reverts when POR doesn't exist
     */
    function testAuthorizeVerifiersNonExistentPorReverts() external {
        bytes32 nonExistentPorId = keccak256("non-existent");
        
        bool reverted = false;
        try registry.authorizeVerifiers(nonExistentPorId, singleAddress(address(this))) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testAuthorizeVerifiersNonExistentPorReverts", reverted);
    }

    /**
     * @notice Test revokeVerifiers with non-existent POR ID reverts
     */
    function testRevokeVerifiersNonExistentPorReverts() external {
        bytes32 nonExistentPorId = keccak256("non-existent");
        
        bool reverted = false;
        try registry.revokeVerifiers(nonExistentPorId, singleAddress(address(this))) {
            // Should not reach here
        } catch {
            reverted = true;
        }
        
        emit TestResult("testRevokeVerifiersNonExistentPorReverts", reverted);
    }

    /**
     * @notice Test getAllVerifications returns correct data
     */
    function testGetAllVerifications() external {
        bytes32 porId = addPorWithName("test-all-verifications");
        bytes32 attestationHash = keccak256("attestation");
        bytes32 verificationHash = keccak256("verification");
        
        // Setup
        registry.setAttestor(porId, address(this));
        registry.authorizeVerifiers(porId, singleAddress(address(this)));
        registry.setAttestation(porId, attestationHash);
        registry.setVerification(porId, attestationHash, verificationHash);
        
        // Get all verifications
        IGporBaseRegistry.VerificationData[] memory verifications = registry.getAllVerifications(porId);
        
        bool passed = (
            verifications.length == 1 &&
            verifications[0].verificationHash == verificationHash &&
            verifications[0].verifier == address(this) &&
            verifications[0].timestamp > 0
        );
        emit TestResult("testGetAllVerifications", passed);
    }

    /**
     * @notice Run all tests
     */
    function runAllTests() external {
        // Original tests
        this.testBasicAttestationFlow();
        this.testAttestationOverride();
        this.testVerificationFlow();
        this.testVerificationOverride();
        this.testAttestationOverrideClearsVerifications();
        this.testLatestAttestationTracking();
        this.testVerificationReplacement();
        
        // New security & validation tests
        this.testUnauthorizedAttestationReverts();
        this.testUnauthorizedVerificationReverts();
        this.testSetAttestationZeroHashReverts();
        this.testPushVerificationZeroHashReverts();
        this.testSetDuplicateAttestationReverts();
        this.testAuthorizeZeroAddressVerifierReverts();
        this.testAuthorizeVerifiersEmptyArrayReverts();
        this.testAuthorizeVerifiersTooManyReverts();
        this.testAuthorizeVerifiersExceedingLimitWithExistingReverts();
        this.testAuthorizeVerifiersWithZeroAddressReverts();
        
        // Permission tests
        this.testCanAttestPermissions();
        this.testCanVerifyPermissions();
        
        // Batch operations tests
        this.testAuthorizeVerifiersBatch();
        this.testRevokeVerifiersBatch();
        this.testReauthorizeExistingVerifiersDoesNotExceedLimit();
        
        // Multi-verifier & isolation tests
        this.testMultipleVerifiersSameAttestation();
        this.testMultipleAttestationTypesIsolation();
        
        // Revocation tests
        this.testRevokeAttestor();
        this.testRevokeVerifiers();
        
        // Edge case tests
        this.testPushVerificationWithoutAttestationReverts();
        this.testSetVerificationCanCreate();
        this.testSetVerificationAllowsUpdate();
        this.testGetVerifiersEmptyForNewType();
        
        // New coverage tests for missing functionality
        this.testRemovePorSuccess();
        this.testRemovePorNonExistentReverts();
        this.testAddPorEmptyNameReverts();
        this.testAddPorDuplicateNameReverts();
        this.testGetPorName();
        this.testPorExistsTrue();
        this.testPorExistsFalse();
        this.testSetAttestorZeroAddressReverts();
        this.testSetAttestorNonExistentPorReverts();
        this.testRevokeAttestorWhenNoneSetReverts();
        this.testAuthorizeVerifiersNonExistentPorReverts();
        this.testGetAllVerifications();
    }
}
