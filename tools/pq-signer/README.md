# pq-signer

ML-DSA-87 (FIPS 204) key generation and signing for Qlarc fixtures and the demo.

```bash
npm install
node index.js keygen --out /tmp/role.json
node index.js pubkey --priv <secretKeyHex>
node index.js sign   --priv <secretKeyHex> --digest 0x<64hex>
node index.js verify --pub <publicKeyHex> --digest 0x<64hex> --sig <signatureHex>
node test-vectors.js   # recompute the 42 golden vectors with viem
```

- Public keys are 2,592 bytes; signatures are 4,627 bytes.
- **The digest is the message.** Do not hash it again in the signer.
- Secret keys are printed only by `keygen`. Never commit them; `.gitignore` covers
  `.env` and local key files.

Before deployment, confirm on Diana that this signer's signatures are accepted by the
`pqcVerify` precompile (spike S1 in `docs/10-RISKS-AND-OPEN-QUESTIONS.md`).
