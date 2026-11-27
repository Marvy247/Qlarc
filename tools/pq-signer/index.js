#!/usr/bin/env node
// Qlarc ML-DSA-87 keygen/sign CLI.
//
// Usage:
//   node index.js keygen [--out keys.json]
//   node index.js pubkey --priv <hex>
//   node index.js sign   --priv <hex> --digest 0x<64hex>
//   node index.js verify --pub <hex> --digest 0x<64hex> --sig <hex>
//
// The digest is signed directly as the message: do NOT hash it again here.
// Secret keys are printed to stdout only when `keygen` is used; never commit them.

import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        args[key] = next;
        i++;
      } else {
        args[key] = true;
      }
    } else {
      args._.push(a);
    }
  }
  return args;
}

const hex = (u8) => "0x" + Buffer.from(u8).toString("hex");
const unhex = (s) => {
  const clean = s.startsWith("0x") ? s.slice(2) : s;
  if (clean.length % 2 !== 0) throw new Error("odd-length hex");
  return Uint8Array.from(Buffer.from(clean, "hex"));
};

function requireArg(args, name) {
  if (!args[name] || args[name] === true) throw new Error(`missing --${name}`);
  return args[name];
}

function keygen(args) {
  const seed = randomBytes(32);
  const { secretKey, publicKey } = ml_dsa87.keygen(seed);
  if (publicKey.length !== 2592) throw new Error("unexpected public key length");
  if (secretKey.length !== 4896) throw new Error("unexpected secret key length");
  const out = {
    algorithm: "ML-DSA-87",
    seed: hex(seed),
    publicKey: hex(publicKey),
    secretKey: hex(secretKey),
    warning: "secretKey is private. Do not commit. Use only on testnet.",
  };
  if (args.out && args.out !== true) {
    writeFileSync(args.out, JSON.stringify(out, null, 2) + "\n", { mode: 0o600 });
    console.error(`wrote ${args.out}`);
  } else {
    console.log(JSON.stringify(out, null, 2));
  }
}

function pubkey(args) {
  const secretKey = unhex(requireArg(args, "priv"));
  const publicKey = ml_dsa87.getPublicKey(secretKey);
  console.log(hex(publicKey));
}

function sign(args) {
  const secretKey = unhex(requireArg(args, "priv"));
  const digest = unhex(requireArg(args, "digest"));
  if (digest.length !== 32) throw new Error("digest must be 32 bytes");
  const signature = ml_dsa87.sign(digest, secretKey);
  if (signature.length !== 4627) throw new Error("unexpected signature length");
  console.log(hex(signature));
}

function verify(args) {
  const publicKey = unhex(requireArg(args, "pub"));
  const digest = unhex(requireArg(args, "digest"));
  const signature = unhex(requireArg(args, "sig"));
  console.log(ml_dsa87.verify(signature, digest, publicKey) ? "valid" : "invalid");
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  if (cmd === "keygen") return keygen(args);
  if (cmd === "pubkey") return pubkey(args);
  if (cmd === "sign") return sign(args);
  if (cmd === "verify") return verify(args);
  console.error(
    "commands: keygen [--out file] | pubkey --priv <hex> | sign --priv <hex> --digest 0x.. | verify --pub <hex> --digest 0x.. --sig <hex>",
  );
  process.exit(1);
}

try {
  main();
} catch (err) {
  console.error("error:", err.message);
  process.exit(1);
}
