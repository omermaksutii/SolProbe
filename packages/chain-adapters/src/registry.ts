import type { ChainProfile } from "./types";

export const CHAIN_PROFILES: Record<string, ChainProfile> = {
  ethereum: {
    id: 1,
    key: "ethereum",
    name: "Ethereum Mainnet",
    kind: "evm",
    rpcUrl: process.env.ETHEREUM_RPC_URL ?? "https://eth.llamarpc.com",
    network: "mainnet",
  },
  arbitrum: {
    id: 42161,
    key: "arbitrum",
    name: "Arbitrum One",
    kind: "evm",
    rpcUrl: process.env.ARBITRUM_RPC_URL ?? "https://arb1.arbitrum.io/rpc",
    network: "mainnet",
  },
  base: {
    id: 8453,
    key: "base",
    name: "Base",
    kind: "evm",
    rpcUrl: process.env.BASE_RPC_URL ?? "https://mainnet.base.org",
    network: "mainnet",
  },
  polygon: {
    id: 137,
    key: "polygon",
    name: "Polygon",
    kind: "evm",
    rpcUrl: process.env.POLYGON_RPC_URL ?? "https://polygon-rpc.com",
    network: "mainnet",
  },
  bsc: {
    id: 56,
    key: "bsc",
    name: "BNB Smart Chain",
    kind: "evm",
    rpcUrl: process.env.BSC_RPC_URL ?? "https://bsc-dataseed.binance.org",
    network: "mainnet",
  },
  berachain: {
    id: 80094,
    key: "berachain",
    name: "Berachain Mainnet",
    kind: "evm",
    rpcUrl: process.env.BERACHAIN_RPC_URL ?? "https://rpc.berachain.com",
    network: "mainnet",
  },
  berachainBartio: {
    id: 80084,
    key: "berachainBartio",
    name: "Berachain Bartio",
    kind: "evm",
    rpcUrl: process.env.BERACHAIN_BARTIO_RPC_URL ?? "https://bartio.rpc.berachain.com",
    network: "testnet",
  },
  anvil: {
    id: 31337,
    key: "anvil",
    name: "Anvil Local",
    kind: "evm",
    rpcUrl: process.env.ANVIL_RPC_URL ?? "http://127.0.0.1:8545",
    network: "local",
  },
};

export function requireChainProfile(chainKey: string): ChainProfile {
  const profile = CHAIN_PROFILES[chainKey];
  if (!profile) {
    throw new Error(`Unknown chain profile: ${chainKey}`);
  }
  if (!profile.rpcUrl) {
    throw new Error(`Missing RPC URL for chain profile: ${chainKey}`);
  }
  return profile;
}

export function listChainProfiles(): ChainProfile[] {
  return Object.values(CHAIN_PROFILES);
}
