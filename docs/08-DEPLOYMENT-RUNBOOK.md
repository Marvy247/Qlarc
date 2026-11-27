# 08 — Deployment Runbook

**Network:** QoreChain Diana testnet
**EVM chain ID:** 9800
**Deadline for a working deployment:** end of Day 2 (28 November 2026)
**Rule:** no mainnet, no real funds, no private keys in git.

---

## 1. Prerequisites

### 1.1 Accounts

| Account | Purpose | Needs QOR gas? | Needs fUSD? |
|---|---|---:|---:|
| Deployer / relayer | Deploy contract, submit LC transactions | yes | no |
| Applicant | Create LCs, fund escrow | yes (for key registration) | yes |
| Beneficiary | Accept, present | yes (for key registration) | no |
| Issuing bank | Co-create, approve, dispute | yes (for key registration) | no |
| Advising bank | Approve, dispute | yes (for key registration) | no |
| Arbitrator | Resolve | yes (for key registration) | no |

The relayer can submit every LC action; it cannot authorise anything. Each role only needs
enough QOR to register its PQ key (and optionally sign its own actions). The deployer can
send 0.5–1 QOR to each role.

### 1.2 Faucet and fUSD

1. Open `https://dashboard.qorechain.io/faucet`.
2. Fund the deployer and the five role addresses with testnet QOR.
3. Fund the applicant with fUSD (the faucet gives 1,000 fUSD).
4. Convert the bank-denom fUSD to the ERC20 at
   `0x97143B771D34ddb9130b807b135Ae675A5a963CA` using `MsgConvertCoin` in the
   dashboard or the QoreChain CLI.
5. Verify:

```bash
cast call 0x97143B771D34ddb9130b807b135Ae675A5a963CA \
  "balanceOf(address)(uint256)" "$APPLICANT" \
  --rpc-url "$QORE_EVM_RPC"
```

The faucet needs a signed-in dashboard session, so this step is manual. The drip arrives
as the **bank denom** `erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA`
(`/cosmos/bank/v1beta1/balances/{qor1}`), and the ERC-20 contract still reports `0` until
step 4 converts it — a bank balance that shows 1,000 fUSD with `balanceOf == 0` is the
pre-conversion state, not a bug. Convert before seeding, and check the recipient: the
conversion credits the ERC-20 balance of whichever address it targets.

The seed budget is **930 fUSD**:

| LC | Amount (fUSD) | State |
|---|---:|---|
| 1 | 500.00 | Settled |
| 2 | 200.00 | Presented |
| 3 | 100.00 | Accepted |
| 4 | 100.00 | Discrepant |
| 5 | 30.00 | Created |
| **Total** | **930.00** | |

A single 1,000 fUSD drip leaves 70 fUSD spare, which is not enough for an optional LC6
refund (that scenario needs its own faucet drip). The current Diana deployment seeded the
five LCs above.

### 1.3 Tooling

- Foundry (`forge`, `cast`, `anvil`)
- Node 20+
- `jq`
- The `tools/pq-signer` CLI (ML-DSA-87 keygen/sign)
- A QoreChain explorer account (optional, for source verification)

### 1.4 Environment

Root `.env` (gitignored):

```bash
QORE_EVM_RPC=https://evm-testnet.qore.host
QORE_REST=https://api-testnet.qore.host
QORE_CHAIN_ID=9800
QORE_EXPLORER=https://explore.qore.network

DEPLOYER_PRIVATE_KEY=0x...
APPLICANT_PRIVATE_KEY=0x...
BENEFICIARY_PRIVATE_KEY=0x...
ISSUING_PRIVATE_KEY=0x...
ADVISING_PRIVATE_KEY=0x...
ARBITRATOR_PRIVATE_KEY=0x...

PQC_VERIFY=0x0000000000000000000000000000000000000a01
CROSS_VM=0x0000000000000000000000000000000000000901
RECEIPTS_TARGET=qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8
FUSD=0x97143B771D34ddb9130b807b135Ae675A5a963CA
```

`dashboard/.env.local` (gitignored):

```bash
NEXT_PUBLIC_QORE_EVM_RPC=https://evm-testnet.qore.host
NEXT_PUBLIC_QORE_REST=https://api-testnet.qore.host
NEXT_PUBLIC_CHAIN_ID=9800
NEXT_PUBLIC_LC_ADDRESS=0x...
NEXT_PUBLIC_RECEIPTS_TARGET=qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8
NEXT_PUBLIC_EXPLORER_BASE=https://explore.qore.network
NEXT_PUBLIC_EXPLORER_TX_PATH=/tx/{hash}
NEXT_PUBLIC_EXPLORER_ADDRESS_PATH=/address/{address}
QORE_EVM_RPC=https://evm-testnet.qore.host
QORE_REST=https://api-testnet.qore.host
DEMO_MODE=true
DEMO_RELAYER_PRIVATE_KEY=0x...
DEMO_APPLICANT_PQ_PRIVATE_KEY=...
DEMO_BENEFICIARY_PQ_PRIVATE_KEY=...
DEMO_ISSUING_PQ_PRIVATE_KEY=...
DEMO_ADVISING_PQ_PRIVATE_KEY=...
DEMO_ARBITRATOR_PQ_PRIVATE_KEY=...
```

Never commit either file. `.env.example` contains placeholders only.

---

## 2. Preflight

Run every command from the repository root.

```bash
# 1. Chain
cast chain-id --rpc-url "$QORE_EVM_RPC"          # 9800
cast block-number --rpc-url "$QORE_EVM_RPC"
cast balance "$DEPLOYER" --rpc-url "$QORE_EVM_RPC"

# 2. Native REST
curl -s "$QORE_REST/cosmos/base/tendermint/v1beta1/blocks/latest" | jq '.block.header.height'

# 3. fUSD
cast call "$FUSD" "balanceOf(address)(uint256)" "$APPLICANT" --rpc-url "$QORE_EVM_RPC"
cast call "$FUSD" "decimals()(uint8)" --rpc-url "$QORE_EVM_RPC"   # 6

# 4. Build
forge build
forge test -vvv
```

### 2.1 Precompile checks

The PQ and CrossVM precompiles are active on testnet only, and they are **node-side and
stateless**: `/cosmos/evm/vm/v1/params` lists them under `active_static_precompiles`, but
nothing is deployed at their addresses. A forge fork cannot execute them, so `extcodesize`
is 0 and a forked call returns empty data. Probe the live RPC instead:

```bash
node tools/e2e/probe.mjs
# optional: assert a known account's key
PQ_PROBE_ADDRESS="$DEPLOYER" node tools/e2e/probe.mjs
```

It checks chain ID 9800, that `pqcKeyStatus(address)` decodes as
`(bool, uint8, bytes, bool)` and is keyed by EVM address, that `pqcVerify` answers `false`
for malformed input without reverting, and that CrossVM rejects an unknown selector (which
proves the node serves it, unlike a codeless address). Do not deploy until every probe
passes.

Before the first EVM transaction, the sending account also needs a registered ML-DSA-87
key and a **live EVM window** (`MsgOpenEVMWindow`, signed hybrid on the native lane). Two
bounds matter for deployment:

- a window narrowed with `allowedTargets` or `nativeOnly` **refuses contract creation**, so
the deployer needs an unrestricted window for its three CREATEs;
- `maxValue` bounds value plus the maximum fee of every admitted transaction, in uqor, and
  opening a window advances the EVM nonce — read the nonce after opening it.

If a check fails:

- confirm the target is the allowlisted `qday-receipts`;
- reopen the window with more blocks/transactions/value rather than widening what the
  contract may call;
- wait and retry; do not deploy a contract that silently skips the receipt.

Record the results in `docs/10-RISKS-AND-OPEN-QUESTIONS.md` with the date and command.

### 2.2 PQ keys

Generate five ML-DSA-87 keypairs. The private keys go to `.secrets/` (gitignored); the
public keys and signatures go to `fixtures/`.

```bash
mkdir -p .secrets fixtures/keys fixtures/signatures

npx tsx tools/pq-signer/cli.ts keygen --role applicant   --private .secrets/applicant.key   --public fixtures/keys/applicant.pub
npx tsx tools/pq-signer/cli.ts keygen --role beneficiary --private .secrets/beneficiary.key --public fixtures/keys/beneficiary.pub
npx tsx tools/pq-signer/cli.ts keygen --role issuing     --private .secrets/issuing.key     --public fixtures/keys/issuing.pub
npx tsx tools/pq-signer/cli.ts keygen --role advising    --private .secrets/advising.key    --public fixtures/keys/advising.pub
npx tsx tools/pq-signer/cli.ts keygen --role arbitrator  --private .secrets/arbitrator.key  --public fixtures/keys/arbitrator.pub
```

Check lengths:

```bash
wc -c fixtures/keys/*.pub    # 2592 bytes each (binary or hex; the CLI documents which)
```

The CLI must output raw bytes or a hex string with a documented conversion. The contract
expects raw `bytes` of length 2,592.

---

## 3. Deploy the contract

### 3.1 Constructor

```solidity
constructor(
    address pqcVerify,       // 0x...0a01
    address crossVm,         // 0x...0901
    string memory receiptsTarget, // qor1...
    address fUsd             // 0x9714...
)
```

### 3.2 Script

`script/Deploy.s.sol`:

```solidity
contract Deploy is Script {
    function run() external returns (LetterOfCredit lc) {
        address pqc = vm.envAddress("PQC_VERIFY");
        address xvm = vm.envAddress("CROSS_VM");
        string memory target = vm.envString("RECEIPTS_TARGET");
        address fusd = vm.envAddress("FUSD");

        vm.startBroadcast(vm.envUint("DEPLOYER_PRIVATE_KEY"));
        lc = new LetterOfCredit(pqc, xvm, target, fusd);
        vm.stopBroadcast();

        console2.log("LetterOfCredit", address(lc));
    }
}
```

`Merkle` and `Receipts` are **linked libraries**: with the optimizer at `runs = 200`, the LC
runtime is 26,507 bytes and Diana refuses it with `max code size exceeded` (EIP-170 limit
24,576). Linking brings the LC to 21,455 bytes (margin 3,121), `Merkle` to 1,556 and
`Receipts` to 3,827. Foundry deploys and links them automatically, so the broadcast is
**three** transactions: `Merkle`, `Receipts`, `LetterOfCredit`.

Simulate first (works with an unfunded deployer), then broadcast:

```bash
forge script script/Deploy.s.sol:Deploy --rpc-url "$QORE_EVM_RPC"

forge script script/Deploy.s.sol:Deploy \
  --rpc-url "$QORE_EVM_RPC" \
  --broadcast \
  --slow
```

The dry run reports the gas total: about **7.9M gas**, i.e. ~1.6 QOR at 200 gwei. Fund the
deployer with at least 2 QOR and open its window with `maxTxs >= 3`.

If the explorer supports verification:

```bash
forge verify-contract "$LC" src/LetterOfCredit.sol:LetterOfCredit \
  --chain-id 9800 \
  --constructor-args $(cast abi-encode "constructor(address,address,string,address)" \
    "$PQC_VERIFY" "$CROSS_VM" "$RECEIPTS_TARGET" "$FUSD") \
  --verifier-url "$QORE_EXPLORER/api" \
  --verifier etherscan
```

If verification is not supported, publish the source and compiler settings in the README
and link the explorer address. Do not claim "verified" if it is not.

### 3.3 Post-deploy checks

```bash
cast code "$LC" --rpc-url "$QORE_EVM_RPC" | head -c 20   # 0x...
cast call "$LC" "lcCount()(uint64)" --rpc-url "$QORE_EVM_RPC"   # 0
cast call "$LC" "pqcVerify()(address)" --rpc-url "$QORE_EVM_RPC"
cast call "$LC" "crossVm()(address)" --rpc-url "$QORE_EVM_RPC"
cast call "$LC" "fUsd()(address)" --rpc-url "$QORE_EVM_RPC"
cast call "$LC" "receiptsTarget()(string)" --rpc-url "$QORE_EVM_RPC"
```

If the immutable getters are not in the ABI, add them before deployment. They are part of
the transparency story.

### 3.4 Derive the Native address

Use Spike S4's mapping. Default:

```bash
npx tsx tools/qor/evm-to-qor.ts "$LC"
# qor1...
```

Compare with a test receipt from `tools/spike/crossvm.ts`. Record `contractQor` in
`deployments/testnet.json`.

---

## 4. Register the five PQ keys

Each role registers its own key from its own EVM address. The possession signature is over
`digestKeyPossession(role, pubkeyHash, 0)`.

```bash
# 1. Compute the digest (contract view).
cast call "$LC" "digestKeyPossession(address,bytes32,uint64)(bytes32)" \
  "$APPLICANT" "$APPLICANT_PUBKEY_HASH" 0 --rpc-url "$QORE_EVM_RPC"

# 2. Sign the digest with the role's ML-DSA key.
npx tsx tools/pq-signer/cli.ts sign \
  --key .secrets/applicant.key \
  --digest 0x... \
  --out fixtures/signatures/applicant-possession.sig

# 3. Register from the applicant's EVM address.
cast send "$LC" "registerPQKey(bytes,bytes)" \
  "$APPLICANT_PUBKEY" "$APPLICANT_POSSESSION_SIG" \
  --private-key "$APPLICANT_PRIVATE_KEY" \
  --rpc-url "$QORE_EVM_RPC"

# 4. Verify.
cast call "$LC" "getKey(address)(bytes32,uint64,uint64)" "$APPLICANT" --rpc-url "$QORE_EVM_RPC"
```

Repeat for beneficiary, issuing bank, advising bank, and arbitrator. The public key hash
must be `keccak256(pubkey)`; the contract checks it.

If `registerPQKey` reverts:

| Error | Fix |
|---|---|
| `InvalidPubkey` | wrong length; use raw 2,592 bytes |
| `InvalidSignature` | wrong digest, wrong key, or wrong signature length (4,627) |
| `KeyInUse` | the public key is already registered to another address |
| `KeyAlreadyRegistered` | this address already has a key; use `rotatePQKey` |

Record each role's EVM address, public-key hash, and `qor1` address in
`deployments/testnet.json`.

---

## 5. Seed five LCs

### 5.1 Target states

| ID | Amount | State | What it demonstrates |
|---:|---:|---|---|
| 1 | 500.00 | Settled | Full happy path + Native receipt + fUSD transfer |
| 2 | 200.00 | Presented | Selective disclosure, awaiting bank decision |
| 3 | 100.00 | Accepted | Awaiting documents |
| 4 | 100.00 | Discrepant | Discrepancy + arbitration window |
| 5 | 30.00 | Created | Awaiting acceptance |

An optional LC6 (10.00 fUSD, `Refunded`) demonstrates `claimExpiry`, but it needs a second
faucet drip: the first 1,000 fUSD is already committed to the five LCs above.

### 5.2 Creation order

The applicant nonce is sequential, so create in this order:

1. LC1: create → accept → present → approve issuing → approve advising (settles).
2. LC2: create → accept → present (no approvals).
3. LC3: create → accept.
4. LC4: create → accept → present → raise discrepancy.
5. LC5: create only.
6. LC6 (optional, needs another drip): create with `expiry = now + 15 minutes`; wait;
   `claimExpiry`.

All of them can use the same five role addresses. The contract only requires distinct roles
within one LC.

### 5.3 Terms

Each LC has its own terms JSON and hash. Use `fixtures/terms/lc-<id>.json`:

```json
{"version":"QLARC-TERMS-1","applicant":"0x...","beneficiary":"0x...","issuingBank":"0x...","advisingBank":"0x...","arbitrator":"0x...","amount":"500000000","currency":"fUSD","expiry":1767225600,"arbitrationDeadline":1768435200,"goods":"500 solar inverters","incoterm":"CIF","documents":["COMM_INV","PACK_LIST","BILL_LADING"]}
```

Compute the hash:

```bash
npx tsx tools/pq-signer/cli.ts terms-hash --file fixtures/terms/lc-1.json
```

The JSON must be one line, exact key order, no trailing newline. The UI shows the hash and
the JSON; if they differ, the UI shows a red mismatch.

### 5.4 Documents

Use the three golden fixtures:

- `fixtures/docs/invoice.pdf` — `QLARC demo commercial invoice\n`
- `fixtures/docs/packing.pdf` — `QLARC demo packing list\n`
- `fixtures/docs/bol.pdf` — `QLARC demo bill of lading\n`

Their hashes and Merkle root are in `04-ENCODING-AND-CRYPTO.md`. For LC2, disclose the
invoice and bill of lading, lock the packing list. For LC1, disclose all three. For LC4,
disclose the invoice only; the discrepancy is about the missing bill of lading.

### 5.5 Seed script

Use `tools/e2e/seed.mjs` for testnet: it registers the five PQ keys, creates five LCs,
advances them to Created/Accepted/Presented/Discrepant/Settled, and writes
`deployments/testnet.json`. There is no `script/Seed.s.sol`; Foundry cannot sign ML-DSA-87.

Pseudo-flow:

```ts
for (const plan of plans) {
  const nonce = await lc.read.createNonce([applicant]);
  const termsHash = keccak256(stringToBytes(plan.termsJson));
  const req = { ...plan.req, termsHash, nonce };
  const digest = await lc.read.digestCreate([req]);
  const sigA = await signer.sign("applicant", digest);
  const sigIB = await signer.sign("issuing", digest);
  const hash = await lc.write.createLC([req, sigA, sigIB], { account: relayer });
  await waitForReceipt(hash);
  // accept, present, approve, dispute, claim as the plan requires
}
```

After each transaction, read `ReceiptAnchored` and verify the note against the expected
value. If a note is missing, stop the seed; do not continue with a partial state.

### 5.6 LC6 timing

Create LC6 with `expiry = now + 15 minutes`. Finish the other five, then:

```bash
# after expiry
cast send "$LC" "claimExpiry(uint64)" 6 --private-key "$DEPLOYER_PRIVATE_KEY" --rpc-url "$QORE_EVM_RPC"
```

If 15 minutes is too tight for the demo day, create LC6 earlier in the day and claim it
before recording. Do not use a past expiry at creation; the contract rejects it.

---

## 6. Record deployment artifacts

`deployments/testnet.json`:

```json
{
  "network": "qorechain-diana",
  "chainId": 9800,
  "evmRpc": "https://evm-testnet.qore.host",
  "nativeRest": "https://api-testnet.qore.host",
  "explorer": "https://explore.qore.network",
  "deployedAt": "2026-11-28T12:00:00Z",
  "deployer": "0x...",
  "contract": "0x...",
  "contractQor": "qor1...",
  "deploymentBlock": 123456,
  "fUsd": "0x97143B771D34ddb9130b807b135Ae675A5a963CA",
  "pqcVerify": "0x0000000000000000000000000000000000000a01",
  "crossVm": "0x0000000000000000000000000000000000000901",
  "receiptsTarget": "qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8",
  "roles": {
    "applicant":   { "evm": "0x...", "qor": "qor1...", "pubkeyHash": "0x...", "keyVersion": 1 },
    "beneficiary": { "evm": "0x...", "qor": "qor1...", "pubkeyHash": "0x...", "keyVersion": 1 },
    "issuing":     { "evm": "0x...", "qor": "qor1...", "pubkeyHash": "0x...", "keyVersion": 1 },
    "advising":    { "evm": "0x...", "qor": "qor1...", "pubkeyHash": "0x...", "keyVersion": 1 },
    "arbitrator":  { "evm": "0x...", "qor": "qor1...", "pubkeyHash": "0x...", "keyVersion": 1 }
  },
  "lcs": [
    {
      "id": 1,
      "state": "Settled",
      "amount": "500000000",
      "createTx": "0x...",
      "acceptTx": "0x...",
      "presentTx": "0x...",
      "approveIssuingTx": "0x...",
      "approveAdvisingTx": "0x...",
      "settleTx": "0x...",
      "receiptTxs": ["0x..."],
      "notes": ["QLARC1|1|CREA|C|500000000|...|..."],
      "verified": true
    }
  ],
  "seedVersion": 1
}
```

Rules:

- Every hash is a real testnet hash.
- `deploymentBlock` is the block the contract was created; the verifier uses it as the log
  scan start.
- `contractQor` is derived or recorded from Spike S4.
- Do not commit private keys, mnemonics, or `.secrets/`.
- If a value is unknown, use `null` and a `TODO`, not a fake string.

---

## 7. Verify the deployment

### 7.1 Contract views

```bash
cast call "$LC" "lcCount()(uint64)" --rpc-url "$QORE_EVM_RPC"          # 5
cast call "$LC" "getLC(uint64)(...)" 1 --rpc-url "$QORE_EVM_RPC"
```

Or open `/lc/1` in the dashboard, or `GET /api/lcs/1` for JSON.

### 7.2 Events

```bash
cast logs --address "$LC" --from-block "$DEPLOYMENT_BLOCK" --rpc-url "$QORE_EVM_RPC"
```

Check that each LC has the expected `ReceiptAnchored` events and no duplicate terminal
events.

### 7.3 Native receipts

Use the verifier at `/verify/1` (or `GET /api/verify/1`). It prints the notes, sender,
target, and tx hashes, and compares them to the EVM events field-for-field.

### 7.4 Web app

```bash
cd dashboard
cp .env.example .env.local
# fill the deployed address
npm run dev
```

Open `/dashboard`, `/lc/1`, `/verify/1`. Confirm:

- five (or six) LCs render;
- LC1 is Settled with a Native receipt;
- the verifier says `Verified on both lanes`;
- a tampered fixture says `Not verified`.

---

## 8. Rollback and incident response

There is no upgrade. If a bug is found:

1. Stop the demo; do not hide the bug.
2. Deploy a new contract with the fix.
3. Update `NEXT_PUBLIC_LC_ADDRESS` and `deployments/testnet.json`.
4. Move the old address to `deprecated` with a reason and timestamp.
5. Re-seed; keep the old LCs visible if they are still readable.
6. Record the incident in the README's "Known issues" section.

If a receipt fails:

- confirm the Native lane is producing blocks;
- confirm the target is still allowlisted and the payload is exact;
- confirm the note is ≤140 bytes and matches the canonical format;
- retry the same action; the state did not advance;
- if the lane is down, switch the demo to the local Anvil backup and label it `Local
  backup`, not `Diana`.

If a key is lost:

- the role cannot sign; the LC can still expire/refund or go to arbitration;
- there is no admin recovery; this is a documented limitation;
- rotate before the demo if possible; rotation requires the old key.

If the EVM window closes:

- wait for the next window; do not deploy a fallback that skips the precompile;
- keep the web app read-only and show `EVM window closed`.

---

## 9. Post-deployment checklist

- [ ] `cast chain-id` = 9800.
- [ ] Contract deployed; address in `deployments/testnet.json`.
- [ ] Constructor args match the intended precompiles, target, and fUSD.
- [ ] `lcCount()` = 0 before seeding.
- [ ] Five roles registered; `getKey` returns version 1.
- [ ] `contractQor` recorded and matches a Native receipt sender.
- [ ] LC1 settled; fUSD transfer and `SETL` receipt visible.
- [ ] LC2 presented; `PRES` receipt visible.
- [ ] LC3 accepted; `ACCP` receipt visible.
- [ ] LC4 discrepant; `DISC` receipt visible.
- [ ] LC5 created; `CREA` receipt visible.
- [ ] LC6 refunded (optional); `EXPR` receipt visible.
- [ ] All notes ≤140 bytes; all `ReceiptAnchored` hashes match.
- [ ] Explorer links resolve.
- [ ] Web app reads all LCs.
- [ ] Verifier passes 5/5 and fails a tampered fixture.
- [ ] README testnet table updated with real values.
- [ ] No secrets committed: `git grep -i "private_key\|mnemonic\|secret"` returns only
      docs/examples.
- [ ] `forge test` and `npm run build` green after the deployment commit.

---

## 10. Time budget

| Step | Time |
|---|---:|
| Faucet + fUSD conversion | 20 min |
| Precompile spikes | 60 min |
| PQ keygen + registration | 30 min |
| Deploy + post-checks | 20 min |
| Seed six LCs | 45 min |
| LC6 wait + claim | 20 min |
| Verify + record | 30 min |
| **Total** | **~3.5 h** |

Do this on Day 2, not Day 5. A deployment bug found on 1 December is a submission risk;
the same bug found on 28 November is a normal afternoon.
