# 05 — Frontend Specification

**App:** `dashboard/` (existing Next.js template, rebranded to Qlarc)
**Framework:** Next.js 15 App Router, React 18, TypeScript, Tailwind CSS, shadcn/ui
**Data:** QoreChain EVM RPC + Native REST, no database
**Goal:** a judge understands the product and verifies a real LC in under three minutes.

---

## 1. What to keep, what to replace

Keep:

- the Next.js App Router structure;
- the Geist fonts, Tailwind setup, shadcn/ui primitives;
- the light landing aesthetic, the glassy cards, the restrained sky accent;
- the Framer Motion vocabulary, but reduce scroll-jacking;
- the responsive sidebar pattern, refactored from query tabs to routes.

Replace:

- every `YourBrand` string with `Qlarc`;
- every placeholder headline, feature, stat, and testimonial;
- the fake auth/login flow;
- the generic dashboard cards and fake metrics;
- the template `next.config.js` flags that ignore TypeScript and ESLint errors.

Do not add a second UI library, a chart library beyond `recharts` (already installed), or
a global state manager. Use server components and a small polling hook.

---

## 2. Brand

### 2.1 Name and tagline

- **Qlarc**
- *Documents decide. Signatures prove. The chain remembers.*
- Short descriptor: `Quantum-safe letters of credit on QoreChain.`

### 2.2 Logo

Replace `components/Logo.tsx` with an SVG mark:

- a rounded square or circle in deep ink;
- two interlocking lane strokes (one straight/EVM, one curved/Native) forming a `Q`;
- a small check/receipt notch in the tail;
- works at 24, 32, 48 px; `currentColor` for the strokes, sky accent for the check.

Do not use a generic shield, diamond, or robot. The mark should read as "two lanes, one
receipt."

### 2.3 Color tokens

Add semantic tokens to `app/globals.css` and use them consistently:

| Token | Value | Use |
|---|---|---|
| `--qlarc-ink` | `#0B1220` | headings, dark panels |
| `--qlarc-sky` | `#0EA5E9` | primary action, EVM lane |
| `--qlarc-cyan` | `#22D3EE` | Native lane accent |
| `--qlarc-emerald` | `#10B981` | settled, verified |
| `--qlarc-amber` | `#F59E0B` | presented/pending, discrepancy |
| `--qlarc-red` | `#EF4444` | failed verification, mismatch |
| `--qlarc-slate` | `#64748B` | secondary text |
| `--qlarc-line` | `#E2E8F0` | borders |

State colors:

| State | Text | Background | Border |
|---|---|---|---|
| Created | slate-700 | slate-50 | slate-200 |
| Accepted | sky-700 | sky-50 | sky-200 |
| Presented | indigo-700 | indigo-50 | indigo-200 |
| Discrepant | amber-700 | amber-50 | amber-200 |
| Settled | emerald-700 | emerald-50 | emerald-200 |
| Refunded | zinc-700 | zinc-50 | zinc-200 |

Do not rely on color alone; every badge includes a label and an icon.

### 2.4 Typography

- Geist Sans for UI.
- Geist Mono for addresses, hashes, notes, amounts, and code.
- Use `tabular-nums` for amounts and deadlines.
- H1: 44–64px landing, 28–32px app. H2: 24–36px. Body: 14–16px.
- No all-caps paragraphs; uppercase only for short labels.

### 2.5 Motion

- 150–250ms for hover/press; 300–450ms for page entrance.
- Respect `prefers-reduced-motion`: disable parallax, scroll transforms, and looping
  background motion.
- The landing `FeaturesSection` currently uses a 450vh scroll container. Reduce to
  ≤250vh or replace with a normal grid. Do not make the judge scroll four screens to see
  four cards.

---

## 3. Template audit and modification map

| File | Action | Notes |
|---|---|---|
| `dashboard/app/layout.tsx` | Edit | Title, description, metadata, OG, favicon, `Qlarc` |
| `dashboard/app/page.tsx` | Edit | Compose the new landing sections |
| `dashboard/app/globals.css` | Edit | Brand tokens, state classes, focus, reduced motion |
| `dashboard/app/dashboard/page.tsx` | Rewrite | New `AppShell` + `Overview` |
| `dashboard/app/login/page.tsx` | Delete or replace | Replace with `app/console/page.tsx`; no fake auth |
| `dashboard/components/landing/Navbar.tsx` | Edit | Qlarc links + `Verify an LC` CTA |
| `dashboard/components/landing/HeroSection.tsx` | Rewrite | Real headline, subhead, live stats |
| `dashboard/components/landing/LayersSection.tsx` | Repurpose | `Two lanes`: EVM, Native, atomic receipt |
| `dashboard/components/landing/FeaturesSection.tsx` | Rewrite | Four real features; reduce scroll height |
| `dashboard/components/landing/AboutSection.tsx` | Rewrite | Problem/story + real numbers |
| `dashboard/components/landing/DemoSection.tsx` | Rewrite | Seeded LC cards / video poster |
| `dashboard/components/landing/Footer.tsx` | Edit | Qlarc, links, license, honesty line |
| `dashboard/components/landing/ShaderBackground.tsx` | Keep/Edit | Tone down; reduced-motion fallback |
| `dashboard/components/Logo.tsx` | Rewrite | Qlarc mark |
| `dashboard/components/dashboard-layout.tsx` | Rewrite | Route-based `AppShell`, not query tabs |
| `dashboard/components/dashboard-overview.tsx` | Rewrite | Real metrics, LC table, lane status |
| `dashboard/next.config.js` | Edit | Remove `ignoreBuildErrors` and `ignoreDuringBuilds` |
| `dashboard/package.json` | Edit | `"name": "qlarc-web"`; add `viem`; test scripts |
| `dashboard/components/ui/*` | Keep | Use existing primitives; add only if missing |
| `dashboard/hooks/use-toast.ts` | Keep | Use `sonner` for new toasts if simpler |

New files are listed in §5.

---

## 4. Routes

| Route | Rendering | Purpose |
|---|---|---|
| `/` | Server | Landing: problem, how it works, two lanes, live LCs, honesty |
| `/dashboard` | Server + client | Overview: metrics, LC table, lane status, activity |
| `/lc/[id]` | Server + client | LC detail: parties, terms, documents, approvals, timeline, actions |
| `/verify` | Client | Verifier input and recent checks |
| `/verify/[id]` | Server + client | Shareable verification result |
| `/console` | Client | Demo role console for create/accept/present/approve/dispute/resolve |
| `/docs` | Server | Architecture, addresses, encoding, honesty, links |

Remove `/login`. There is no real authentication. If a role selector is needed, it lives
in `/console` and is labelled `Demo signer · testnet only`.

---

## 5. Component architecture

```text
components/
├── qlarc/
│   ├── Logo.tsx
│   ├── PageHeader.tsx
│   ├── StateBadge.tsx
│   ├── LaneBadge.tsx
│   ├── Amount.tsx
│   ├── HashLink.tsx
│   ├── CopyButton.tsx
│   ├── EmptyState.tsx
│   ├── ErrorState.tsx
│   ├── LoadingSkeleton.tsx
│   └── HonestyBanner.tsx
├── lc/
│   ├── LCList.tsx
│   ├── LCTable.tsx
│   ├── PartiesCard.tsx
│   ├── TermsCard.tsx
│   ├── DocumentsCard.tsx
│   ├── DocumentRow.tsx
│   ├── ApprovalsCard.tsx
│   ├── Timeline.tsx
│   ├── TimelineItem.tsx
│   ├── ProofPanel.tsx
│   ├── ActionPanel.tsx
│   └── StateProgress.tsx
├── verify/
│   ├── VerifyForm.tsx
│   ├── VerifyResult.tsx
│   ├── CheckRow.tsx
│   └── DiffView.tsx
├── console/
│   ├── RoleCard.tsx
│   ├── ActionWizard.tsx
│   ├── TermsEditor.tsx
│   ├── DocumentPicker.tsx
│   └── SignaturePreview.tsx
└── ui/                      existing shadcn primitives
```

Rules:

- `components/ui/*` stays generic. Qlarc-specific components go in `components/qlarc`,
  `components/lc`, `components/verify`, or `components/console`.
- Server components fetch; client components receive serializable props (no bigint in
  client props unless converted to strings).
- Every hash/address is rendered through `HashLink` with copy + explorer.
- Every amount is rendered through `Amount` with 6-decimal fUSD formatting and
  `tabular-nums`.

---

## 6. Data types

Define in `dashboard/lib/types.ts`:

```ts
export type LCState =
  | "Created" | "Accepted" | "Presented" | "Discrepant" | "Settled" | "Refunded";

export type LCDocument = {
  index: number;
  docType: number;
  docTypeLabel: string;
  contentHash: `0x${string}`;
  issuerRole: number;
  issuerRoleLabel: string;
  issuedAt: number;
  proof: `0x${string}`[];
  proofValid: boolean;
  fileName?: string;
};

export type LCEvent = {
  event:
    | "LCDCreated" | "LCAccepted" | "DocumentsPresented" | "DocumentVerified"
    | "DocumentsApproved" | "DiscrepancyRaised" | "DiscrepancyResolved"
    | "LCSettled" | "LCRefunded" | "ReceiptAnchored";
  lcId: string;
  blockNumber: number;
  txHash: `0x${string}`;
  logIndex: number;
  timestamp: number;
  args: Record<string, string | number | boolean>;
};

export type Receipt = {
  note: string;
  noteHash: `0x${string}`;
  event: string;
  state: string;
  lcId: string;
  amount: string;
  root8: string;
  timestamp: number;
  txHash: `0x${string}`;
  sender: string;          // qor1...
  target: string;          // qor1...
  blockHeight: number;
  raw: unknown;
};

export type LC = {
  id: string;
  applicant: `0x${string}`;
  beneficiary: `0x${string}`;
  issuingBank: `0x${string}`;
  advisingBank: `0x${string}`;
  arbitrator: `0x${string}`;
  amount: string;          // micro-fUSD as decimal string
  createdAt: number;
  expiry: number;
  arbitrationDeadline: number;
  presentedAt: number;
  decisionDeadline: number;
  discrepancyAt: number;
  settledAt: number;
  termsHash: `0x${string}`;
  docsRoot: `0x${string}`;
  reasonHash: `0x${string}`;
  resolutionHash: `0x${string}`;
  discrepancyBy: `0x${string}`;
  state: LCState;
  issuingApproved: boolean;
  advisingApproved: boolean;
  documentCount: number;
  disclosedCount: number;
  documents: LCDocument[];
  events: LCEvent[];
  receipts: Receipt[];
};

export type CheckStatus = "pass" | "fail" | "pending" | "skip";

export type VerificationCheck = {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  expected?: string;
  actual?: string;
  txHash?: `0x${string}`;
};

export type VerificationResult = {
  lcId: string;
  verified: boolean;
  checks: VerificationCheck[];
  evmBlock: number;
  nativeHeight: number;
  checkedAt: number;
  honesty: string;
};
```

Use `bigint` internally in server code; convert to decimal strings at the client
boundary.

---

## 7. Page specifications

### 7.1 Landing `/`

**Navbar**

- Left: Qlarc logo + wordmark.
- Center: `How it works`, `Two lanes`, `Proof`, `Docs`.
- Right: `Verify an LC` (ghost) and `Open the desk` (primary).
- Remove `Get Started Free`.
- Mobile: full-screen menu, same links, `Verify an LC` primary.

**Hero**

- Eyebrow: `CROSS-VM · QUANTUM-SAFE TRADE FINANCE`
- H1: `Letters of credit that settle themselves.`
- Subhead: one sentence from `01-PRODUCT-SPEC.md`.
- CTAs: `Open the live desk` → `/dashboard`; `Verify an LC` → `/verify`.
- Trust line: `Live on QoreChain Diana · EVM 9800 · fUSD`.
- Live strip: `Escrowed`, `Settled`, `Receipts matched` from `/api/lcs`. If the fetch
  fails, show `—` and `Lane data unavailable`, not fake numbers.
- Visual: a two-lane diagram or a small LC card with state `Settled`; no abstract
  dashboard screenshot.

**Problem section**

Three cards:

1. `Paper moves slower than money` — a missing bill of lading traps working capital.
2. `The rules live off-chain` — a hash on-chain does not enforce who approved what.
3. `Signatures have a shelf life` — ECDSA is not a long-term answer for documents with
   legal tails.

**How it works**

Five steps with icons and state chips:

1. `Create` — applicant + issuing bank sign the terms; fUSD is escrowed.
2. `Accept` — beneficiary signs; the credit is live.
3. `Present` — commit a Merkle root; disclose only what the bank needs.
4. `Approve` — both banks sign the same root.
5. `Settle` — fUSD moves and the Native receipt is written in the same transaction.

**Two lanes** (repurpose `LayersSection`)

- EVM lane: `State, escrow, approvals, document root` — tag `Live`.
- Native lane: `qday-receipts` — tag `Live`.
- Atomic receipt: `One transaction, two lanes` — tag `Atomic`.
- Include a small code block with a real note from a seeded LC.

**Features**

Four cards:

1. `ML-DSA-87 role signatures` — every action is signed; the relayer has no authority.
2. `Selective disclosure` — prove one document is in the bundle without publishing the
   rest.
3. `Two banks, one root` — no single bank can move funds.
4. `Bounded disputes` — discrepancy, arbitration deadline, timeout refund, bank silence.

**Proof section**

A split panel:

- left: EVM event `ReceiptAnchored` with `noteHash`;
- right: Native receipt with the same note;
- center: `match` check;
- below: the honesty line.

**Live on Diana**

Five LC cards from the API, one per state, with amount, parties (truncated), state badge,
and `Open LC`. If the API is unavailable, show a labelled `Seeded demo` fallback that
links to `/dashboard`, not fabricated hashes.

**Built with QoreChain**

Four small cards: CrossVM precompile, PQ precompiles, `qday-receipts`, fUSD. Link to the
docs page.

**Footer**

- Qlarc logo, `MIT licensed`, GitHub, docs, verify.
- Honesty line: `Qlarc proves signatures and document inclusion, not document authenticity.`
- `Built on QoreChain Diana testnet. Not a legal opinion or a bank guarantee.`

### 7.2 Dashboard `/dashboard`

Use `AppShell` (rewritten `dashboard-layout.tsx`):

- Sidebar: Overview (`/dashboard`), Letters (`/dashboard#letters` or `/lc`), Verify
  (`/verify`), Console (`/console`), Docs (`/docs`).
- Bottom: network badge `Diana · 9800`, demo relayer avatar.
- Header: page title, `Refresh` button, `Diana` badge, lane status dot.
- Mobile: drawer; table becomes cards.

**Metrics**

Four cards:

1. `Escrowed` — sum of active LC amounts, fUSD.
2. `Active credits` — count in Created/Accepted/Presented/Discrepant.
3. `Settled` — count + volume.
4. `In dispute` — count in Discrepant.

Each card includes a small source label: `On-chain · block N`. If zero, show `0` and a
helpful empty state, not a fake number.

**Lane status**

- `EVM lane`: RPC reachable, latest block, contract address.
- `Native lane`: REST reachable, latest height, receipts target.
- `Receipts matched`: X/Y; if a mismatch, red and link to the LC.
- `PQ precompile`: reachable/active; if not, amber with `Testnet only`.

**LC table**

Columns:

| Column | Content |
|---|---|
| LC | `LC-0001` link |
| Parties | applicant → beneficiary, truncated with copy |
| Amount | fUSD, tabular |
| State | badge |
| Documents | `2 / 3 disclosed` |
| Deadline | expiry or decision deadline, relative + absolute tooltip |
| Proof | `EVM ✓ · Native ✓` or `Mismatch` |

Rows sorted by ID descending. Row click opens detail. Mobile: card with the same fields.

**Recent activity**

Last 8 `ReceiptAnchored` events with event code, state, note, lane badge, time, tx link.
Empty: `No receipts yet. The first state transition will appear here.`

**Seeded demo callout**

If `deployments/testnet.json` has seeded IDs, show `Five credits, five states` with links.
Label `Seeded`.

### 7.3 LC detail `/lc/[id]`

**Header**

- Breadcrumb `Desk / LC-0001`.
- Title `LC-0001` + state badge + `Seeded` if applicable.
- Amount large, fUSD.
- Subline: `Applicant → Beneficiary`, expiry countdown.
- Actions: primary action for the connected/demo role; `Verify` secondary; `Share` copy
  link.

**State progress**

Six-step horizontal stepper: Created → Accepted → Presented → Discrepant/Settled →
Refunded. Show the current state and terminal branch. On mobile, vertical.

**Overview grid**

- `PartiesCard`: five rows with role label, address, key status (`Registered v1`,
  `Not registered`), copy/explorer. Roles: Applicant, Beneficiary, Issuing bank, Advising
  bank, Arbitrator.
- `TermsCard`: amount, currency, expiry, decision deadline, arbitration deadline,
  `termsHash` with copy, terms JSON expandable if available. If the JSON hash does not
  match, show a red `Terms hash mismatch`.
- `ApprovalsCard`: two rows (issuing, advising) with status, signer address, digest,
  signature re-check button, timestamp. If both approved, show `Settled atomically`.
- `DocumentsCard`: disclosed docs + locked count; see below.

**DocumentsCard**

For each disclosed document:

- icon by type;
- label (`Commercial invoice`, etc.);
- issuer role label;
- content hash (copy);
- issued date;
- `Proof valid` emerald badge or `Proof invalid` red;
- expand: leaf text, leaf hash, proof path, root; a step-by-step verification table;
- if a fixture file exists, `Open file` and `Hash matches` check.

Locked documents: `1 document not disclosed` with a lock icon and explanation. If zero
disclosed: `Bundle committed, no documents disclosed. Banks reviewed off-chain.`

**Timeline**

Two lanes side by side on desktop, stacked on mobile:

- EVM lane: events with block, tx, args.
- Native lane: receipts with height, tx, sender, note.
- Pair each `ReceiptAnchored` with its Native receipt; draw a connector if matched, red
  dashed if missing/mismatched.
- Each item expandable to raw JSON.
- Filter chips: `All`, `EVM`, `Native`, `Mismatches`.

**ProofPanel**

- Raw note in mono, copy.
- Note hash.
- Receipt tx link, sender `qor1`, target.
- `Re-verify signature` button: fetches calldata, recomputes digest, calls `pqcVerify`,
  shows pass/fail.
- `What this proves` list (four bullets) and `What this does not prove` list (three
  bullets), from `06-VERIFIER-SPEC.md`.
- `Download proof bundle` (JSON) optional.

**ActionPanel**

- Role selector (demo): Applicant, Beneficiary, Issuing bank, Advising bank, Arbitrator.
- Available actions based on state and role; disabled actions show the reason.
- For each action: summary, digest preview, signature status, submit.
- If `DEMO_MODE` is false, show `Connect a PQ signer` and a paste-signature flow.
- Never show an action that the contract would reject; still handle the revert.

**Honesty banner**

At the bottom, always visible: `This page proves role signatures and document inclusion.
It does not prove the documents are authentic or the goods exist.`

### 7.4 Verify `/verify`

- Title: `Verify an LC`.
- Input: LC ID or share link; `Verify on both lanes`.
- Recent chips: LC-0001 … LC-0005.
- While loading: skeleton rows with `Checking EVM lane…`, `Checking Native lane…`.
- Result:
  - Summary card: `Verified on both lanes` (emerald) or `Not verified` (red).
  - Checks list: contract state, role signature, document inclusion, receipt exists,
    receipt sender, note matches event, timestamp matches, PQ key status.
  - Each check: status icon, label, detail, expected/actual, tx link.
  - If mismatch: `DiffView` with expected vs actual note, character-level highlight.
  - `Re-verify signature` button.
- Honesty statement at the bottom, always.
- If the LC is `Discrepant` or `Refunded`, the verifier still verifies the path; it does
  not imply payment.

### 7.5 Verify result `/verify/[id]`

Shareable version of the same result. Server-rendered for link previews. Include
`og:title` = `LC-0001 · Verified on both lanes` and a short description. Do not include
the full note in the OG image if it is long.

### 7.6 Console `/console`

Only for the demo; label it clearly.

- Role cards: five roles + relayer. Each shows address, key hash, version, PQ key status,
  and `Demo key` badge.
- Action wizard:
  1. choose action;
  2. choose LC (or create new);
  3. fill fields (amount, parties, terms, docs);
  4. compute digest via contract view;
  5. sign with demo key or paste a signature;
  6. submit via relayer;
  7. show tx + receipt result.
- Create form: canonical terms editor with live JSON hash; five role addresses; amount;
  expiry; arbitration deadline; nonce.
- Present form: upload files, hash locally, build Merkle tree, choose disclosures, show
  proof preview, sign.
- Approve/dispute/resolve: show the exact digest and the bank/arbitrator role.
- Claims: buttons enabled only when the deadline has passed; no signature.
- If a transaction reverts, show the decoded custom error and a `Retry` button.

### 7.7 Docs `/docs`

- What Qlarc is, architecture diagram, contract address, receipts target, encoding
  summary, test commands, honesty, GitHub links.
- Link to the full docs in the repo; do not duplicate every table.

---

## 8. Interaction flows

### 8.1 Create

1. Load `createNonce(applicant)`.
2. Build the canonical terms JSON; compute `termsHash`.
3. Build `CreateRequest`; call `digestCreate` (or compute locally and compare).
4. Applicant signs; issuing bank signs.
5. Submit `createLC` via relayer.
6. Wait for the EVM receipt; read `LCDCreated` and `ReceiptAnchored`.
7. Redirect to `/lc/[id]`; show `CREA` receipt.

### 8.2 Accept

1. Load LC; ensure `Created` and not expired.
2. Compute `digestAccept`.
3. Beneficiary signs.
4. Submit; refresh; show `ACCP`.

### 8.3 Present

1. Load LC; ensure `Accepted`.
2. Hash each file with `keccak256` of raw bytes.
3. Build leaves with the exact canonical text; build the tree; compute root.
4. Choose disclosures; compute `disclosureHash`; call `digestPresent`.
5. Beneficiary signs.
6. Submit; refresh; show `PRES` and `DocumentVerified` events.

### 8.4 Approve

1. Load LC; ensure `Presented` and before `decisionDeadline`.
2. Compute `digestApprove` (binds `docsRoot`).
3. Bank signs.
4. Submit; if first, show `APPR`; if second, show `APPR` + `SETL` and the fUSD transfer.

### 8.5 Dispute and resolve

1. Bank raises discrepancy with `reasonHash`; show `DISC`.
2. Arbitrator resolves with `Pay` or `Refund`; show `RESL` and terminal event.
3. If the deadline passes, show `Claim timeout` to anyone; outcome refund.

### 8.6 Claims

- `Claim expiry` enabled when `state in {Created, Accepted}` and `now > expiry`.
- `Claim bank silence` enabled when `Presented` and `now > decisionDeadline`.
- `Claim arbitration timeout` enabled when `Discrepant` and `now > arbitrationDeadline`.
- No signature; show a confirmation dialog with the outcome.

### 8.7 Verify

1. Parse input; accept `1`, `LC-0001`, or a `/lc/1` URL.
2. Fetch `/api/verify/[id]`.
3. Render checks progressively if streaming is available; otherwise a skeleton.
4. Announce the result with `aria-live="polite"`.
5. Persist the last result in the URL (`?at=block`) for sharing.

---

## 9. API and data layer

### 9.1 Routes

| Method | Route | Returns |
|---|---|---|
| GET | `/api/lcs` | `{ lcs: LC[], metrics, lanes }` |
| GET | `/api/lcs/[id]` | `{ lc: LC, verification: VerificationResult }` |
| GET | `/api/verify/[id]` | `VerificationResult` |
| GET | `/api/receipts/[id]` | `Receipt[]` |
| GET | `/api/health` | `{ evm: boolean, native: boolean, pqc: boolean }` |
| POST | `/api/actions/prepare` | `{ digest, payload, humanSummary }` |
| POST | `/api/actions/submit` | `{ txHash, receipt }` |
| POST | `/api/demo/sign` | `{ pubkey, signature }` (demo only) |

Validate every request with `zod`. Return typed errors:

```ts
type ApiError = { error: string; code: string; detail?: string };
```

### 9.2 Modules

- `lib/qore.ts`: chain config, `createPublicClient`, `http`, explorer URL helpers.
- `lib/contract.ts`: ABI, address from env, typed read/write wrappers.
- `lib/receipts.ts`: `buildNote`, `parseNote`, `noteHash`, `payloadFor`.
- `lib/merkle.ts`: `leafText`, `leafHash`, `leafNode`, `hashPair`, `buildTree`,
  `getProof`, `verifyProof`.
- `lib/verifier.ts`: the checks in `06-VERIFIER-SPEC.md`.
- `lib/signer.ts`: server-only ML-DSA-87 adapter; never imported by a client component.
- `lib/format.ts`: `formatFUsd`, `formatRelative`, `shortHash`, `shortAddress`.
- `lib/errors.ts`: contract error → UI copy.
- `lib/types.ts`: shared types.

### 9.3 Environment

`.env.example` in `dashboard/`:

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
DEMO_MODE=false
DEMO_RELAYER_PRIVATE_KEY=
DEMO_APPLICANT_PQ_PRIVATE_KEY=
DEMO_BENEFICIARY_PQ_PRIVATE_KEY=
DEMO_ISSUING_PQ_PRIVATE_KEY=
DEMO_ADVISING_PQ_PRIVATE_KEY=
DEMO_ARBITRATOR_PQ_PRIVATE_KEY=
```

Rules:

- Only `NEXT_PUBLIC_*` reaches the browser.
- Never import `lib/signer.ts` from a client component.
- `.env.local` is gitignored; `.env.example` has no secrets.
- If `DEMO_MODE=false`, `/console` shows a read-only "connect a signer" state.

### 9.4 Caching and polling

- Server components: `unstable_cache` for `lcCount` and LC list, revalidate 10s.
- LC detail: revalidate 5s; client polls every 10s when the tab is visible.
- No database. If the RPC is rate-limited, add a server-side in-memory cache with a
  timestamp, not a second source of truth.
- After a submitted action, call `router.refresh()` and re-fetch the LC.

### 9.5 Explorer links

Use env templates, not hardcoded paths:

```ts
export function txUrl(hash: string) {
  return `${EXPLORER_BASE}${EXPLORER_TX_PATH.replace("{hash}", hash)}`;
}
```

Confirm the actual path in Spike S4. If the explorer uses a different pattern, change
only the env template.

---

## 10. Loading, empty, error, and success states

Every page must design all five.

| State | Design |
|---|---|
| Loading | Skeleton matching the final layout; no spinner-only page |
| Empty | Icon + one sentence + primary action; label demo vs real |
| Error | What failed, which lane, retry button, raw error in `<details>` |
| Partial | Show cached EVM data with a `Native lane unavailable` banner |
| Success | Inline confirmation with tx hash + receipt link; no confetti |

Specific cases:

- **No LCs**: `No letters of credit yet. Seed the demo or create one.` Buttons:
  `Seed demo` (if script available) / `Create LC`.
- **LC not found**: `LC-9999 does not exist on this contract.` Link to dashboard.
- **Receipt missing**: `EVM state is settled, but no Native receipt was found.` Red; link
  to the tx; do not claim verified.
- **Note mismatch**: show expected vs actual with a character diff; red.
- **PQ key not registered**: `This role has not registered a PQ key.` Link to console.
- **Receipt failure**: `The Native receipt failed, so the transaction reverted. No funds
  moved. Retry when the lane is available.`
- **Wrong network**: banner `Switch to QoreChain Diana (9800)`; read-only mode.

---

## 11. Accessibility and responsiveness

- Keyboard: all interactive elements reachable; visible focus ring (`ring-2 ring-sky-500`);
  skip link to main content.
- Screen readers: `aria-live="polite"` for verification results and tx status; `aria-label`
  on icon buttons; table headers with `scope`.
- Color: state badges include text + icon; mismatch uses text, not only red.
- Motion: `prefers-reduced-motion` disables parallax, shader animation, and scroll
  transforms.
- Contrast: body text ≥4.5:1; large text ≥3:1.
- Responsive:
  - 360px: single column; table becomes cards; timeline stacks; sidebar drawer.
  - 768px: two-column overview; timeline still stacked.
  - 1280px+: sidebar + content; two-lane timeline side by side.
- No horizontal scroll at 360px. Test with the longest hash/address.
- Touch targets ≥44px.

---

## 12. Copy replacement table

| Template string | Replace with |
|---|---|
| `YourBrand` | `Qlarc` |
| `Dashboard Template` | `Qlarc` |
| `Your product description goes here...` | Hero subhead from §7.1 |
| `Get Started Free` | `Open the desk` / `Verify an LC` |
| `Open the dashboard` | `Open the live desk` |
| `Feature one title` | `ML-DSA-87 role signatures` |
| `Feature two title` | `Selective disclosure` |
| `Feature three title` | `Two banks, one root` |
| `Feature four title` | `Bounded disputes` |
| `Layer one title` | `EVM lane` |
| `Layer two title` | `Native lane` |
| `Layer three title` | `Atomic receipt` |
| `Platform Layers` | `Two lanes, one transition` |
| `Total Revenue` | `Escrowed` |
| `$12,500` | real sum from the API |
| `142 transactions` | real receipt count |
| `Active 24` | real active count |
| `Pending 7` | real presented/discrepant count |
| `Recent Activity` | `Recent receipts` |
| `New signup / John Doe` | real `ReceiptAnchored` events |
| `Payment received / $500.00` | real settlement event |
| `System Status` | `Lane status` |
| `Uptime 99.9%` | `Receipts matched X/Y` |
| `API / Database / Auth` | `EVM RPC / Native REST / PQ precompile` |
| `Getting Started` | `Seeded credits` |
| `Connect your data` | `Open LC-0001` |
| `Add your metrics` | `Present documents` |
| `Customize the UI` | `Verify both lanes` |
| `Welcome back, User` | `Qlarc demo · Diana testnet` |
| `user@example.com` | `relayer@qlarc.test` (demo) |

Remove every placeholder testimonial, logo cloud, pricing block, and fake auth control.
If a section has no real content, delete it.

---

## 13. Implementation order

1. **Brand shell:** `layout.tsx`, `globals.css`, `Logo`, `Navbar`, `Footer`, route stubs.
2. **Data layer:** types, `qore.ts`, `contract.ts`, `format.ts`, API `/api/lcs`,
   `/api/lcs/[id]`.
3. **Dashboard:** `AppShell`, metrics, LC table, lane status, recent receipts.
4. **LC detail:** header, state progress, parties, terms, documents, approvals.
5. **Timeline + proof panel:** pair EVM events with Native receipts; signature re-check.
6. **Verifier:** `/verify`, `/verify/[id]`, checks, diff view, honesty.
7. **Console:** create/accept/present/approve/dispute/resolve/claims.
8. **Landing:** hero, problem, how it works, two lanes, features, live LCs, proof.
9. **Polish:** responsive, accessibility, loading/empty/error, Lighthouse.
10. **QA:** typecheck, build, Playwright smoke, mobile screenshots.

Do not start the landing polish before the LC detail and verifier work. The demo video
needs the app, not the marketing page.

---

## 14. Frontend definition of done

- [ ] No `YourBrand`, `Dashboard Template`, or placeholder copy remains.
- [ ] `/` explains Qlarc in 20 seconds and links to the live desk and verifier.
- [ ] `/dashboard` shows real seeded LCs and real metrics; no fake numbers.
- [ ] `/lc/[id]` shows parties, terms, documents, approvals, and a two-lane timeline.
- [ ] A disclosed document's Merkle proof can be inspected and verified in the UI.
- [ ] A Native receipt is paired with its EVM event; a mismatch is visibly red.
- [ ] The verifier re-checks the PQ signature from calldata and states what is not proven.
- [ ] `/console` is clearly labelled demo-only; no fake login.
- [ ] `npm run typecheck` and `npm run build` pass with `ignoreBuildErrors` removed.
- [ ] 360px, 768px, and 1440px layouts have no horizontal scroll or overlap.
- [ ] Keyboard navigation and reduced motion work.
- [ ] Lighthouse performance ≥90 and accessibility ≥95 on the landing page.
- [ ] Every external link opens the correct explorer page.
