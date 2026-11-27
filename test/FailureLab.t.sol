// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { BaseTest } from "./Base.t.sol";
import { LetterOfCredit } from "../src/LetterOfCredit.sol";
import { MockCrossVM } from "../src/mocks/MockCrossVM.sol";
import { MockERC20 } from "../src/mocks/MockERC20.sol";
import { MockPQC } from "../src/mocks/MockPQC.sol";
import { FeeOnTransferERC20 } from "../src/mocks/FeeOnTransferERC20.sol";
import { ReentrantERC20 } from "../src/mocks/ReentrantERC20.sol";
import { ReentrancyGuard } from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract FailureLabTest is BaseTest {
    function test_FeeOnTransfer_FundingReverts() public {
        FeeOnTransferERC20 fee = new FeeOnTransferERC20();
        LetterOfCredit lc2 = new LetterOfCredit(address(pqc), address(xvm), TARGET, address(fee));

        fee.mint(applicant, 10_000e6);
        vm.prank(applicant);
        fee.approve(address(lc2), type(uint256).max);

        _registerOn(lc2, applicant, _pubkey(11));
        _registerOn(lc2, issuing, _pubkey(13));

        LetterOfCredit.CreateRequest memory req = _req();
        bytes32 d = lc2.digestCreate(req);
        LetterOfCredit.PQSignature memory a = _sigOn(lc2, applicant, d, _pubkey(11));
        LetterOfCredit.PQSignature memory i = _sigOn(lc2, issuing, d, _pubkey(13));

        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidTransfer.selector);
        lc2.createLC(req, a, i);
    }

    function test_BlockedRecipient_SettleRevertsAndKeepsState() public {
        uint64 id = _toPresented();
        _approve(id, issuing);
        fusd.setBlocked(true);

        bytes32 d = lc.digestApprove(id);
        LetterOfCredit.PQSignature memory s = _sig(advising, d);
        vm.prank(relayer);
        vm.expectRevert();
        lc.approveDocuments(id, s);

        LetterOfCredit.LCView memory v = lc.getLC(id);
        assertEq(uint8(v.state), uint8(LetterOfCredit.State.Presented));
        assertFalse(v.advisingApproved);
        assertEq(fusd.balanceOf(address(lc)), AMOUNT);
    }

    function test_Create_AcceptsExactMinDeadline() public {
        LetterOfCredit.CreateRequest memory req = _req();
        req.arbitrationDeadline = req.expiry + 5 days + 7 days;
        uint64 id = _create(req);
        assertEq(lc.getLC(id).arbitrationDeadline, req.arbitrationDeadline);
    }

    function test_Create_AcceptsMaxAmount() public {
        LetterOfCredit.CreateRequest memory req = _req();
        req.amount = lc.MAX_AMOUNT();
        fusd.mint(applicant, req.amount);
        vm.prank(applicant);
        fusd.approve(address(lc), type(uint256).max);
        uint64 id = _create(req);
        assertEq(lc.getLC(id).amount, req.amount);
    }

    function test_WrongChainId_Rejected() public {
        uint64 id = _create();
        bytes32 d = lc.digestAccept(id);
        LetterOfCredit.PQSignature memory s = _sig(beneficiary, d);
        vm.chainId(9801);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidSignature.selector);
        lc.acceptLC(id, s);
    }

    function test_Present_ProofAbove32Reverts() public {
        uint64 id = _create();
        _accept(id);
        bytes32 root;
        LetterOfCredit.DocumentDisclosure[] memory docs;
        (root, docs) = _threeDocs(id, uint64(block.timestamp));
        docs[0].proof = new bytes32[](33);
        bytes32 d = lc.digestPresent(id, root, 3, docs);
        LetterOfCredit.PQSignature memory s = _sig(beneficiary, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidProof.selector);
        lc.presentDocuments(id, root, 3, docs, s);
    }

    function test_ReceiptFail_PresentReverts() public {
        uint64 id = _create();
        _accept(id);
        bytes32 root;
        LetterOfCredit.DocumentDisclosure[] memory docs;
        (root, docs) = _threeDocs(id, uint64(block.timestamp));
        bytes32 d = lc.digestPresent(id, root, 3, docs);
        LetterOfCredit.PQSignature memory s = _sig(beneficiary, d);
        xvm.setFail(true);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.ReceiptFailed.selector);
        lc.presentDocuments(id, root, 3, docs, s);
        assertEq(uint8(lc.getLC(id).state), uint8(LetterOfCredit.State.Accepted));
    }

    function test_ReceiptFail_RefundReverts() public {
        uint64 id = _create();
        vm.warp(lc.getLC(id).expiry + 1);
        xvm.setFail(true);
        vm.expectRevert(LetterOfCredit.ReceiptFailed.selector);
        lc.claimExpiry(id);
        assertEq(uint8(lc.getLC(id).state), uint8(LetterOfCredit.State.Created));
        assertEq(fusd.balanceOf(address(lc)), AMOUNT);
    }

    function test_ReceiptFail_AcceptReverts() public {
        uint64 id = _create();
        bytes32 d = lc.digestAccept(id);
        LetterOfCredit.PQSignature memory s = _sig(beneficiary, d);
        xvm.setFail(true);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.ReceiptFailed.selector);
        lc.acceptLC(id, s);
        assertEq(uint8(lc.getLC(id).state), uint8(LetterOfCredit.State.Created));
    }

    function test_ReceiptFail_FirstApprovalReverts() public {
        uint64 id = _toPresented();
        bytes32 d = lc.digestApprove(id);
        LetterOfCredit.PQSignature memory s = _sig(issuing, d);
        xvm.setFail(true);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.ReceiptFailed.selector);
        lc.approveDocuments(id, s);
        LetterOfCredit.LCView memory v = lc.getLC(id);
        assertEq(uint8(v.state), uint8(LetterOfCredit.State.Presented));
        assertFalse(v.issuingApproved);
        assertFalse(v.advisingApproved);
    }

    function test_ReceiptFail_SilenceReverts() public {
        uint64 id = _toPresented();
        vm.warp(lc.getLC(id).decisionDeadline + 1);
        xvm.setFail(true);
        vm.expectRevert(LetterOfCredit.ReceiptFailed.selector);
        lc.claimBankSilence(id);
        assertEq(uint8(lc.getLC(id).state), uint8(LetterOfCredit.State.Presented));
        assertEq(fusd.balanceOf(address(lc)), AMOUNT);
    }

    function test_ReceiptFail_TimeoutReverts() public {
        uint64 id = _toPresented();
        _dispute(id, issuing);
        vm.warp(lc.getLC(id).arbitrationDeadline + 1);
        xvm.setFail(true);
        vm.expectRevert(LetterOfCredit.ReceiptFailed.selector);
        lc.claimArbitrationTimeout(id);
        assertEq(uint8(lc.getLC(id).state), uint8(LetterOfCredit.State.Discrepant));
        assertEq(fusd.balanceOf(address(lc)), AMOUNT);
    }

    function test_ReceiptFail_ResolveReverts() public {
        uint64 id = _toPresented();
        _dispute(id, issuing);
        bytes32 resolution = keccak256("resolution: pay");
        bytes32 d = lc.digestResolve(id, LetterOfCredit.Outcome.Pay, resolution);
        LetterOfCredit.PQSignature memory s = _sig(arbitrator, d);
        xvm.setFail(true);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.ReceiptFailed.selector);
        lc.resolveDiscrepancy(id, LetterOfCredit.Outcome.Pay, resolution, s);
        assertEq(uint8(lc.getLC(id).state), uint8(LetterOfCredit.State.Discrepant));
        assertEq(fusd.balanceOf(address(lc)), AMOUNT);
    }

    function test_Reentrant_FundingBlocked() public {
        ReentrantERC20 token = new ReentrantERC20();
        LetterOfCredit lc2 = new LetterOfCredit(address(pqc), address(xvm), TARGET, address(token));

        token.mint(applicant, 10_000e6);
        vm.prank(applicant);
        token.approve(address(lc2), type(uint256).max);

        _registerOn(lc2, applicant, _pubkey(21));
        _registerOn(lc2, issuing, _pubkey(23));

        LetterOfCredit.CreateRequest memory first = _req();
        uint64 id = _createOn(lc2, first, 21, 23);

        vm.warp(lc2.getLC(id).expiry + 1);
        token.arm(address(lc2), abi.encodeCall(LetterOfCredit.claimExpiry, (id)));

        LetterOfCredit.CreateRequest memory second = _req();
        second.nonce = lc2.createNonce(applicant);
        bytes32 d = lc2.digestCreate(second);
        LetterOfCredit.PQSignature memory a = _sigOn(lc2, applicant, d, _pubkey(21));
        LetterOfCredit.PQSignature memory i = _sigOn(lc2, issuing, d, _pubkey(23));

        vm.prank(relayer);
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        lc2.createLC(second, a, i);

        assertEq(uint8(lc2.getLC(id).state), uint8(LetterOfCredit.State.Created));
    }

    function test_Reentrant_PayoutBlocked() public {
        ReentrantERC20 token = new ReentrantERC20();
        LetterOfCredit lc2 = new LetterOfCredit(address(pqc), address(xvm), TARGET, address(token));

        token.mint(applicant, 10_000e6);
        vm.prank(applicant);
        token.approve(address(lc2), type(uint256).max);

        _registerOn(lc2, applicant, _pubkey(31));
        _registerOn(lc2, beneficiary, _pubkey(32));
        _registerOn(lc2, issuing, _pubkey(33));
        _registerOn(lc2, advising, _pubkey(34));

        uint64 id1 = _createOn(lc2, _req(), 31, 33);

        LetterOfCredit.CreateRequest memory shortReq = _req();
        shortReq.nonce = lc2.createNonce(applicant);
        shortReq.expiry = uint64(block.timestamp + 1 days);
        shortReq.arbitrationDeadline = uint64(block.timestamp + 1 days + 12 days);
        uint64 id2 = _createOn(lc2, shortReq, 31, 33);

        bytes32 dAccept = lc2.digestAccept(id1);
        LetterOfCredit.PQSignature memory sAccept = _sigOn(lc2, beneficiary, dAccept, _pubkey(32));
        vm.prank(relayer);
        lc2.acceptLC(id1, sAccept);

        LetterOfCredit.DocumentDisclosure[] memory none = new LetterOfCredit.DocumentDisclosure[](0);
        bytes32 root = bytes32(uint256(1));
        bytes32 dPresent = lc2.digestPresent(id1, root, 1, none);
        LetterOfCredit.PQSignature memory sPresent = _sigOn(lc2, beneficiary, dPresent, _pubkey(32));
        vm.prank(relayer);
        lc2.presentDocuments(id1, root, 1, none, sPresent);

        bytes32 dApprove = lc2.digestApprove(id1);
        LetterOfCredit.PQSignature memory sIssuing = _sigOn(lc2, issuing, dApprove, _pubkey(33));
        vm.prank(relayer);
        lc2.approveDocuments(id1, sIssuing);

        vm.warp(lc2.getLC(id2).expiry + 1);
        token.arm(address(lc2), abi.encodeCall(LetterOfCredit.claimExpiry, (id2)));

        LetterOfCredit.PQSignature memory sAdvising = _sigOn(lc2, advising, dApprove, _pubkey(34));
        vm.prank(relayer);
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        lc2.approveDocuments(id1, sAdvising);

        assertEq(uint8(lc2.getLC(id2).state), uint8(LetterOfCredit.State.Created));
        LetterOfCredit.LCView memory v = lc2.getLC(id1);
        assertEq(uint8(v.state), uint8(LetterOfCredit.State.Presented));
        assertTrue(v.issuingApproved);
        assertFalse(v.advisingApproved);
    }

    // ------------------------------------------------------------------
    // Helpers for a second LC instance
    // ------------------------------------------------------------------

    function _dispute(uint64 id, address bank) internal {
        bytes32 reason = keccak256("late shipment");
        bytes32 d = lc.digestDiscrepancy(id, reason);
        LetterOfCredit.PQSignature memory s = _sig(bank, d);
        vm.prank(relayer);
        lc.raiseDiscrepancy(id, reason, s);
    }

    function _createOn(
        LetterOfCredit target,
        LetterOfCredit.CreateRequest memory req,
        uint8 applicantTag,
        uint8 issuingTag
    ) internal returns (uint64 id) {
        bytes32 d = target.digestCreate(req);
        LetterOfCredit.PQSignature memory a = _sigOn(target, applicant, d, _pubkey(applicantTag));
        LetterOfCredit.PQSignature memory i = _sigOn(target, issuing, d, _pubkey(issuingTag));
        vm.prank(relayer);
        id = target.createLC(req, a, i);
    }

    function _registerOn(LetterOfCredit target, address who, bytes memory pk) internal {
        bytes32 h = keccak256(pk);
        bytes32 digest = target.digestKeyPossession(who, h, 0);
        pqc.setValid(pk, digest);
        vm.prank(who);
        target.registerPQKey(pk, new bytes(4_627));
    }

    function _sigOn(LetterOfCredit target, address, bytes32 digest, bytes memory pk)
        internal
        returns (LetterOfCredit.PQSignature memory)
    {
        target;
        pqc.setValid(pk, digest);
        return LetterOfCredit.PQSignature(pk, new bytes(4_627));
    }
}
