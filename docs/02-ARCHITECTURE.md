# 02 — System Architecture

**Scope:** the on-chain contract, the QoreChain precompiles it depends on, the Native
receipt contract, the Next.js app, and the two-lane verifier.

---

## 1. Design principles

1. **One enforceable object.** An LC is one struct in one immutable contract. Funds,
   state, approvals, and the receipt call live in the same transaction boundary.
2. **No admin.** There is no owner, pause, upgrade, or governance function. The rules
   cannot be changed after deployment.
3. **Signatures, not senders.** The EVM address that submits a transaction is a relayer.
   Authority comes from an ML-DSA-87 signature bound to the action and payload.
4. **Commit, then disclose.** The full document bundle is a Merkle root. Individual
   documents are disclosed only when needed and proven against the root.
5. **Two lanes, one transition.** Every state change writes a Native receipt in the same
   transaction. A receipt failure reverts the state change.
6. **Bounded liveness.** Every waiting state has a deterministic exit: expiry, bank
   silence, or arbitration timeout.
7. **Honest boundary.** The chain proves signatures and inclusion, not document truth.

---

## 2. Component map

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                              QoreChain Diana                                 │
│                                                                              │
│  EVM lane (chain ID 9800)                  Native lane                       │
│  ┌───────────────────────────────┐         ┌───────────────────────────────┐  │
│  │ LetterOfCredit.sol            │         │ qday-receipts (code 865)      │  │
│  │  - LC state machine           │         │  - record({note})             │  │
│  │  - fUSD escrow                │         │  - count / receipt / latest   │  │
│  │  - PQ key registry            │         └───────────────▲───────────────┘  │
│  │  - Merkle verification        │                         │                  │
│  └───────┬───────────────┬───────┘                         │                  │
│          │               │                                 │                  │
│          │ verify        │ executeCrossVMCall(1, target,   │                  │
│          ▼               ▼ payload)                        │                  │
│  ┌───────────────┐  ┌──────────────────────────────┐       │                  │
│  │ PQ precompiles│  │ CrossVM precompile 0x...0901 │───────┘                  │
│  │ 0x...0a01     │  │ selector 0x3c11078c          │                          │
│  │ 0x...0a02     │  └──────────────────────────────┘                          │
│  └───────────────┘                                                            │
└──────────────────────────────────────────────────────────────────────────────┘
                                   ▲
                                   │ reads / events / calldata
                                   │
┌──────────────────────────────────┴───────────────────────────────────────────┐
│ Qlarc web app (Next.js 15, dashboard/)                                      │
│  - Landing, dashboard, LC detail, verify, console                           │
│  - Server components read EVM + Native REST                                 │
│  - API routes prepare/submit demo actions                                   │
│  - Verifier reconstructs notes and re-checks signatures                     │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. On-chain components

### 3.1 `LetterOfCredit.sol`

The only production contract. Responsibilities:

- register and rotate ML-DSA-87 public keys per EVM address;
- create an LC, escrow fUSD, and fix five role addresses;
- accept, present documents, approve, dispute, resolve, and settle/refund;
- verify Merkle inclusion for disclosed documents;
- build and write the canonical Native receipt;
- enforce deadlines and liveness exits;
- emit self-contained events for the verifier.

It does **not**:

- store documents;
- judge document authenticity;
- hold native QOR;
- call WDT, Aegis, or arbitrary contracts;
- expose admin, pause, upgrade, or rescue functions.

### 3.2 `Merkle.sol`

Library with:

```solidity
function leafHash(bytes memory canonicalLeaf) internal pure returns (bytes32);
function leafNode(bytes32 leafHash) internal pure returns (bytes32);
function hashPair(bytes32 a, bytes32 b) internal pure returns (bytes32);
function verify(bytes32 root, bytes32 leaf, bytes32[] calldata proof) internal pure returns (bool);
```

Rules:

- `leafHash = keccak256(canonicalLeaf)`.
- `leafNode = keccak256(0x00 || leafHash)`.
- `hashPair = keccak256(0x01 || min(a,b) || max(a,b))`.
- Proof length ≤32; root != 0; leaf != 0.
- Sorted pairs make the proof order-independent; the canonical leaf binds the index and
  tree size to prevent duplicate-leaf ambiguity.

### 3.3 `Receipts.sol`

Library with:

```solidity
function buildNote(
    uint64 lcId,
    bytes4 eventCode,
    uint8 stateCode,
    uint256 amount,
    bytes32 contextRoot,
    uint64 timestamp
) internal pure returns (string memory);

function validateNote(bytes memory note) internal pure returns (bool);
```

Rules:

- prefix `QLARC1|`;
- exactly 7 fields separated by `|`;
- ASCII `[A-Za-z0-9|._-]` only;
- length ≤140 bytes;
- numeric fields have no leading zeros (except `0` itself);
- `root8` is 8 lowercase hex characters, or `00000000`;
- reverts with `NoteTooLong` if the result exceeds 140 bytes.

The exact format is in `04-ENCODING-AND-CRYPTO.md`.

### 3.4 Interfaces

```solidity
interface IQorePQC {
    function pqcVerify(
        bytes calldata pubkey,
        bytes calldata signature,
        bytes calldata message
    ) external view returns (bool);

    function pqcKeyStatus(address account)
        external
        view
        returns (
            bool registered,
            uint8 algorithmId,
            bytes memory pubkey,
            bool possessionProven
        );
}
```

> **Spike S2:** the selector `pqcKeyStatus(address)` is confirmed live on Diana. Its
> argument semantics (EVM address vs `qor1` vs public-key hash) remain unconfirmed. The
> hard dependency is `pqcVerify`, whose selector is also confirmed (`0xf52bde0a`).

```solidity
interface ICrossVM {
    function executeCrossVMCall(
        uint8 targetVm,
        string calldata target,
        bytes calldata payload
    ) external returns (bytes memory);
}
```

> **Spike S3:** confirm whether the return is raw bytes or ABI-encoded bytes, and
> whether a failed call returns empty, reverts, or returns an error code. The contract
> treats an empty return as failure and reverts. If the precompile reverts on failure,
> the effect is the same.

### 3.5 Constructor

```solidity
constructor(
    address pqcVerify,
    address crossVm,
    string memory receiptsTarget,
    address fUsd
)
```

All four are immutable. The constructor rejects zero addresses, an empty target, and a
target that does not start with `qor1`. The contract does not take `pqcKeyStatus` as a
constructor argument: its key registry uses a possession signature verified by
`pqcVerify`, which avoids depending on an unconfirmed address-mapping assumption. The web
app queries `pqcKeyStatus` directly for display.

---

## 4. Native components

### 4.1 `qday-receipts`

- Address: `qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8`
- Code: 865
- Execute: `{"record":{"note":"..."}}`
- Queries: `count`, `receipt`, `latest`
- Note limit: ~140 bytes
- Sender: the EVM contract's `qor1` address
- Workshop 3 explicitly invites Cross-VM track use.

Qlarc uses only `record`. It does not use `fail`, and it does not write anything that
contains confidential document data. The note contains the LC ID, event code, state,
amount, a short root prefix, and a timestamp.

### 4.2 Why a receipt on every transition

The receipt is not a log for convenience. It is the cross-VM half of the state change.
If the Native write fails, the EVM transition reverts. This gives a simple invariant:

> There is no LC state on the EVM lane without a matching public receipt on the Native
> lane.

The tradeoff is liveness: if the Native lane or `qday-receipts` is unavailable, LC
transitions cannot advance. This is deliberate for the hackathon and is documented as a
residual risk in `10-RISKS-AND-OPEN-QUESTIONS.md`. A production version could add a
receipt grace period, but that would weaken the atomicity claim and is out of scope.

---

## 5. Data model

### 5.1 LC struct

```solidity
enum State { None, Created, Accepted, Presented, Discrepant, Settled, Refunded }

struct LC {
    address applicant;          // 20
    address beneficiary;        // 20
    address issuingBank;        // 20
    address advisingBank;       // 20
    address arbitrator;         // 20
    uint64  createdAt;          // 8
    uint64  expiry;             // 8
    uint64  arbitrationDeadline;// 8
    uint64  presentedAt;        // 8
    uint64  decisionDeadline;   // 8
    uint64  discrepancyAt;      // 8
    uint64  settledAt;          // 8
    uint256 amount;             // 32
    bytes32 termsHash;          // 32
    bytes32 docsRoot;           // 32
    bytes32 reasonHash;         // 32
    bytes32 resolutionHash;     // 32
    address discrepancyBy;      // 20
    State   state;              // 1
    bool    issuingApproved;    // 1
    bool    advisingApproved;   // 1
    uint32  documentCount;      // 4
    uint32  disclosedCount;     // 4
}
```

Storage packing is an optimisation, not a requirement. Correctness first. The struct is
returned by `getLC` as a `LCView` with the same fields plus `id`.

### 5.2 Key registry

```solidity
struct PQKey {
    bytes32 pubkeyHash;   // keccak256(pubkey)
    uint64  version;      // 0 = unregistered, 1 after first registration
    uint64  registeredAt;
}

mapping(address account => PQKey) private _keys;
```

The contract never stores the full 2,592-byte public key. It stores its hash. Every
signed action supplies the full key; the contract checks the hash and calls the PQ
precompile.

### 5.3 LC storage and enumeration

```solidity
uint64 private _nextLcId = 1;
mapping(uint64 lcId => LC) private _lcs;
```

`lcCount()` returns `_nextLcId - 1`. IDs are sequential. The web app enumerates
`1..lcCount`; with five seeded LCs this is trivial. No on-chain array is needed.

---

## 6. State machine

```text
                 create (applicant + issuing bank)
        ┌──────────────────────────────────────────────┐
        │                                              ▼
      None                                          Created
                                                       │ accept (beneficiary)
                                                       ▼
                                                    Accepted
                                                       │ present (beneficiary)
                                                       ▼
                    approve (issuing) ───────────► Presented ◄──── approve (advising)
                                                       │
                              discrepancy (either bank)│
                                                       ▼
                                                  Discrepant
                                                       │ resolve (arbitrator)
                                      ┌────────────────┴────────────────┐
                                      ▼                                 ▼
                                   Settled                           Refunded
```

Liveness exits:

- `Created`/`Accepted` + `now > expiry` → `Refunded` via `claimExpiry`.
- `Presented` + `now > decisionDeadline` + no dispute → `Settled` via
  `claimBankSilence`.
- `Discrepant` + `now > arbitrationDeadline` → `Refunded` via
  `claimArbitrationTimeout`.

Terminal states never change. There is no path from `Settled` or `Refunded` to anything.

---

## 7. Happy-path sequence

```mermaid
sequenceDiagram
    autonumber
    participant A as Applicant
    participant IB as Issuing bank
    participant LC as LetterOfCredit
    participant PQ as PQ precompile
    participant B as Beneficiary
    participant AB as Advising bank
    participant X as CrossVM
    participant R as qday-receipts

    A->>LC: createLC(req, sigA, sigIB)
    LC->>PQ: verify(sigA, digestCreate)
    LC->>PQ: verify(sigIB, digestCreate)
    LC->>LC: pull fUSD, state = Created
    LC->>X: record(CREA note)
    X->>R: record({note})
    R-->>LC: non-empty
    LC-->>A: LCDCreated + ReceiptAnchored

    B->>LC: acceptLC(sigB)
    LC->>PQ: verify(sigB, digestAccept)
    LC->>LC: state = Accepted
    LC->>X: record(ACCP note)
    X->>R: record({note})

    B->>LC: presentDocuments(root, count, disclosures, sigB)
    LC->>PQ: verify(sigB, digestPresent)
    LC->>LC: verify each Merkle proof
    LC->>LC: state = Presented
    LC->>X: record(PRES note)
    X->>R: record({note})

    IB->>LC: approveDocuments(sigIB)
    LC->>PQ: verify(sigIB, digestApprove)
    LC->>LC: issuingApproved = true
    LC->>X: record(APPR note)

    AB->>LC: approveDocuments(sigAB)
    LC->>PQ: verify(sigAB, digestApprove)
    LC->>LC: advisingApproved = true
    LC->>LC: state = Settled
    LC->>B: transfer fUSD
    LC->>X: record(SETL note)
    X->>R: record({note})
    LC-->>AB: LCSettled + ReceiptAnchored
```

---

## 8. Discrepancy sequence

```mermaid
sequenceDiagram
    autonumber
    participant IB as Issuing bank
    participant LC as LetterOfCredit
    participant AR as Arbitrator
    participant A as Applicant
    participant B as Beneficiary
    participant X as CrossVM
    participant R as qday-receipts

    IB->>LC: raiseDiscrepancy(reasonHash, sigIB)
    LC->>LC: state = Discrepant
    LC->>X: record(DISC note)

    alt arbitrator resolves before deadline
        AR->>LC: resolveDiscrepancy(PAY, resolutionHash, sigAR)
        LC->>B: transfer fUSD
        LC->>LC: state = Settled
        LC->>X: record(RESL note)
    else deadline passes
        A->>LC: claimArbitrationTimeout()
        LC->>A: refund fUSD
        LC->>LC: state = Refunded
        LC->>X: record(TOUT note)
    end
```

---

## 9. Web app architecture

### 9.1 Routes

| Route | Type | Purpose |
|---|---|---|
| `/` | Server | Landing page, story, live stats, CTAs |
| `/dashboard` | Server + client | LC list, metrics, lane status, recent activity |
| `/lc/[id]` | Server + client | LC detail, documents, approvals, timeline, actions |
| `/verify` | Client | Input LC ID, run verification |
| `/verify/[id]` | Server + client | Shareable verification result |
| `/console` | Client | Demo role console (create/accept/present/approve/dispute/resolve) |
| `/docs` | Server | Architecture and honesty page (can reuse README sections) |

The template's `/login` is removed or repurposed as `/console`. There is no real auth;
roles are demo keys on testnet. Do not fake a login.

### 9.2 Modules

```text
dashboard/
├── app/
│   ├── page.tsx                     landing
│   ├── dashboard/page.tsx           overview
│   ├── lc/[id]/page.tsx             LC detail
│   ├── verify/page.tsx              verifier input
│   ├── verify/[id]/page.tsx         verifier result
│   ├── console/page.tsx             demo actions
│   └── api/
│       ├── lcs/route.ts             list + metrics
│       ├── lcs/[id]/route.ts        LC + events
│       ├── verify/[id]/route.ts     verification result
│       ├── receipts/[id]/route.ts   Native receipts
│       ├── actions/prepare/route.ts digest + payload
│       ├── actions/submit/route.ts  submit via demo relayer
│       └── demo/sign/route.ts       demo-only PQ signer
├── components/
│   ├── qlarc/                       brand + shared
│   ├── lc/                          LC-specific
│   ├── verify/                      verifier
│   └── ui/                          existing shadcn primitives
├── lib/
│   ├── qore.ts                      chain config, public client, explorer
│   ├── contract.ts                  ABI + address
│   ├── receipts.ts                  note build/parse
│   ├── merkle.ts                    leaf/proof helpers
│   ├── verifier.ts                  checks
│   ├── signer.ts                    server-only ML-DSA signer adapter
│   ├── format.ts                    amounts, dates, hashes
│   └── types.ts                     shared types
└── hooks/
    └── use-lc.ts                    client polling/subscription
```

### 9.3 Data flow

- **Reads:** server components call `getLC`, `lcCount`, and `eth_getLogs` through a
  `viem` public client. Native receipts are fetched through the `qday-receipts` query if
  available, or by scanning REST transactions from the LC's `qor1` address.
- **Writes:** the browser prepares an action payload, obtains a PQ signature (demo
  signer or uploaded signature), and posts to `/api/actions/submit`. The server relayer
  sends the EVM transaction. The relayer is permissionless; it cannot alter the signed
  payload.
- **Caching:** use Next.js `unstable_cache` with a 10-second revalidate for LC lists and
  a 5-second revalidate for a single LC. The chain is the source of truth; there is no
  database.
- **Live updates:** poll every 10 seconds on the LC detail page; use
  `router.refresh()` after a submitted action. Do not add a websocket dependency.

### 9.4 Demo signer

The hackathon demo needs five PQ keys and a relayer. The app includes a **demo-only**
server route that signs with test keys from `.env.local`. It is enabled only when
`DEMO_MODE=true` and refuses to run in production builds unless explicitly set. The UI
labels every such action `Demo signer · testnet only`.

In a real deployment, the role would sign in its own wallet or HSM; the relayer would
receive only the signature. The contract does not care who submits.

### 9.5 No backend database

The app reads the chain directly. This avoids a sync job and a second source of truth.
If the public RPC is rate-limited, add a server-side cache, not a database. The verifier
must always be able to re-fetch the raw data.

---

## 10. Trust boundaries

| Boundary | Trusted for | Not trusted for | Mitigation |
|---|---|---|---|
| PQ precompile | Signature validity, key status | Identity of a real bank | Off-chain legal/KYC; UI labels |
| CrossVM precompile | Delivering the payload to the allowlisted target | Target correctness | Target is immutable and allowlisted |
| `qday-receipts` | Storing the note | Note truth | Note is compared to EVM event |
| EVM RPC | Reads, logs, calldata | Availability | Retry, second RPC optional |
| Native REST | Receipt transactions | EVM state | Cross-check both lanes |
| Web app | Presentation | Custody | No private keys client-side; contract enforces |
| Demo relayer | Paying gas | Authority | Cannot alter signed payload |
| Off-chain documents | Content | Inclusion/genuineness | Merkle proof + explicit disclaimer |

The contract trusts the two precompiles and fUSD. If the PQ precompile is compromised,
signature security is lost. If CrossVM is compromised, receipts are not trustworthy.
These are QoreChain-level trust assumptions, stated in the README.

---

## 11. Security and failure behaviour

### 11.1 Reentrancy

- `nonReentrant` on every external state-changing function.
- State is set before token transfers and the CrossVM call.
- fUSD is a known ERC20; the contract still uses `SafeERC20` and exact balance deltas.
- A reentrant token that calls back into the LC hits the guard and reverts.

### 11.2 Token edge cases

- Fee-on-transfer funding: contract measures the balance delta and requires exactly
  `amount`; otherwise reverts `InvalidTransfer`.
- Fee-on-transfer payout: contract measures the beneficiary delta and requires exactly
  `amount`; otherwise reverts.
- Rebasing tokens are out of scope; fUSD is not rebasing.
- A blocked beneficiary (USDC-style) is out of scope for fUSD; if the transfer fails,
  the transaction reverts and the state remains.

### 11.3 Receipt failure

- Empty CrossVM return → `ReceiptFailed` → whole transaction reverts.
- Note >140 bytes → `NoteTooLong` before the call.
- Invalid JSON characters → prevented by the canonical charset.
- Native target unavailable → transition reverts; retry later.

### 11.4 Deadline edges

- `expiry`: acceptance and presentation require `block.timestamp <= expiry`.
- `decisionDeadline = presentedAt + 5 days`; approvals and discrepancy require
  `block.timestamp <= decisionDeadline`.
- `arbitrationDeadline`: resolution requires `block.timestamp <= arbitrationDeadline`;
  timeout requires `block.timestamp > arbitrationDeadline`.
- `claimExpiry` requires `block.timestamp > expiry`.
- Exact-boundary tests are mandatory.

### 11.5 Signature replay

- Digest includes domain, chain ID, contract address, action, LC ID, and payload hash.
- State transitions prevent reuse (e.g., an approval cannot be applied twice).
- Key rotation includes the old key hash and the new key hash.
- No nonce is needed because each action is single-use by state; this is documented and
  tested with a replay attempt.

### 11.6 Griefing

- Anyone can call liveness functions, but the outcome is fixed and funds go to the
  entitled party. There is no reward and no attacker benefit.
- A relayer can submit a valid signed action; it cannot change the payload.
- A bank can stall until the decision deadline, then the beneficiary can settle by
  silence. A bank cannot stall forever.

---

## 12. Deployment topology

```text
Diana EVM RPC ──► LetterOfCredit (immutable)
Diana Native REST ──► qday-receipts
Vercel / local Next.js ──► reads both, demo relayer writes EVM
Explorer ──► contract, txs, receipts
```

- No proxy, no separate registry, no settlement contract, no arbitration contract.
- One deployment per network. The address is recorded in `deployments/testnet.json`.
- The web app reads `NEXT_PUBLIC_LC_ADDRESS`; it never deploys from the browser.
- The demo relayer key is server-only and rotated after the hackathon.

---

## 13. Why this architecture wins the Cross-VM track

- It uses **both** QoreChain lanes for the core product, not as a gimmick.
- It uses the **PQ precompile** for every role action, not just a checkbox.
- It uses **CrossVM** on every state transition, with a canonical payload that a judge
  can inspect.
- It uses an **allowlisted** Native contract exactly as intended.
- It keeps the contract surface small enough to audit in a week.
- It makes the cross-VM receipt **atomic with settlement**, which is a stronger claim
  than "we also wrote a hash somewhere."

---

## 14. Architecture decisions and rejected alternatives

| Decision | Why | Rejected alternative |
|---|---|---|
| One contract | Atomic state + funds + receipt; simpler audit | Separate registry/settlement/arbitration contracts |
| Five roles | Real LC minimum; enough for multi-party demo | Adding document checker, courier, insurer |
| Six states | Covers happy path + dispute + terminal | Adding Approved/Paid/Closed variants |
| Both banks approve | Prevents one bank from moving funds | Single bank or oracle approval |
| Second approval settles | No extra `settle` tx that can be censored | Separate settlement step |
| Mandatory receipt | Strong two-lane invariant | Best-effort receipt with retry |
| Merkle root + selective disclosure | Privacy + provable inclusion | Full documents on-chain or one hash only |
| fUSD only | Simple, 6 decimals, faucet available | Multi-token or native QOR |
| No admin | Immutability is the security story | Pause/recovery key |
| Demo relayer | Smooth UX; contract still enforces signatures | Browser wallet + PQ plugin |

---

## 15. Open architecture questions

1. Does `pqcKeyStatus` return the public key, and is it keyed by EVM address? (S2)
2. Does CrossVM return raw bytes or ABI-encoded bytes on success? (S3)
3. Does `qday-receipts` expose a per-sender receipt index, or must the verifier scan
   transactions? (S4)
4. Is the LC contract's `qor1` address derivable from its EVM address with bech32, or
   does it need a registry? (S4)
5. Does the explorer support contract source verification for custom chains? (G3)

Each answer goes into `10-RISKS-AND-OPEN-QUESTIONS.md` with the date, command, and
result. No silent assumptions.
