export type ChainKind = "evm";

export type ChainProfile = {
  id: number;
  key: string;
  name: string;
  kind: ChainKind;
  rpcUrl: string;
  network: "mainnet" | "testnet" | "local";
};

export type SimulatedTransaction = {
  from: `0x${string}`;
  to: `0x${string}`;
  data: `0x${string}`;
  value?: bigint;
  blockNumber?: bigint;
  mode?: "simulate" | "execute";
};

export type CallRequest = {
  to: `0x${string}`;
  data: `0x${string}`;
  from?: `0x${string}`;
  value?: bigint;
  blockNumber?: bigint;
};

export type CallResult = {
  success: boolean;
  returnData: `0x${string}`;
  gasUsed?: bigint;
  error?: string;
};

export type TxResult = {
  success: boolean;
  txHash?: `0x${string}`;
  gasUsed?: bigint;
  traceId?: string;
  executionMode?: "simulate" | "execute";
  receipt?: {
    status: "success" | "reverted";
    blockNumber?: bigint;
    gasUsed?: bigint;
  };
  error?: string;
};

export type AdvanceTimeResult = {
  success: boolean;
  timestamp?: bigint;
  error?: string;
};

export interface ChainAdapter {
  readonly profile: ChainProfile;
  call(input: CallRequest): Promise<CallResult>;
  simulateTx(input: SimulatedTransaction): Promise<TxResult>;
  advanceTime(seconds: number): Promise<AdvanceTimeResult>;
  fork?(blockNumber?: bigint): Promise<{ forkId: string; blockNumber: bigint }>;
}
