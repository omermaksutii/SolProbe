import type { Abi } from "viem";

export type ScenarioStepType = "call" | "tx" | "expect" | "advanceTime";
export type TxExecutionMode = "simulate" | "execute";

export type ScenarioExpectation = {
  op: "=" | "!=" | ">" | ">=" | "<" | "<=";
  value: string;
  source?: string;
};

export type ScenarioStep = {
  type: ScenarioStepType;
  label: string;
  contract?: string;
  function?: string;
  args?: unknown[];
  from?: `0x${string}`;
  value?: string;
  txMode?: TxExecutionMode;
  expect?: ScenarioExpectation;
  seconds?: number;
};

export type ScenarioDefinition = {
  id: string;
  version: string;
  description: string;
  steps: ScenarioStep[];
};

export type ScenarioContract = {
  address: `0x${string}`;
  abi: Abi;
};

export type ScenarioContext = {
  contracts: Record<string, ScenarioContract>;
  defaultSender?: `0x${string}`;
  txMode?: TxExecutionMode;
};

export type StepResult = {
  label: string;
  type: ScenarioStepType;
  success: boolean;
  output?: string;
  gasUsed?: string;
  executionMode?: TxExecutionMode;
  calldata?: `0x${string}`;
  address?: `0x${string}`;
  txReceipt?: {
    status: "success" | "reverted";
    blockNumber?: string;
    gasUsed?: string;
  };
  error?: string;
};

export type SimulationReport = {
  scenarioId: string;
  scenarioVersion: string;
  chainKey: string;
  chain: {
    key: string;
    id: number;
    name: string;
    network: "mainnet" | "testnet" | "local";
    rpcUrl: string;
  };
  startedAt: string;
  endedAt: string;
  success: boolean;
  results: StepResult[];
};
