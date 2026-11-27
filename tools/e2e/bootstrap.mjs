#!/usr/bin/env node
// Bootstrap Qlarc on QoreChain Diana: fund the working accounts from a funded
// account, convert the fUSD bank denom to the ERC-20, register each account's
// ML-DSA-87 key on the native lane, and open its EVM authorisation window.
//
//   FUNDER_MNEMONIC='...' node tools/e2e/bootstrap.mjs fund
//   node tools/e2e/bootstrap.mjs prepare
//   node tools/e2e/bootstrap.mjs status
//
// `fund` signs with the funder's BIP-39 mnemonic, passed in the environment and
// never written to disk. `prepare` uses the EVM keys already in .env and, for a
// missing DEPLOYER_PQ_SECRET / RELAYER_PQ_SECRET, appends a freshly generated
// ML-DSA-87 secret to .env (gitignored, mode 600).
//
// This spends testnet QOR and fUSD. Never point it at mainnet.

import { readFileSync, appendFileSync, chmodSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import dns from "node:dns";
import net from "node:net";
import { decodeAbiParameters, hexToBytes } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import {
  TxClient,
  addressesFrom20,
  calculateFee,
  deriveNativeAccount,
  derivePqcCanonical,
  directSignerFromPrivateKey,
  evmToQor,
  fetchEvmWindow,
  buildRegisterPqcKeyMsg,
  EthNativeSigner,
  qorechainRegistry,
  openEvmWindowMsg,
  qorToEvm,
} from "@qorechain/sdk";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const ENV_PATH = join(root, ".env");

// An unreachable IPv6 route makes undici's happy-eyeballs stall on every call.
// Prefer IPv4 so the reads below fail fast (or succeed) instead of hanging.
net.setDefaultAutoSelectFamily(false);
dns.setDefaultResultOrder("ipv4first");

// ── Environment ──────────────────────────────────────────────────────────────

function readEnvFile() {
  const out = {};
  try {
    for (const line of readFileSync(ENV_PATH, "utf8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 0) continue;
      out[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
    }
  } catch {
    // no .env: rely on the process environment
  }
  return out;
}

const fileEnv = readEnvFile();
const env = (name) => process.env[name] ?? fileEnv[name];

const RPC = env("QORE_EVM_RPC") ?? "https://evm-testnet.qore.host";
const REST = env("QORE_REST") ?? "https://api-testnet.qore.host";
const NATIVE_CHAIN_ID = env("QORE_NATIVE_CHAIN_ID") ?? "qorechain-diana";
const FUSD = env("FUSD") ?? "0x97143B771D34ddb9130b807b135Ae675A5a963CA";

function required(name) {
  const value = env(name);
  if (!value) throw new Error(`missing ${name} in .env or the environment`);
  return value;
}

// ── HTTP helpers ─────────────────────────────────────────────────────────────

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Retry a flaky endpoint a few times before giving up. */
async function withRetry(fn, attempts = 4) {
  let last;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn();
    } catch (error) {
      last = error;
      await sleep(1500 * (i + 1));
    }
  }
  throw last;
}

async function getJson(url) {
  const res = await withRetry(() => fetch(url));
  const text = await res.text();
  const body = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(`GET ${url} → ${res.status} ${text.slice(0, 300)}`);
  return body;
}

async function postJson(url, body) {
  const res = await withRetry(() =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(`POST ${url} → ${res.status} ${text.slice(0, 300)}`);
  return json;
}

async function evmRpc(method, params) {
  const body = await postJson(RPC, { jsonrpc: "2.0", id: 1, method, params });
  if (body.error) throw new Error(`${method}: ${body.error.message}`);
  return body.result;
}

async function nativeBalance(address) {
  const body = await getJson(`${REST}/cosmos/bank/v1beta1/balances/${address}`);
  return body.balances ?? [];
}

async function authInfo(address) {
  const res = await fetch(`${REST}/cosmos/auth/v1beta1/accounts/${address}`);
  if (res.status === 404) return undefined;
  const body = await res.json();
  if (body.code) throw new Error(`auth ${address}: ${body.message}`);
  const account =
    body.account.base_account ?? body.account.base_vesting_account?.base_account ?? body.account;
  return {
    accountNumber: BigInt(account.account_number ?? 0),
    sequence: BigInt(account.sequence ?? 0),
    pubkeyType: account.pub_key?.["@type"],
  };
}

// A minimal EthBroadcaster over the REST gateway: broadcast, then poll the
// result until the tx lands in a block.
const restTransport = {
  async broadcastTx(bytes) {
    const res = await postJson(`${REST}/cosmos/tx/v1beta1/txs`, {
      tx_bytes: Buffer.from(bytes).toString("base64"),
      mode: "BROADCAST_MODE_SYNC",
    });
    const sent = res.tx_response;
    if (!sent) throw new Error(`unexpected broadcast response: ${JSON.stringify(res)}`);
    if (sent.code !== 0) throw new Error(`refused: code ${sent.code} ${sent.raw_log}`);
    for (let i = 0; i < 40; i += 1) {
      await sleep(1500);
      const q = await fetch(`${REST}/cosmos/tx/v1beta1/txs/${sent.txhash}`);
      if (q.status === 404) continue;
      const body = await q.json();
      const receipt = body.tx_response;
      if (!receipt || receipt.height === "0") continue;
      if (receipt.code !== 0) {
        throw new Error(`tx ${sent.txhash} failed: ${receipt.code} ${receipt.raw_log}`);
      }
      return {
        code: receipt.code,
        transactionHash: sent.txhash,
        height: Number(receipt.height),
        gasUsed: BigInt(receipt.gas_used ?? 0),
        gasWanted: BigInt(receipt.gas_wanted ?? 0),
        rawLog: receipt.raw_log,
      };
    }
    throw new Error(`tx ${sent.txhash} did not land within 60s`);
  },
};

// ── Accounts ─────────────────────────────────────────────────────────────────

const ROLES = ["APPLICANT", "BENEFICIARY", "ISSUING", "ADVISING", "ARBITRATOR"];

// QOR to send to each working account, in uqor. The deployer needs ~1.6 QOR of
// gas for its three CREATEs plus headroom; the relayer submits every LC
// transition; each role only registers its key and opens a window.
// A window's `maxValue` must be backed by the account's balance, and one LC
// transaction can consume ~1.1 QOR of it (gasLimit x maxFeePerGas). The relayer
// submits ~15 LC transactions, so it holds a lot of authorised headroom.
const FUNDING = {
  DEPLOYER: 8_000_000n,
  RELAYER: 30_000_000n,
  APPLICANT: 3_000_000n,
  BENEFICIARY: 3_000_000n,
  ISSUING: 3_000_000n,
  ADVISING: 3_000_000n,
  ARBITRATOR: 3_000_000n,
};

// EVM window bounds per account, in uqor for maxValue (value + maximum fee).
const WINDOWS = {
  DEPLOYER: { blocks: 17_280, maxTxs: 10, maxValue: 7_000_000n },
  RELAYER: { blocks: 17_280, maxTxs: 40, maxValue: 25_000_000n },
  APPLICANT: { blocks: 17_280, maxTxs: 10, maxValue: 2_500_000n },
  BENEFICIARY: { blocks: 17_280, maxTxs: 4, maxValue: 2_500_000n },
  ISSUING: { blocks: 17_280, maxTxs: 4, maxValue: 2_500_000n },
  ADVISING: { blocks: 17_280, maxTxs: 4, maxValue: 2_500_000n },
  ARBITRATOR: { blocks: 17_280, maxTxs: 4, maxValue: 2_500_000n },
};

function loadAccounts() {
  const accounts = {};
  for (const name of ["DEPLOYER", "RELAYER", ...ROLES]) {
    const key = env(`${name}_PRIVATE_KEY`);
    if (!key) throw new Error(`missing ${name}_PRIVATE_KEY`);
    const privateKey = key.startsWith("0x") ? key : `0x${key}`;
    const account = privateKeyToAccount(privateKey);
    accounts[name] = {
      name,
      evm: account.address,
      qor: evmToQor(account.address),
      privateKey,
    };
  }
  return accounts;
}

// ── ML-DSA-87 keys ───────────────────────────────────────────────────────────

/** Decode a secret stored as either 0x-hex or base64 (both appear in .env). */
function secretToBytes(secret) {
  const value = secret.trim();
  const hex = value.startsWith("0x") ? value.slice(2) : value;
  if (/^[0-9a-fA-F]+$/.test(hex) && hex.length % 2 === 0) return hexToBytes(`0x${hex}`);
  return new Uint8Array(Buffer.from(value, "base64"));
}

function pqcKeypairFromSecret(secret) {
  const secretKey = secretToBytes(secret);
  return { publicKey: ml_dsa87.getPublicKey(secretKey), secretKey };
}

/** Read the chain's registered key for an EVM address from the PQC precompile. */
async function onchainPqcKey(evmAddress) {
  const data = `0x850dfe51${evmAddress.slice(2).toLowerCase().padStart(64, "0")}`;
  const result = await evmRpc("eth_call", [{ to: "0x0000000000000000000000000000000000000a02", data }, "latest"]);
  const [registered, algorithmId, publicKey] = decodeAbiParameters(
    [{ type: "bool" }, { type: "uint8" }, { type: "bytes" }, { type: "bool" }],
    result,
  );
  return { registered, algorithmId, publicKey };
}

/**
 * The PQ secret for an account, generated and appended to .env on first use so
 * the association is never only in memory.
 */
function pqSecret(name) {
  const existing = env(`${name}_PQ_SECRET`);
  if (existing) return existing;
  const { secretKey } = ml_dsa87.keygen();
  const encoded = Buffer.from(secretKey).toString("base64");
  appendFileSync(ENV_PATH, `${name}_PQ_SECRET=${encoded}\n`);
  chmodSync(ENV_PATH, 0o600);
  fileEnv[`${name}_PQ_SECRET`] = encoded;
  console.log(`generated ${name}_PQ_SECRET and appended it to .env`);
  return hex;
}

function unifiedAccount(name, account) {
  const pqc = pqcKeypairFromSecret(pqSecret(name));
  const compressed = secp256k1.getPublicKey(hexToBytes(account.privateKey), true);
  return {
    ...addressesFrom20(hexToBytes(account.evm)),
    privateKey: account.privateKey,
    publicKey: `0x${Buffer.from(compressed).toString("hex")}`,
    pqc,
  };
}

// ── MsgConvertCoin ───────────────────────────────────────────────────────────

// `cosmos.evm.erc20.v1.MsgConvertCoin`: coin (field 1), receiver (2), sender (3).
// Neither the SDK nor cosmjs ships this type, so it is encoded here.
const CONVERT_COIN_TYPE_URL = "/cosmos.evm.erc20.v1.MsgConvertCoin";

const utf8 = (s) => new TextEncoder().encode(s);

function varint(value) {
  let n = BigInt(value);
  const out = [];
  do {
    let byte = Number(n & 0x7fn);
    n >>= 7n;
    if (n > 0n) byte |= 0x80;
    out.push(byte);
  } while (n > 0n);
  return out;
}

function bytesField(field, bytes) {
  return [...varint(field * 8 + 2), ...varint(bytes.length), ...bytes];
}

const MsgConvertCoin = {
  fromPartial: (object) => object,
  encode(message) {
    const coin = [
      ...bytesField(1, utf8(message.coin.denom)),
      ...bytesField(2, utf8(message.coin.amount)),
    ];
    const body = [
      ...bytesField(1, coin),
      ...bytesField(2, utf8(message.receiver)),
      ...bytesField(3, utf8(message.sender)),
    ];
    return { finish: () => new Uint8Array(body) };
  },
  decode(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const reader = { i: 0 };
    const readVarint = () => {
      let shift = 0n;
      let value = 0n;
      for (;;) {
        const byte = bytes[reader.i++];
        value |= BigInt(byte & 0x7f) << shift;
        if (!(byte & 0x80)) return value;
        shift += 7n;
      }
    };
    const readBytes = () => {
      const length = Number(readVarint());
      const out = bytes.subarray(reader.i, reader.i + length);
      reader.i += length;
      return out;
    };
    const message = { coin: { denom: "", amount: "" }, receiver: "", sender: "" };
    while (reader.i < bytes.length) {
      const key = Number(readVarint());
      const field = key >> 3;
      if (field === 1) {
        const end = Number(readVarint());
        const start = reader.i;
        while (reader.i < start + end) {
          const sub = Number(readVarint());
          const value = new TextDecoder().decode(readBytes());
          if (sub >> 3 === 1) message.coin.denom = value;
          else if (sub >> 3 === 2) message.coin.amount = value;
        }
      } else if (field === 2 || field === 3) {
        const value = new TextDecoder().decode(readBytes());
        if (field === 2) message.receiver = value;
        else message.sender = value;
      } else {
        break;
      }
    }
    return message;
  },
};

// ── Commands ─────────────────────────────────────────────────────────────────

async function fund() {
  const mnemonic = process.env.FUNDER_MNEMONIC;
  if (!mnemonic) throw new Error("set FUNDER_MNEMONIC in the environment for `fund`");

  const funder = await deriveNativeAccount(mnemonic);
  const pqcKeypair = derivePqcCanonical(funder.address, mnemonic);
  const accounts = loadAccounts();

  console.log(`funder ${funder.address}`);
  console.log(`deployer ${accounts.DEPLOYER.evm}`);

  const onchain = await onchainPqcKey(qorToEvm(funder.address));
  if (!onchain.registered) throw new Error("the funder has no registered ML-DSA-87 key");
  if (Buffer.compare(hexToBytes(onchain.publicKey), Buffer.from(pqcKeypair.publicKey)) !== 0) {
    throw new Error("the derived ML-DSA-87 key does not match the funder's registered key");
  }
  console.log("funder PQ key matches the key registered on chain");

  const balances = await nativeBalance(funder.address);
  const qor = balances.find((b) => b.denom === "uqor")?.amount ?? "0";
  console.log(`funder balance ${Number(qor) / 1e6} QOR`);

  const signer = await directSignerFromPrivateKey(funder.privateKey, "qor");
  const tx = await TxClient.connect({
    rpcEndpoint: `https://rpc-testnet.qore.host`,
    rest: REST,
    signer,
    pqcKeypair,
    registryTypes: [[CONVERT_COIN_TYPE_URL, MsgConvertCoin]],
  });

  const total = Object.values(FUNDING).reduce((a, b) => a + b, 0n);
  if (BigInt(qor) < total + 2_000_000n) {
    throw new Error(`funder needs ${Number(total) / 1e6} QOR plus fees, has ${Number(qor) / 1e6}`);
  }

  for (const [name, amount] of Object.entries(FUNDING)) {
    const account = accounts[name];
    const existing = await nativeBalance(account.qor);
    const held = BigInt(existing.find((b) => b.denom === "uqor")?.amount ?? "0");
    if (held >= amount) {
      console.log(`${name} already holds ${Number(held) / 1e6} QOR, skipping`);
      continue;
    }
    const send = amount - held;
    const result = await tx.bankSend(account.qor, [{ denom: "uqor", amount: send.toString() }]);
    console.log(`sent ${Number(send) / 1e6} QOR to ${name} ${account.qor} → ${result.transactionHash}`);
  }

  // fUSD arrives as a bank denom that must be converted to the ERC-20 before the
  // contract can move it. The denom is case-sensitive: take the exact string.
  const fBalances = await nativeBalance(funder.address);
  const fusd = fBalances.find((b) => b.denom.toLowerCase().endsWith(FUSD.toLowerCase()));
  const applicant = accounts.APPLICANT.evm;
  const credited = await evmRpc("eth_call", [
    {
      to: FUSD,
      data: `0x70a08231${applicant.slice(2).toLowerCase().padStart(64, "0")}`,
    },
    "latest",
  ]);
  const already = BigInt(credited);
  if (!fusd) {
    if (already === 0n) throw new Error(`the funder holds no ${FUSD} bank denom to convert`);
    console.log(`no bank denom left to convert; applicant holds ${Number(already) / 1e6} fUSD`);
    return;
  }
  if (already >= BigInt(fusd.amount)) {
    console.log(`applicant already holds ${Number(already) / 1e6} fUSD (ERC-20), skipping conversion`);
  } else {
    const amount = (BigInt(fusd.amount) - already).toString();
    const result = await tx.signAndBroadcast(
      [
        {
          typeUrl: CONVERT_COIN_TYPE_URL,
          value: {
            coin: { denom: fusd.denom, amount },
            receiver: applicant,
            sender: funder.address,
          },
        },
      ],
      "auto",
    );
    console.log(
      `converted ${Number(amount) / 1e6} fUSD to the ERC-20 at ${applicant} → ${result.transactionHash}`,
    );
  }
}

const WINDOW_GAS = 600_000;
const REGISTER_GAS = 400_000;

async function openWindow(tx, name, account, unified) {
  const params = WINDOWS[name];
  const auth = await authInfo(account.qor);
  if (!auth) throw new Error(`${name} has no account on the native lane; run \`fund\` first`);
  const fee = calculateFee(WINDOW_GAS, "0.15uqor");
  const result = await tx.signAndBroadcast(restTransport, {
    chainId: NATIVE_CHAIN_ID,
    accountNumber: auth.accountNumber,
    sequence: auth.sequence,
    fee,
    messages: [
      openEvmWindowMsg({
        sender: unified.cosmos,
        blocks: params.blocks,
        maxTxs: params.maxTxs,
        maxValue: params.maxValue.toString(),
      }),
    ],
  });
  console.log(`opened an EVM window for ${name} → ${result.transactionHash}`);
}

async function prepare() {
  const force = process.argv.includes("--force");
  const accounts = loadAccounts();

  for (const name of ["DEPLOYER", "RELAYER", ...ROLES]) {
    const account = accounts[name];
    const unified = unifiedAccount(name, account);
    const signer = new EthNativeSigner(unified, { rest: REST });
    const classical = new EthNativeSigner(unified, { rest: REST, signMode: "classical" });

    const window = await fetchEvmWindow({ rest: REST, address: unified.cosmos });
    if (!force && window.live && BigInt(window.remainingTxs ?? 0) > 0n) {
      console.log(`${name} already has a live window (${window.remainingTxs} txs left)`);
      continue;
    }

    const onchain = await onchainPqcKey(account.evm);
    if (!onchain.registered) {
      const auth = await authInfo(account.qor);
      if (!auth) throw new Error(`${name} has no account; run \`fund\` first`);
      const result = await classical.signAndBroadcast(restTransport, {
        chainId: NATIVE_CHAIN_ID,
        accountNumber: auth.accountNumber,
        sequence: auth.sequence,
        fee: calculateFee(REGISTER_GAS, "0.15uqor"),
        messages: [
          buildRegisterPqcKeyMsg(unified.cosmos, {
            pqcKeypair: unified.pqc,
            ecdsaPubkey: hexToBytes(unified.publicKey),
          }),
        ],
      });
      console.log(`registered ${name} (${account.evm}) ML-DSA-87 key → ${result.transactionHash}`);
    } else if (
      Buffer.compare(hexToBytes(onchain.publicKey), Buffer.from(unified.pqc.publicKey)) !== 0
    ) {
      throw new Error(`${name} has a different PQ key registered on chain`);
    }

    // Registration advances the sequence, so read it fresh before opening.
    await openWindow(signer, name, account, unified);
    const after = await fetchEvmWindow({ rest: REST, address: unified.cosmos });
    console.log(`  window live=${after.live} txs=${after.remainingTxs}`);
  }
}

/**
 * Convert an account's fUSD bank denom to the ERC-20, signed from that account.
 * The faucet drips the bank denom, so this is the step after a claim.
 */
async function convert() {
  const only = process.argv[3];
  const accounts = loadAccounts();
  const registry = qorechainRegistry([[CONVERT_COIN_TYPE_URL, MsgConvertCoin]]);

  for (const name of ["DEPLOYER", "RELAYER", ...ROLES]) {
    if (only && only.toUpperCase() !== name) continue;
    const account = accounts[name];
    const balances = await nativeBalance(account.qor);
    const fusd = balances.find((b) => b.denom.toLowerCase().endsWith(FUSD.toLowerCase()));
    if (!fusd) continue;

    const unified = unifiedAccount(name, account);
    const auth = await authInfo(account.qor);
    const signer = new EthNativeSigner(unified, { rest: REST, registry });
    const result = await signer.signAndBroadcast(restTransport, {
      chainId: NATIVE_CHAIN_ID,
      accountNumber: auth.accountNumber,
      sequence: auth.sequence,
      fee: calculateFee(1_200_000, "0.15uqor"),
      messages: [
        {
          typeUrl: CONVERT_COIN_TYPE_URL,
          value: {
            coin: { denom: fusd.denom, amount: fusd.amount },
            receiver: account.evm,
            sender: unified.cosmos,
          },
        },
      ],
    });
    console.log(
      `converted ${Number(BigInt(fusd.amount)) / 1e6} fUSD to the ERC-20 at ${account.evm} → ${result.transactionHash}`,
    );
  }
}

async function status() {
  const accounts = loadAccounts();
  for (const name of ["DEPLOYER", "RELAYER", ...ROLES]) {
    const account = accounts[name];
    const balances = await nativeBalance(account.qor);
    const qor = balances.find((b) => b.denom === "uqor")?.amount ?? "0";
    const pqc = await onchainPqcKey(account.evm);
    const erc20 = await evmRpc("eth_call", [
      { to: FUSD, data: `0x70a08231${account.evm.slice(2).toLowerCase().padStart(64, "0")}` },
      "latest",
    ]);
    console.log(
      `${name.padEnd(12)} ${account.evm} ${(Number(qor) / 1e6).toFixed(3)} QOR  ` +
        `fUSD ${(Number(BigInt(erc20)) / 1e6).toFixed(2)}  pqc=${pqc.registered}`,
    );
  }
}

const command = process.argv[2];
const commands = { fund, prepare, status, convert };
if (!commands[command]) {
  console.error("usage: bootstrap.mjs <fund|prepare|convert|status> [ACCOUNT] [--force]");
  process.exit(1);
}

commands[command]().catch((error) => {
  console.error(error.stack ?? error.message ?? error);
  process.exit(1);
});
