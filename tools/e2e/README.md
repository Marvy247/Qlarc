# e2e seed

Registers the five ML-DSA-87 role keys, creates five letters of credit, advances them to
**Created / Accepted / Presented / Discrepant / Settled**, and writes
`deployments/testnet.json` with every real transaction hash.

```bash
cd tools/e2e
npm install
cd ../..
forge build              # seed.mjs reads out/LetterOfCredit.sol/LetterOfCredit.json
node tools/e2e/seed.mjs
```

## Required environment

```bash
QORE_EVM_RPC=https://evm-testnet.qore.host
LC_ADDRESS=0x...                 # from script/Deploy.s.sol
FUSD=0x97143B771D34ddb9130b807b135Ae675A5a963CA
RELAYER_PRIVATE_KEY=0x...
APPLICANT_PRIVATE_KEY=0x...
BENEFICIARY_PRIVATE_KEY=0x...
ISSUING_PRIVATE_KEY=0x...
ADVISING_PRIVATE_KEY=0x...
ARBITRATOR_PRIVATE_KEY=0x...
APPLICANT_PQ_SECRET=0x...        # from tools/pq-signer keygen (secretKey)
BENEFICIARY_PQ_SECRET=0x...
ISSUING_PQ_SECRET=0x...
ADVISING_PQ_SECRET=0x...
ARBITRATOR_PQ_SECRET=0x...
# optional
LC_QOR1=qor1...                  # recorded Native sender
SEED_AMOUNT=100                  # fUSD per default-sized LC
QORE_REST=https://api-testnet.qore.host
```

## Safety

- Testnet only. The script spends QOR and fUSD.
- The applicant must hold enough fUSD (default seed total is **980 fUSD** from a 1,000
  faucet drip). Each role needs a little QOR to register its key.
- If the Native lane is unavailable, the contract reverts every transition by design; the
  script will fail rather than write a partial manifest.
- It never writes a fake hash. If a step reverts, the manifest is not updated.
