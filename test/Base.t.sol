// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { Test } from "forge-std/Test.sol";
import { LetterOfCredit } from "../src/LetterOfCredit.sol";
import { MockPQC } from "../src/mocks/MockPQC.sol";
import { MockCrossVM } from "../src/mocks/MockCrossVM.sol";
import { MockERC20 } from "../src/mocks/MockERC20.sol";
import { Merkle } from "../src/libraries/Merkle.sol";

/// @notice Shared setup and signing helpers for the LetterOfCredit suite.
abstract contract BaseTest is Test {
    LetterOfCredit internal lc;
    MockPQC internal pqc;
    MockCrossVM internal xvm;
    MockERC20 internal fusd;

    address internal applicant = address(0xA11CE);
    address internal beneficiary = address(0xB0B);
    address internal issuing = address(0x1B);
    address internal advising = address(0x2B);
    address internal arbitrator = address(0xA4B);
    address internal relayer = address(0x4E1A);

    uint256 internal constant AMOUNT = 1_000e6;
    string internal constant TARGET =
        "qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8";

    mapping(address => bytes) internal pubkeys;

    function setUp() public virtual {
        vm.warp(1_700_000_000);
        pqc = new MockPQC();
        xvm = new MockCrossVM();
        fusd = new MockERC20();
        lc = new LetterOfCredit(address(pqc), address(xvm), TARGET, address(fusd));

        _register(applicant, _pubkey(1));
        _register(beneficiary, _pubkey(2));
        _register(issuing, _pubkey(3));
        _register(advising, _pubkey(4));
        _register(arbitrator, _pubkey(5));

        fusd.mint(applicant, 10_000_000e6);
        vm.prank(applicant);
        fusd.approve(address(lc), type(uint256).max);
    }

    function _pubkey(uint8 tag) internal pure returns (bytes memory pk) {
        pk = new bytes(2_592);
        pk[0] = bytes1(tag);
        pk[1] = bytes1(uint8(0xE1));
    }

    function _register(address who, bytes memory pk) internal {
        bytes32 h = keccak256(pk);
        bytes32 digest = lc.digestKeyPossession(who, h, 0);
        pqc.setValid(pk, digest);
        vm.prank(who);
        lc.registerPQKey(pk, new bytes(4_627));
        pubkeys[who] = pk;
    }

    function _sig(address who, bytes32 digest)
        internal
        returns (LetterOfCredit.PQSignature memory s)
    {
        bytes memory pk = pubkeys[who];
        pqc.setValid(pk, digest);
        s = LetterOfCredit.PQSignature({ pubkey: pk, signature: new bytes(4_627) });
    }

    function _req() internal view returns (LetterOfCredit.CreateRequest memory req) {
        req = LetterOfCredit.CreateRequest({
            applicant: applicant,
            beneficiary: beneficiary,
            issuingBank: issuing,
            advisingBank: advising,
            arbitrator: arbitrator,
            amount: AMOUNT,
            expiry: uint64(block.timestamp + 30 days),
            arbitrationDeadline: uint64(block.timestamp + 30 days + 5 days + 7 days),
            termsHash: keccak256("terms"),
            nonce: 0
        });
    }

    function _create() internal returns (uint64 id) {
        return _create(_req());
    }

    function _create(LetterOfCredit.CreateRequest memory req) internal returns (uint64 id) {
        bytes32 d = lc.digestCreate(req);
        LetterOfCredit.PQSignature memory a = _sig(applicant, d);
        LetterOfCredit.PQSignature memory i = _sig(issuing, d);
        vm.prank(relayer);
        id = lc.createLC(req, a, i);
    }

    function _accept(uint64 id) internal {
        bytes32 d = lc.digestAccept(id);
        LetterOfCredit.PQSignature memory s = _sig(beneficiary, d);
        vm.prank(relayer);
        lc.acceptLC(id, s);
    }

    /// @dev Build a 3-document bundle and return the root plus disclosures (all three).
    function _threeDocs(uint64 id, uint64 issuedAt)
        internal
        pure
        returns (bytes32 root, LetterOfCredit.DocumentDisclosure[] memory docs)
    {
        bytes32 h0 = keccak256("invoice");
        bytes32 h1 = keccak256("packing");
        bytes32 h2 = keccak256("bol");
        bytes32 l0 = Merkle.leafHash(id, 0, 3, 0, h0, 1, issuedAt);
        bytes32 l1 = Merkle.leafHash(id, 1, 3, 1, h1, 1, issuedAt);
        bytes32 l2 = Merkle.leafHash(id, 2, 3, 2, h2, 1, issuedAt);
        bytes32 n0 = Merkle.leafNode(l0);
        bytes32 n1 = Merkle.leafNode(l1);
        bytes32 n2 = Merkle.leafNode(l2);
        bytes32 n01 = Merkle.hashPair(n0, n1);
        root = Merkle.hashPair(n01, n2);

        docs = new LetterOfCredit.DocumentDisclosure[](3);
        docs[0] = LetterOfCredit.DocumentDisclosure(0, 3, 0, h0, 1, issuedAt, _proof(n1, n2));
        docs[1] = LetterOfCredit.DocumentDisclosure(1, 3, 1, h1, 1, issuedAt, _proof(n0, n2));
        docs[2] = LetterOfCredit.DocumentDisclosure(2, 3, 2, h2, 1, issuedAt, _proof(n01));
    }

    function _proof(bytes32 a) internal pure returns (bytes32[] memory p) {
        p = new bytes32[](1);
        p[0] = a;
    }

    function _proof(bytes32 a, bytes32 b) internal pure returns (bytes32[] memory p) {
        p = new bytes32[](2);
        p[0] = a;
        p[1] = b;
    }

    function _present(uint64 id) internal returns (bytes32 root) {
        LetterOfCredit.DocumentDisclosure[] memory docs;
        (root, docs) = _threeDocs(id, uint64(block.timestamp));
        bytes32 d = lc.digestPresent(id, root, 3, docs);
        LetterOfCredit.PQSignature memory s = _sig(beneficiary, d);
        vm.prank(relayer);
        lc.presentDocuments(id, root, 3, docs, s);
    }

    function _approve(uint64 id, address bank) internal {
        bytes32 d = lc.digestApprove(id);
        LetterOfCredit.PQSignature memory s = _sig(bank, d);
        vm.prank(relayer);
        lc.approveDocuments(id, s);
    }

    function _toPresented() internal returns (uint64 id) {
        id = _create();
        _accept(id);
        _present(id);
    }
}
