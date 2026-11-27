// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { BaseTest } from "./Base.t.sol";
import { Vm } from "forge-std/Vm.sol";
import { LetterOfCredit } from "../src/LetterOfCredit.sol";
import { Receipts } from "../src/libraries/Receipts.sol";

contract LetterOfCreditTest is BaseTest {
    // ------------------------------------------------------------------
    // Immutable configuration
    // ------------------------------------------------------------------

    function test_Config_GettersMatchConstructor() public view {
        assertEq(lc.pqcVerify(), address(pqc));
        assertEq(lc.crossVm(), address(xvm));
        assertEq(lc.fUsd(), address(fusd));
        assertEq(lc.receiptsTarget(), TARGET);
    }

    // ------------------------------------------------------------------
    // Key registry
    // ------------------------------------------------------------------

    function test_Register_Success() public view {
        (bytes32 hash, uint64 version, uint64 at) = lc.getKey(applicant);
        assertEq(hash, keccak256(pubkeys[applicant]));
        assertEq(version, 1);
        assertEq(at, uint64(block.timestamp));
        assertEq(lc.keyOwner(hash), applicant);
    }

    function test_Register_RejectsWrongPubkeyLength() public {
        vm.prank(address(0xAA));
        vm.expectRevert(LetterOfCredit.InvalidPubkey.selector);
        lc.registerPQKey(new bytes(10), new bytes(4_627));
    }

    function test_Register_RejectsWrongSigLength() public {
        vm.prank(address(0xAA));
        vm.expectRevert(LetterOfCredit.InvalidSignature.selector);
        lc.registerPQKey(_pubkey(9), new bytes(10));
    }

    function test_Register_RejectsInvalidPossession() public {
        vm.prank(address(0xAA));
        vm.expectRevert(LetterOfCredit.InvalidSignature.selector);
        lc.registerPQKey(_pubkey(9), new bytes(4_627));
    }

    function test_Register_RejectsDuplicateAccount() public {
        vm.prank(applicant);
        vm.expectRevert(LetterOfCredit.KeyAlreadyRegistered.selector);
        lc.registerPQKey(_pubkey(9), new bytes(4_627));
    }

    function test_Register_RejectsDuplicatePubkey() public {
        bytes memory pk = pubkeys[applicant];
        bytes32 h = keccak256(pk);
        address other = address(0xBB);
        pqc.setValid(pk, lc.digestKeyPossession(other, h, 0));
        vm.prank(other);
        vm.expectRevert(LetterOfCredit.KeyInUse.selector);
        lc.registerPQKey(pk, new bytes(4_627));
    }

    function test_Rotate_Success() public {
        bytes memory oldPk = pubkeys[applicant];
        bytes memory newPk = _pubkey(42);
        bytes32 oldHash = keccak256(oldPk);
        bytes32 newHash = keccak256(newPk);

        pqc.setValid(newPk, lc.digestKeyPossession(applicant, newHash, 2));
        pqc.setValid(oldPk, lc.digestKeyRotation(applicant, oldHash, newHash, 2));

        vm.prank(applicant);
        lc.rotatePQKey(oldPk, newPk, new bytes(4_627), new bytes(4_627));

        (bytes32 hash, uint64 version,) = lc.getKey(applicant);
        assertEq(hash, newHash);
        assertEq(version, 2);
        assertEq(lc.keyOwner(oldHash), address(0));
        assertEq(lc.keyOwner(newHash), applicant);
        pubkeys[applicant] = newPk;
    }

    function test_Rotate_RequiresOldKeySig() public {
        bytes memory oldPk = pubkeys[applicant];
        bytes memory newPk = _pubkey(42);
        pqc.setValid(newPk, lc.digestKeyPossession(applicant, keccak256(newPk), 2));
        // old key signature not marked valid
        vm.prank(applicant);
        vm.expectRevert(LetterOfCredit.InvalidSignature.selector);
        lc.rotatePQKey(oldPk, newPk, new bytes(4_627), new bytes(4_627));
    }

    function test_Rotate_RejectsWrongOldKey() public {
        bytes memory newPk = _pubkey(42);
        bytes32 newHash = keccak256(newPk);
        pqc.setValid(newPk, lc.digestKeyPossession(applicant, newHash, 2));
        vm.prank(applicant);
        vm.expectRevert(LetterOfCredit.InvalidSignature.selector);
        lc.rotatePQKey(_pubkey(77), newPk, new bytes(4_627), new bytes(4_627));
    }

    function test_Rotate_OldSignatureFailsAfterRotation() public {
        bytes memory oldPk = pubkeys[applicant];
        bytes memory newPk = _pubkey(42);
        bytes32 oldHash = keccak256(oldPk);
        bytes32 newHash = keccak256(newPk);
        pqc.setValid(newPk, lc.digestKeyPossession(applicant, newHash, 2));
        pqc.setValid(oldPk, lc.digestKeyRotation(applicant, oldHash, newHash, 2));
        vm.prank(applicant);
        lc.rotatePQKey(oldPk, newPk, new bytes(4_627), new bytes(4_627));

        LetterOfCredit.CreateRequest memory req = _req();
        bytes32 d = lc.digestCreate(req);
        pqc.setValid(oldPk, d);
        LetterOfCredit.PQSignature memory a = LetterOfCredit.PQSignature(oldPk, new bytes(4_627));
        LetterOfCredit.PQSignature memory i = _sig(issuing, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.KeyNotRegistered.selector);
        lc.createLC(req, a, i);
    }

    // ------------------------------------------------------------------
    // Create
    // ------------------------------------------------------------------

    function test_Create_Success() public {
        uint64 id = _create();
        LetterOfCredit.LCView memory v = lc.getLC(id);
        assertEq(uint8(v.state), uint8(LetterOfCredit.State.Created));
        assertEq(v.amount, AMOUNT);
        assertEq(v.applicant, applicant);
        assertEq(fusd.balanceOf(address(lc)), AMOUNT);
        assertEq(fusd.balanceOf(applicant), 10_000_000e6 - AMOUNT);
        assertEq(lc.createNonce(applicant), 1);
        assertEq(lc.lcCount(), 1);
        assertEq(xvm.callCount(), 1);
    }

    function test_Create_ReceiptNoteMatches() public {
        string memory expected = Receipts.buildNote(
            1, "CREA", uint8(bytes1("C")), AMOUNT, keccak256("terms"), uint64(block.timestamp)
        );
        vm.recordLogs();
        _create();
        (string memory note, bytes32 noteHash, bool found) = _lastReceipt();
        assertTrue(found);
        assertEq(note, expected);
        assertEq(noteHash, keccak256(bytes(expected)));
    }

    function test_Create_RelayerCanSubmit() public {
        uint64 id = _create();
        assertEq(lc.getLC(id).applicant, applicant);
    }

    function test_Create_SequentialIds() public {
        uint64 a = _create();
        LetterOfCredit.CreateRequest memory r2 = _req();
        r2.nonce = lc.createNonce(applicant);
        uint64 b = _create(r2);
        assertEq(a, 1);
        assertEq(b, 2);
    }

    function test_Create_RejectsZeroAddress() public {
        LetterOfCredit.CreateRequest memory req = _req();
        req.arbitrator = address(0);
        bytes32 d = lc.digestCreate(req);
        LetterOfCredit.PQSignature memory a = _sig(applicant, d);
        LetterOfCredit.PQSignature memory i = _sig(issuing, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.ZeroAddress.selector);
        lc.createLC(req, a, i);
    }

    function test_Create_RejectsDuplicateRoles() public {
        LetterOfCredit.CreateRequest memory req = _req();
        req.arbitrator = req.advisingBank;
        bytes32 d = lc.digestCreate(req);
        LetterOfCredit.PQSignature memory a = _sig(applicant, d);
        LetterOfCredit.PQSignature memory i = _sig(issuing, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.DuplicateRole.selector);
        lc.createLC(req, a, i);
    }

    function test_Create_RejectsZeroAmount() public {
        LetterOfCredit.CreateRequest memory req = _req();
        req.amount = 0;
        _expectCreateRevert(req, LetterOfCredit.InvalidAmount.selector);
    }

    function test_Create_RejectsAmountAboveMax() public {
        LetterOfCredit.CreateRequest memory req = _req();
        req.amount = lc.MAX_AMOUNT() + 1;
        _expectCreateRevert(req, LetterOfCredit.InvalidAmount.selector);
    }

    function test_Create_RejectsPastExpiry() public {
        LetterOfCredit.CreateRequest memory req = _req();
        req.expiry = uint64(block.timestamp);
        _expectCreateRevert(req, LetterOfCredit.InvalidExpiry.selector);
    }

    function test_Create_RejectsShortArbitrationDeadline() public {
        LetterOfCredit.CreateRequest memory req = _req();
        req.arbitrationDeadline = req.expiry + 5 days + 7 days - 1;
        _expectCreateRevert(req, LetterOfCredit.InvalidDeadline.selector);
    }

    function test_Create_RejectsZeroTermsHash() public {
        LetterOfCredit.CreateRequest memory req = _req();
        req.termsHash = bytes32(0);
        _expectCreateRevert(req, LetterOfCredit.InvalidTerms.selector);
    }

    function test_Create_RejectsWrongNonce() public {
        LetterOfCredit.CreateRequest memory req = _req();
        req.nonce = 5;
        _expectCreateRevert(req, LetterOfCredit.InvalidNonce.selector);
    }

    function test_Create_RejectsWrongApplicantSig() public {
        LetterOfCredit.CreateRequest memory req = _req();
        bytes32 d = lc.digestCreate(req);
        LetterOfCredit.PQSignature memory wrong = _sig(advising, d);
        LetterOfCredit.PQSignature memory i = _sig(issuing, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.NotRole.selector);
        lc.createLC(req, wrong, i);
    }

    function test_Create_RejectsWrongIssuingSig() public {
        LetterOfCredit.CreateRequest memory req = _req();
        bytes32 d = lc.digestCreate(req);
        LetterOfCredit.PQSignature memory a = _sig(applicant, d);
        LetterOfCredit.PQSignature memory wrong = _sig(advising, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.NotRole.selector);
        lc.createLC(req, a, wrong);
    }

    function test_Create_RejectsUnregisteredKey() public {
        LetterOfCredit.CreateRequest memory req = _req();
        bytes32 d = lc.digestCreate(req);
        bytes memory pk = _pubkey(99);
        pqc.setValid(pk, d);
        LetterOfCredit.PQSignature memory a = LetterOfCredit.PQSignature(pk, new bytes(4_627));
        LetterOfCredit.PQSignature memory i = _sig(issuing, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.KeyNotRegistered.selector);
        lc.createLC(req, a, i);
    }

    function test_Create_RejectsTamperedAmount() public {
        LetterOfCredit.CreateRequest memory req = _req();
        bytes32 d = lc.digestCreate(req);
        LetterOfCredit.PQSignature memory a = _sig(applicant, d);
        LetterOfCredit.PQSignature memory i = _sig(issuing, d);
        req.amount = AMOUNT + 1;
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidSignature.selector);
        lc.createLC(req, a, i);
    }

    function test_Create_ReplayRejected() public {
        _create();
        LetterOfCredit.CreateRequest memory req = _req();
        bytes32 d = lc.digestCreate(req);
        LetterOfCredit.PQSignature memory a = _sig(applicant, d);
        LetterOfCredit.PQSignature memory i = _sig(issuing, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidNonce.selector);
        lc.createLC(req, a, i);
    }

    // ------------------------------------------------------------------
    // Accept
    // ------------------------------------------------------------------

    function test_Accept_Success() public {
        uint64 id = _create();
        _accept(id);
        assertEq(uint8(lc.getLC(id).state), uint8(LetterOfCredit.State.Accepted));
    }

    function test_Accept_AtExactExpiry() public {
        uint64 id = _create();
        vm.warp(lc.getLC(id).expiry);
        _accept(id);
        assertEq(uint8(lc.getLC(id).state), uint8(LetterOfCredit.State.Accepted));
    }

    function test_Accept_AfterExpiry() public {
        uint64 id = _create();
        vm.warp(lc.getLC(id).expiry + 1);
        bytes32 d = lc.digestAccept(id);
        LetterOfCredit.PQSignature memory s = _sig(beneficiary, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.Expired.selector);
        lc.acceptLC(id, s);
    }

    function test_Accept_WrongSigner() public {
        uint64 id = _create();
        bytes32 d = lc.digestAccept(id);
        LetterOfCredit.PQSignature memory s = _sig(applicant, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.NotRole.selector);
        lc.acceptLC(id, s);
    }

    function test_Accept_WrongState() public {
        uint64 id = _toPresented();
        bytes32 d = lc.digestAccept(id);
        LetterOfCredit.PQSignature memory s = _sig(beneficiary, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidState.selector);
        lc.acceptLC(id, s);
    }

    // ------------------------------------------------------------------
    // Present
    // ------------------------------------------------------------------

    function test_Present_ThreeDocs() public {
        uint64 id = _create();
        _accept(id);
        bytes32 root = _present(id);
        LetterOfCredit.LCView memory v = lc.getLC(id);
        assertEq(uint8(v.state), uint8(LetterOfCredit.State.Presented));
        assertEq(v.docsRoot, root);
        assertEq(v.documentCount, 3);
        assertEq(v.disclosedCount, 3);
        assertEq(v.decisionDeadline, uint64(block.timestamp) + lc.DECISION_WINDOW());
    }

    function test_Present_ZeroDisclosures() public {
        uint64 id = _create();
        _accept(id);
        (bytes32 root,) = _threeDocs(id, uint64(block.timestamp));
        bytes32 d = lc.digestPresent(id, root, 3, new LetterOfCredit.DocumentDisclosure[](0));
        LetterOfCredit.PQSignature memory s = _sig(beneficiary, d);
        vm.prank(relayer);
        lc.presentDocuments(id, root, 3, new LetterOfCredit.DocumentDisclosure[](0), s);
        assertEq(lc.getLC(id).disclosedCount, 0);
    }

    function test_Present_RejectsZeroRoot() public {
        uint64 id = _create();
        _accept(id);
        bytes32 d = lc.digestPresent(id, bytes32(0), 3, new LetterOfCredit.DocumentDisclosure[](0));
        LetterOfCredit.PQSignature memory s = _sig(beneficiary, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidRoot.selector);
        lc.presentDocuments(id, bytes32(0), 3, new LetterOfCredit.DocumentDisclosure[](0), s);
    }

    function test_Present_RejectsZeroCount() public {
        uint64 id = _create();
        _accept(id);
        bytes32 d =
            lc.digestPresent(id, bytes32(uint256(1)), 0, new LetterOfCredit.DocumentDisclosure[](0));
        LetterOfCredit.PQSignature memory s = _sig(beneficiary, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidDocumentCount.selector);
        lc.presentDocuments(
            id, bytes32(uint256(1)), 0, new LetterOfCredit.DocumentDisclosure[](0), s
        );
    }

    function test_Present_RejectsWrongTreeSize() public {
        uint64 id = _create();
        _accept(id);
        bytes32 root;
        LetterOfCredit.DocumentDisclosure[] memory docs;
        (root, docs) = _threeDocs(id, uint64(block.timestamp));
        docs[0].treeSize = 4;
        _expectPresentRevert(id, root, docs, LetterOfCredit.InvalidTreeSize.selector);
    }

    function test_Present_RejectsInvalidProof() public {
        uint64 id = _create();
        _accept(id);
        bytes32 root;
        LetterOfCredit.DocumentDisclosure[] memory docs;
        (root, docs) = _threeDocs(id, uint64(block.timestamp));
        docs[0].proof[0] = bytes32(uint256(123));
        _expectPresentRevert(id, root, docs, LetterOfCredit.InvalidProof.selector);
    }

    function test_Present_RejectsDuplicateIndex() public {
        uint64 id = _create();
        _accept(id);
        bytes32 root;
        LetterOfCredit.DocumentDisclosure[] memory docs;
        (root, docs) = _threeDocs(id, uint64(block.timestamp));
        docs[1].index = docs[0].index;
        _expectPresentRevert(id, root, docs, LetterOfCredit.DuplicateDocument.selector);
    }

    function test_Present_RejectsZeroContentHash() public {
        uint64 id = _create();
        _accept(id);
        bytes32 root;
        LetterOfCredit.DocumentDisclosure[] memory docs;
        (root, docs) = _threeDocs(id, uint64(block.timestamp));
        docs[0].contentHash = bytes32(0);
        _expectPresentRevert(id, root, docs, LetterOfCredit.InvalidContentHash.selector);
    }

    function test_Present_RejectsDocType8() public {
        uint64 id = _create();
        _accept(id);
        bytes32 root;
        LetterOfCredit.DocumentDisclosure[] memory docs;
        (root, docs) = _threeDocs(id, uint64(block.timestamp));
        docs[0].docType = 8;
        _expectPresentRevert(id, root, docs, LetterOfCredit.InvalidDocType.selector);
    }

    function test_Present_RejectsIssuerRole6() public {
        uint64 id = _create();
        _accept(id);
        bytes32 root;
        LetterOfCredit.DocumentDisclosure[] memory docs;
        (root, docs) = _threeDocs(id, uint64(block.timestamp));
        docs[0].issuerRole = 6;
        _expectPresentRevert(id, root, docs, LetterOfCredit.InvalidIssuerRole.selector);
    }

    function test_Present_RejectsFutureIssuedAt() public {
        uint64 id = _create();
        _accept(id);
        bytes32 root;
        LetterOfCredit.DocumentDisclosure[] memory docs;
        (root, docs) = _threeDocs(id, uint64(block.timestamp + 100));
        _expectPresentRevert(id, root, docs, LetterOfCredit.InvalidIssuedAt.selector);
    }

    function test_Present_RejectsTamperedRoot() public {
        uint64 id = _create();
        _accept(id);
        bytes32 root;
        LetterOfCredit.DocumentDisclosure[] memory docs;
        (root, docs) = _threeDocs(id, uint64(block.timestamp));
        bytes32 d = lc.digestPresent(id, root, 3, docs);
        LetterOfCredit.PQSignature memory s = _sig(beneficiary, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidSignature.selector);
        lc.presentDocuments(id, bytes32(uint256(999)), 3, docs, s);
    }

    function test_Present_WrongState() public {
        uint64 id = _create();
        bytes32 root;
        LetterOfCredit.DocumentDisclosure[] memory docs;
        (root, docs) = _threeDocs(id, uint64(block.timestamp));
        bytes32 d = lc.digestPresent(id, root, 3, docs);
        LetterOfCredit.PQSignature memory s = _sig(beneficiary, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidState.selector);
        lc.presentDocuments(id, root, 3, docs, s);
    }

    // ------------------------------------------------------------------
    // Approve and settle
    // ------------------------------------------------------------------

    function test_Approve_IssuingFirst() public {
        uint64 id = _toPresented();
        _approve(id, issuing);
        LetterOfCredit.LCView memory v = lc.getLC(id);
        assertTrue(v.issuingApproved);
        assertFalse(v.advisingApproved);
        assertEq(uint8(v.state), uint8(LetterOfCredit.State.Presented));
    }

    function test_Approve_SecondSettles() public {
        uint64 id = _toPresented();
        uint256 before = fusd.balanceOf(beneficiary);
        _approve(id, issuing);
        _approve(id, advising);
        LetterOfCredit.LCView memory v = lc.getLC(id);
        assertEq(uint8(v.state), uint8(LetterOfCredit.State.Settled));
        assertTrue(v.issuingApproved && v.advisingApproved);
        assertEq(fusd.balanceOf(beneficiary) - before, AMOUNT);
        assertEq(fusd.balanceOf(address(lc)), 0);
        assertEq(v.settledAt, uint64(block.timestamp));
    }

    function test_Approve_SecondWritesTwoReceipts() public {
        uint64 id = _toPresented();
        uint256 before = xvm.callCount();
        _approve(id, issuing);
        _approve(id, advising);
        assertEq(xvm.callCount() - before, 3); // APPR, APPR, SETL
    }

    function test_Approve_RejectsDuplicate() public {
        uint64 id = _toPresented();
        _approve(id, issuing);
        bytes32 d = lc.digestApprove(id);
        LetterOfCredit.PQSignature memory s = _sig(issuing, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.AlreadyApproved.selector);
        lc.approveDocuments(id, s);
    }

    function test_Approve_RejectsNonBank() public {
        uint64 id = _toPresented();
        bytes32 d = lc.digestApprove(id);
        LetterOfCredit.PQSignature memory s = _sig(applicant, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.NotRole.selector);
        lc.approveDocuments(id, s);
    }

    function test_Approve_AtExactDecisionDeadline() public {
        uint64 id = _toPresented();
        vm.warp(lc.getLC(id).decisionDeadline);
        _approve(id, issuing);
        assertTrue(lc.getLC(id).issuingApproved);
    }

    function test_Approve_AfterDecisionDeadline() public {
        uint64 id = _toPresented();
        vm.warp(lc.getLC(id).decisionDeadline + 1);
        bytes32 d = lc.digestApprove(id);
        LetterOfCredit.PQSignature memory s = _sig(issuing, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.DeadlinePassed.selector);
        lc.approveDocuments(id, s);
    }

    function test_Approve_AfterDiscrepancy() public {
        uint64 id = _toPresented();
        _dispute(id, issuing);
        bytes32 d = lc.digestApprove(id);
        LetterOfCredit.PQSignature memory s = _sig(advising, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidState.selector);
        lc.approveDocuments(id, s);
    }

    // ------------------------------------------------------------------
    // Discrepancy and arbitration
    // ------------------------------------------------------------------

    function test_Discrepancy_Issuing() public {
        uint64 id = _toPresented();
        bytes32 reason = keccak256("late shipment");
        _dispute(id, issuing);
        LetterOfCredit.LCView memory v = lc.getLC(id);
        assertEq(uint8(v.state), uint8(LetterOfCredit.State.Discrepant));
        assertEq(v.reasonHash, reason);
        assertEq(v.discrepancyBy, issuing);
    }

    function test_Discrepancy_RejectsZeroReason() public {
        uint64 id = _toPresented();
        bytes32 d = lc.digestDiscrepancy(id, bytes32(0));
        LetterOfCredit.PQSignature memory s = _sig(issuing, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidReason.selector);
        lc.raiseDiscrepancy(id, bytes32(0), s);
    }

    function test_Discrepancy_RejectsAlreadyApprovedBank() public {
        uint64 id = _toPresented();
        _approve(id, issuing);
        bytes32 reason = keccak256("late shipment");
        bytes32 d = lc.digestDiscrepancy(id, reason);
        LetterOfCredit.PQSignature memory s = _sig(issuing, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.AlreadyApproved.selector);
        lc.raiseDiscrepancy(id, reason, s);
    }

    function test_Resolve_Pay() public {
        uint64 id = _toPresented();
        _dispute(id, issuing);
        uint256 before = fusd.balanceOf(beneficiary);
        _resolve(id, LetterOfCredit.Outcome.Pay, keccak256("resolution: pay"));
        LetterOfCredit.LCView memory v = lc.getLC(id);
        assertEq(uint8(v.state), uint8(LetterOfCredit.State.Settled));
        assertEq(fusd.balanceOf(beneficiary) - before, AMOUNT);
    }

    function test_Resolve_Refund() public {
        uint64 id = _toPresented();
        _dispute(id, issuing);
        uint256 before = fusd.balanceOf(applicant);
        _resolve(id, LetterOfCredit.Outcome.Refund, keccak256("resolution: refund"));
        LetterOfCredit.LCView memory v = lc.getLC(id);
        assertEq(uint8(v.state), uint8(LetterOfCredit.State.Refunded));
        assertEq(fusd.balanceOf(applicant) - before, AMOUNT);
    }

    function test_Resolve_RejectsNonArbitrator() public {
        uint64 id = _toPresented();
        _dispute(id, issuing);
        bytes32 d = lc.digestResolve(id, LetterOfCredit.Outcome.Pay, keccak256("x"));
        LetterOfCredit.PQSignature memory s = _sig(issuing, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.NotRole.selector);
        lc.resolveDiscrepancy(id, LetterOfCredit.Outcome.Pay, keccak256("x"), s);
    }

    function test_Resolve_RejectsInvalidOutcome() public {
        uint64 id = _toPresented();
        _dispute(id, issuing);
        bytes32 d = lc.digestResolve(id, LetterOfCredit.Outcome.None, keccak256("x"));
        LetterOfCredit.PQSignature memory s = _sig(arbitrator, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidOutcome.selector);
        lc.resolveDiscrepancy(id, LetterOfCredit.Outcome.None, keccak256("x"), s);
    }

    function test_Resolve_RejectsZeroResolution() public {
        uint64 id = _toPresented();
        _dispute(id, issuing);
        bytes32 d = lc.digestResolve(id, LetterOfCredit.Outcome.Pay, bytes32(0));
        LetterOfCredit.PQSignature memory s = _sig(arbitrator, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidResolution.selector);
        lc.resolveDiscrepancy(id, LetterOfCredit.Outcome.Pay, bytes32(0), s);
    }

    function test_Resolve_AtExactArbitrationDeadline() public {
        uint64 id = _toPresented();
        _dispute(id, issuing);
        vm.warp(lc.getLC(id).arbitrationDeadline);
        _resolve(id, LetterOfCredit.Outcome.Pay, keccak256("resolution"));
        assertEq(uint8(lc.getLC(id).state), uint8(LetterOfCredit.State.Settled));
    }

    // ------------------------------------------------------------------
    // Liveness
    // ------------------------------------------------------------------

    function test_Expiry_Created() public {
        uint64 id = _create();
        uint256 before = fusd.balanceOf(applicant);
        vm.warp(lc.getLC(id).expiry + 1);
        lc.claimExpiry(id);
        assertEq(uint8(lc.getLC(id).state), uint8(LetterOfCredit.State.Refunded));
        assertEq(fusd.balanceOf(applicant) - before, AMOUNT);
    }

    function test_Expiry_AtExactExpiryReverts() public {
        uint64 id = _create();
        vm.warp(lc.getLC(id).expiry);
        vm.expectRevert(LetterOfCredit.DeadlineNotPassed.selector);
        lc.claimExpiry(id);
    }

    function test_Expiry_PresentedReverts() public {
        uint64 id = _toPresented();
        vm.warp(lc.getLC(id).expiry + 1);
        vm.expectRevert(LetterOfCredit.InvalidState.selector);
        lc.claimExpiry(id);
    }

    function test_Silence_AfterDeadline() public {
        uint64 id = _toPresented();
        uint256 before = fusd.balanceOf(beneficiary);
        vm.warp(lc.getLC(id).decisionDeadline + 1);
        lc.claimBankSilence(id);
        assertEq(uint8(lc.getLC(id).state), uint8(LetterOfCredit.State.Settled));
        assertEq(fusd.balanceOf(beneficiary) - before, AMOUNT);
    }

    function test_Silence_AtExactDeadlineReverts() public {
        uint64 id = _toPresented();
        vm.warp(lc.getLC(id).decisionDeadline);
        vm.expectRevert(LetterOfCredit.DeadlineNotPassed.selector);
        lc.claimBankSilence(id);
    }

    function test_Timeout_AfterDeadline() public {
        uint64 id = _toPresented();
        _dispute(id, issuing);
        uint256 before = fusd.balanceOf(applicant);
        vm.warp(lc.getLC(id).arbitrationDeadline + 1);
        lc.claimArbitrationTimeout(id);
        assertEq(uint8(lc.getLC(id).state), uint8(LetterOfCredit.State.Refunded));
        assertEq(fusd.balanceOf(applicant) - before, AMOUNT);
    }

    function test_Timeout_AtExactDeadlineReverts() public {
        uint64 id = _toPresented();
        _dispute(id, issuing);
        vm.warp(lc.getLC(id).arbitrationDeadline);
        vm.expectRevert(LetterOfCredit.DeadlineNotPassed.selector);
        lc.claimArbitrationTimeout(id);
    }

    // ------------------------------------------------------------------
    // Receipt failure and terminal immutability
    // ------------------------------------------------------------------

    function test_ReceiptFail_CreateReverts() public {
        xvm.setFail(true);
        LetterOfCredit.CreateRequest memory req = _req();
        bytes32 d = lc.digestCreate(req);
        LetterOfCredit.PQSignature memory a = _sig(applicant, d);
        LetterOfCredit.PQSignature memory i = _sig(issuing, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.ReceiptFailed.selector);
        lc.createLC(req, a, i);
        assertEq(lc.lcCount(), 0);
        assertEq(fusd.balanceOf(address(lc)), 0);
        assertEq(lc.createNonce(applicant), 0);
    }

    function test_ReceiptFail_SettleReverts() public {
        uint64 id = _toPresented();
        _approve(id, issuing);
        xvm.setFail(true);
        bytes32 d = lc.digestApprove(id);
        LetterOfCredit.PQSignature memory s = _sig(advising, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.ReceiptFailed.selector);
        lc.approveDocuments(id, s);
        LetterOfCredit.LCView memory v = lc.getLC(id);
        assertEq(uint8(v.state), uint8(LetterOfCredit.State.Presented));
        assertFalse(v.advisingApproved);
        assertEq(fusd.balanceOf(address(lc)), AMOUNT);
    }

    function test_TerminalImmutable() public {
        uint64 id = _toPresented();
        _approve(id, issuing);
        _approve(id, advising);
        vm.warp(block.timestamp + 100 days);
        bytes32 d = lc.digestApprove(id);
        LetterOfCredit.PQSignature memory s = _sig(advising, d);
        vm.prank(relayer);
        vm.expectRevert(LetterOfCredit.InvalidState.selector);
        lc.approveDocuments(id, s);
        vm.expectRevert(LetterOfCredit.InvalidState.selector);
        lc.claimBankSilence(id);
    }

    // ------------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------------

    function _dispute(uint64 id, address bank) internal {
        bytes32 reason = keccak256("late shipment");
        bytes32 d = lc.digestDiscrepancy(id, reason);
        LetterOfCredit.PQSignature memory s = _sig(bank, d);
        vm.prank(relayer);
        lc.raiseDiscrepancy(id, reason, s);
    }

    function _resolve(uint64 id, LetterOfCredit.Outcome outcome, bytes32 resolution) internal {
        bytes32 d = lc.digestResolve(id, outcome, resolution);
        LetterOfCredit.PQSignature memory s = _sig(arbitrator, d);
        vm.prank(relayer);
        lc.resolveDiscrepancy(id, outcome, resolution, s);
    }

    function _expectCreateRevert(LetterOfCredit.CreateRequest memory req, bytes4 selector)
        internal
    {
        bytes32 d = lc.digestCreate(req);
        LetterOfCredit.PQSignature memory a = _sig(applicant, d);
        LetterOfCredit.PQSignature memory i = _sig(issuing, d);
        vm.prank(relayer);
        vm.expectRevert(selector);
        lc.createLC(req, a, i);
    }

    function _expectPresentRevert(
        uint64 id,
        bytes32 root,
        LetterOfCredit.DocumentDisclosure[] memory docs,
        bytes4 selector
    ) internal {
        bytes32 d = lc.digestPresent(id, root, 3, docs);
        LetterOfCredit.PQSignature memory s = _sig(beneficiary, d);
        vm.prank(relayer);
        vm.expectRevert(selector);
        lc.presentDocuments(id, root, 3, docs, s);
    }

    function _lastReceipt() internal returns (string memory note, bytes32 noteHash, bool found) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 sig = keccak256("ReceiptAnchored(uint64,bytes4,bytes32,string)");
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].topics[0] == sig) {
                (noteHash, note) = abi.decode(logs[i].data, (bytes32, string));
                found = true;
            }
        }
    }
}
