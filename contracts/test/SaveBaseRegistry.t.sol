// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.33;

import {Test} from "forge-std/Test.sol";
import "../src/save-base-registry/SaveBaseRegistry.sol";

/**
 * @title SaveBaseRegistryTest
 * @notice Test contract demonstrating SaveBaseRegistry usage patterns
 * @dev This is a reference implementation showing how to interact with SaveBaseRegistry
 */
contract SaveBaseRegistryTest is Test {
    SaveBaseRegistry public registry;

    event TestResult(string testName, bool passed);

    // Helper to compute proofId from proofName (sha256)
    function computeProofId(string memory proofName) internal pure returns (bytes32) {
        return sha256(bytes(proofName));
    }

    // Add a Proof ID using a string name
    function addProofWithName(string memory proofName) internal returns (bytes32) {
        registry.addProof(proofName, ISaveBaseRegistry.ProofFormat.SAVE);
        return computeProofId(proofName);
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

    // Legacy helper for backward compatibility - generates proofName from any input
    function addProof(bytes32 seed) internal returns (bytes32) {
        // Generate a unique proofName from the seed
        string memory proofName = string(abi.encodePacked("test-proof-", uint2str(uint256(seed))));
        return addProofWithName(proofName);
    }

    // Helper to create single-element array
    function singleAddress(address addr) internal pure returns (address[] memory) {
        address[] memory arr = new address[](1);
        arr[0] = addr;
        return arr;
    }

    constructor() {
        registry = new SaveBaseRegistry();
    }

    /**
     * @notice Test basic attestation flow
     */
    function testBasicAttestationFlow() external {
        bytes32 proofId = addProofWithName("protocol-x-reserves");
        bytes32 attestationHash = keccak256("attestation-data-1");

        // Set this contract as the attestor
        registry.setAttestor(proofId, address(this));

        // Push attestation
        registry.setAttestation(proofId, attestationHash);

        // Verify attestation was created
        (bytes32 storedHash, address attestor, uint48 timestamp) = registry.proofIdToLatestAttestation(proofId);

        bool passed = (storedHash == attestationHash && attestor == address(this) && timestamp > 0);
        emit TestResult("testBasicAttestationFlow", passed);
    }

    /**
     * @notice Test attestation override flow
     */
    function testAttestationOverride() external {
        bytes32 proofId = addProofWithName("protocol-y-reserves");
        bytes32 oldHash = keccak256("old-attestation");
        bytes32 newHash = keccak256("new-attestation");

        // Setup
        registry.setAttestor(proofId, address(this));
        registry.setAttestation(proofId, oldHash);

        // Override with new push
        registry.setAttestation(proofId, newHash);

        // Verify new is the latest
        (bytes32 latest,,) = registry.proofIdToLatestAttestation(proofId);

        bool passed = (latest == newHash);
        emit TestResult("testAttestationOverride", passed);
    }

    /**
     * @notice Test verification flow
     */
    function testVerificationFlow() external {
        bytes32 proofId = addProofWithName("protocol-z-reserves");
        bytes32 attestationHash = keccak256("attestation-v1");
        bytes32 verificationHash = keccak256("verification-v1");

        // Setup
        registry.setAttestor(proofId, address(this));
        registry.authorizeVerifiers(proofId, singleAddress(address(this)));

        // Push attestation
        registry.setAttestation(proofId, attestationHash);

        // Push verification
        registry.setVerification(proofId, attestationHash, verificationHash);

        // Verify
        ISaveBaseRegistry.VerificationData[] memory verifications = registry.getAllVerifications(proofId);

        bool passed = (verifications.length == 1 && verifications[0].verificationHash == verificationHash);
        emit TestResult("testVerificationFlow", passed);
    }

    /**
     * @notice Test verification override
     */
    function testVerificationOverride() external {
        bytes32 proofId = addProofWithName("protocol-w-reserves");
        bytes32 attestationHash = keccak256("attestation-v2");
        bytes32 oldVerificationHash = keccak256("verification-old");
        bytes32 newVerificationHash = keccak256("verification-new");

        // Setup
        registry.setAttestor(proofId, address(this));
        registry.authorizeVerifiers(proofId, singleAddress(address(this)));

        // Push attestation and verification
        registry.setAttestation(proofId, attestationHash);
        registry.setVerification(proofId, attestationHash, oldVerificationHash);

        // Override verification
        registry.setVerification(proofId, attestationHash, newVerificationHash);

        // Verify new verification is present
        ISaveBaseRegistry.VerificationData[] memory verifications = registry.getAllVerifications(proofId);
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
        bytes32 proofId = addProofWithName("protocol-multi-verify");
        bytes32 oldAttestationHash = keccak256("attestation-old");
        bytes32 newAttestationHash = keccak256("attestation-new");
        bytes32 verification1Hash = keccak256("verification-1");

        // Setup
        registry.setAttestor(proofId, address(this));
        registry.authorizeVerifiers(proofId, singleAddress(address(this)));

        // Push attestation and verification
        registry.setAttestation(proofId, oldAttestationHash);
        registry.setVerification(proofId, oldAttestationHash, verification1Hash);

        // Verify verification exists
        ISaveBaseRegistry.VerificationData[] memory verificationsBefore = registry.getAllVerifications(proofId);
        bool hadVerificationBefore = verificationsBefore.length > 0;

        // Push new attestation (replaces old one)
        registry.setAttestation(proofId, newAttestationHash);

        // Verify verifications list is now empty (auto-cleared)
        ISaveBaseRegistry.VerificationData[] memory verificationsAfter = registry.getAllVerifications(proofId);
        bool noVerificationsAfter = verificationsAfter.length == 0;

        bool passed = (hadVerificationBefore && noVerificationsAfter);
        emit TestResult("testAttestationOverrideClearsVerifications", passed);
    }

    /**
     * @notice Test latest attestation tracking
     */
    function testLatestAttestationTracking() external {
        bytes32 proofId = addProofWithName("protocol-versioned");
        bytes32 hash1 = keccak256("v1");
        bytes32 hash2 = keccak256("v2");
        bytes32 hash3 = keccak256("v3");

        // Setup
        registry.setAttestor(proofId, address(this));

        // Push first attestation
        registry.setAttestation(proofId, hash1);
        (bytes32 latest1,,) = registry.proofIdToLatestAttestation(proofId);

        // Push second (replaces first)
        registry.setAttestation(proofId, hash2);
        (bytes32 latest2,,) = registry.proofIdToLatestAttestation(proofId);

        // Push third (replaces second)
        registry.setAttestation(proofId, hash3);
        (bytes32 latest3,,) = registry.proofIdToLatestAttestation(proofId);

        bool passed = (latest1 == hash1 && latest2 == hash2 && latest3 == hash3);
        emit TestResult("testLatestAttestationTracking", passed);
    }

    /**
     * @notice Test that verification override replaces old verification
     */
    function testVerificationReplacement() external {
        bytes32 proofId = addProofWithName("protocol-filter-test");
        bytes32 attestationHash = keccak256("attestation-filter");
        bytes32 verification1 = keccak256("verification-v1");
        bytes32 verification2 = keccak256("verification-v2");

        // Setup
        registry.setAttestor(proofId, address(this));
        registry.authorizeVerifiers(proofId, singleAddress(address(this)));

        // Push attestation and first verification
        registry.setAttestation(proofId, attestationHash);
        registry.setVerification(proofId, attestationHash, verification1);

        // Verify we have 1 verification
        ISaveBaseRegistry.VerificationData[] memory verifications1 = registry.getAllVerifications(proofId);
        bool step1 = (verifications1.length == 1 && verifications1[0].verificationHash == verification1);

        // Override the verification
        registry.setVerification(proofId, attestationHash, verification2);

        // getAllVerifications now returns only current (old is replaced)
        ISaveBaseRegistry.VerificationData[] memory verifications2 = registry.getAllVerifications(proofId);
        bool onlyCurrent = (verifications2.length == 1 && verifications2[0].verificationHash == verification2);

        bool passed = (step1 && onlyCurrent);
        emit TestResult("testVerificationReplacement", passed);
    }

    /**
     * @notice Test unauthorized attestation reverts
     */
    function testUnauthorizedAttestationReverts() external {
        bytes32 proofId = addProofWithName("protocol-unauthorized");
        bytes32 attestationHash = keccak256("attestation-data");

        // Don't set any attestor, attempt to push directly
        bool reverted = false;
        try registry.setAttestation(proofId, attestationHash) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testUnauthorizedAttestationReverts", reverted);
    }

    /**
     * @notice Test unauthorized verification reverts
     */
    function testUnauthorizedVerificationReverts() external {
        bytes32 proofId = addProofWithName("protocol-unauth-verify");
        bytes32 attestationHash = keccak256("attestation-data");
        bytes32 verificationHash = keccak256("verification-data");

        // Setup attestation without authorizing verifier
        registry.setAttestor(proofId, address(this));
        registry.setAttestation(proofId, attestationHash);

        // Attempt to verify without authorization
        bool reverted = false;
        try registry.setVerification(proofId, attestationHash, verificationHash) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testUnauthorizedVerificationReverts", reverted);
    }

    /**
     * @notice Test zero hash attestation reverts
     */
    function testSetAttestationZeroHashReverts() external {
        bytes32 proofId = addProofWithName("protocol-zero-hash");

        registry.setAttestor(proofId, address(this));

        bool reverted = false;
        try registry.setAttestation(proofId, bytes32(0)) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testSetAttestationZeroHashReverts", reverted);
    }

    /**
     * @notice Test zero hash verification reverts
     */
    function testPushVerificationZeroHashReverts() external {
        bytes32 proofId = addProofWithName("protocol-zero-verify");
        bytes32 attestationHash = keccak256("attestation-data");

        registry.setAttestor(proofId, address(this));
        registry.authorizeVerifiers(proofId, singleAddress(address(this)));
        registry.setAttestation(proofId, attestationHash);

        bool reverted = false;
        try registry.setVerification(proofId, attestationHash, bytes32(0)) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testPushVerificationZeroHashReverts", reverted);
    }

    /**
     * @notice Test duplicate attestation reverts
     */
    function testSetDuplicateAttestationReverts() external {
        bytes32 proofId = addProofWithName("protocol-duplicate");
        bytes32 attestationHash = keccak256("attestation-data");

        registry.setAttestor(proofId, address(this));
        registry.setAttestation(proofId, attestationHash);

        // Try to push same hash again
        bool reverted = false;
        try registry.setAttestation(proofId, attestationHash) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testSetDuplicateAttestationReverts", reverted);
    }

    /**
     * @notice Test canAttest returns correct values
     */
    function testCanAttestPermissions() external {
        bytes32 proofId = addProofWithName("protocol-can-attest");
        address authorizedAddress = address(0x1234);
        address unauthorizedAddress = address(0x5678);

        // Before setting attestor
        bool canAttestBefore = registry.isAttestorAuthorized(proofId, authorizedAddress);

        // Set attestor
        registry.setAttestor(proofId, authorizedAddress);

        // After setting attestor
        bool canAttestAuthorized = registry.isAttestorAuthorized(proofId, authorizedAddress);
        bool canAttestUnauthorized = registry.isAttestorAuthorized(proofId, unauthorizedAddress);

        bool passed = (!canAttestBefore && canAttestAuthorized && !canAttestUnauthorized);
        emit TestResult("testCanAttestPermissions", passed);
    }

    /**
     * @notice Test canVerify returns correct values
     */
    function testCanVerifyPermissions() external {
        bytes32 proofId = addProofWithName("protocol-can-verify");
        address authorizedAddress = address(0xABCD);
        address unauthorizedAddress = address(0xEF01);

        // Before authorization
        bool canVerifyBefore = registry.isVerifierAuthorized(proofId, authorizedAddress);

        // Authorize verifier
        registry.authorizeVerifiers(proofId, singleAddress(authorizedAddress));

        // After authorization
        bool canVerifyAuthorized = registry.isVerifierAuthorized(proofId, authorizedAddress);
        bool canVerifyUnauthorized = registry.isVerifierAuthorized(proofId, unauthorizedAddress);

        bool passed = (!canVerifyBefore && canVerifyAuthorized && !canVerifyUnauthorized);
        emit TestResult("testCanVerifyPermissions", passed);
    }

    /**
     * @notice Test authorizing zero address as verifier reverts
     */
    function testAuthorizeZeroAddressVerifierReverts() external {
        bytes32 proofId = addProofWithName("protocol-zero-verifier");

        bool reverted = false;
        try registry.authorizeVerifiers(proofId, singleAddress(address(0))) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testAuthorizeZeroAddressVerifierReverts", reverted);
    }

    /**
     * @notice Test batch authorize verifiers
     */
    function testAuthorizeVerifiersBatch() external {
        bytes32 proofId = addProofWithName("protocol-batch-verifiers");

        address[] memory verifiers = new address[](3);
        verifiers[0] = address(0xABCD);
        verifiers[1] = address(0xDEF0);
        verifiers[2] = address(0x1234);

        registry.authorizeVerifiers(proofId, verifiers);

        bool passed = registry.isVerifierAuthorized(proofId, verifiers[0])
            && registry.isVerifierAuthorized(proofId, verifiers[1])
            && registry.isVerifierAuthorized(proofId, verifiers[2]);

        emit TestResult("testAuthorizeVerifiersBatch", passed);
    }

    /**
     * @notice Test batch revoke verifiers
     */
    function testRevokeVerifiersBatch() external {
        bytes32 proofId = addProofWithName("protocol-batch-revoke");

        address[] memory verifiers = new address[](3);
        verifiers[0] = address(0xABCD);
        verifiers[1] = address(0xDEF0);
        verifiers[2] = address(0x1234);

        // First authorize all
        registry.authorizeVerifiers(proofId, verifiers);

        // Then revoke all
        registry.revokeVerifiers(proofId, verifiers);

        bool passed = !registry.isVerifierAuthorized(proofId, verifiers[0])
            && !registry.isVerifierAuthorized(proofId, verifiers[1])
            && !registry.isVerifierAuthorized(proofId, verifiers[2]);

        emit TestResult("testRevokeVerifiersBatch", passed);
    }

    /**
     * @notice Test batch authorize with empty array reverts
     */
    function testAuthorizeVerifiersEmptyArrayReverts() external {
        bytes32 proofId = addProofWithName("protocol-empty-array");

        address[] memory verifiers = new address[](0);

        bool reverted = false;
        try registry.authorizeVerifiers(proofId, verifiers) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testAuthorizeVerifiersEmptyArrayReverts", reverted);
    }

    /**
     * @notice Test batch authorize with too many verifiers reverts
     */
    function testAuthorizeVerifiersTooManyReverts() external {
        bytes32 proofId = addProofWithName("protocol-too-many");

        // Create array with more than MAX_VERIFICATIONS_PER_ATTESTATION (16)
        address[] memory verifiers = new address[](17);
        for (uint256 i = 0; i < 17; i++) {
            verifiers[i] = address(uint160(0x1000 + i));
        }

        bool reverted = false;
        try registry.authorizeVerifiers(proofId, verifiers) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testAuthorizeVerifiersTooManyReverts", reverted);
    }

    /**
     * @notice Test adding verifiers that would exceed limit when combined with existing
     */
    function testAuthorizeVerifiersExceedingLimitWithExistingReverts() external {
        bytes32 proofId = addProofWithName("protocol-exceed-limit");

        // First, add 10 verifiers
        address[] memory firstBatch = new address[](10);
        for (uint256 i = 0; i < 10; i++) {
            firstBatch[i] = address(uint160(0x2000 + i));
        }
        registry.authorizeVerifiers(proofId, firstBatch);

        // Try to add 7 more (10 + 7 = 17 > 16)
        address[] memory secondBatch = new address[](7);
        for (uint256 i = 0; i < 7; i++) {
            secondBatch[i] = address(uint160(0x3000 + i));
        }

        bool reverted = false;
        try registry.authorizeVerifiers(proofId, secondBatch) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testAuthorizeVerifiersExceedingLimitWithExistingReverts", reverted);
    }

    /**
     * @notice Test re-authorizing existing verifiers doesn't count against limit
     */
    function testReauthorizeExistingVerifiersDoesNotExceedLimit() external {
        bytes32 proofId = addProofWithName("protocol-reauthorize");

        // Add 15 verifiers
        address[] memory verifiers = new address[](15);
        for (uint256 i = 0; i < 15; i++) {
            verifiers[i] = address(uint160(0x4000 + i));
        }
        registry.authorizeVerifiers(proofId, verifiers);

        // Try to re-authorize first 10 and add 1 new (should succeed as only 1 new)
        address[] memory mixedBatch = new address[](11);
        for (uint256 i = 0; i < 10; i++) {
            mixedBatch[i] = address(uint160(0x4000 + i)); // Existing
        }
        mixedBatch[10] = address(uint160(0x5000)); // New one

        bool succeeded = true;
        try registry.authorizeVerifiers(proofId, mixedBatch) {
        // Should succeed
        }
        catch {
            succeeded = false;
        }

        emit TestResult("testReauthorizeExistingVerifiersDoesNotExceedLimit", succeeded);
    }

    /**
     * @notice Test batch authorize with zero address reverts
     */
    function testAuthorizeVerifiersWithZeroAddressReverts() external {
        bytes32 proofId = addProofWithName("protocol-batch-zero");

        address[] memory verifiers = new address[](3);
        verifiers[0] = address(0xABCD);
        verifiers[1] = address(0); // Zero address
        verifiers[2] = address(0x1234);

        bool reverted = false;
        try registry.authorizeVerifiers(proofId, verifiers) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testAuthorizeVerifiersWithZeroAddressReverts", reverted);
    }

    /**
     * @notice Test multiple verifiers for same attestation
     */
    function testMultipleVerifiersSameAttestation() external {
        bytes32 proofId = addProofWithName("protocol-multi-verifiers");
        bytes32 attestationHash = keccak256("attestation-multi");
        address verifier1 = address(0x1111);
        address verifier2 = address(0x2222);

        // Setup
        registry.setAttestor(proofId, address(this));
        registry.authorizeVerifiers(proofId, singleAddress(verifier1));
        registry.authorizeVerifiers(proofId, singleAddress(verifier2));
        registry.setAttestation(proofId, attestationHash);

        // Get verifications list
        ISaveBaseRegistry.VerificationData[] memory verifications = registry.getAllVerifications(proofId);

        bool passed = (verifications.length == 0); // Empty before any verifications
        emit TestResult("testMultipleVerifiersSameAttestation", passed);
    }

    /**
     * @notice Test attestation type isolation
     */
    function testMultipleAttestationTypesIsolation() external {
        bytes32 type1 = addProofWithName("protocol-type1");
        bytes32 type2 = addProofWithName("protocol-type2");
        bytes32 hash1 = keccak256("hash1");
        bytes32 hash2 = keccak256("hash2");

        // Setup different attestors for different types
        registry.setAttestor(type1, address(this));
        registry.setAttestor(type2, address(this));

        // Push different attestations
        registry.setAttestation(type1, hash1);
        registry.setAttestation(type2, hash2);

        // Verify isolation
        (bytes32 stored1,,) = registry.proofIdToLatestAttestation(type1);
        (bytes32 stored2,,) = registry.proofIdToLatestAttestation(type2);

        bool passed = (stored1 == hash1 && stored2 == hash2);
        emit TestResult("testMultipleAttestationTypesIsolation", passed);
    }

    /**
     * @notice Test revoking attestor
     */
    function testRevokeAttestor() external {
        bytes32 proofId = addProofWithName("protocol-revoke-attestor");
        bytes32 attestationHash = keccak256("attestation-revoke");

        // Set and use attestor
        registry.setAttestor(proofId, address(this));
        registry.setAttestation(proofId, attestationHash);

        // Revoke attestor
        registry.revokeAttestor(proofId);

        // Try to attest after revocation
        bool reverted = false;
        try registry.setAttestation(proofId, keccak256("new-attestation")) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testRevokeAttestor", reverted);
    }

    /**
     * @notice Test revoking verifier
     */
    function testRevokeVerifiers() external {
        bytes32 proofId = addProofWithName("protocol-revoke-verifier");
        bytes32 attestationHash = keccak256("attestation-revoke-v");
        bytes32 verificationHash = keccak256("verification-revoke");

        // Setup
        registry.setAttestor(proofId, address(this));
        registry.authorizeVerifiers(proofId, singleAddress(address(this)));
        registry.setAttestation(proofId, attestationHash);

        // Use verifier
        registry.setVerification(proofId, attestationHash, verificationHash);

        // Revoke verifier (need new attestation first to reset verifications)
        bytes32 newAttestationHash = keccak256("new-attestation");
        registry.setAttestation(proofId, newAttestationHash);
        registry.revokeVerifiers(proofId, singleAddress(address(this)));

        // Try to verify after revocation
        bool reverted = false;
        try registry.setVerification(proofId, newAttestationHash, keccak256("new-verification")) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testRevokeVerifiers", reverted);
    }

    /**
     * @notice Test verification without attestation reverts
     */
    function testPushVerificationWithoutAttestationReverts() external {
        bytes32 proofId = addProofWithName("protocol-no-attestation");
        bytes32 verificationHash = keccak256("verification-orphan");

        registry.authorizeVerifiers(proofId, singleAddress(address(this)));

        bool reverted = false;
        try registry.setVerification(proofId, bytes32(0), verificationHash) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testPushVerificationWithoutAttestationReverts", reverted);
    }

    /**
     * @notice Test setVerification can create new verification
     */
    function testSetVerificationCanCreate() external {
        bytes32 proofId = addProofWithName("protocol-create-verify");
        bytes32 attestationHash = keccak256("attestation-create");
        bytes32 verificationHash = keccak256("verification-create");

        registry.setAttestor(proofId, address(this));
        registry.authorizeVerifiers(proofId, singleAddress(address(this)));
        registry.setAttestation(proofId, attestationHash);

        // Should be able to create new verification
        bool succeeded = false;
        try registry.setVerification(proofId, attestationHash, verificationHash) {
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
        bytes32 proofId = addProofWithName("protocol-update-verify");
        bytes32 attestationHash = keccak256("attestation-update");
        bytes32 verificationHash1 = keccak256("verification-1");
        bytes32 verificationHash2 = keccak256("verification-2");

        registry.setAttestor(proofId, address(this));
        registry.authorizeVerifiers(proofId, singleAddress(address(this)));
        registry.setAttestation(proofId, attestationHash);
        registry.setVerification(proofId, attestationHash, verificationHash1);

        // Should be able to update verification without error
        bool succeeded = false;
        try registry.setVerification(proofId, attestationHash, verificationHash2) {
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
        bytes32 proofId = addProofWithName("protocol-new-type");

        ISaveBaseRegistry.VerificationData[] memory verifications = registry.getAllVerifications(proofId);

        bool passed = (verifications.length == 0);
        emit TestResult("testGetVerifiersEmptyForNewType", passed);
    }

    /**
     * @notice Test removeProof successfully removes a Proof and cleans up all data
     */
    function testRemoveProofSuccess() external {
        bytes32 proofId = addProofWithName("protocol-to-remove");

        // Setup: add attestor, verifiers, attestation, and verification
        registry.setAttestor(proofId, address(this));
        registry.authorizeVerifiers(proofId, singleAddress(address(this)));
        bytes32 attestationHash = keccak256("attestation");
        registry.setAttestation(proofId, attestationHash);
        registry.setVerification(proofId, attestationHash, keccak256("verification"));

        // Verify Proof exists
        bool existsBefore = registry.proofExists(proofId);

        // Remove Proof
        registry.removeProof(proofId);

        // Verify Proof no longer exists
        bool existsAfter = registry.proofExists(proofId);

        // Verify all data cleaned up
        ISaveBaseRegistry.VerificationData[] memory verifications = registry.getAllVerifications(proofId);
        (bytes32 storedAttestationHash,,) = registry.proofIdToLatestAttestation(proofId);

        bool passed = (existsBefore && !existsAfter && verifications.length == 0 && storedAttestationHash == bytes32(0));
        emit TestResult("testRemoveProofSuccess", passed);
    }

    /**
     * @notice Test removeProof reverts when Proof doesn't exist
     */
    function testRemoveProofNonExistentReverts() external {
        bytes32 nonExistentProofId = keccak256("non-existent");

        bool reverted = false;
        try registry.removeProof(nonExistentProofId) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testRemoveProofNonExistentReverts", reverted);
    }

    /**
     * @notice Test addProof reverts with empty proofName
     */
    function testAddProofEmptyNameReverts() external {
        bool reverted = false;
        try registry.addProof("", ISaveBaseRegistry.ProofFormat.SAVE) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testAddProofEmptyNameReverts", reverted);
    }

    /**
     * @notice Test addProof reverts when proofId already exists (duplicate proofName)
     */
    function testAddProofDuplicateNameReverts() external {
        string memory proofName = "duplicate-proof";
        registry.addProof(proofName, ISaveBaseRegistry.ProofFormat.SAVE);

        bool reverted = false;
        try registry.addProof(proofName, ISaveBaseRegistry.ProofFormat.INLINE) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testAddProofDuplicateNameReverts", reverted);
    }

    /**
     * @notice Test proofIdToName returns correct name
     */
    function testGetProofName() external {
        string memory proofName = "test-proof-name";
        bytes32 proofId = addProofWithName(proofName);

        string memory retrievedName = registry.proofIdToName(proofId);

        bool passed = keccak256(bytes(retrievedName)) == keccak256(bytes(proofName));
        emit TestResult("testGetProofName", passed);
    }

    /**
     * @notice Test proofExists returns true for existing Proof
     */
    function testProofExistsTrue() external {
        bytes32 proofId = addProofWithName("existing-proof");

        bool exists = registry.proofExists(proofId);

        emit TestResult("testProofExistsTrue", exists);
    }

    /**
     * @notice Test proofExists returns false for non-existing Proof
     */
    function testProofExistsFalse() external {
        bytes32 nonExistentProofId = keccak256("non-existent");

        bool exists = registry.proofExists(nonExistentProofId);

        emit TestResult("testProofExistsFalse", !exists);
    }

    /**
     * @notice Test setAttestor reverts with zero address
     */
    function testSetAttestorZeroAddressReverts() external {
        bytes32 proofId = addProofWithName("test-proof");

        bool reverted = false;
        try registry.setAttestor(proofId, address(0)) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testSetAttestorZeroAddressReverts", reverted);
    }

    /**
     * @notice Test setAttestor reverts when Proof doesn't exist
     */
    function testSetAttestorNonExistentProofReverts() external {
        bytes32 nonExistentProofId = keccak256("non-existent");

        bool reverted = false;
        try registry.setAttestor(nonExistentProofId, address(this)) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testSetAttestorNonExistentProofReverts", reverted);
    }

    /**
     * @notice Test revokeAttestor reverts when no attestor is set
     */
    function testRevokeAttestorWhenNoneSetReverts() external {
        bytes32 proofId = addProofWithName("test-proof");

        bool reverted = false;
        try registry.revokeAttestor(proofId) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testRevokeAttestorWhenNoneSetReverts", reverted);
    }

    /**
     * @notice Test authorizeVerifiers reverts when Proof doesn't exist
     */
    function testAuthorizeVerifiersNonExistentProofReverts() external {
        bytes32 nonExistentProofId = keccak256("non-existent");

        bool reverted = false;
        try registry.authorizeVerifiers(nonExistentProofId, singleAddress(address(this))) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testAuthorizeVerifiersNonExistentProofReverts", reverted);
    }

    /**
     * @notice Test revokeVerifiers with non-existent Proof ID reverts
     */
    function testRevokeVerifiersNonExistentProofReverts() external {
        bytes32 nonExistentProofId = keccak256("non-existent");

        bool reverted = false;
        try registry.revokeVerifiers(nonExistentProofId, singleAddress(address(this))) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testRevokeVerifiersNonExistentProofReverts", reverted);
    }

    /**
     * @notice Test getAllVerifications returns correct data
     */
    function testGetAllVerifications() external {
        bytes32 proofId = addProofWithName("test-all-verifications");
        bytes32 attestationHash = keccak256("attestation");
        bytes32 verificationHash = keccak256("verification");

        // Setup
        registry.setAttestor(proofId, address(this));
        registry.authorizeVerifiers(proofId, singleAddress(address(this)));
        registry.setAttestation(proofId, attestationHash);
        registry.setVerification(proofId, attestationHash, verificationHash);

        // Get all verifications
        ISaveBaseRegistry.VerificationData[] memory verifications = registry.getAllVerifications(proofId);

        bool passed =
            (verifications.length == 1 && verifications[0].verificationHash == verificationHash
                && verifications[0].verifier == address(this) && verifications[0].timestamp > 0);
        emit TestResult("testGetAllVerifications", passed);
    }

    /**
     * @notice Test addProof with INLINE format
     */
    function testAddProofInlineFormat() external {
        string memory proofName = "test-inline";
        registry.addProof(proofName, ISaveBaseRegistry.ProofFormat.INLINE);
        bytes32 proofId = computeProofId(proofName);

        ISaveBaseRegistry.ProofFormat format = registry.proofIdToFormat(proofId);
        bool passed = (uint8(format) == uint8(ISaveBaseRegistry.ProofFormat.INLINE));
        emit TestResult("testAddProofInlineFormat", passed);
    }

    /**
     * @notice Test addProof with OBJECT format
     */
    function testAddProofObjectFormat() external {
        string memory proofName = "test-object";
        registry.addProof(proofName, ISaveBaseRegistry.ProofFormat.OBJECT);
        bytes32 proofId = computeProofId(proofName);

        ISaveBaseRegistry.ProofFormat format = registry.proofIdToFormat(proofId);
        bool passed = (uint8(format) == uint8(ISaveBaseRegistry.ProofFormat.OBJECT));
        emit TestResult("testAddProofObjectFormat", passed);
    }

    /**
     * @notice Test that all three ProofFormat values are valid
     * @dev Note: Invalid format values (>2) are prevented at compile-time by Solidity 0.8+
     *      The explicit check in addProof() serves as documentation and runtime safety.
     */
    function testAllProofFormatsAreValid() external {
        bool allValid = true;

        // Test SAVE (0)
        try registry.addProof("test-save-format", ISaveBaseRegistry.ProofFormat.SAVE) {
        // Success
        }
        catch {
            allValid = false;
        }

        // Test INLINE (1)
        try registry.addProof("test-inline-format-2", ISaveBaseRegistry.ProofFormat.INLINE) {
        // Success
        }
        catch {
            allValid = false;
        }

        // Test OBJECT (2)
        try registry.addProof("test-object-format-2", ISaveBaseRegistry.ProofFormat.OBJECT) {
        // Success
        }
        catch {
            allValid = false;
        }

        emit TestResult("testAllProofFormatsAreValid", allValid);
    }

    /**
     * @notice Test non-owner cannot call addProof
     */
    function testNonOwnerCannotAddProof() external {
        vm.prank(address(0x1234));

        bool reverted = false;
        try registry.addProof("test", ISaveBaseRegistry.ProofFormat.SAVE) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testNonOwnerCannotAddProof", reverted);
    }

    /**
     * @notice Test non-owner cannot call removeProof
     */
    function testNonOwnerCannotRemoveProof() external {
        bytes32 proofId = addProofWithName("test-remove");

        vm.prank(address(0x1234));
        bool reverted = false;
        try registry.removeProof(proofId) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testNonOwnerCannotRemoveProof", reverted);
    }

    /**
     * @notice Test non-owner cannot call setAttestor
     */
    function testNonOwnerCannotSetAttestor() external {
        bytes32 proofId = addProofWithName("test-attestor");

        vm.prank(address(0x1234));
        bool reverted = false;
        try registry.setAttestor(proofId, address(0x5678)) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testNonOwnerCannotSetAttestor", reverted);
    }

    /**
     * @notice Test non-owner cannot call revokeAttestor
     */
    function testNonOwnerCannotRevokeAttestor() external {
        bytes32 proofId = addProofWithName("test-revoke-attestor");
        registry.setAttestor(proofId, address(this));

        vm.prank(address(0x1234));
        bool reverted = false;
        try registry.revokeAttestor(proofId) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testNonOwnerCannotRevokeAttestor", reverted);
    }

    /**
     * @notice Test non-owner cannot call authorizeVerifiers
     */
    function testNonOwnerCannotAuthorizeVerifiers() external {
        bytes32 proofId = addProofWithName("test-authorize");

        vm.prank(address(0x1234));
        bool reverted = false;
        try registry.authorizeVerifiers(proofId, singleAddress(address(0x5678))) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testNonOwnerCannotAuthorizeVerifiers", reverted);
    }

    /**
     * @notice Test non-owner cannot call revokeVerifiers
     */
    function testNonOwnerCannotRevokeVerifiers() external {
        bytes32 proofId = addProofWithName("test-revoke-verifiers");

        vm.prank(address(0x1234));
        bool reverted = false;
        try registry.revokeVerifiers(proofId, singleAddress(address(0x5678))) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testNonOwnerCannotRevokeVerifiers", reverted);
    }

    /**
     * @notice Test setAttestor with same attestor reverts
     */
    function testSetAttestorDuplicateReverts() external {
        bytes32 proofId = addProofWithName("test-duplicate-attestor");
        address attestor = address(0x1234);

        registry.setAttestor(proofId, attestor);

        bool reverted = false;
        try registry.setAttestor(proofId, attestor) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testSetAttestorDuplicateReverts", reverted);
    }

    /**
     * @notice Test setVerification with wrong attestation hash reverts
     */
    function testSetVerificationWrongAttestationHashReverts() external {
        bytes32 proofId = addProofWithName("test-wrong-hash");
        bytes32 correctHash = keccak256("correct-attestation");
        bytes32 wrongHash = keccak256("wrong-attestation");
        bytes32 verificationHash = keccak256("verification");

        registry.setAttestor(proofId, address(this));
        registry.authorizeVerifiers(proofId, singleAddress(address(this)));
        registry.setAttestation(proofId, correctHash);

        bool reverted = false;
        try registry.setVerification(proofId, wrongHash, verificationHash) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testSetVerificationWrongAttestationHashReverts", reverted);
    }

    /**
     * @notice Test revokeVerifiers with empty array reverts
     */
    function testRevokeVerifiersEmptyArrayReverts() external {
        bytes32 proofId = addProofWithName("test-empty-revoke");

        address[] memory verifiers = new address[](0);

        bool reverted = false;
        try registry.revokeVerifiers(proofId, verifiers) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testRevokeVerifiersEmptyArrayReverts", reverted);
    }

    /**
     * @notice Test revokeVerifiers clears active verifications
     */
    function testRevokeVerifiersClearsActiveVerifications() external {
        bytes32 proofId = addProofWithName("test-clear-verifications");
        bytes32 attestationHash = keccak256("attestation");
        bytes32 verificationHash = keccak256("verification");
        address verifier = address(0x1234);

        // Setup
        registry.setAttestor(proofId, address(this));
        registry.authorizeVerifiers(proofId, singleAddress(verifier));
        registry.setAttestation(proofId, attestationHash);

        // Verifier submits verification
        vm.prank(verifier);
        registry.setVerification(proofId, attestationHash, verificationHash);

        // Verify verification exists
        ISaveBaseRegistry.VerificationData[] memory verificationsBefore = registry.getAllVerifications(proofId);
        bool hadVerificationBefore = verificationsBefore.length == 1;

        // Revoke verifier
        registry.revokeVerifiers(proofId, singleAddress(verifier));

        // Verify verification is cleared
        ISaveBaseRegistry.VerificationData[] memory verificationsAfter = registry.getAllVerifications(proofId);
        bool clearedAfter = verificationsAfter.length == 0;

        bool passed = (hadVerificationBefore && clearedAfter);
        emit TestResult("testRevokeVerifiersClearsActiveVerifications", passed);
    }

    /**
     * @notice Test ownership transfer flow
     */
    function testOwnershipTransfer() external {
        address newOwner = address(0xABCD);

        // Transfer ownership
        registry.transferOwnership(newOwner);

        // Old owner should still be owner until accepted
        vm.prank(address(this));
        bool canStillAddProof = true;
        try registry.addProof("test-transfer-1", ISaveBaseRegistry.ProofFormat.SAVE) {
        // Should succeed
        }
        catch {
            canStillAddProof = false;
        }

        // Accept ownership
        vm.prank(newOwner);
        registry.acceptOwnership();

        // Old owner should no longer be able to add Proof
        bool oldOwnerReverted = false;
        try registry.addProof("test-transfer-2", ISaveBaseRegistry.ProofFormat.SAVE) {
        // Should not reach here
        }
        catch {
            oldOwnerReverted = true;
        }

        // New owner should be able to add Proof
        vm.prank(newOwner);
        bool newOwnerSucceeded = true;
        try registry.addProof("test-transfer-3", ISaveBaseRegistry.ProofFormat.SAVE) {
        // Should succeed
        }
        catch {
            newOwnerSucceeded = false;
        }

        bool passed = (canStillAddProof && oldOwnerReverted && newOwnerSucceeded);
        emit TestResult("testOwnershipTransfer", passed);
    }

    /**
     * @notice Test revokeAttestor clears attestation and verifications
     */
    function testRevokeAttestorClearsData() external {
        bytes32 proofId = addProofWithName("test-revoke-clear");
        bytes32 attestationHash = keccak256("attestation");
        bytes32 verificationHash = keccak256("verification");

        // Setup complete flow
        registry.setAttestor(proofId, address(this));
        registry.authorizeVerifiers(proofId, singleAddress(address(this)));
        registry.setAttestation(proofId, attestationHash);
        registry.setVerification(proofId, attestationHash, verificationHash);

        // Verify data exists
        (bytes32 storedHash,,) = registry.proofIdToLatestAttestation(proofId);
        ISaveBaseRegistry.VerificationData[] memory verificationsBefore = registry.getAllVerifications(proofId);
        bool hadData = (storedHash != bytes32(0) && verificationsBefore.length > 0);

        // Revoke attestor
        registry.revokeAttestor(proofId);

        // Verify data is cleared
        (bytes32 clearedHash,,) = registry.proofIdToLatestAttestation(proofId);
        ISaveBaseRegistry.VerificationData[] memory verificationsAfter = registry.getAllVerifications(proofId);
        bool dataCleared = (clearedHash == bytes32(0) && verificationsAfter.length == 0);

        bool passed = (hadData && dataCleared);
        emit TestResult("testRevokeAttestorClearsData", passed);
    }

    /**
     * @notice Test setAttestation on non-existent proofId reverts
     */
    function testSetAttestationNonExistentProofReverts() external {
        bytes32 nonExistentProofId = keccak256("non-existent");
        bytes32 attestationHash = keccak256("attestation");

        bool reverted = false;
        try registry.setAttestation(nonExistentProofId, attestationHash) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testSetAttestationNonExistentProofReverts", reverted);
    }

    /**
     * @notice Test setVerification on non-existent proofId reverts
     */
    function testSetVerificationNonExistentProofReverts() external {
        bytes32 nonExistentProofId = keccak256("non-existent");
        bytes32 attestationHash = keccak256("attestation");
        bytes32 verificationHash = keccak256("verification");

        bool reverted = false;
        try registry.setVerification(nonExistentProofId, attestationHash, verificationHash) {
        // Should not reach here
        }
        catch {
            reverted = true;
        }

        emit TestResult("testSetVerificationNonExistentProofReverts", reverted);
    }

    /**
     * @notice Test removeProof clears authorized verifiers mapping
     */
    function testRemoveProofClearsVerifierMapping() external {
        bytes32 proofId = addProofWithName("test-clear-mapping");
        address verifier = address(0x1234);

        // Add and authorize verifier
        registry.authorizeVerifiers(proofId, singleAddress(verifier));

        // Verify authorized
        bool authorizedBefore = registry.isVerifierAuthorized(proofId, verifier);

        // Remove Proof
        registry.removeProof(proofId);

        // Verify mapping cleared
        bool authorizedAfter = registry.isVerifierAuthorized(proofId, verifier);

        bool passed = (authorizedBefore && !authorizedAfter);
        emit TestResult("testRemoveProofClearsVerifierMapping", passed);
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
        this.testRemoveProofSuccess();
        this.testRemoveProofNonExistentReverts();
        this.testAddProofEmptyNameReverts();
        this.testAddProofDuplicateNameReverts();
        this.testGetProofName();
        this.testProofExistsTrue();
        this.testProofExistsFalse();
        this.testSetAttestorZeroAddressReverts();
        this.testSetAttestorNonExistentProofReverts();
        this.testRevokeAttestorWhenNoneSetReverts();
        this.testAuthorizeVerifiersNonExistentProofReverts();
        this.testGetAllVerifications();

        // ProofFormat tests
        this.testAddProofInlineFormat();
        this.testAddProofObjectFormat();
        this.testAllProofFormatsAreValid();

        // Owner-only access control tests
        this.testNonOwnerCannotAddProof();
        this.testNonOwnerCannotRemoveProof();
        this.testNonOwnerCannotSetAttestor();
        this.testNonOwnerCannotRevokeAttestor();
        this.testNonOwnerCannotAuthorizeVerifiers();
        this.testNonOwnerCannotRevokeVerifiers();

        // Additional validation tests
        this.testSetAttestorDuplicateReverts();
        this.testSetVerificationWrongAttestationHashReverts();
        this.testRevokeVerifiersEmptyArrayReverts();
        this.testRevokeVerifiersClearsActiveVerifications();
        this.testRevokeAttestorClearsData();
        this.testSetAttestationNonExistentProofReverts();
        this.testSetVerificationNonExistentProofReverts();
        this.testRemoveProofClearsVerifierMapping();

        // Ownership transfer test
        this.testOwnershipTransfer();
    }
}
