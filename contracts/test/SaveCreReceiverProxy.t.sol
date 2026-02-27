// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.33;

import {Test} from "forge-std/Test.sol";
import {SaveCreReceiverProxy} from "../src/save-cre-receiver-proxy/SaveCreReceiverProxy.sol";
import {ISaveRegistry} from "../src/save-cre-receiver-proxy/ISaveRegistry.sol";
import {AbstractCreReceiver} from "../src/abstracts/AbstractCreReceiver.sol";

/**
 * @title MockRegistry
 * @notice Mock SAVE registry for testing
 */
contract MockRegistry is ISaveRegistry {
    bytes32 public lastProofId;
    bytes32 public lastAttestationHash;
    bytes32 public lastExpectedAttestationHash;
    bytes32 public lastVerificationHash;
    uint256 public attestationCallCount;
    uint256 public verificationCallCount;

    function setAttestation(bytes32 proofId, bytes32 attestationHash) external override {
        lastProofId = proofId;
        lastAttestationHash = attestationHash;
        attestationCallCount++;
    }

    function setVerification(bytes32 proofId, bytes32 expectedAttestationHash, bytes32 verificationHash)
        external
        override
    {
        lastProofId = proofId;
        lastExpectedAttestationHash = expectedAttestationHash;
        lastVerificationHash = verificationHash;
        verificationCallCount++;
    }
}

/**
 * @title SaveCreReceiverProxyTest
 * @notice Tests for SaveCreReceiverProxy contract
 */
contract SaveCreReceiverProxyTest is Test {
    SaveCreReceiverProxy public proxy;
    MockRegistry public registry;

    address public owner = address(0x1);
    address public workflowOwner = address(0x2);
    address public forwarder = address(0x3);
    bytes32 public workflowId = keccak256("test-workflow");
    bytes10 public workflowName = bytes10("test-wf");
    bytes32 public proofId = keccak256("test-proof");
    bytes32 public attestationHash = keccak256("test-attestation");
    bytes32 public expectedAttestationHash = keccak256("expected-attestation");
    bytes32 public verificationHash = keccak256("test-verification");

    function setUp() public {
        registry = new MockRegistry();
    }

    /// Test deployment with validation disabled (simulation mode)
    function testDeployWithValidationDisabled() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            bytes32(0), // workflowId
            address(0), // expectedForwarder
            address(0), // expectedAuthor
            bytes10(0), // expectedWorkflowName
            false, // isReportWriteSecured (validation disabled)
            owner
        );

        assertEq(address(proxy.registry()), address(registry));
        assertEq(proxy.isReportWriteSecured(), false);
        assertEq(proxy.owner(), owner);
    }

    /// Test deployment with validation enabled (production mode)
    function testDeployWithValidationEnabled() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            workflowId,
            forwarder, // expectedForwarder
            workflowOwner, // expectedAuthor
            workflowName,
            true, // isReportWriteSecured (validation enabled)
            owner
        );

        assertEq(address(proxy.registry()), address(registry));
        assertEq(proxy.isReportWriteSecured(), true);

        // Check workflow config via parent's getter
        AbstractCreReceiver.WorkflowConfig memory config = proxy.getWorkflowConfig(workflowId);
        assertEq(config.expectedAuthor, workflowOwner);
        assertEq(config.expectedForwarder, forwarder);
        assertEq(config.expectedWorkflowName, workflowName);
        assertEq(config.isActive, true);
    }

    /// Test onReport with validation disabled (should accept from anyone)
    function testOnReportWithValidationDisabled() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            bytes32(0), // workflowId
            address(0), // expectedForwarder
            address(0), // expectedAuthor
            bytes10(0), // expectedWorkflowName
            false, // isReportWriteSecured (validation disabled)
            owner
        );

        // Encode setAttestation call with function selector
        bytes memory encodedReport =
            abi.encodeWithSelector(ISaveRegistry.setAttestation.selector, proofId, attestationHash);
        bytes memory metadata = "";

        // Call from any address (should work since validation is disabled)
        vm.prank(address(0x999));
        vm.expectEmit(true, true, false, false);
        emit SaveCreReceiverProxy.ReportReceived(ISaveRegistry.setAttestation.selector, proofId);
        proxy.onReport(metadata, encodedReport);

        // Verify the call was forwarded to registry
        assertEq(registry.attestationCallCount(), 1);
        assertEq(registry.lastProofId(), proofId);
        assertEq(registry.lastAttestationHash(), attestationHash);
    }

    /// Test onReport with validation enabled and valid metadata
    function testOnReportWithValidationEnabled() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            workflowId,
            forwarder, // expectedForwarder
            workflowOwner, // expectedAuthor
            workflowName,
            true, // isReportWriteSecured (validation enabled)
            owner
        );

        // Encode setAttestation call
        bytes memory encodedReport =
            abi.encodeWithSelector(ISaveRegistry.setAttestation.selector, proofId, attestationHash);

        // Create valid metadata with workflow owner and ID
        bytes memory metadata = abi.encodePacked(
            workflowId, // workflow ID (bytes32)
            workflowName, // workflow name (bytes10)
            workflowOwner // workflow owner (address)
        );

        // Call from authorized forwarder
        vm.prank(forwarder);
        vm.expectEmit(true, true, false, false);
        emit SaveCreReceiverProxy.ReportReceived(ISaveRegistry.setAttestation.selector, proofId);
        proxy.onReport(metadata, encodedReport);

        // Verify the call was forwarded to registry
        assertEq(registry.attestationCallCount(), 1);
        assertEq(registry.lastProofId(), proofId);
        assertEq(registry.lastAttestationHash(), attestationHash);
    }

    /// Test onReport rejects unauthorized forwarder when validation enabled
    function testOnReportRevertsOnUnauthorizedForwarder() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            workflowId,
            forwarder, // expectedForwarder
            workflowOwner, // expectedAuthor
            workflowName,
            true, // isReportWriteSecured (validation enabled)
            owner
        );

        bytes memory encodedReport =
            abi.encodeWithSelector(ISaveRegistry.setAttestation.selector, proofId, attestationHash);
        bytes memory metadata = abi.encodePacked(workflowId, workflowName, workflowOwner);

        // Call from unauthorized address
        address unauthorized = address(0x999);
        vm.prank(unauthorized);
        vm.expectRevert(abi.encodeWithSelector(AbstractCreReceiver.InvalidForwarder.selector, unauthorized, forwarder));
        proxy.onReport(metadata, encodedReport);

        // Verify no call was forwarded
        assertEq(registry.attestationCallCount(), 0);
    }

    /// Test onReport rejects invalid workflow owner
    function testOnReportRevertsOnInvalidWorkflowOwner() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            workflowId,
            forwarder, // expectedForwarder
            workflowOwner, // expectedAuthor
            workflowName,
            true, // isReportWriteSecured (validation enabled)
            owner
        );

        bytes memory encodedReport =
            abi.encodeWithSelector(ISaveRegistry.setAttestation.selector, proofId, attestationHash);

        // Create metadata with wrong workflow owner
        address wrongOwner = address(0x999);
        bytes memory metadata = abi.encodePacked(workflowId, workflowName, wrongOwner);

        vm.prank(forwarder);
        vm.expectRevert(abi.encodeWithSelector(AbstractCreReceiver.InvalidAuthor.selector, wrongOwner, workflowOwner));
        proxy.onReport(metadata, encodedReport);

        // Verify no call was forwarded
        assertEq(registry.attestationCallCount(), 0);
    }

    /// Test onReport rejects invalid workflow ID
    function testOnReportRevertsOnInvalidWorkflowId() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            workflowId,
            forwarder, // expectedForwarder
            workflowOwner, // expectedAuthor
            workflowName,
            true, // isReportWriteSecured (validation enabled)
            owner
        );

        bytes memory encodedReport =
            abi.encodeWithSelector(ISaveRegistry.setAttestation.selector, proofId, attestationHash);

        // Create metadata with wrong workflow ID
        bytes32 wrongWorkflowId = keccak256("wrong-workflow");
        bytes memory metadata = abi.encodePacked(wrongWorkflowId, workflowName, workflowOwner);

        vm.prank(forwarder);
        vm.expectRevert(abi.encodeWithSelector(AbstractCreReceiver.WorkflowNotActive.selector, wrongWorkflowId));
        proxy.onReport(metadata, encodedReport);

        // Verify no call was forwarded
        assertEq(registry.attestationCallCount(), 0);
    }

    /// Test ownership transfer with Ownable2Step
    function testTransferOwnership() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            bytes32(0), // workflowId
            address(0), // expectedForwarder
            address(0), // expectedAuthor
            bytes10(0), // expectedWorkflowName
            false, // isReportWriteSecured
            owner
        );

        address newOwner = address(0x4);

        // Step 1: Current owner transfers ownership
        vm.prank(owner);
        proxy.transferOwnership(newOwner);

        // Ownership hasn't changed yet
        assertEq(proxy.owner(), owner);
        assertEq(proxy.pendingOwner(), newOwner);

        // Step 2: New owner accepts ownership
        vm.prank(newOwner);
        proxy.acceptOwnership();

        // Now ownership has changed
        assertEq(proxy.owner(), newOwner);
        assertEq(proxy.pendingOwner(), address(0));
    }

    /// Test ownership transfer reverts for non-owner
    function testTransferOwnershipRevertsForNonOwner() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            bytes32(0), // workflowId
            address(0), // expectedForwarder
            address(0), // expectedAuthor
            bytes10(0), // expectedWorkflowName
            false, // isReportWriteSecured
            owner
        );

        address newOwner = address(0x4);
        address notOwner = address(0x5);

        vm.prank(notOwner);
        vm.expectRevert();
        proxy.transferOwnership(newOwner);
    }

    /// Test getRegistry and getWorkflowConfig return correct values
    function testGetConfigFunctions() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            workflowId,
            forwarder, // expectedForwarder
            workflowOwner, // expectedAuthor
            workflowName,
            true, // isReportWriteSecured
            owner
        );

        assertEq(proxy.getRegistry(), address(registry));
        assertEq(proxy.isReportWriteSecured(), true);
        assertEq(proxy.owner(), owner);

        AbstractCreReceiver.WorkflowConfig memory config = proxy.getWorkflowConfig(workflowId);
        assertEq(config.expectedAuthor, workflowOwner);
        assertEq(config.expectedForwarder, forwarder);
        assertEq(config.expectedWorkflowName, workflowName);
        assertEq(config.isActive, true);
    }

    /// Test setRegistry updates registry address
    function testSetRegistry() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            bytes32(0), // workflowId
            address(0), // expectedForwarder
            address(0), // expectedAuthor
            bytes10(0), // expectedWorkflowName
            false, // isReportWriteSecured
            owner
        );

        MockRegistry newRegistry = new MockRegistry();

        vm.prank(owner);
        vm.expectEmit(true, true, false, false);
        emit SaveCreReceiverProxy.RegistryUpdated(address(registry), address(newRegistry));
        proxy.setRegistry(address(newRegistry));

        assertEq(proxy.getRegistry(), address(newRegistry));
    }

    /// Test setRegistry reverts for zero address
    function testSetRegistryRevertsForZeroAddress() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            bytes32(0), // workflowId
            address(0), // expectedForwarder
            address(0), // expectedAuthor
            bytes10(0), // expectedWorkflowName
            false, // isReportWriteSecured
            owner
        );

        vm.prank(owner);
        vm.expectRevert(SaveCreReceiverProxy.InvalidRegistryAddress.selector);
        proxy.setRegistry(address(0));
    }

    /// Test setRegistry reverts for non-owner
    function testSetRegistryRevertsForNonOwner() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            bytes32(0), // workflowId
            address(0), // expectedForwarder
            address(0), // expectedAuthor
            bytes10(0), // expectedWorkflowName
            false, // isReportWriteSecured
            owner
        );

        MockRegistry newRegistry = new MockRegistry();

        vm.prank(address(0x999));
        vm.expectRevert();
        proxy.setRegistry(address(newRegistry));
    }

    /// Test setWorkflowConfig updates workflow configuration
    function testSetWorkflowConfig() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            workflowId,
            forwarder, // expectedForwarder
            workflowOwner, // expectedAuthor
            workflowName,
            true, // isReportWriteSecured
            owner
        );

        address newWorkflowOwner = address(0xABC);
        bytes32 newWorkflowId = keccak256("new-workflow");
        bytes10 newWorkflowName = bytes10("new-wf");
        address newForwarder = address(0xDEF);

        vm.prank(owner);
        vm.expectEmit(true, false, false, false);
        emit AbstractCreReceiver.WorkflowConfigUpdated(
            newWorkflowId, newForwarder, newWorkflowOwner, newWorkflowName, true
        );
        proxy.setWorkflowConfig(newWorkflowId, newForwarder, newWorkflowOwner, newWorkflowName, true);

        AbstractCreReceiver.WorkflowConfig memory config = proxy.getWorkflowConfig(newWorkflowId);
        assertEq(config.expectedAuthor, newWorkflowOwner);
        assertEq(config.expectedForwarder, newForwarder);
        assertEq(config.expectedWorkflowName, newWorkflowName);
        assertEq(config.isActive, true);
    }

    /// Test setWorkflowConfig reverts for non-owner
    function testSetWorkflowConfigRevertsForNonOwner() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            workflowId,
            forwarder, // expectedForwarder
            workflowOwner, // expectedAuthor
            workflowName,
            true, // isReportWriteSecured
            owner
        );

        vm.prank(address(0x999));
        vm.expectRevert();
        proxy.setWorkflowConfig(keccak256("new"), address(0x1), address(0x2), bytes10("new"), true);
    }

    /// Test that updated registry receives calls correctly
    function testOnReportWithUpdatedRegistry() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            bytes32(0), // workflowId
            address(0), // expectedForwarder
            address(0), // expectedAuthor
            bytes10(0), // expectedWorkflowName
            false, // isReportWriteSecured
            owner
        );

        MockRegistry newRegistry = new MockRegistry();

        // Update registry
        vm.prank(owner);
        proxy.setRegistry(address(newRegistry));

        // Send report
        bytes memory encodedReport =
            abi.encodeWithSelector(ISaveRegistry.setAttestation.selector, proofId, attestationHash);
        bytes memory metadata = "";

        vm.prank(address(0x999));
        proxy.onReport(metadata, encodedReport);

        // Verify new registry received the call
        assertEq(newRegistry.lastProofId(), proofId);
        assertEq(newRegistry.lastAttestationHash(), attestationHash);
        assertEq(newRegistry.attestationCallCount(), 1);

        // Verify old registry did not receive the call
        assertEq(registry.attestationCallCount(), 0);
    }

    /// Test that updated workflow parameters are enforced
    function testOnReportWithUpdatedWorkflowParameters() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            workflowId,
            forwarder, // expectedForwarder
            workflowOwner, // expectedAuthor
            workflowName,
            true, // isReportWriteSecured
            owner
        );

        address newWorkflowOwner = address(0xABCD);
        bytes32 newWorkflowId = keccak256("new-workflow");
        bytes10 newWorkflowName = bytes10("new-wf");
        address newForwarder = address(0xDCBA);

        // Update workflow configuration via setWorkflowConfig
        vm.prank(owner);
        proxy.setWorkflowConfig(newWorkflowId, newForwarder, newWorkflowOwner, newWorkflowName, true);

        // Create metadata with new workflow parameters
        bytes memory metadata = abi.encodePacked(newWorkflowId, newWorkflowName, newWorkflowOwner);
        bytes memory encodedReport =
            abi.encodeWithSelector(ISaveRegistry.setAttestation.selector, proofId, attestationHash);

        // Should work with new forwarder and new parameters
        vm.prank(newForwarder);
        proxy.onReport(metadata, encodedReport);

        assertEq(registry.attestationCallCount(), 1);

        // Should fail with old forwarder
        vm.prank(forwarder);
        vm.expectRevert();
        proxy.onReport(metadata, encodedReport);
    }

    /// Test onReport with setVerification (validation disabled)
    function testOnReportSetVerificationWithValidationDisabled() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            bytes32(0), // workflowId
            address(0), // expectedForwarder
            address(0), // expectedAuthor
            bytes10(0), // expectedWorkflowName
            false, // isReportWriteSecured
            owner
        );

        // Encode setVerification call with function selector
        bytes memory encodedReport = abi.encodeWithSelector(
            ISaveRegistry.setVerification.selector, proofId, expectedAttestationHash, verificationHash
        );
        bytes memory metadata = "";

        // Call from any address (should work since validation is disabled)
        vm.prank(address(0x999));
        vm.expectEmit(true, true, false, false);
        emit SaveCreReceiverProxy.ReportReceived(ISaveRegistry.setVerification.selector, proofId);
        proxy.onReport(metadata, encodedReport);

        // Verify the call was forwarded to registry
        assertEq(registry.verificationCallCount(), 1);
        assertEq(registry.lastProofId(), proofId);
        assertEq(registry.lastExpectedAttestationHash(), expectedAttestationHash);
        assertEq(registry.lastVerificationHash(), verificationHash);
    }

    /// Test onReport with setVerification (validation enabled)
    function testOnReportSetVerificationWithValidationEnabled() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            workflowId,
            forwarder, // expectedForwarder
            workflowOwner, // expectedAuthor
            workflowName,
            true, // isReportWriteSecured
            owner
        );

        // Encode setVerification call
        bytes memory encodedReport = abi.encodeWithSelector(
            ISaveRegistry.setVerification.selector, proofId, expectedAttestationHash, verificationHash
        );

        // Create metadata with correct format: workflowId + workflowName + workflowOwner
        bytes memory metadata = abi.encodePacked(workflowId, workflowName, workflowOwner);

        // Should work with correct forwarder and metadata
        vm.prank(forwarder);
        vm.expectEmit(true, true, false, false);
        emit SaveCreReceiverProxy.ReportReceived(ISaveRegistry.setVerification.selector, proofId);
        proxy.onReport(metadata, encodedReport);

        assertEq(registry.verificationCallCount(), 1);
        assertEq(registry.lastProofId(), proofId);
        assertEq(registry.lastExpectedAttestationHash(), expectedAttestationHash);
        assertEq(registry.lastVerificationHash(), verificationHash);
    }

    /// Test onReport reverts with invalid function selector
    function testOnReportRevertsWithInvalidFunctionSelector() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            bytes32(0), // workflowId
            address(0), // expectedForwarder
            address(0), // expectedAuthor
            bytes10(0), // expectedWorkflowName
            false, // isReportWriteSecured
            owner
        );

        // Create invalid function selector
        bytes4 invalidSelector = bytes4(keccak256("invalidFunction()"));
        bytes memory encodedReport = abi.encodeWithSelector(invalidSelector, proofId, attestationHash);
        bytes memory metadata = "";

        vm.prank(address(0x999));
        vm.expectRevert(abi.encodeWithSelector(SaveCreReceiverProxy.InvalidFunctionSelector.selector, invalidSelector));
        proxy.onReport(metadata, encodedReport);
    }

    /// Test both setAttestation and setVerification can be called sequentially
    function testBothOperationsSequentially() public {
        vm.prank(owner);
        proxy = new SaveCreReceiverProxy(
            address(registry),
            bytes32(0), // workflowId
            address(0), // expectedForwarder
            address(0), // expectedAuthor
            bytes10(0), // expectedWorkflowName
            false, // isReportWriteSecured
            owner
        );

        // First call setAttestation
        bytes memory attestationReport =
            abi.encodeWithSelector(ISaveRegistry.setAttestation.selector, proofId, attestationHash);
        vm.prank(address(0x999));
        proxy.onReport("", attestationReport);

        assertEq(registry.attestationCallCount(), 1);
        assertEq(registry.verificationCallCount(), 0);

        // Then call setVerification
        bytes memory verificationReport = abi.encodeWithSelector(
            ISaveRegistry.setVerification.selector, proofId, expectedAttestationHash, verificationHash
        );
        vm.prank(address(0x999));
        proxy.onReport("", verificationReport);

        assertEq(registry.attestationCallCount(), 1);
        assertEq(registry.verificationCallCount(), 1);
    }
}
