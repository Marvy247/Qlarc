// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { ReentrancyGuard } from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import { IQorePQC } from "./interfaces/IQorePQC.sol";
import { ICrossVM } from "./interfaces/ICrossVM.sol";
import { Merkle } from "./libraries/Merkle.sol";
import { Receipts } from "./libraries/Receipts.sol";

/// @title Qlarc LetterOfCredit
/// @notice Quantum-safe, document-conditioned letter-of-credit settlement across the
///         QoreChain EVM and Native lanes. Immutable: no owner, pause, upgrade, or rescue.
contract LetterOfCredit is ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ---------------------------------------------------------------------
    // Constants
    // ---------------------------------------------------------------------

    uint64 public constant DECISION_WINDOW = 5 days;
    uint64 public constant MIN_ARBITRATION_BUFFER = 7 days;
    uint256 public constant MAX_AMOUNT = 1_000_000_000 * 1e6; // 1e15 micro-fUSD
    uint32 public constant MAX_DOCUMENTS = 1_024;
    uint32 public constant MAX_DISCLOSED = 32;
    uint256 public constant ML_DSA_87_PUBKEY_LENGTH = 2_592;
    uint256 public constant ML_DSA_87_SIG_LENGTH = 4_627;
    uint8 public constant TARGET_VM_NATIVE = 1;

    bytes32 public constant ACTION_DOMAIN = keccak256("QLARC_ACTION_V1");
    bytes32 public constant KEY_DOMAIN = keccak256("QLARC_KEY_POSSESSION_V1");
    bytes32 public constant ACTION_CREATE = keccak256("QLARC_CREATE_V1");
    bytes32 public constant ACTION_ACCEPT = keccak256("QLARC_ACCEPT_V1");
    bytes32 public constant ACTION_PRESENT = keccak256("QLARC_PRESENT_V1");
    bytes32 public constant ACTION_APPROVE = keccak256("QLARC_APPROVE_V1");
    bytes32 public constant ACTION_DISCREPANCY = keccak256("QLARC_DISCREPANCY_V1");
    bytes32 public constant ACTION_RESOLVE = keccak256("QLARC_RESOLVE_V1");
    bytes32 public constant ACTION_ROTATE_KEY = keccak256("QLARC_ROTATE_KEY_V1");

    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------

    enum State {
        None,
        Created,
        Accepted,
        Presented,
        Discrepant,
        Settled,
        Refunded
    }

    enum DocType {
        CommercialInvoice,
        PackingList,
        BillOfLading,
        InsuranceCertificate,
        CertificateOfOrigin,
        InspectionCertificate,
        Draft,
        Other
    }

    enum IssuerRole {
        Applicant,
        Beneficiary,
        IssuingBank,
        AdvisingBank,
        Arbitrator,
        ThirdParty
    }

    enum Outcome {
        None,
        Pay,
        Refund
    }

    enum SettleTrigger {
        BothApproved,
        BankSilence,
        ArbitrationPay
    }

    enum RefundTrigger {
        Expiry,
        ArbitrationRefund,
        ArbitrationTimeout
    }

    struct CreateRequest {
        address applicant;
        address beneficiary;
        address issuingBank;
        address advisingBank;
        address arbitrator;
        uint256 amount;
        uint64 expiry;
        uint64 arbitrationDeadline;
        bytes32 termsHash;
        uint256 nonce;
    }

    struct PQSignature {
        bytes pubkey;
        bytes signature;
    }

    struct DocumentDisclosure {
        uint32 index;
        uint32 treeSize;
        uint8 docType;
        bytes32 contentHash;
        uint8 issuerRole;
        uint64 issuedAt;
        bytes32[] proof;
    }

    struct LCView {
        uint64 id;
        address applicant;
        address beneficiary;
        address issuingBank;
        address advisingBank;
        address arbitrator;
        uint256 amount;
        uint64 createdAt;
        uint64 expiry;
        uint64 arbitrationDeadline;
        uint64 presentedAt;
        uint64 decisionDeadline;
        uint64 discrepancyAt;
        uint64 settledAt;
        bytes32 termsHash;
        bytes32 docsRoot;
        bytes32 reasonHash;
        bytes32 resolutionHash;
        address discrepancyBy;
        uint8 state;
        bool issuingApproved;
        bool advisingApproved;
        uint32 documentCount;
        uint32 disclosedCount;
    }

    struct LC {
        address applicant;
        address beneficiary;
        address issuingBank;
        address advisingBank;
        address arbitrator;
        uint64 createdAt;
        uint64 expiry;
        uint64 arbitrationDeadline;
        uint64 presentedAt;
        uint64 decisionDeadline;
        uint64 discrepancyAt;
        uint64 settledAt;
        uint256 amount;
        bytes32 termsHash;
        bytes32 docsRoot;
        bytes32 reasonHash;
        bytes32 resolutionHash;
        address discrepancyBy;
        State state;
        bool issuingApproved;
        bool advisingApproved;
        uint32 documentCount;
        uint32 disclosedCount;
    }

    struct PQKey {
        bytes32 pubkeyHash;
        uint64 version;
        uint64 registeredAt;
    }

    // ---------------------------------------------------------------------
    // Immutables and storage
    // ---------------------------------------------------------------------

    IERC20 private immutable _fUsd;
    address private immutable _pqcVerify;
    address private immutable _crossVm;
    string private _receiptsTarget;

    uint64 private _nextLcId = 1;
    mapping(uint64 => LC) private _lcs;
    mapping(address => uint256) private _createNonces;
    mapping(address => PQKey) private _keys;
    mapping(bytes32 => address) private _keyOwner;

    // ---------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------

    event LCDCreated(
        uint64 indexed lcId,
        address indexed applicant,
        address indexed beneficiary,
        address issuingBank,
        address advisingBank,
        address arbitrator,
        uint256 amount,
        uint64 expiry,
        uint64 arbitrationDeadline,
        bytes32 termsHash
    );
    event LCAccepted(uint64 indexed lcId, address indexed beneficiary);
    event DocumentsPresented(
        uint64 indexed lcId,
        address indexed beneficiary,
        bytes32 docsRoot,
        uint32 documentCount,
        uint32 disclosedCount,
        bytes32 disclosureHash
    );
    event DocumentVerified(
        uint64 indexed lcId,
        uint32 indexed index,
        bytes32 contentHash,
        uint8 docType,
        uint8 issuerRole,
        uint64 issuedAt
    );
    event DocumentsApproved(uint64 indexed lcId, address indexed bank, uint8 bankRole);
    event DiscrepancyRaised(uint64 indexed lcId, address indexed bank, bytes32 reasonHash);
    event DiscrepancyResolved(
        uint64 indexed lcId, address indexed arbitrator, uint8 outcome, bytes32 resolutionHash
    );
    event LCSettled(
        uint64 indexed lcId,
        address indexed beneficiary,
        uint256 amount,
        bytes32 docsRoot,
        uint8 trigger
    );
    event LCRefunded(uint64 indexed lcId, address indexed applicant, uint256 amount, uint8 trigger);
    event ReceiptAnchored(
        uint64 indexed lcId, bytes4 indexed eventCode, bytes32 noteHash, string note
    );
    event PQKeyRegistered(address indexed account, bytes32 pubkeyHash, uint64 version);
    event PQKeyRotated(
        address indexed account, bytes32 oldPubkeyHash, bytes32 newPubkeyHash, uint64 version
    );

    // ---------------------------------------------------------------------
    // Errors
    // ---------------------------------------------------------------------

    error ZeroAddress();
    error DuplicateRole();
    error InvalidAmount();
    error InvalidExpiry();
    error InvalidDeadline();
    error InvalidTerms();
    error InvalidNonce();
    error InvalidTarget();
    error InvalidPubkey();
    error InvalidSignature();
    error KeyAlreadyRegistered();
    error KeyNotRegistered();
    error KeyInUse();
    error LCNotFound();
    error InvalidState();
    error NotRole();
    error Expired();
    error DeadlinePassed();
    error DeadlineNotPassed();
    error AlreadyApproved();
    error InvalidRoot();
    error InvalidDocumentCount();
    error TooManyDisclosures();
    error InvalidTreeSize();
    error InvalidIndex();
    error InvalidProof();
    error DuplicateDocument();
    error InvalidContentHash();
    error InvalidDocType();
    error InvalidIssuerRole();
    error InvalidIssuedAt();
    error InvalidReason();
    error InvalidResolution();
    error InvalidOutcome();
    error InvalidTransfer();
    error ReceiptFailed();
    error InvalidNote();

    // ---------------------------------------------------------------------
    // Constructor
    // ---------------------------------------------------------------------

    constructor(
        address pqcVerify_,
        address crossVm_,
        string memory receiptsTarget_,
        address fUsd_
    ) {
        if (pqcVerify_ == address(0) || crossVm_ == address(0) || fUsd_ == address(0)) {
            revert ZeroAddress();
        }
        bytes memory target = bytes(receiptsTarget_);
        if (target.length == 0) revert InvalidTarget();
        if (target.length < 4 || target[0] != "q" || target[1] != "o" || target[2] != "r") {
            revert InvalidTarget();
        }
        if (target[3] != "1") revert InvalidTarget();

        _pqcVerify = pqcVerify_;
        _crossVm = crossVm_;
        _receiptsTarget = receiptsTarget_;
        _fUsd = IERC20(fUsd_);
    }

    // ---------------------------------------------------------------------
    // Immutable configuration views
    // ---------------------------------------------------------------------

    /// @notice PQ verification precompile used by the key registry and action checks.
    function pqcVerify() external view returns (address) {
        return _pqcVerify;
    }

    /// @notice CrossVM precompile used to write Native-lane receipts.
    function crossVm() external view returns (address) {
        return _crossVm;
    }

    /// @notice fUSD token escrowed by this contract.
    function fUsd() external view returns (address) {
        return address(_fUsd);
    }

    /// @notice Allowlisted `qday-receipts` Native contract.
    function receiptsTarget() external view returns (string memory) {
        return _receiptsTarget;
    }

    // ---------------------------------------------------------------------
    // Key registry
    // ---------------------------------------------------------------------

    function registerPQKey(bytes calldata pubkey, bytes calldata possessionSig)
        external
        nonReentrant
    {
        if (_keys[msg.sender].pubkeyHash != 0) revert KeyAlreadyRegistered();
        if (pubkey.length != ML_DSA_87_PUBKEY_LENGTH) revert InvalidPubkey();
        if (possessionSig.length != ML_DSA_87_SIG_LENGTH) revert InvalidSignature();

        bytes32 pubkeyHash = keccak256(pubkey);
        if (pubkeyHash == 0) revert InvalidPubkey();
        if (_keyOwner[pubkeyHash] != address(0)) revert KeyInUse();

        bytes32 digest = _keyPossessionDigest(msg.sender, pubkeyHash, 0);
        if (!IQorePQC(_pqcVerify).pqcVerify(pubkey, possessionSig, abi.encodePacked(digest))) {
            revert InvalidSignature();
        }

        _keys[msg.sender] = PQKey(pubkeyHash, 1, uint64(block.timestamp));
        _keyOwner[pubkeyHash] = msg.sender;

        emit PQKeyRegistered(msg.sender, pubkeyHash, 1);
    }

    /// @dev The contract stores only the old key hash, so the old public key is supplied
    ///      for rotation. Its hash must match the registration, and `oldKeySig` must verify
    ///      against it. This is the one deliberate API extension over the written spec.
    function rotatePQKey(
        bytes calldata oldPubkey,
        bytes calldata newPubkey,
        bytes calldata possessionSig,
        bytes calldata oldKeySig
    ) external nonReentrant {
        PQKey memory oldKey = _keys[msg.sender];
        if (oldKey.pubkeyHash == 0) revert KeyNotRegistered();
        if (oldPubkey.length != ML_DSA_87_PUBKEY_LENGTH) revert InvalidPubkey();
        if (keccak256(oldPubkey) != oldKey.pubkeyHash) revert InvalidSignature();
        if (newPubkey.length != ML_DSA_87_PUBKEY_LENGTH) revert InvalidPubkey();
        if (possessionSig.length != ML_DSA_87_SIG_LENGTH) revert InvalidSignature();
        if (oldKeySig.length != ML_DSA_87_SIG_LENGTH) revert InvalidSignature();

        bytes32 newHash = keccak256(newPubkey);
        if (newHash == 0) revert InvalidPubkey();
        if (_keyOwner[newHash] != address(0)) revert KeyInUse();

        uint64 newVersion = oldKey.version + 1;
        bytes32 possessionDigest = _keyPossessionDigest(msg.sender, newHash, newVersion);
        if (
            !IQorePQC(_pqcVerify).pqcVerify(
                newPubkey, possessionSig, abi.encodePacked(possessionDigest)
            )
        ) {
            revert InvalidSignature();
        }

        bytes32 rotationDigest =
            _keyRotationDigest(msg.sender, oldKey.pubkeyHash, newHash, newVersion);
        if (!IQorePQC(_pqcVerify).pqcVerify(oldPubkey, oldKeySig, abi.encodePacked(rotationDigest)))
        {
            revert InvalidSignature();
        }

        if (_keyOwner[oldKey.pubkeyHash] != msg.sender) revert InvalidSignature();

        delete _keyOwner[oldKey.pubkeyHash];
        _keyOwner[newHash] = msg.sender;
        _keys[msg.sender] = PQKey(newHash, newVersion, uint64(block.timestamp));

        emit PQKeyRotated(msg.sender, oldKey.pubkeyHash, newHash, newVersion);
    }

    function getKey(address account)
        external
        view
        returns (bytes32 pubkeyHash, uint64 version, uint64 registeredAt)
    {
        PQKey memory k = _keys[account];
        return (k.pubkeyHash, k.version, k.registeredAt);
    }

    function keyOwner(bytes32 pubkeyHash) external view returns (address) {
        return _keyOwner[pubkeyHash];
    }

    // ---------------------------------------------------------------------
    // LC creation
    // ---------------------------------------------------------------------

    function createLC(
        CreateRequest calldata req,
        PQSignature calldata applicantSig,
        PQSignature calldata issuingSig
    ) external nonReentrant returns (uint64 lcId) {
        _checkDistinctRoles(req);

        if (req.amount == 0 || req.amount > MAX_AMOUNT) revert InvalidAmount();
        if (req.expiry <= block.timestamp) revert InvalidExpiry();
        if (req.arbitrationDeadline < req.expiry + DECISION_WINDOW + MIN_ARBITRATION_BUFFER) {
            revert InvalidDeadline();
        }
        if (req.termsHash == bytes32(0)) revert InvalidTerms();
        if (req.nonce != _createNonces[req.applicant]) revert InvalidNonce();

        bytes32 payloadHash = _createPayloadHash(req);
        bytes32 digest = actionDigest(ACTION_CREATE, 0, payloadHash);

        address applicantSigner = _resolveSigner(applicantSig, digest);
        if (applicantSigner != req.applicant) revert NotRole();
        address issuingSigner = _resolveSigner(issuingSig, digest);
        if (issuingSigner != req.issuingBank) revert NotRole();

        _createNonces[req.applicant] = req.nonce + 1;
        lcId = _nextLcId++;

        LC storage lc = _lcs[lcId];
        lc.applicant = req.applicant;
        lc.beneficiary = req.beneficiary;
        lc.issuingBank = req.issuingBank;
        lc.advisingBank = req.advisingBank;
        lc.arbitrator = req.arbitrator;
        lc.createdAt = uint64(block.timestamp);
        lc.expiry = req.expiry;
        lc.arbitrationDeadline = req.arbitrationDeadline;
        lc.amount = req.amount;
        lc.termsHash = req.termsHash;
        lc.state = State.Created;

        uint256 before = _fUsd.balanceOf(address(this));
        _fUsd.safeTransferFrom(req.applicant, address(this), req.amount);
        if (_fUsd.balanceOf(address(this)) - before != req.amount) revert InvalidTransfer();

        _writeReceipt(lcId, "CREA", _stateCode(State.Created), req.amount, req.termsHash);

        emit LCDCreated(
            lcId,
            req.applicant,
            req.beneficiary,
            req.issuingBank,
            req.advisingBank,
            req.arbitrator,
            req.amount,
            req.expiry,
            req.arbitrationDeadline,
            req.termsHash
        );
    }

    function createNonce(address applicant) external view returns (uint256) {
        return _createNonces[applicant];
    }

    // ---------------------------------------------------------------------
    // Acceptance
    // ---------------------------------------------------------------------

    function acceptLC(uint64 lcId, PQSignature calldata sig) external nonReentrant {
        LC storage lc = _load(lcId);
        if (lc.state != State.Created) revert InvalidState();
        if (block.timestamp > lc.expiry) revert Expired();

        bytes32 payloadHash = keccak256(abi.encode(lcId, lc.beneficiary));
        address signer = _resolveSigner(sig, actionDigest(ACTION_ACCEPT, lcId, payloadHash));
        if (signer != lc.beneficiary) revert NotRole();

        lc.state = State.Accepted;
        _writeReceipt(lcId, "ACCP", _stateCode(State.Accepted), lc.amount, bytes32(0));

        emit LCAccepted(lcId, lc.beneficiary);
    }

    // ---------------------------------------------------------------------
    // Document presentation
    // ---------------------------------------------------------------------

    function presentDocuments(
        uint64 lcId,
        bytes32 docsRoot,
        uint32 documentCount,
        DocumentDisclosure[] calldata disclosed,
        PQSignature calldata sig
    ) external nonReentrant {
        LC storage lc = _load(lcId);
        if (lc.state != State.Accepted) revert InvalidState();
        if (block.timestamp > lc.expiry) revert Expired();
        if (docsRoot == bytes32(0)) revert InvalidRoot();
        if (documentCount == 0 || documentCount > MAX_DOCUMENTS) revert InvalidDocumentCount();
        if (disclosed.length > MAX_DISCLOSED) revert TooManyDisclosures();

        bytes32 disclosureHash = keccak256(abi.encode(disclosed));
        bytes32 payloadHash = keccak256(abi.encode(lcId, docsRoot, documentCount, disclosureHash));
        address signer = _resolveSigner(sig, actionDigest(ACTION_PRESENT, lcId, payloadHash));
        if (signer != lc.beneficiary) revert NotRole();

        for (uint256 i = 0; i < disclosed.length; i++) {
            DocumentDisclosure calldata d = disclosed[i];
            if (d.treeSize != documentCount) revert InvalidTreeSize();
            if (d.index >= documentCount) revert InvalidIndex();
            if (d.proof.length > 32) revert InvalidProof();
            if (d.contentHash == bytes32(0)) revert InvalidContentHash();
            if (d.docType > uint8(DocType.Other)) revert InvalidDocType();
            if (d.issuerRole > uint8(IssuerRole.ThirdParty)) revert InvalidIssuerRole();
            if (d.issuedAt > block.timestamp) revert InvalidIssuedAt();

            for (uint256 j = i + 1; j < disclosed.length; j++) {
                if (disclosed[j].index == d.index) revert DuplicateDocument();
            }

            bytes32 leaf = Merkle.leafHash(
                lcId, d.index, d.treeSize, d.docType, d.contentHash, d.issuerRole, d.issuedAt
            );
            if (!Merkle.verify(docsRoot, leaf, d.proof)) revert InvalidProof();
        }

        lc.state = State.Presented;
        lc.docsRoot = docsRoot;
        lc.documentCount = documentCount;
        lc.disclosedCount = uint32(disclosed.length);
        lc.presentedAt = uint64(block.timestamp);
        lc.decisionDeadline = uint64(block.timestamp) + DECISION_WINDOW;
        if (lc.decisionDeadline >= lc.arbitrationDeadline) revert InvalidDeadline();

        _writeReceipt(lcId, "PRES", _stateCode(State.Presented), lc.amount, docsRoot);

        emit DocumentsPresented(
            lcId, lc.beneficiary, docsRoot, documentCount, uint32(disclosed.length), disclosureHash
        );
        for (uint256 i = 0; i < disclosed.length; i++) {
            emit DocumentVerified(
                lcId,
                disclosed[i].index,
                disclosed[i].contentHash,
                disclosed[i].docType,
                disclosed[i].issuerRole,
                disclosed[i].issuedAt
            );
        }
    }

    // ---------------------------------------------------------------------
    // Bank approvals and settlement
    // ---------------------------------------------------------------------

    function approveDocuments(uint64 lcId, PQSignature calldata sig) external nonReentrant {
        LC storage lc = _load(lcId);
        if (lc.state != State.Presented) revert InvalidState();
        if (block.timestamp > lc.decisionDeadline) revert DeadlinePassed();

        bytes32 payloadHash = keccak256(abi.encode(lcId, lc.docsRoot, uint8(1)));
        address signer = _resolveSigner(sig, actionDigest(ACTION_APPROVE, lcId, payloadHash));

        uint8 bankRole;
        if (signer == lc.issuingBank) {
            if (lc.issuingApproved) revert AlreadyApproved();
            lc.issuingApproved = true;
            bankRole = 1;
        } else if (signer == lc.advisingBank) {
            if (lc.advisingApproved) revert AlreadyApproved();
            lc.advisingApproved = true;
            bankRole = 2;
        } else {
            revert NotRole();
        }

        _writeReceipt(lcId, "APPR", _stateCode(State.Presented), lc.amount, lc.docsRoot);
        emit DocumentsApproved(lcId, signer, bankRole);

        if (lc.issuingApproved && lc.advisingApproved) {
            _settle(lcId, SettleTrigger.BothApproved, "SETL", lc.docsRoot);
        }
    }

    // ---------------------------------------------------------------------
    // Discrepancy and arbitration
    // ---------------------------------------------------------------------

    function raiseDiscrepancy(uint64 lcId, bytes32 reasonHash, PQSignature calldata sig)
        external
        nonReentrant
    {
        LC storage lc = _load(lcId);
        if (lc.state != State.Presented) revert InvalidState();
        if (block.timestamp > lc.decisionDeadline) revert DeadlinePassed();
        if (reasonHash == bytes32(0)) revert InvalidReason();

        bytes32 payloadHash = keccak256(abi.encode(lcId, lc.docsRoot, reasonHash));
        address signer = _resolveSigner(sig, actionDigest(ACTION_DISCREPANCY, lcId, payloadHash));

        if (signer == lc.issuingBank) {
            if (lc.issuingApproved) revert AlreadyApproved();
        } else if (signer == lc.advisingBank) {
            if (lc.advisingApproved) revert AlreadyApproved();
        } else {
            revert NotRole();
        }

        lc.state = State.Discrepant;
        lc.discrepancyBy = signer;
        lc.reasonHash = reasonHash;
        lc.discrepancyAt = uint64(block.timestamp);

        _writeReceipt(lcId, "DISC", _stateCode(State.Discrepant), lc.amount, reasonHash);
        emit DiscrepancyRaised(lcId, signer, reasonHash);
    }

    function resolveDiscrepancy(
        uint64 lcId,
        Outcome outcome,
        bytes32 resolutionHash,
        PQSignature calldata sig
    ) external nonReentrant {
        LC storage lc = _load(lcId);
        if (lc.state != State.Discrepant) revert InvalidState();
        if (block.timestamp > lc.arbitrationDeadline) revert DeadlinePassed();
        if (resolutionHash == bytes32(0)) revert InvalidResolution();
        if (outcome != Outcome.Pay && outcome != Outcome.Refund) revert InvalidOutcome();

        bytes32 payloadHash =
            keccak256(abi.encode(lcId, lc.docsRoot, uint8(outcome), resolutionHash));
        address signer = _resolveSigner(sig, actionDigest(ACTION_RESOLVE, lcId, payloadHash));
        if (signer != lc.arbitrator) revert NotRole();

        lc.resolutionHash = resolutionHash;

        if (outcome == Outcome.Pay) {
            _settle(lcId, SettleTrigger.ArbitrationPay, "RESL", resolutionHash);
        } else {
            _refund(lcId, RefundTrigger.ArbitrationRefund, "RESL", resolutionHash);
        }

        emit DiscrepancyResolved(lcId, signer, uint8(outcome), resolutionHash);
    }

    // ---------------------------------------------------------------------
    // Liveness
    // ---------------------------------------------------------------------

    function claimExpiry(uint64 lcId) external nonReentrant {
        LC storage lc = _load(lcId);
        if (lc.state != State.Created && lc.state != State.Accepted) revert InvalidState();
        if (block.timestamp <= lc.expiry) revert DeadlineNotPassed();
        _refund(lcId, RefundTrigger.Expiry, "EXPR", bytes32(0));
    }

    function claimBankSilence(uint64 lcId) external nonReentrant {
        LC storage lc = _load(lcId);
        if (lc.state != State.Presented) revert InvalidState();
        if (block.timestamp <= lc.decisionDeadline) revert DeadlineNotPassed();
        _settle(lcId, SettleTrigger.BankSilence, "SILN", lc.docsRoot);
    }

    function claimArbitrationTimeout(uint64 lcId) external nonReentrant {
        LC storage lc = _load(lcId);
        if (lc.state != State.Discrepant) revert InvalidState();
        if (block.timestamp <= lc.arbitrationDeadline) revert DeadlineNotPassed();
        _refund(lcId, RefundTrigger.ArbitrationTimeout, "TOUT", bytes32(0));
    }

    // ---------------------------------------------------------------------
    // Internal settlement / refund
    // ---------------------------------------------------------------------

    function _settle(uint64 lcId, SettleTrigger trigger, bytes4 eventCode, bytes32 contextRoot)
        private
    {
        LC storage lc = _lcs[lcId];
        if (lc.state != State.Presented && lc.state != State.Discrepant) revert InvalidState();

        uint256 amount = lc.amount;
        address beneficiary = lc.beneficiary;
        bytes32 docsRoot = lc.docsRoot;

        lc.state = State.Settled;
        lc.settledAt = uint64(block.timestamp);

        uint256 before = _fUsd.balanceOf(beneficiary);
        _fUsd.safeTransfer(beneficiary, amount);
        if (_fUsd.balanceOf(beneficiary) - before != amount) revert InvalidTransfer();

        _writeReceipt(lcId, eventCode, _stateCode(State.Settled), amount, contextRoot);

        emit LCSettled(lcId, beneficiary, amount, docsRoot, uint8(trigger));
    }

    function _refund(uint64 lcId, RefundTrigger trigger, bytes4 eventCode, bytes32 contextRoot)
        private
    {
        LC storage lc = _lcs[lcId];
        if (lc.state != State.Created && lc.state != State.Accepted && lc.state != State.Discrepant)
        {
            revert InvalidState();
        }

        uint256 amount = lc.amount;
        address applicant = lc.applicant;

        lc.state = State.Refunded;
        lc.settledAt = 0;

        uint256 before = _fUsd.balanceOf(applicant);
        _fUsd.safeTransfer(applicant, amount);
        if (_fUsd.balanceOf(applicant) - before != amount) revert InvalidTransfer();

        _writeReceipt(lcId, eventCode, _stateCode(State.Refunded), amount, contextRoot);

        emit LCRefunded(lcId, applicant, amount, uint8(trigger));
    }

    // ---------------------------------------------------------------------
    // Receipt writing
    // ---------------------------------------------------------------------

    function _writeReceipt(
        uint64 lcId,
        bytes4 eventCode,
        uint8 stateCode,
        uint256 amount,
        bytes32 contextRoot
    ) private {
        string memory note = Receipts.buildNote(
            lcId, eventCode, stateCode, amount, contextRoot, uint64(block.timestamp)
        );
        if (!Receipts.validateNote(bytes(note))) revert InvalidNote();

        bytes memory payload = bytes.concat(bytes('{"record":{"note":"'), bytes(note), bytes('"}}'));

        bytes memory result =
            ICrossVM(_crossVm).executeCrossVMCall(TARGET_VM_NATIVE, _receiptsTarget, payload);
        if (result.length == 0) revert ReceiptFailed();

        emit ReceiptAnchored(lcId, eventCode, keccak256(bytes(note)), note);
    }

    // ---------------------------------------------------------------------
    // Signature helpers
    // ---------------------------------------------------------------------

    function _resolveSigner(PQSignature calldata sig, bytes32 digest)
        private
        view
        returns (address signer)
    {
        if (sig.pubkey.length != ML_DSA_87_PUBKEY_LENGTH) revert InvalidPubkey();
        if (sig.signature.length != ML_DSA_87_SIG_LENGTH) revert InvalidSignature();

        bytes32 pubkeyHash = keccak256(sig.pubkey);
        if (pubkeyHash == 0) revert InvalidPubkey();

        signer = _keyOwner[pubkeyHash];
        if (signer == address(0)) revert KeyNotRegistered();

        if (!IQorePQC(_pqcVerify).pqcVerify(sig.pubkey, sig.signature, abi.encodePacked(digest))) {
            revert InvalidSignature();
        }
    }

    // ---------------------------------------------------------------------
    // Digest builders
    // ---------------------------------------------------------------------

    function actionDigest(bytes32 action, uint64 lcId, bytes32 payloadHash)
        public
        view
        returns (bytes32)
    {
        return keccak256(
            abi.encode(ACTION_DOMAIN, block.chainid, address(this), action, lcId, payloadHash)
        );
    }

    function digestCreate(CreateRequest calldata req) external view returns (bytes32) {
        return actionDigest(ACTION_CREATE, 0, _createPayloadHash(req));
    }

    function digestAccept(uint64 lcId) external view returns (bytes32) {
        LC storage lc = _load(lcId);
        return actionDigest(ACTION_ACCEPT, lcId, keccak256(abi.encode(lcId, lc.beneficiary)));
    }

    function digestPresent(
        uint64 lcId,
        bytes32 docsRoot,
        uint32 documentCount,
        DocumentDisclosure[] calldata disclosed
    ) external view returns (bytes32) {
        bytes32 disclosureHash = keccak256(abi.encode(disclosed));
        return actionDigest(
            ACTION_PRESENT,
            lcId,
            keccak256(abi.encode(lcId, docsRoot, documentCount, disclosureHash))
        );
    }

    function digestApprove(uint64 lcId) external view returns (bytes32) {
        LC storage lc = _load(lcId);
        return
            actionDigest(ACTION_APPROVE, lcId, keccak256(abi.encode(lcId, lc.docsRoot, uint8(1))));
    }

    function digestDiscrepancy(uint64 lcId, bytes32 reasonHash) external view returns (bytes32) {
        LC storage lc = _load(lcId);
        return actionDigest(
            ACTION_DISCREPANCY, lcId, keccak256(abi.encode(lcId, lc.docsRoot, reasonHash))
        );
    }

    function digestResolve(uint64 lcId, Outcome outcome, bytes32 resolutionHash)
        external
        view
        returns (bytes32)
    {
        LC storage lc = _load(lcId);
        return actionDigest(
            ACTION_RESOLVE,
            lcId,
            keccak256(abi.encode(lcId, lc.docsRoot, uint8(outcome), resolutionHash))
        );
    }

    function digestKeyPossession(address account, bytes32 pubkeyHash, uint64 version)
        external
        view
        returns (bytes32)
    {
        return _keyPossessionDigest(account, pubkeyHash, version);
    }

    function digestKeyRotation(address account, bytes32 oldHash, bytes32 newHash, uint64 newVersion)
        external
        view
        returns (bytes32)
    {
        return _keyRotationDigest(account, oldHash, newHash, newVersion);
    }

    function _createPayloadHash(CreateRequest calldata req) private pure returns (bytes32) {
        return keccak256(
            abi.encode(
                req.applicant,
                req.beneficiary,
                req.issuingBank,
                req.advisingBank,
                req.arbitrator,
                req.amount,
                req.expiry,
                req.arbitrationDeadline,
                req.termsHash,
                req.nonce
            )
        );
    }

    function _keyPossessionDigest(address account, bytes32 pubkeyHash, uint64 version)
        private
        view
        returns (bytes32)
    {
        return keccak256(
            abi.encode(KEY_DOMAIN, block.chainid, address(this), account, pubkeyHash, version)
        );
    }

    function _keyRotationDigest(
        address account,
        bytes32 oldHash,
        bytes32 newHash,
        uint64 newVersion
    ) private view returns (bytes32) {
        return keccak256(
            abi.encode(
                ACTION_DOMAIN,
                block.chainid,
                address(this),
                ACTION_ROTATE_KEY,
                account,
                oldHash,
                newHash,
                newVersion
            )
        );
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function lcCount() external view returns (uint64) {
        return _nextLcId - 1;
    }

    function getLC(uint64 lcId) external view returns (LCView memory) {
        LC storage lc = _load(lcId);
        return LCView({
            id: lcId,
            applicant: lc.applicant,
            beneficiary: lc.beneficiary,
            issuingBank: lc.issuingBank,
            advisingBank: lc.advisingBank,
            arbitrator: lc.arbitrator,
            amount: lc.amount,
            createdAt: lc.createdAt,
            expiry: lc.expiry,
            arbitrationDeadline: lc.arbitrationDeadline,
            presentedAt: lc.presentedAt,
            decisionDeadline: lc.decisionDeadline,
            discrepancyAt: lc.discrepancyAt,
            settledAt: lc.settledAt,
            termsHash: lc.termsHash,
            docsRoot: lc.docsRoot,
            reasonHash: lc.reasonHash,
            resolutionHash: lc.resolutionHash,
            discrepancyBy: lc.discrepancyBy,
            state: uint8(lc.state),
            issuingApproved: lc.issuingApproved,
            advisingApproved: lc.advisingApproved,
            documentCount: lc.documentCount,
            disclosedCount: lc.disclosedCount
        });
    }

    // ---------------------------------------------------------------------
    // Internal helpers
    // ---------------------------------------------------------------------

    function _load(uint64 lcId) private view returns (LC storage lc) {
        if (lcId == 0 || lcId >= _nextLcId) revert LCNotFound();
        lc = _lcs[lcId];
        if (lc.state == State.None) revert LCNotFound();
    }

    function _checkDistinctRoles(CreateRequest calldata req) private pure {
        address[5] memory roles =
            [req.applicant, req.beneficiary, req.issuingBank, req.advisingBank, req.arbitrator];
        for (uint256 i = 0; i < 5; i++) {
            if (roles[i] == address(0)) revert ZeroAddress();
            for (uint256 j = i + 1; j < 5; j++) {
                if (roles[i] == roles[j]) revert DuplicateRole();
            }
        }
    }

    function _stateCode(State state) private pure returns (uint8) {
        if (state == State.Created) return uint8(bytes1("C"));
        if (state == State.Accepted) return uint8(bytes1("A"));
        if (state == State.Presented) return uint8(bytes1("P"));
        if (state == State.Discrepant) return uint8(bytes1("D"));
        if (state == State.Settled) return uint8(bytes1("S"));
        if (state == State.Refunded) return uint8(bytes1("R"));
        revert InvalidState();
    }
}
