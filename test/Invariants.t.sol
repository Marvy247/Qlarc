// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { Test } from "forge-std/Test.sol";
import { BaseTest } from "./Base.t.sol";
import { LetterOfCredit } from "../src/LetterOfCredit.sol";
import { Merkle } from "../src/libraries/Merkle.sol";

contract Handler is Test {
    LetterOfCredit internal lc;
    address internal pqc;
    address internal fusd;
    address internal applicant;
    address internal beneficiary;
    address internal issuing;
    address internal advising;
    address internal arbitrator;
    address internal relayer;
    bytes internal pkApplicant;
    bytes internal pkBeneficiary;
    bytes internal pkIssuing;
    bytes internal pkAdvising;
    bytes internal pkArbitrator;
    uint64[] internal ids;
    uint256 internal pickNonce;

    constructor(
        LetterOfCredit lc_,
        address pqc_,
        address fusd_,
        address applicant_,
        address beneficiary_,
        address issuing_,
        address advising_,
        address arbitrator_,
        address relayer_,
        bytes memory pkA,
        bytes memory pkB,
        bytes memory pkI,
        bytes memory pkAdv,
        bytes memory pkArb
    ) {
        lc = lc_;
        pqc = pqc_;
        fusd = fusd_;
        applicant = applicant_;
        beneficiary = beneficiary_;
        issuing = issuing_;
        advising = advising_;
        arbitrator = arbitrator_;
        relayer = relayer_;
        pkApplicant = pkA;
        pkBeneficiary = pkB;
        pkIssuing = pkI;
        pkAdvising = pkAdv;
        pkArbitrator = pkArb;
    }

    function _sig(bytes memory pk, bytes32 digest)
        internal
        returns (LetterOfCredit.PQSignature memory)
    {
        (bool ok,) = pqc.call(abi.encodeWithSignature("setValid(bytes,bytes32)", pk, digest));
        ok;
        return LetterOfCredit.PQSignature(pk, new bytes(4_627));
    }

    function _pick() internal returns (uint64 id, bool ok) {
        if (ids.length == 0) return (0, false);
        pickNonce++;
        uint256 index = bound(
            uint256(keccak256(abi.encode(pickNonce, block.timestamp, ids.length))),
            0,
            ids.length - 1
        );
        return (ids[index], true);
    }

    function create(uint96 amt) public {
        uint256 amount = bound(uint256(amt), 1, 500e6);
        (bool ok,) = fusd.call(abi.encodeWithSignature("mint(address,uint256)", applicant, amount));
        ok;
        vm.prank(applicant);
        (bool ok2,) = fusd.call(
            abi.encodeWithSignature("approve(address,uint256)", address(lc), type(uint256).max)
        );
        ok2;

        LetterOfCredit.CreateRequest memory req = LetterOfCredit.CreateRequest({
            applicant: applicant,
            beneficiary: beneficiary,
            issuingBank: issuing,
            advisingBank: advising,
            arbitrator: arbitrator,
            amount: amount,
            expiry: uint64(block.timestamp + 30 days),
            arbitrationDeadline: uint64(block.timestamp + 42 days),
            termsHash: keccak256("terms"),
            nonce: lc.createNonce(applicant)
        });
        bytes32 d = lc.digestCreate(req);
        LetterOfCredit.PQSignature memory a = _sig(pkApplicant, d);
        LetterOfCredit.PQSignature memory i = _sig(pkIssuing, d);
        vm.prank(relayer);
        uint64 id = lc.createLC(req, a, i);
        ids.push(id);
    }

    function accept() public {
        (uint64 id, bool ok) = _pick();
        if (!ok) return;
        bytes32 d = lc.digestAccept(id);
        LetterOfCredit.PQSignature memory s = _sig(pkBeneficiary, d);
        vm.prank(relayer);
        lc.acceptLC(id, s);
    }

    function present() public {
        (uint64 id, bool ok) = _pick();
        if (!ok) return;
        uint64 t = uint64(block.timestamp);
        bytes32 h0 = keccak256("invoice");
        bytes32 h1 = keccak256("packing");
        bytes32 h2 = keccak256("bol");
        bytes32 l0 = Merkle.leafHash(id, 0, 3, 0, h0, 1, t);
        bytes32 l1 = Merkle.leafHash(id, 1, 3, 1, h1, 1, t);
        bytes32 l2 = Merkle.leafHash(id, 2, 3, 2, h2, 1, t);
        bytes32 n0 = Merkle.leafNode(l0);
        bytes32 n1 = Merkle.leafNode(l1);
        bytes32 n2 = Merkle.leafNode(l2);
        bytes32 n01 = Merkle.hashPair(n0, n1);
        bytes32 root = Merkle.hashPair(n01, n2);

        LetterOfCredit.DocumentDisclosure[] memory docs = new LetterOfCredit.DocumentDisclosure[](3);
        docs[0] = LetterOfCredit.DocumentDisclosure(0, 3, 0, h0, 1, t, _p(n1, n2));
        docs[1] = LetterOfCredit.DocumentDisclosure(1, 3, 1, h1, 1, t, _p(n0, n2));
        docs[2] = LetterOfCredit.DocumentDisclosure(2, 3, 2, h2, 1, t, _p(n01));

        bytes32 d = lc.digestPresent(id, root, 3, docs);
        LetterOfCredit.PQSignature memory s = _sig(pkBeneficiary, d);
        vm.prank(relayer);
        lc.presentDocuments(id, root, 3, docs, s);
    }

    function approveIssuing() public {
        _approve(pkIssuing);
    }

    function approveAdvising() public {
        _approve(pkAdvising);
    }

    function _approve(bytes memory pk) internal {
        (uint64 id, bool ok) = _pick();
        if (!ok) return;
        bytes32 d = lc.digestApprove(id);
        LetterOfCredit.PQSignature memory s = _sig(pk, d);
        vm.prank(relayer);
        lc.approveDocuments(id, s);
    }

    function dispute() public {
        (uint64 id, bool ok) = _pick();
        if (!ok) return;
        bytes32 reason = keccak256("late shipment");
        bytes32 d = lc.digestDiscrepancy(id, reason);
        LetterOfCredit.PQSignature memory s = _sig(pkIssuing, d);
        vm.prank(relayer);
        lc.raiseDiscrepancy(id, reason, s);
    }

    function resolve(uint8 outcome) public {
        (uint64 id, bool ok) = _pick();
        if (!ok) return;
        if (outcome != 1 && outcome != 2) return;
        bytes32 resolution = keccak256("resolution");
        bytes32 d = lc.digestResolve(id, LetterOfCredit.Outcome(outcome), resolution);
        LetterOfCredit.PQSignature memory s = _sig(pkArbitrator, d);
        vm.prank(relayer);
        lc.resolveDiscrepancy(id, LetterOfCredit.Outcome(outcome), resolution, s);
    }

    function warp(uint64 delta) public {
        vm.warp(block.timestamp + bound(uint64(delta), 1, 10 days));
    }

    function idCount() external view returns (uint256) {
        return ids.length;
    }

    function _p(bytes32 a) internal pure returns (bytes32[] memory p) {
        p = new bytes32[](1);
        p[0] = a;
    }

    function _p(bytes32 a, bytes32 b) internal pure returns (bytes32[] memory p) {
        p = new bytes32[](2);
        p[0] = a;
        p[1] = b;
    }
}

contract InvariantsTest is BaseTest {
    Handler internal handler;

    function setUp() public override {
        super.setUp();
        handler = new Handler(
            lc,
            address(pqc),
            address(fusd),
            applicant,
            beneficiary,
            issuing,
            advising,
            arbitrator,
            relayer,
            pubkeys[applicant],
            pubkeys[beneficiary],
            pubkeys[issuing],
            pubkeys[advising],
            pubkeys[arbitrator]
        );
        targetContract(address(handler));
    }

    function invariant_EscrowSolvency() public view {
        uint256 active;
        uint64 count = lc.lcCount();
        for (uint64 i = 1; i <= count; i++) {
            LetterOfCredit.LCView memory v = lc.getLC(i);
            if (
                v.state == uint8(LetterOfCredit.State.Created)
                    || v.state == uint8(LetterOfCredit.State.Accepted)
                    || v.state == uint8(LetterOfCredit.State.Presented)
                    || v.state == uint8(LetterOfCredit.State.Discrepant)
            ) {
                active += v.amount;
            }
        }
        assertEq(fusd.balanceOf(address(lc)), active);
    }

    function invariant_ApprovalsImplySettled() public view {
        uint64 count = lc.lcCount();
        for (uint64 i = 1; i <= count; i++) {
            LetterOfCredit.LCView memory v = lc.getLC(i);
            if (v.issuingApproved && v.advisingApproved) {
                assertEq(v.state, uint8(LetterOfCredit.State.Settled));
            }
        }
    }

    function invariant_NoNativeBalance() public view {
        assertEq(address(lc).balance, 0);
    }

    function invariant_PresentationConsistency() public view {
        uint64 count = lc.lcCount();
        for (uint64 i = 1; i <= count; i++) {
            LetterOfCredit.LCView memory v = lc.getLC(i);
            if (v.state == uint8(LetterOfCredit.State.Presented)) {
                assertTrue(v.docsRoot != bytes32(0));
                assertGt(v.documentCount, 0);
                assertGt(v.decisionDeadline, v.presentedAt);
            }
            if (
                v.state == uint8(LetterOfCredit.State.Created)
                    || v.state == uint8(LetterOfCredit.State.Accepted)
            ) {
                assertEq(v.docsRoot, bytes32(0));
                assertEq(v.presentedAt, 0);
            }
        }
    }

    function invariant_KeyOwnershipConsistent() public view {
        bytes32 h = keccak256(pubkeys[applicant]);
        assertEq(lc.keyOwner(h), applicant);
        assertEq(lc.keyOwner(keccak256(pubkeys[issuing])), issuing);
    }

    function invariant_NonceMonotonic() public view {
        uint64 count = lc.lcCount();
        uint256 applicantCount;
        for (uint64 i = 1; i <= count; i++) {
            if (lc.getLC(i).applicant == applicant) applicantCount++;
        }
        assertEq(lc.createNonce(applicant), applicantCount);
    }
}
