// SPDX-License-Identifier: MIT
// Live precompile probe for QoreChain Diana.
//
// A forge fork reproduces state only: the PQ and CrossVM precompiles are node-side and have
// no code, so they can only be checked against the running node. This script does exactly
// that and exits non-zero if any expectation fails.
//
//   node tools/e2e/probe.mjs
//
// Reads QORE_EVM_RPC from the environment or from the repository-root .env.
// Optional: PQ_PROBE_ADDRESS - an address whose ML-DSA-87 key is known to be registered.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { encodeFunctionData, decodeAbiParameters, parseAbiParameters } from "viem";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");

function envFromFile(key) {
  try {
    const text = readFileSync(join(root, ".env"), "utf8");
    const line = text.split("\n").find((l) => l.trim().startsWith(`${key}=`));
    return line ? line.slice(line.indexOf("=") + 1).trim() : undefined;
  } catch {
    return undefined;
  }
}

const RPC = process.env.QORE_EVM_RPC ?? envFromFile("QORE_EVM_RPC");
if (!RPC) {
  console.error("QORE_EVM_RPC is not set");
  process.exit(1);
}

const PQC_VERIFY = "0x0000000000000000000000000000000000000a01";
const PQC_KEY_STATUS = "0x0000000000000000000000000000000000000a02";
const CROSS_VM = "0x0000000000000000000000000000000000000901";

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
};

async function rpc(method, params) {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return res.json();
}

// 1. Chain identity.
const chain = await rpc("eth_chainId", []);
check("chain id is 9800", Number(BigInt(chain.result)) === 9800, chain.result);

// 2. pqcKeyStatus(address) answers with (bool, uint8, bytes, bool). An unregistered address
//    must answer false/0/empty/false rather than reverting.
const unregistered = "0x0000000000000000000000000000000000000aBc";
const keyStatusData = encodeFunctionData({
  abi: [
    {
      name: "pqcKeyStatus",
      type: "function",
      stateMutability: "view",
      inputs: [{ name: "account", type: "address" }],
      outputs: [
        { name: "registered", type: "bool" },
        { name: "algorithmId", type: "uint8" },
        { name: "pubkey", type: "bytes" },
        { name: "possessionProven", type: "bool" },
      ],
    },
  ],
  functionName: "pqcKeyStatus",
  args: [unregistered],
});
const keyStatus = await rpc("eth_call", [{ to: PQC_KEY_STATUS, data: keyStatusData }, "latest"]);
if (keyStatus.error) {
  check("pqcKeyStatus is callable", false, keyStatus.error.message);
} else {
  const [registered, algorithmId, pubkey, proven] = decodeAbiParameters(
    parseAbiParameters("bool, uint8, bytes, bool"),
    keyStatus.result,
  );
  check("pqcKeyStatus is callable", true);
  check(
    "pqcKeyStatus decodes as (bool,uint8,bytes,bool)",
    registered === false && algorithmId === 0 && pubkey === "0x" && proven === false,
    `unregistered address answered ${registered}/${algorithmId}/${proven}`,
  );
}

// 3. Optional: a known-registered account reports algorithm id 1 (dilithium5 / ML-DSA-87).
const known = process.env.PQ_PROBE_ADDRESS;
if (known) {
  const data = encodeFunctionData({
    abi: [
      {
        name: "pqcKeyStatus",
        type: "function",
        stateMutability: "view",
        inputs: [{ name: "account", type: "address" }],
        outputs: [
          { name: "registered", type: "bool" },
          { name: "algorithmId", type: "uint8" },
          { name: "pubkey", type: "bytes" },
          { name: "possessionProven", type: "bool" },
        ],
      },
    ],
    functionName: "pqcKeyStatus",
    args: [known],
  });
  const r = await rpc("eth_call", [{ to: PQC_KEY_STATUS, data }, "latest"]);
  const [registered, algorithmId, pubkey] = decodeAbiParameters(
    parseAbiParameters("bool, uint8, bytes, bool"),
    r.result,
  );
  check(`${known} has a registered ML-DSA-87 key`, registered && algorithmId === 1, `algorithm ${algorithmId}`);
  check("registered public key is 2592 bytes", (pubkey.length - 2) / 2 === 2592, `${(pubkey.length - 2) / 2} bytes`);
}

// 4. pqcVerify(pubkey, signature, message) answers false for malformed input.
const verifyData = encodeFunctionData({
  abi: [
    {
      name: "pqcVerify",
      type: "function",
      stateMutability: "view",
      inputs: [
        { name: "pubkey", type: "bytes" },
        { name: "signature", type: "bytes" },
        { name: "message", type: "bytes" },
      ],
      outputs: [{ name: "", type: "bool" }],
    },
  ],
  functionName: "pqcVerify",
  args: ["0x00", "0x00", "0x00"],
});
const verify = await rpc("eth_call", [{ to: PQC_VERIFY, data: verifyData }, "latest"]);
if (verify.error) {
  check("pqcVerify rejects malformed input without reverting", false, verify.error.message);
} else {
  check(
    "pqcVerify rejects malformed input without reverting",
    BigInt(verify.result) === 0n,
    verify.result,
  );
}

// 5. CrossVM is served by the node: an unknown selector is rejected with a message, unlike
//    an address with no code, which accepts any calldata and returns nothing.
const control = await rpc("eth_call", [{ to: unregistered, data: "0xdeadbeef" }, "latest"]);
check("a codeless address answers empty success", !control.error && control.result === "0x");

const crossVm = await rpc("eth_call", [{ to: CROSS_VM, data: "0xdeadbeef" }, "latest"]);
check(
  "CrossVM precompile rejects an unknown selector",
  Boolean(crossVm.error) && /unknown method selector/i.test(crossVm.error.message),
  crossVm.error?.message ?? "call succeeded",
);

if (failures > 0) {
  console.error(`\n${failures} probe(s) failed`);
  process.exit(1);
}
console.log("\nall probes passed");
