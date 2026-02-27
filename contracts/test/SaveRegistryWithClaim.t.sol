// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.33;

import {Test} from "forge-std/Test.sol";
import {SaveRegistryWithClaim} from "../src/save-registry-with-claim/SaveRegistryWithClaim.sol";
import {ISaveRegistryWithClaim} from "../src/save-registry-with-claim/ISaveRegistryWithClaim.sol";
import {ISaveBaseRegistry} from "../src/save-base-registry/ISaveBaseRegistry.sol";

contract SaveRegistryWithClaimTest is Test {
    SaveRegistryWithClaim public registry;

    address owner;
    address attestor;
    address claimProvider1;
    address claimProvider2;

    bytes32 refId;
    bytes32 refId2;
    bytes32 constant CLAIM_HASH_1 = bytes32(uint256(0x2222));
    bytes32 constant CLAIM_HASH_2 = bytes32(uint256(0x3333));
    bytes32 constant CLAIM_HASH_3 = bytes32(uint256(0x4444));
    bytes32 constant CLAIM_HASH_4 = bytes32(uint256(0x5555));
    string constant CLAIM_TYPE_BALANCE = "balance_proof";
    string constant CLAIM_TYPE_TRANSACTION = "transaction_log";

    // Claim type IDs (sha256 of claim type names)
    bytes32 CLAIM_TYPE_ID_BALANCE;
    bytes32 CLAIM_TYPE_ID_TRANSACTION;

    function setUp() public {
        owner = address(this);
        attestor = makeAddr("attestor");
        claimProvider1 = makeAddr("claimProvider1");
        claimProvider2 = makeAddr("claimProvider2");

        registry = new SaveRegistryWithClaim();

        // Add Proof IDs with names, and compute the actual proofIds
        registry.addProof("protocol_x", ISaveBaseRegistry.ProofFormat.SAVE);
        registry.addProof("protocol_y", ISaveBaseRegistry.ProofFormat.SAVE);
        refId = sha256(bytes("protocol_x"));
        refId2 = sha256(bytes("protocol_y"));

        // Compute claim type IDs
        CLAIM_TYPE_ID_BALANCE = sha256(bytes(CLAIM_TYPE_BALANCE));
        CLAIM_TYPE_ID_TRANSACTION = sha256(bytes(CLAIM_TYPE_TRANSACTION));
    }

    // Helper function to add a Proof and return its ID
    function addProofWithNameAndReturn(string memory proofName) internal returns (bytes32) {
        registry.addProof(proofName, ISaveBaseRegistry.ProofFormat.SAVE);
        return sha256(bytes(proofName));
    }

    function testClaimProviderAuthorization() public {
        // Authorize claim provider for specific claim type
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1));

        // Revoke claim provider
        registry.revokeClaimProvider(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1);
        assertFalse(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1));
    }

    function testClaimsPersistWhenNewAttestationPushed() public {
        // Setup: add attestor and claim provider
        registry.setAttestor(refId, attestor);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        // Push first attestation
        bytes32 attestationHash1 = keccak256("attestation-1");
        vm.prank(attestor);
        registry.setAttestation(refId, attestationHash1);

        // Add claims
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Verify claims exist
        bytes32[] memory claimsBefore = registry.getClaimsForProofId(refId);
        assertEq(claimsBefore.length, 1);
        assertEq(claimsBefore[0], CLAIM_HASH_1);

        // Push new attestation
        bytes32 attestationHash2 = keccak256("attestation-2");
        vm.prank(attestor);
        registry.setAttestation(refId, attestationHash2);

        // Claims should PERSIST (not be cleared automatically)
        bytes32[] memory claimsAfter = registry.getClaimsForProofId(refId);
        assertEq(claimsAfter.length, 1);
        assertEq(claimsAfter[0], CLAIM_HASH_1);

        // Claim data should still exist
        (bytes32 proofId, address provider, bytes32 claimTypeId, uint48 timestamp) = registry.claims(CLAIM_HASH_1);
        assertEq(proofId, refId);
        assertEq(provider, claimProvider1);
        assertEq(claimTypeId, CLAIM_TYPE_ID_BALANCE);
        assertTrue(timestamp > 0);
    }

    function testRevokeClaimProviderDeletesExistingClaim() public {
        // Authorize and add a claim
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Verify claim exists
        bytes32[] memory claimsBefore = registry.getClaimsForProofId(refId);
        assertEq(claimsBefore.length, 1);
        assertEq(claimsBefore[0], CLAIM_HASH_1);

        // Verify claim data
        (bytes32 proofId, address provider, bytes32 claimTypeId, uint48 timestamp) = registry.claims(CLAIM_HASH_1);
        assertEq(proofId, refId);
        assertEq(provider, claimProvider1);
        assertEq(claimTypeId, CLAIM_TYPE_ID_BALANCE);
        assertGt(timestamp, 0);

        // Revoke provider
        registry.revokeClaimProvider(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1);

        // Provider should be revoked
        assertFalse(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1));

        // Claim should be deleted (follows same pattern as revokeAttestor/revokeVerifiers)
        bytes32[] memory claimsAfter = registry.getClaimsForProofId(refId);
        assertEq(claimsAfter.length, 0);

        // Claim data should be cleared
        (proofId, provider, claimTypeId, timestamp) = registry.claims(CLAIM_HASH_1);
        assertEq(proofId, bytes32(0));
        assertEq(provider, address(0));
        assertEq(claimTypeId, bytes32(0));
        assertEq(timestamp, 0);

        // currentClaimLookup should be cleared
        bytes32 lookup = registry.currentClaimLookup(refId, claimProvider1, CLAIM_TYPE_ID_BALANCE);
        assertEq(lookup, bytes32(0));

        // Provider cannot add new claims
        vm.prank(claimProvider1);
        vm.expectRevert(ISaveRegistryWithClaim.ClaimProviderNotAuthorized.selector);
        registry.addClaim(refId, CLAIM_HASH_2, CLAIM_TYPE_ID_BALANCE);
    }

    function testClaimProviderAuthorizationIsPerClaimType() public {
        // Authorize provider for balance type only
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        // Should be authorized for CLAIM_TYPE_BALANCE
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1));

        // Should NOT be authorized for CLAIM_TYPE_TRANSACTION
        assertFalse(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_TRANSACTION, claimProvider1));
    }

    function testClaimProviderAuthorizationIsPerAttestationType() public {
        // Authorize provider for REF_ID only
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        // Should be authorized for REF_ID
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1));

        // Should NOT be authorized for REF_ID_2
        assertFalse(registry.authorizedClaimProviders(refId2, CLAIM_TYPE_ID_BALANCE, claimProvider1));
    }

    function testAddClaimBasicFlow() public {
        // Setup
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        // Add claim
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Verify claim was added
        (bytes32 proofId, address provider, bytes32 claimTypeId, uint48 timestamp) = registry.claims(CLAIM_HASH_1);

        assertEq(proofId, refId);
        assertEq(provider, claimProvider1);
        assertEq(claimTypeId, CLAIM_TYPE_ID_BALANCE);
        assertGt(timestamp, 0);

        // Check claim appears in reference's claims
        bytes32[] memory claims = registry.getClaimsForProofId(refId);
        assertEq(claims.length, 1);
        assertEq(claims[0], CLAIM_HASH_1);
    }

    function testAddClaimRevertsIfNotAuthorized() public {
        // Register the claim type by authorizing a different provider
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider2);

        // Try to add claim with claimProvider1 who is not authorized
        vm.prank(claimProvider1);
        vm.expectRevert(ISaveRegistryWithClaim.ClaimProviderNotAuthorized.selector);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);
    }

    function testAddClaimRevertsWithEmptyAttestationType() public {
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        vm.prank(claimProvider1);
        vm.expectRevert(ISaveBaseRegistry.ProofIdEmpty.selector);
        registry.addClaim(bytes32(0), CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);
    }

    function testAddClaimRevertsWithEmptyClaimType() public {
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        vm.prank(claimProvider1);
        vm.expectRevert(ISaveRegistryWithClaim.ClaimTypeEmpty.selector);
        registry.addClaim(refId, CLAIM_HASH_1, bytes32(0));
    }

    function testAutoOverrideClaimWhenProviderResubmits() public {
        // Setup
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        // Add first claim
        vm.startPrank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Verify first claim exists
        bytes32[] memory claims = registry.getClaimsForProofId(refId);
        assertEq(claims.length, 1);
        assertEq(claims[0], CLAIM_HASH_1);

        // Add second claim of same type - should auto-override
        registry.addClaim(refId, CLAIM_HASH_2, CLAIM_TYPE_ID_BALANCE);
        vm.stopPrank();

        // Verify still only one claim, but it's the new one
        claims = registry.getClaimsForProofId(refId);
        assertEq(claims.length, 1);
        assertEq(claims[0], CLAIM_HASH_2);

        // Verify new claim details
        (bytes32 proofId, address provider, bytes32 claimTypeId, uint48 timestamp) = registry.claims(CLAIM_HASH_2);

        assertEq(proofId, refId);
        assertEq(provider, claimProvider1);
        assertEq(claimTypeId, CLAIM_TYPE_ID_BALANCE);
    }

    function testMultipleProvidersCanAddClaimsOfSameType() public {
        // Setup
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider2);

        // Provider 1 adds claim
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Provider 2 adds claim of same type
        vm.prank(claimProvider2);
        registry.addClaim(refId, CLAIM_HASH_2, CLAIM_TYPE_ID_BALANCE);

        // Verify both claims exist
        bytes32[] memory claims = registry.getClaimsForProofId(refId);
        assertEq(claims.length, 2);

        // Each provider should have their own current claim
        bytes32 provider1Claim = registry.currentClaimLookup(refId, claimProvider1, CLAIM_TYPE_ID_BALANCE);
        assertEq(provider1Claim, CLAIM_HASH_1);

        bytes32 provider2Claim = registry.currentClaimLookup(refId, claimProvider2, CLAIM_TYPE_ID_BALANCE);
        assertEq(provider2Claim, CLAIM_HASH_2);
    }

    function testProviderCanHaveMultipleClaimTypesSimultaneously() public {
        // Setup
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_TRANSACTION, claimProvider1);

        // Provider adds different claim types
        vm.startPrank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);
        registry.addClaim(refId, CLAIM_HASH_2, CLAIM_TYPE_ID_TRANSACTION);
        vm.stopPrank();

        // Verify both claims exist
        bytes32[] memory claims = registry.getClaimsForProofId(refId);
        assertEq(claims.length, 2);
    }

    function testGetCurrentClaimHash() public {
        // Setup
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        // Add claim
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Query current claim hash
        bytes32 currentHash = registry.currentClaimLookup(refId, claimProvider1, CLAIM_TYPE_ID_BALANCE);

        assertEq(currentHash, CLAIM_HASH_1);

        // Override and check again
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_2, CLAIM_TYPE_ID_BALANCE);

        currentHash = registry.currentClaimLookup(refId, claimProvider1, CLAIM_TYPE_ID_BALANCE);

        assertEq(currentHash, CLAIM_HASH_2);
    }

    function testClaimAddedEvent() public {
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        // Test NewClaim event for new claim
        vm.expectEmit(true, true, true, false);
        emit NewClaim(refId, claimProvider1, CLAIM_TYPE_ID_BALANCE, bytes32(0), CLAIM_HASH_1, uint48(block.timestamp));

        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);
    }

    function testMultipleOverridesEmitCorrectEvents() public {
        // Setup
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        // First claim - should emit NewClaim
        vm.expectEmit(true, true, true, false);
        emit NewClaim(refId, claimProvider1, CLAIM_TYPE_ID_BALANCE, bytes32(0), CLAIM_HASH_1, uint48(block.timestamp));
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Second claim - should emit NewClaim
        vm.expectEmit(true, true, true, false);
        emit NewClaim(refId, claimProvider1, CLAIM_TYPE_ID_BALANCE, CLAIM_HASH_1, CLAIM_HASH_2, uint48(block.timestamp));
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_2, CLAIM_TYPE_ID_BALANCE);

        // Third claim - should emit NewClaim again
        vm.expectEmit(true, true, true, false);
        emit NewClaim(refId, claimProvider1, CLAIM_TYPE_ID_BALANCE, CLAIM_HASH_2, CLAIM_HASH_3, uint48(block.timestamp));
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_3, CLAIM_TYPE_ID_BALANCE);
    }

    function testDifferentProvidersEmitClaimAddedNotOverridden() public {
        // Setup
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider2);

        // Provider 1 adds claim - should emit NewClaim
        vm.expectEmit(true, true, true, false);
        emit NewClaim(refId, claimProvider1, CLAIM_TYPE_ID_BALANCE, bytes32(0), CLAIM_HASH_1, uint48(block.timestamp));
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Provider 2 adds claim of same type - should also emit NewClaim
        vm.expectEmit(true, true, true, false);
        emit NewClaim(refId, claimProvider2, CLAIM_TYPE_ID_BALANCE, bytes32(0), CLAIM_HASH_2, uint48(block.timestamp));
        vm.prank(claimProvider2);
        registry.addClaim(refId, CLAIM_HASH_2, CLAIM_TYPE_ID_BALANCE);
    }

    function testClaimAdditionRevertsWithZeroHash() public {
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        vm.prank(claimProvider1);
        vm.expectRevert(ISaveRegistryWithClaim.ClaimHashIsZero.selector);
        registry.addClaim(refId, bytes32(0), CLAIM_TYPE_ID_BALANCE);
    }

    function testClaimAdditionRevertsWithDuplicateHash() public {
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_TRANSACTION, claimProvider2);

        // Provider 1 adds claim
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Provider 2 tries to use same hash - should fail
        vm.prank(claimProvider2);
        vm.expectRevert(ISaveRegistryWithClaim.ClaimAlreadyExists.selector);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_TRANSACTION);
    }

    function testClaimsAreIsolatedPerAttestationType() public {
        // Setup two different attestation types
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        registry.authorizeClaimProvider(refId2, CLAIM_TYPE_BALANCE, claimProvider1);

        // Add claims to different attestation types
        vm.startPrank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);
        registry.addClaim(refId2, CLAIM_HASH_2, CLAIM_TYPE_ID_BALANCE);
        vm.stopPrank();

        // Verify each attestation type has only its own claim
        bytes32[] memory claims1 = registry.getClaimsForProofId(refId);
        assertEq(claims1.length, 1);
        assertEq(claims1[0], CLAIM_HASH_1);

        bytes32[] memory claims2 = registry.getClaimsForProofId(refId2);
        assertEq(claims2.length, 1);
        assertEq(claims2[0], CLAIM_HASH_2);
    }

    function testProviderCanUpdateOneClaimTypeWithoutAffectingOthers() public {
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_TRANSACTION, claimProvider1);

        // Add two different claim types
        vm.startPrank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);
        registry.addClaim(refId, CLAIM_HASH_2, CLAIM_TYPE_ID_TRANSACTION);

        // Update balance claim
        registry.addClaim(refId, CLAIM_HASH_3, CLAIM_TYPE_ID_BALANCE);
        vm.stopPrank();

        // Verify total claims (should still be 2)
        bytes32[] memory claims = registry.getClaimsForProofId(refId);
        assertEq(claims.length, 2);

        // Verify balance claim was updated
        bytes32 balanceHash = registry.currentClaimLookup(refId, claimProvider1, CLAIM_TYPE_ID_BALANCE);
        assertEq(balanceHash, CLAIM_HASH_3);

        // Verify transaction claim unchanged
        bytes32 txHash = registry.currentClaimLookup(refId, claimProvider1, CLAIM_TYPE_ID_TRANSACTION);
        assertEq(txHash, CLAIM_HASH_2);
    }

    function testClaimProviderAuthorizationIsIndependent() public {
        // Authorize for REF_ID only
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        // Should work for REF_ID
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Should fail for REF_ID_2 (not authorized there)
        vm.prank(claimProvider1);
        vm.expectRevert(ISaveRegistryWithClaim.ClaimProviderNotAuthorized.selector);
        registry.addClaim(refId2, CLAIM_HASH_2, CLAIM_TYPE_ID_BALANCE);

        // Now authorize for REF_ID_2
        registry.authorizeClaimProvider(refId2, CLAIM_TYPE_BALANCE, claimProvider1);

        // Should now work
        vm.prank(claimProvider1);
        registry.addClaim(refId2, CLAIM_HASH_2, CLAIM_TYPE_ID_BALANCE);
    }

    // ============ Fix 3: Validate provider is authorized in revokeClaimProvider ============

    function testRevokeClaimProviderFailsIfNotAuthorized() public {
        // Register the claim type by authorizing a different provider
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider2);

        // Try to revoke claimProvider1 who was never authorized
        vm.expectRevert(ISaveRegistryWithClaim.ClaimProviderNotAuthorizedForRevoke.selector);
        registry.revokeClaimProvider(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1);
    }

    function testRevokeClaimProviderFailsIfAlreadyRevoked() public {
        // Authorize provider
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1));

        // Revoke provider
        registry.revokeClaimProvider(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1);
        assertFalse(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1));

        // Try to revoke again - should fail
        vm.expectRevert(ISaveRegistryWithClaim.ClaimProviderNotAuthorizedForRevoke.selector);
        registry.revokeClaimProvider(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1);
    }

    function testAuthorizeClaimProviderFailsIfAlreadyAuthorized() public {
        // Authorize provider
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1));

        // Try to authorize again - should fail
        vm.expectRevert(ISaveRegistryWithClaim.ClaimProviderAlreadyAuthorized.selector);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
    }

    // ============ Fix 4: Clear authorizations on Proof removal ============

    function testAuthorizationsClearedOnProofRemoval() public {
        // Authorize providers
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_TRANSACTION, claimProvider2);

        // Verify authorizations exist
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1));
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_TRANSACTION, claimProvider2));

        // Remove Proof
        registry.removeProof(refId);

        // Authorizations should be cleared
        assertFalse(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1));
        assertFalse(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_TRANSACTION, claimProvider2));
    }

    function testClaimsAndAuthorizationsClearedOnProofRemoval() public {
        // Setup: authorize providers and add claims
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Verify claim exists
        bytes32[] memory claims = registry.getClaimsForProofId(refId);
        assertEq(claims.length, 1);

        // Remove Proof
        registry.removeProof(refId);

        // Claims should be cleared
        claims = registry.getClaimsForProofId(refId);
        assertEq(claims.length, 0);

        // Authorization should be cleared
        assertFalse(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1));
    }

    // ============ Fix 6: Check claimTypeId is registered ============

    function testAddClaimFailsIfClaimTypeNotRegistered() public {
        // Generate a claimTypeId that was never registered via authorizeClaimProvider
        bytes32 unregisteredTypeId = sha256(bytes("unregistered_type"));

        // Try to add claim with unregistered type - should fail
        vm.prank(claimProvider1);
        vm.expectRevert(ISaveRegistryWithClaim.ClaimTypeNotRegistered.selector);
        registry.addClaim(refId, CLAIM_HASH_1, unregisteredTypeId);
    }

    function testRevokeClaimProviderFailsIfClaimTypeNotRegistered() public {
        // Generate a claimTypeId that was never registered
        bytes32 unregisteredTypeId = sha256(bytes("unregistered_type"));

        // Try to revoke with unregistered type - should fail
        vm.expectRevert(ISaveRegistryWithClaim.ClaimTypeNotRegistered.selector);
        registry.revokeClaimProvider(refId, unregisteredTypeId, claimProvider1);
    }

    function testAddClaimSucceedsAfterClaimTypeRegistered() public {
        // First register the claim type by authorizing a provider
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        // Verify claim type name is stored
        string memory storedName = registry.claimTypeNames(CLAIM_TYPE_ID_BALANCE);
        assertEq(storedName, CLAIM_TYPE_BALANCE);

        // Now addClaim should succeed
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Verify claim was added
        bytes32[] memory claims = registry.getClaimsForProofId(refId);
        assertEq(claims.length, 1);
        assertEq(claims[0], CLAIM_HASH_1);
    }

    // ============ Authorization Limit Tests (Issue 3) ============

    function testAuthorizationLimitEnforced() public {
        // Try to add 17 authorizations (max is 16)
        for (uint256 i = 0; i < 16; i++) {
            address provider = address(uint160(0x5000 + i));
            registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, provider);
        }

        // 17th should fail
        address provider17 = address(0x5010);
        vm.expectRevert(ISaveRegistryWithClaim.TooManyAuthorizations.selector);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, provider17);
    }

    function testAuthorizationLimitAllowsReauthorizationAfterRevoke() public {
        // Add 16 authorizations
        address[] memory providers = new address[](16);
        for (uint256 i = 0; i < 16; i++) {
            providers[i] = address(uint160(0x6000 + i));
            registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, providers[i]);
        }

        // Revoke one
        registry.revokeClaimProvider(refId, CLAIM_TYPE_ID_BALANCE, providers[0]);

        // Should be able to add another one now
        address newProvider = address(0x7000);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, newProvider);

        // Verify the new one is authorized
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, newProvider));
    }

    function testRevokeRemovesFromAuthorizationRecords() public {
        // Authorize 3 providers
        address provider1 = address(0x8001);
        address provider2 = address(0x8002);
        address provider3 = address(0x8003);

        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, provider1);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, provider2);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, provider3);

        // Revoke the middle one
        registry.revokeClaimProvider(refId, CLAIM_TYPE_ID_BALANCE, provider2);

        // Should not be authorized anymore
        assertFalse(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, provider2));

        // Should be able to add one more (we're at 2/16 now)
        address provider4 = address(0x8004);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, provider4);
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, provider4));
    }

    function testMultipleRevocationsAndReauthorizations() public {
        // Authorize 5 providers
        address[] memory providers = new address[](5);
        for (uint256 i = 0; i < 5; i++) {
            providers[i] = address(uint160(0x9000 + i));
            registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, providers[i]);
        }

        // Revoke providers 1 and 3
        registry.revokeClaimProvider(refId, CLAIM_TYPE_ID_BALANCE, providers[1]);
        registry.revokeClaimProvider(refId, CLAIM_TYPE_ID_BALANCE, providers[3]);

        // Should be at 3/16
        // Add 2 more
        address newProvider1 = address(0x9100);
        address newProvider2 = address(0x9101);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, newProvider1);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, newProvider2);

        // Verify all expected providers are authorized
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, providers[0]));
        assertFalse(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, providers[1])); // revoked
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, providers[2]));
        assertFalse(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, providers[3])); // revoked
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, providers[4]));
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, newProvider1));
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, newProvider2));
    }

    function testAuthorizationsProperlyCountedPerProof() public {
        // Add second Proof
        bytes32 refId2 = addProofWithNameAndReturn("test-ref-2");

        // Fill up first Proof with 16 authorizations
        for (uint256 i = 0; i < 16; i++) {
            address provider = address(uint160(0xa000 + i));
            registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, provider);
        }

        // First Proof should be full
        vm.expectRevert(ISaveRegistryWithClaim.TooManyAuthorizations.selector);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, address(0xaaaa));

        // Second Proof should still have room
        for (uint256 i = 0; i < 16; i++) {
            address provider = address(uint160(0xb000 + i));
            registry.authorizeClaimProvider(refId2, CLAIM_TYPE_BALANCE, provider);
        }

        // Second Proof should now be full
        vm.expectRevert(ISaveRegistryWithClaim.TooManyAuthorizations.selector);
        registry.authorizeClaimProvider(refId2, CLAIM_TYPE_BALANCE, address(0xbbbb));
    }

    // Events (for testing)
    event NewClaim(
        bytes32 indexed proofId,
        address indexed claimProvider,
        bytes32 indexed claimTypeId,
        bytes32 previousClaimHash,
        bytes32 claimHash,
        uint48 timestamp
    );

    event ClaimDeleted(
        bytes32 indexed proofId,
        address indexed claimProvider,
        bytes32 indexed claimTypeId,
        bytes32 claimHash,
        uint48 timestamp
    );

    // ============ Revoke Claim Provider Cleanup Tests ============

    function testRevokeClaimProviderWithNoClaimIsNoop() public {
        // Authorize provider but don't add any claim
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        // Revoke should succeed without errors (no claim to delete)
        registry.revokeClaimProvider(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1);

        // Provider should be revoked
        assertFalse(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1));

        // Claims array should be empty
        bytes32[] memory claims = registry.getClaimsForProofId(refId);
        assertEq(claims.length, 0);
    }

    function testRevokeClaimProviderOnlyDeletesTargetClaim() public {
        // Setup: two providers with claims
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider2);

        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        vm.prank(claimProvider2);
        registry.addClaim(refId, CLAIM_HASH_2, CLAIM_TYPE_ID_BALANCE);

        // Verify both claims exist
        bytes32[] memory claimsBefore = registry.getClaimsForProofId(refId);
        assertEq(claimsBefore.length, 2);

        // Revoke provider1 only
        registry.revokeClaimProvider(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1);

        // Provider1's claim should be gone, provider2's should remain
        bytes32[] memory claimsAfter = registry.getClaimsForProofId(refId);
        assertEq(claimsAfter.length, 1);
        assertEq(claimsAfter[0], CLAIM_HASH_2);

        // Provider2's claim data intact
        (bytes32 proofId, address provider, bytes32 claimTypeId, uint48 timestamp) = registry.claims(CLAIM_HASH_2);
        assertEq(proofId, refId);
        assertEq(provider, claimProvider2);
        assertEq(claimTypeId, CLAIM_TYPE_ID_BALANCE);
        assertGt(timestamp, 0);
    }

    function testRevokeClaimProviderOnlyDeletesTargetType() public {
        // Setup: one provider with two claim types
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_TRANSACTION, claimProvider1);

        vm.startPrank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);
        registry.addClaim(refId, CLAIM_HASH_2, CLAIM_TYPE_ID_TRANSACTION);
        vm.stopPrank();

        // Verify both claims exist
        bytes32[] memory claimsBefore = registry.getClaimsForProofId(refId);
        assertEq(claimsBefore.length, 2);

        // Revoke only for BALANCE type
        registry.revokeClaimProvider(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1);

        // Balance claim gone, transaction claim remains
        bytes32[] memory claimsAfter = registry.getClaimsForProofId(refId);
        assertEq(claimsAfter.length, 1);
        assertEq(claimsAfter[0], CLAIM_HASH_2);

        // Transaction type still authorized and claim intact
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_TRANSACTION, claimProvider1));
        bytes32 txLookup = registry.currentClaimLookup(refId, claimProvider1, CLAIM_TYPE_ID_TRANSACTION);
        assertEq(txLookup, CLAIM_HASH_2);
    }

    function testRevokeClaimProviderEmitsClaimDeletedEvent() public {
        // Setup
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Expect ClaimDeleted event
        vm.expectEmit(true, true, true, false);
        emit ClaimDeleted(refId, claimProvider1, CLAIM_TYPE_ID_BALANCE, CLAIM_HASH_1, uint48(block.timestamp));

        // Revoke
        registry.revokeClaimProvider(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1);
    }

    // ============ Owner-Only Access Control Tests ============

    function testNonOwnerCannotAuthorizeClaimProvider() public {
        vm.prank(claimProvider1);
        vm.expectRevert();
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider2);
    }

    function testNonOwnerCannotRevokeClaimProvider() public {
        // Setup
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        vm.prank(claimProvider2);
        vm.expectRevert();
        registry.revokeClaimProvider(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1);
    }

    // ============ Input Validation Tests ============

    function testAuthorizeClaimProviderRevertsWithEmptyClaimTypeName() public {
        vm.expectRevert(ISaveRegistryWithClaim.ClaimTypeEmpty.selector);
        registry.authorizeClaimProvider(refId, "", claimProvider1);
    }

    function testAuthorizeClaimProviderRevertsWithZeroProofId() public {
        vm.expectRevert(ISaveBaseRegistry.ProofIdEmpty.selector);
        registry.authorizeClaimProvider(bytes32(0), CLAIM_TYPE_BALANCE, claimProvider1);
    }

    function testAuthorizeClaimProviderRevertsWithNonExistentProofId() public {
        bytes32 nonExistentProofId = keccak256("non-existent");
        vm.expectRevert(ISaveBaseRegistry.ProofIdDoesNotExist.selector);
        registry.authorizeClaimProvider(nonExistentProofId, CLAIM_TYPE_BALANCE, claimProvider1);
    }

    function testAuthorizeClaimProviderRevertsWithZeroAddress() public {
        vm.expectRevert(ISaveRegistryWithClaim.ClaimProviderIsZeroAddress.selector);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, address(0));
    }

    function testRevokeClaimProviderRevertsWithZeroProofId() public {
        vm.expectRevert(ISaveBaseRegistry.ProofIdEmpty.selector);
        registry.revokeClaimProvider(bytes32(0), CLAIM_TYPE_ID_BALANCE, claimProvider1);
    }

    function testRevokeClaimProviderRevertsWithNonExistentProofId() public {
        bytes32 nonExistentProofId = keccak256("non-existent");
        vm.expectRevert(ISaveBaseRegistry.ProofIdDoesNotExist.selector);
        registry.revokeClaimProvider(nonExistentProofId, CLAIM_TYPE_ID_BALANCE, claimProvider1);
    }

    function testRevokeClaimProviderRevertsWithZeroClaimTypeId() public {
        vm.expectRevert(ISaveRegistryWithClaim.ClaimTypeEmpty.selector);
        registry.revokeClaimProvider(refId, bytes32(0), claimProvider1);
    }

    function testAddClaimRevertsWithNonExistentProofId() public {
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        bytes32 nonExistentProofId = keccak256("non-existent");
        vm.prank(claimProvider1);
        vm.expectRevert(ISaveBaseRegistry.ProofIdDoesNotExist.selector);
        registry.addClaim(nonExistentProofId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);
    }

    // ============ Claim Type Name Storage Tests ============

    function testClaimTypeNameStoredOnlyOnce() public {
        // First authorization stores the name
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        string memory storedName1 = registry.claimTypeNames(CLAIM_TYPE_ID_BALANCE);
        assertEq(storedName1, CLAIM_TYPE_BALANCE);

        // Second authorization with same type doesn't overwrite
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider2);
        string memory storedName2 = registry.claimTypeNames(CLAIM_TYPE_ID_BALANCE);
        assertEq(storedName2, CLAIM_TYPE_BALANCE);

        // Even on different proofId
        registry.authorizeClaimProvider(refId2, CLAIM_TYPE_BALANCE, claimProvider1);
        string memory storedName3 = registry.claimTypeNames(CLAIM_TYPE_ID_BALANCE);
        assertEq(storedName3, CLAIM_TYPE_BALANCE);
    }

    function testMultipleClaimTypeNamesStored() public {
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_TRANSACTION, claimProvider1);

        string memory balanceName = registry.claimTypeNames(CLAIM_TYPE_ID_BALANCE);
        string memory transactionName = registry.claimTypeNames(CLAIM_TYPE_ID_TRANSACTION);

        assertEq(balanceName, CLAIM_TYPE_BALANCE);
        assertEq(transactionName, CLAIM_TYPE_TRANSACTION);
    }

    // ============ Claim Deletion Event Tests ============

    function testClaimDeletedEventEmittedOnProofRemoval() public {
        // Setup
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Expect ClaimDeleted event
        vm.expectEmit(true, true, true, false);
        emit ClaimDeleted(refId, claimProvider1, CLAIM_TYPE_ID_BALANCE, CLAIM_HASH_1, uint48(block.timestamp));

        // Remove Proof
        registry.removeProof(refId);
    }

    function testMultipleClaimDeletedEventsOnProofRemoval() public {
        // Setup multiple claims
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_TRANSACTION, claimProvider2);

        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        vm.prank(claimProvider2);
        registry.addClaim(refId, CLAIM_HASH_2, CLAIM_TYPE_ID_TRANSACTION);

        // Should emit ClaimDeleted for each claim
        vm.expectEmit(true, true, true, false);
        emit ClaimDeleted(refId, claimProvider1, CLAIM_TYPE_ID_BALANCE, CLAIM_HASH_1, uint48(block.timestamp));

        vm.expectEmit(true, true, true, false);
        emit ClaimDeleted(refId, claimProvider2, CLAIM_TYPE_ID_TRANSACTION, CLAIM_HASH_2, uint48(block.timestamp));

        registry.removeProof(refId);
    }

    // ============ Integration with ProofFormat Tests ============

    function testClaimsWorkWithInlineFormat() public {
        bytes32 inlineProofId = addProofWithNameAndReturn("inline-proof");

        // Change format to INLINE
        registry.removeProof(inlineProofId);
        registry.addProof("inline-proof", ISaveBaseRegistry.ProofFormat.INLINE);
        inlineProofId = sha256(bytes("inline-proof"));

        // Authorize and add claim
        registry.authorizeClaimProvider(inlineProofId, CLAIM_TYPE_BALANCE, claimProvider1);
        vm.prank(claimProvider1);
        registry.addClaim(inlineProofId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Verify claim exists
        bytes32[] memory claims = registry.getClaimsForProofId(inlineProofId);
        assertEq(claims.length, 1);
        assertEq(claims[0], CLAIM_HASH_1);
    }

    function testClaimsWorkWithObjectFormat() public {
        bytes32 objectProofId = addProofWithNameAndReturn("object-proof");

        // Change format to OBJECT
        registry.removeProof(objectProofId);
        registry.addProof("object-proof", ISaveBaseRegistry.ProofFormat.OBJECT);
        objectProofId = sha256(bytes("object-proof"));

        // Authorize and add claim
        registry.authorizeClaimProvider(objectProofId, CLAIM_TYPE_BALANCE, claimProvider1);
        vm.prank(claimProvider1);
        registry.addClaim(objectProofId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Verify claim exists
        bytes32[] memory claims = registry.getClaimsForProofId(objectProofId);
        assertEq(claims.length, 1);
        assertEq(claims[0], CLAIM_HASH_1);
    }

    // ============ Complex Scenario Tests ============

    function testMaximumAuthorizationsWithDifferentClaimTypes() public {
        // Authorize 8 providers with BALANCE and 8 with TRANSACTION (16 total)
        for (uint256 i = 0; i < 8; i++) {
            address provider = address(uint160(0xc000 + i));
            registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, provider);
        }

        for (uint256 i = 0; i < 8; i++) {
            address provider = address(uint160(0xd000 + i));
            registry.authorizeClaimProvider(refId, CLAIM_TYPE_TRANSACTION, provider);
        }

        // Should be at limit
        vm.expectRevert(ISaveRegistryWithClaim.TooManyAuthorizations.selector);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, address(0xeeee));
    }

    function testGetClaimsForProofIdReturnsEmptyForNonExistent() public {
        bytes32 nonExistentProofId = keccak256("non-existent");
        bytes32[] memory claims = registry.getClaimsForProofId(nonExistentProofId);
        assertEq(claims.length, 0);
    }

    function testCurrentClaimLookupAfterOverride() public {
        // Setup
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);

        // Add initial claim
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Check lookup
        bytes32 lookup1 = registry.currentClaimLookup(refId, claimProvider1, CLAIM_TYPE_ID_BALANCE);
        assertEq(lookup1, CLAIM_HASH_1);

        // Override with new claim
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_2, CLAIM_TYPE_ID_BALANCE);

        // Lookup should return new claim
        bytes32 lookup2 = registry.currentClaimLookup(refId, claimProvider1, CLAIM_TYPE_ID_BALANCE);
        assertEq(lookup2, CLAIM_HASH_2);

        // Old claim data should be deleted
        (bytes32 proofId,,, uint48 timestamp) = registry.claims(CLAIM_HASH_1);
        assertEq(proofId, bytes32(0));
        assertEq(timestamp, 0);
    }

    function testAuthorizationRecordsProperlyMaintained() public {
        // Authorize multiple providers
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_TRANSACTION, claimProvider1);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider2);

        // All should be authorized
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1));
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_TRANSACTION, claimProvider1));
        assertTrue(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, claimProvider2));

        // Remove Proof should clear all
        registry.removeProof(refId);

        assertFalse(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, claimProvider1));
        assertFalse(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_TRANSACTION, claimProvider1));
        assertFalse(registry.authorizedClaimProviders(refId, CLAIM_TYPE_ID_BALANCE, claimProvider2));
    }

    function testClaimDataIntegrityAfterMultipleOperations() public {
        // Setup
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider1);
        registry.authorizeClaimProvider(refId, CLAIM_TYPE_BALANCE, claimProvider2);

        // Provider 1 adds claim
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_1, CLAIM_TYPE_ID_BALANCE);

        // Provider 2 adds claim
        vm.prank(claimProvider2);
        registry.addClaim(refId, CLAIM_HASH_2, CLAIM_TYPE_ID_BALANCE);

        // Provider 1 updates claim
        vm.prank(claimProvider1);
        registry.addClaim(refId, CLAIM_HASH_3, CLAIM_TYPE_ID_BALANCE);

        // Verify final state
        bytes32[] memory claims = registry.getClaimsForProofId(refId);
        assertEq(claims.length, 2);

        // Claims should be CLAIM_HASH_3 (provider 1's updated) and CLAIM_HASH_2 (provider 2's)
        bool hasHash2 = false;
        bool hasHash3 = false;
        for (uint256 i = 0; i < claims.length; i++) {
            if (claims[i] == CLAIM_HASH_2) hasHash2 = true;
            if (claims[i] == CLAIM_HASH_3) hasHash3 = true;
        }
        assertTrue(hasHash2);
        assertTrue(hasHash3);

        // Old claim should be deleted
        (,,, uint48 timestamp1) = registry.claims(CLAIM_HASH_1);
        assertEq(timestamp1, 0);
    }
}
