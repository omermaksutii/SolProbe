import { decodeFunctionResult, isAddress, type Abi } from "viem";
import type {
  ScenarioContext,
  ScenarioDefinition,
  ScenarioStep,
} from "../../../packages/simulation-core/src";
import { prepareContractFunction } from "../../../packages/simulation-core/src";
import { introspectAbi } from "./introspection";
import { runSolProbeForkJob, runSolProbeJob } from "./orchestrator";
import type {
  SolProbeFunctionDecodeRequest,
  SolProbeFunctionDecodeResponse,
  SolProbeFunctionPrepared,
  SolProbeFunctionRunRequest,
  SolProbeFunctionRunResponse,
} from "./types";

const DEFAULT_SENDER = "0x0000000000000000000000000000000000000001";
const NO_AUDIT_CONTRACTS_ROOT = "does-not-exist";

function requireAddress(value: unknown, fieldName: string): `0x${string}` {
  const candidate = String(value ?? "").trim();
  if (!candidate || !isAddress(candidate)) {
    throw new Error(`${fieldName} must be a valid EVM address`);
  }
  return candidate;
}

function optionalAddress(value: unknown, fieldName: string): `0x${string}` | undefined {
  if (value === undefined || value === null || String(value).trim() === "") {
    return undefined;
  }
  return requireAddress(value, fieldName);
}

function toFunctionCallKind(
  stateMutability: "pure" | "view" | "nonpayable" | "payable",
): "call" | "tx" {
  return stateMutability === "pure" || stateMutability === "view" ? "call" : "tx";
}

function txModeFromRunMode(runMode: SolProbeFunctionRunRequest["runMode"]): "simulate" | "execute" {
  return runMode === "backend-execute" ? "execute" : "simulate";
}

function toStepValue(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim();
  return text ? text : undefined;
}

function prepareFunctionContext(input: SolProbeFunctionRunRequest): {
  alias: string;
  preparedFunction: SolProbeFunctionPrepared;
  scenario: ScenarioDefinition;
  context: ScenarioContext;
  sourceChainKey?: string;
  audit: { contractsRoot: string } | Record<string, unknown>;
} {
  const summary = introspectAbi({
    abi: input.abi,
    contractAlias: input.contractAlias,
  });
  const alias = input.contractAlias?.trim() || summary.contractAlias || "TargetContract";
  const address = requireAddress(input.contractAddress, "contractAddress");
  const sender = optionalAddress(input.sender, "sender");
  const rawArgs = input.args ?? [];

  const prepared = prepareContractFunction({
    abi: summary.abi as unknown as Abi,
    functionIdentifier: input.functionIdentifier,
    args: rawArgs,
  });
  const callKind = toFunctionCallKind(prepared.stateMutability);
  const txMode = txModeFromRunMode(input.runMode);
  const value = toStepValue(input.value);

  const step: ScenarioStep = {
    type: callKind,
    label: `fn-${prepared.abiFunction.name}`,
    contract: alias,
    function: prepared.signature,
    args: rawArgs,
    from: sender ?? DEFAULT_SENDER,
    ...(value ? { value } : {}),
    ...(callKind === "tx" ? { txMode } : {}),
  };

  const scenario: ScenarioDefinition = {
    id: `function-${prepared.abiFunction.name}`,
    version: "1.0.0",
    description: `Single-function execution for ${prepared.signature}`,
    steps: [step],
  };

  const context: ScenarioContext = {
    defaultSender: sender ?? DEFAULT_SENDER,
    txMode,
    contracts: {
      [alias]: {
        address,
        abi: summary.abi as unknown as Abi,
      },
    },
  };

  const includeAudit = input.includeAudit === true;
  const audit = includeAudit
    ? (input.audit ?? { contractsRoot: "contracts" })
    : { contractsRoot: NO_AUDIT_CONTRACTS_ROOT };

  return {
    alias,
    preparedFunction: {
      alias,
      address,
      name: prepared.abiFunction.name,
      signature: prepared.signature,
      stateMutability: prepared.stateMutability,
      callKind,
      args: prepared.coercedArgs,
      calldata: prepared.calldata,
    },
    scenario,
    context,
    sourceChainKey: input.sourceChainKey,
    audit,
  };
}

export async function runFunctionJob(
  input: SolProbeFunctionRunRequest,
): Promise<SolProbeFunctionRunResponse> {
  if (!input.functionIdentifier?.trim()) {
    throw new Error("functionIdentifier is required");
  }

  const prepared = prepareFunctionContext(input);

  if (input.runMode === "prepare") {
    return {
      ok: true,
      mode: input.runMode,
      function: prepared.preparedFunction,
      scenario: prepared.scenario,
      context: prepared.context,
    };
  }

  if (input.runMode === "backend-fork") {
    const sourceChainKey = input.sourceChainKey ?? input.chainKey;
    if (!sourceChainKey) {
      throw new Error("backend-fork requires sourceChainKey or chainKey");
    }

    const result = await runSolProbeForkJob({
      sourceChainKey,
      sourceRpcUrl: input.sourceRpcUrl,
      blockNumber: input.blockNumber,
      chainKeys: ["anvil"],
      scenario: prepared.scenario,
      context: prepared.context,
      audit: prepared.audit,
      chainOverrides: input.chainOverrides,
    });

    return {
      ok: true,
      mode: input.runMode,
      chainKey: "anvil",
      sourceChainKey,
      function: prepared.preparedFunction,
      scenario: prepared.scenario,
      context: prepared.context,
      result,
    };
  }

  if (!input.chainKey) {
    throw new Error(`${input.runMode} requires chainKey`);
  }

  const result = await runSolProbeJob({
    chainKey: input.chainKey,
    scenario: prepared.scenario,
    context: prepared.context,
    audit: prepared.audit,
    chainOverrides: input.chainOverrides,
  });

  return {
    ok: true,
    mode: input.runMode,
    chainKey: input.chainKey,
    function: prepared.preparedFunction,
    scenario: prepared.scenario,
    context: prepared.context,
    result,
  };
}

export function decodeFunctionCallResult(
  input: SolProbeFunctionDecodeRequest,
): SolProbeFunctionDecodeResponse {
  const returnData = String(input.returnData).trim();
  if (!/^0x[0-9a-fA-F]*$/.test(returnData)) {
    throw new Error("returnData must be a hex string");
  }

  const summary = introspectAbi({
    abi: input.abi,
  });
  const prepared = prepareContractFunction({
    abi: summary.abi as unknown as Abi,
    functionIdentifier: input.functionIdentifier,
    args: input.args ?? [],
  });

  let decoded: unknown = returnData;
  if (returnData !== "0x") {
    try {
      decoded = decodeFunctionResult({
        abi: [prepared.abiFunction] as Abi,
        functionName: prepared.abiFunction.name,
        data: returnData as `0x${string}`,
      });
    } catch {
      decoded = returnData;
    }
  }

  return {
    ok: true,
    functionSignature: prepared.signature,
    functionName: prepared.abiFunction.name,
    decoded,
  };
}
