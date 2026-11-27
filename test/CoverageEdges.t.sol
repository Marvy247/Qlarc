// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { BaseTest } from "./Base.t.sol";
import { LetterOfCredit } from "../src/LetterOfCredit.sol";

/// @notice Edge paths that are not part of the happy path or the state matrix.
contract CoverageEdgesTest is BaseTest {
    function test_Constructor_RejectsZeroPqc() public {
        vm.expectRevert(LetterOfCredit.ZeroAddress.selector);
        new LetterOfCredit(address(0), address(xvm), TARGET, address(fusd));
    }

    function test_Constructor_RejectsZeroCrossVm() public {
        vm.expectRevert(LetterOfCredit.ZeroAddress.selector);
        new LetterOfCredit(address(pqc), address(0), TARGET, address(fusd));
    }

    function test_Constructor_RejectsZeroFusd() public {
        vm.expectRevert(LetterOfCredit.ZeroAddress.selector);
        new LetterOfCredit(address(pqc), address(xvm), TARGET, address(0));
    }

    function test_Constructor_RejectsEmptyTarget() public {
        vm.expectRevert(LetterOfCredit.InvalidTarget.selector);
        new LetterOfCredit(address(pqc), address(xvm), "", address(fusd));
    }

    function test_Constructor_RejectsNonQorTarget() public {
        vm.expectRevert(LetterOfCredit.InvalidTarget.selector);
        new LetterOfCredit(address(pqc), address(xvm), "cosmos1abc", address(fusd));
    }

    function test_Approve_AdvisingFirstThenIssuingSettles() public {
        uint64 id = _toPresented();
        _approve(id, advising);
        assertTrue(lc.getLC(id).advisingApproved);
        _approve(id, issuing);
        LetterOfCredit.LCView memory v = lc.getLC(id);
        assertEq(uint8(v.state), uint8(LetterOfCredit.State.Settled));
        assertTrue(v.issuingApproved && v.advisingApproved);
    }

    function test_Discrepancy_Advising() public {
        uint64 id = _toPresented();
        bytes32 reason = keccak256("wrong port");
        bytes32 d = lc.digestDiscrepancy(id, reason);
        LetterOfCredit.PQSignature memory sig = _sig(advising, d);
        vm.prank(relayer);
        lc.raiseDiscrepancy(id, reason, sig);
        LetterOfCredit.LCView memory v = lc.getLC(id);
        assertEq(uint8(v.state), uint8(LetterOfCredit.State.Discrepant));
        assertEq(v.discrepancyBy, advising);
    }

    function test_Rotate_RejectsNewKeyInUse() public {
        bytes memory oldPk = pubkeys[applicant];
        vm.prank(applicant);
        vm.expectRevert(LetterOfCredit.KeyInUse.selector);
        lc.rotatePQKey(oldPk, pubkeys[issuing], new bytes(4_627), new bytes(4_627));
    }

    function test_Expiry_AcceptedRefunds() public {
        uint64 id = _create();
        _accept(id);
        uint256 before = fusd.balanceOf(applicant);
        vm.warp(lc.getLC(id).expiry + 1);
        lc.claimExpiry(id);
        assertEq(uint8(lc.getLC(id).state), uint8(LetterOfCredit.State.Refunded));
        assertEq(fusd.balanceOf(applicant) - before, AMOUNT);
    }

    function test_Present_RejectsTooManyDisclosures() public {
        uint64 id = _create();
        _accept(id);
        LetterOfCredit.DocumentDisclosure[] memory docs =
            new LetterOfCredit.DocumentDisclosure[](33);
        bytes32 d = lc.digestPresent(id, bytes32(uint256(1)), 3, docs);
        LetterOfCredit.PQSignature memory sig = _sig(beneficiary, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.TooManyDisclosures.selector);
        lc.presentDocuments(id, bytes32(uint256(1)), 3, docs, sig);
    }

    function test_Present_RejectsCountAboveMax() public {
        uint64 id = _create();
        _accept(id);
        bytes32 d = lc.digestPresent(
            id, bytes32(uint256(1)), 1025, new LetterOfCredit.DocumentDisclosure[](0)
        );
        LetterOfCredit.PQSignature memory sig = _sig(beneficiary, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidDocumentCount.selector);
        lc.presentDocuments(
            id, bytes32(uint256(1)), 1025, new LetterOfCredit.DocumentDisclosure[](0), sig
        );
    }

    function test_RaiseDiscrepancy_RejectsBadSigner() public {
        uint64 id = _toPresented();
        bytes32 reason = keccak256("late shipment");
        bytes32 d = lc.digestDiscrepancy(id, reason);
        LetterOfCredit.PQSignature memory sig = _sig(applicant, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.NotRole.selector);
        lc.raiseDiscrepancy(id, reason, sig);
    }

    function test_Resolve_RejectsReplay() public {
        uint64 id = _toPresented();
        bytes32 reason = keccak256("late shipment");
        bytes32 d = lc.digestDiscrepancy(id, reason);
        LetterOfCredit.PQSignature memory sig = _sig(issuing, d);
        vm.prank(relayer);
        lc.raiseDiscrepancy(id, reason, sig);

        bytes32 resolution = keccak256("resolution");
        bytes32 rd = lc.digestResolve(id, LetterOfCredit.Outcome.Refund, resolution);
        LetterOfCredit.PQSignature memory rsig = _sig(arbitrator, rd);
        vm.prank(relayer);
        lc.resolveDiscrepancy(id, LetterOfCredit.Outcome.Refund, resolution, rsig);

        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidState.selector);
        lc.resolveDiscrepancy(id, LetterOfCredit.Outcome.Refund, resolution, rsig);
    }
}
