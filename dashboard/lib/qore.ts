import net from "node:net"
import dns from "node:dns"

// An unreachable IPv6 route makes undici's happy-eyeballs stall on every call.
// These tweaks are server-only; browser bundles import `lib/chain.ts` instead.
net.setDefaultAutoSelectFamily(false)
dns.setDefaultResultOrder("ipv4first")

export * from "./chain"
