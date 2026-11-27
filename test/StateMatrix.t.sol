// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { BaseTest } from "./Base.t.sol";
import { LetterOfCredit } from "../src/LetterOfCredit.sol";

/// @notice State × action matrix. Each cell builds a fresh LC in the target state and asserts
///         either success or the exact `InvalidState` guard.
contract StateMatrixTest is BaseTest {
    uint8 constant CREATED = 1;
    uint8 constant ACCEPTED = 2;
    uint8 constant PRESENTED = 3;
    uint8 constant DISCREPANT = 4;
    uint8 constant SETTLED = 5;
    uint8 constant REFUNDED = 6;

    function test_Matrix_Accept_OnlyCreated() public {
        for (uint8 s = ACCEPTED; s <= REFUNDED; s++) {
            uint64 id = _build(s);
            bytes32 d = lc.digestAccept(id);
            LetterOfCredit.PQSignature memory sig = _sig(beneficiary, d);
            vm.prank(relayer);
            vm.expectRevert(LetterOfCredit.InvalidState.selector);
            lc.acceptLC(id, sig);
        }
        uint64 id = _build(CREATED);
        bytes32 d = lc.digestAccept(id);
        LetterOfCredit.PQSignature memory sig = _sig(beneficiary, d);
        vm.prank(relayer);
        lc.acceptLC(id, sig);
        assertEq(uint8(lc.getLC(id).state), ACCEPTED);
    }

    function test_Matrix_Present_OnlyAccepted() public {
        uint8[5] memory states = [CREATED, PRESENTED, DISCREPANT, SETTLED, REFUNDED];
        for (uint256 i = 0; i < states.length; i++) {
            uint64 id = _build(states[i]);
            _expectPresentInvalidState(id);
        }
        uint64 id = _build(ACCEPTED);
        _present(id);
        assertEq(uint8(lc.getLC(id).state), PRESENTED);
    }

    function test_Matrix_Approve_OnlyPresented() public {
        uint8[5] memory states = [CREATED, ACCEPTED, DISCREPANT, SETTLED, REFUNDED];
        for (uint256 i = 0; i < states.length; i++) {
            uint64 id = _build(states[i]);
            bytes32 d = lc.digestApprove(id);
            LetterOfCredit.PQSignature memory sig = _sig(issuing, d);
            vm.prank(relayer);
            vm.expectRevert(LetterOfCredit.InvalidState.selector);
            lc.approveDocuments(id, sig);
        }
        uint64 id = _build(PRESENTED);
        _approve(id, issuing);
        assertTrue(lc.getLC(id).issuingApproved);
    }

    function test_Matrix_Discrepancy_OnlyPresented() public {
        uint8[5] memory states = [CREATED, ACCEPTED, DISCREPANT, SETTLED, REFUNDED];
        for (uint256 i = 0; i < states.length; i++) {
            uint64 id = _build(states[i]);
            bytes32 reason = keccak256("late shipment");
            bytes32 d = lc.digestDiscrepancy(id, reason);
            LetterOfCredit.PQSignature memory sig = _sig(issuing, d);
            vm.prank(relayer);
            vm.expectRevert(LetterOfCredit.InvalidState.selector);
            lc.raiseDiscrepancy(id, reason, sig);
        }
        uint64 id = _build(PRESENTED);
        _dispute(id);
        assertEq(uint8(lc.getLC(id).state), DISCREPANT);
    }

    function test_Matrix_Resolve_OnlyDiscrepant() public {
        uint8[5] memory states = [CREATED, ACCEPTED, PRESENTED, SETTLED, REFUNDED];
        for (uint256 i = 0; i < states.length; i++) {
            uint64 id = _build(states[i]);
            bytes32 resolution = keccak256("resolution");
            bytes32 d = lc.digestResolve(id, LetterOfCredit.Outcome.Pay, resolution);
            LetterOfCredit.PQSignature memory sig = _sig(arbitrator, d);
            vm.prank(relayer);
            vm.expectRevert(LetterOfCredit.InvalidState.selector);
            lc.resolveDiscrepancy(id, LetterOfCredit.Outcome.Pay, resolution, sig);
        }
        uint64 id = _build(DISCREPANT);
        _resolve(id);
        assertEq(uint8(lc.getLC(id).state), SETTLED);
    }

    function test_Matrix_Expiry_OnlyCreatedOrAccepted() public {
        uint8[4] memory states = [PRESENTED, DISCREPANT, SETTLED, REFUNDED];
        for (uint256 i = 0; i < states.length; i++) {
            uint64 id = _build(states[i]);
            vm.expectRevert(LetterOfCredit.InvalidState.selector);
            lc.claimExpiry(id);
        }
        uint64 id = _build(CREATED);
        vm.warp(lc.getLC(id).expiry + 1);
        lc.claimExpiry(id);
        assertEq(uint8(lc.getLC(id).state), REFUNDED);
    }

    function test_Matrix_Silence_OnlyPresented() public {
        uint8[5] memory states = [CREATED, ACCEPTED, DISCREPANT, SETTLED, REFUNDED];
        for (uint256 i = 0; i < states.length; i++) {
            uint64 id = _build(states[i]);
            vm.expectRevert(LetterOfCredit.InvalidState.selector);
            lc.claimBankSilence(id);
        }
        uint64 id = _build(PRESENTED);
        vm.warp(lc.getLC(id).decisionDeadline + 1);
        lc.claimBankSilence(id);
        assertEq(uint8(lc.getLC(id).state), SETTLED);
    }

    function test_Matrix_Timeout_OnlyDiscrepant() public {
        uint8[5] memory states = [CREATED, ACCEPTED, PRESENTED, SETTLED, REFUNDED];
        for (uint256 i = 0; i < states.length; i++) {
            uint64 id = _build(states[i]);
            vm.expectRevert(LetterOfCredit.InvalidState.selector);
            lc.claimArbitrationTimeout(id);
        }
        uint64 id = _build(DISCREPANT);
        vm.warp(lc.getLC(id).arbitrationDeadline + 1);
        lc.claimArbitrationTimeout(id);
        assertEq(uint8(lc.getLC(id).state), REFUNDED);
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    function _newLc() internal returns (uint64 id) {
        LetterOfCredit.CreateRequest memory req = _req();
        req.nonce = lc.createNonce(applicant);
        return _create(req);
    }

    function _accepted() internal returns (uint64 id) {
        id = _newLc();
        _accept(id);
    }

    function _presented() internal returns (uint64 id) {
        id = _accepted();
        _present(id);
    }

    function _build(uint8 state) internal returns (uint64 id) {
        if (state == CREATED) return _newLc();
        if (state == ACCEPTED) return _accepted();
        if (state == PRESENTED) return _presented();
        if (state == DISCREPANT) {
            id = _presented();
            _dispute(id);
            return id;
        }
        if (state == SETTLED) {
            id = _presented();
            _approve(id, issuing);
            _approve(id, advising);
            return id;
        }
        id = _newLc();
        vm.warp(lc.getLC(id).expiry + 1);
        lc.claimExpiry(id);
    }

    function _dispute(uint64 id) internal {
        bytes32 reason = keccak256("late shipment");
        bytes32 d = lc.digestDiscrepancy(id, reason);
        LetterOfCredit.PQSignature memory sig = _sig(issuing, d);
        vm.prank(relayer);
        lc.raiseDiscrepancy(id, reason, sig);
    }

    function _resolve(uint64 id) internal {
        bytes32 resolution = keccak256("resolution");
        bytes32 d = lc.digestResolve(id, LetterOfCredit.Outcome.Pay, resolution);
        LetterOfCredit.PQSignature memory sig = _sig(arbitrator, d);
        vm.prank(relayer);
        lc.resolveDiscrepancy(id, LetterOfCredit.Outcome.Pay, resolution, sig);
    }

    function _expectPresentInvalidState(uint64 id) internal {
        bytes32 root;
        LetterOfCredit.DocumentDisclosure[] memory docs;
        (root, docs) = _threeDocs(id, uint64(block.timestamp));
        bytes32 d = lc.digestPresent(id, root, 3, docs);
        LetterOfCredit.PQSignature memory sig = _sig(beneficiary, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidState.selector);
        lc.presentDocuments(id, root, 3, docs, sig);
    }
}
