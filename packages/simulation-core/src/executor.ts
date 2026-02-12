import type { ChainAdapter } from "../../chain-adapters/src";
import {
  decodeFunctionResult,
  encodeFunctionData,
  isAddress,
  type Abi,
  type AbiFunction,
  type AbiParameter,
  type Hex,
} from "viem";
import type {
  ScenarioContext,
  ScenarioDefinition,
  ScenarioExpectation,
  ScenarioStep,
  SimulationReport,
  StepResult,
} from "./types";

export type PreparedContractFunction = {
  abiFunction: AbiFunction;
  signature: string;
  coercedArgs: unknown[];
  calldata: Hex;
  stateMutability: "pure" | "view" | "nonpayable" | "payable";
};

function compareNumeric(actual: bigint, expected: bigint, op: ScenarioExpectation["op"]): boolean {
  if (op === "=") return actual === expected;
  if (op === "!=") return actual !== expected;
  if (op === ">") return actual > expected;
  if (op === ">=") return actual >= expected;
  if (op === "<") return actual < expected;
  return actual <= expected;
}

function toJson(value: unknown): string {
  if (typeof value === "string") return value;
  const text = JSON.stringify(
    value,
    (_, current) => (typeof current === "bigint" ? current.toString() : current),
    2,
  );
  return text ?? String(value);
}

function signatureOfAbiFunction(abiFunction: AbiFunction): string {
  const inputTypes = abiFunction.inputs.map((input) => input.type).join(",");
  return `${abiFunction.name}(${inputTypes})`;
}

function parseBigInt(value: unknown): bigint | null {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || !Number.isInteger(value)) return null;
    return BigInt(value);
  }
  if (typeof value !== "string") return null;

  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    return BigInt(trimmed);
  } catch {
    return null;
  }
}

function parseBoolean(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === "true" || normalized === "1") return true;
  if (normalized === "false" || normalized === "0") return false;
  throw new Error(`Invalid boolean value: ${String(value)}`);
}

function parseHex(value: unknown): Hex {
  const candidate = String(value).trim();
  if (!/^0x[0-9a-fA-F]*$/.test(candidate)) {
    throw new Error(`Invalid hex value: ${candidate}`);
  }
  return candidate as Hex;
}

function parseArrayValue(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed;
  }
  throw new Error(`Expected array value, got: ${String(value)}`);
}

function coerceByParameter(parameter: AbiParameter, value: unknown): unknown {
  const { type } = parameter;

  if (/\[[0-9]*\]$/.test(type)) {
    const baseType = type.replace(/\[[0-9]*\]$/, "");
    const childParameter = {
      ...parameter,
      type: baseType as AbiParameter["type"],
    };

    return parseArrayValue(value).map((entry) => coerceByParameter(childParameter, entry));
  }

  if (type === "tuple") {
    const components: AbiParameter[] =
      "components" in parameter && Array.isArray(parameter.components)
        ? (parameter.components as AbiParameter[])
        : [];
    if (Array.isArray(value)) {
      if (value.length !== components.length) {
        throw new Error(
          `Tuple length mismatch, expected ${components.length} values but received ${value.length}`,
        );
      }
      return components.map((component: AbiParameter, index: number) =>
        coerceByParameter(component, value[index]),
      );
    }

    if (typeof value === "object" && value !== null) {
      return components.map((component: AbiParameter) => {
        const componentName = component.name;
        if (!componentName) {
          throw new Error("Tuple component name missing; provide tuple values as array");
        }
        const componentValue = (value as Record<string, unknown>)[componentName];
        return coerceByParameter(component, componentValue);
      });
    }

    throw new Error("Tuple argument must be an object or array");
  }

  if (type.startsWith("uint") || type.startsWith("int")) {
    const parsed = parseBigInt(value);
    if (parsed === null) {
      throw new Error(`Invalid numeric value: ${String(value)}`);
    }
    return parsed;
  }

  if (type === "bool") {
    return parseBoolean(value);
  }

  if (type === "address") {
    const candidate = String(value).trim();
    if (!isAddress(candidate)) {
      throw new Error(`Invalid address value: ${candidate}`);
    }
    return candidate as `0x${string}`;
  }

  if (type === "bytes" || type.startsWith("bytes")) {
    return parseHex(value);
  }

  if (type === "string") {
    return String(value);
  }

  return value;
}

function resolveFunction(abi: Abi, functionIdentifier: string, args: unknown[]): AbiFunction {
  const usesSignature = functionIdentifier.includes("(");
  const matches = abi.filter(
    (item): item is AbiFunction =>
      item.type === "function" &&
      (usesSignature
        ? signatureOfAbiFunction(item) === functionIdentifier
        : item.name === functionIdentifier && item.inputs.length === args.length),
  );

  if (!matches.length) {
    const descriptor = usesSignature
      ? functionIdentifier
      : `${functionIdentifier} with ${args.length} args`;
    throw new Error(
      `Function not found in ABI: ${descriptor}. Check selected function and argument shape.`,
    );
  }

  if (matches.length > 1) {
    throw new Error(
      `Ambiguous overloaded function: ${functionIdentifier}. Use a full function signature.`,
    );
  }

  return matches[0];
}

function decodeResult(abiFunction: AbiFunction, returnData: Hex): unknown {
  if (returnData === "0x") return "0x";

  try {
    return decodeFunctionResult({
      abi: [abiFunction] as Abi,
      functionName: abiFunction.name,
      data: returnData,
    });
  } catch {
    return returnData;
  }
}

export function prepareContractFunction(input: {
  abi: Abi;
  functionIdentifier: string;
  args?: unknown[];
}): PreparedContractFunction {
  const rawArgs = input.args ?? [];
  const abiFunction = resolveFunction(input.abi, input.functionIdentifier, rawArgs);
  const coercedArgs = abiFunction.inputs.map((parameter, index) =>
    coerceByParameter(parameter, rawArgs[index]),
  );
  const calldata = encodeFunctionData({
    abi: [abiFunction] as Abi,
    functionName: abiFunction.name,
    args: coercedArgs,
  });
  const signature = signatureOfAbiFunction(abiFunction);
  const stateMutability = abiFunction.stateMutability ?? "nonpayable";

  return {
    abiFunction,
    signature,
    coercedArgs,
    calldata,
    stateMutability,
  };
}

function evaluateExpectation(
  step: ScenarioStep,
  outputsByLabel: Map<string, unknown>,
  lastOutputLabel: string | undefined,
): StepResult {
  const sourceLabel = step.expect?.source ?? lastOutputLabel;
  if (!sourceLabel) {
    return {
      label: step.label,
      type: step.type,
      success: false,
      error: "Expectation has no source output. Set expect.source or run a prior call/tx step.",
    };
  }

  const actualValue = outputsByLabel.get(sourceLabel);
  const expectedValueRaw = step.expect?.value ?? "0";
  const op = step.expect?.op ?? "=";

  const actualNumeric = parseBigInt(actualValue);
  const expectedNumeric = parseBigInt(expectedValueRaw);

  if (actualNumeric !== null && expectedNumeric !== null) {
    const ok = compareNumeric(actualNumeric, expectedNumeric, op);
    return {
      label: step.label,
      type: step.type,
      success: ok,
      output: actualNumeric.toString(),
      error: ok
        ? undefined
        : `Expectation failed for ${sourceLabel}: ${actualNumeric} ${op} ${expectedNumeric}`,
    };
  }

  if (op !== "=" && op !== "!=") {
    return {
      label: step.label,
      type: step.type,
      success: false,
      output: toJson(actualValue),
      error: `Operator ${op} requires numeric values`,
    };
  }

  const actualText = toJson(actualValue);
  const expectedText = expectedValueRaw;
  const ok = op === "=" ? actualText === expectedText : actualText !== expectedText;
  return {
    label: step.label,
    type: step.type,
    success: ok,
    output: actualText,
    error: ok
      ? undefined
      : `Expectation failed for ${sourceLabel}: ${actualText} ${op} ${expectedText}`,
  };
}

export async function executeScenario(
  adapter: ChainAdapter,
  scenario: ScenarioDefinition,
  context: ScenarioContext,
): Promise<SimulationReport> {
  const startedAt = new Date().toISOString();
  const results: StepResult[] = [];
  const outputsByLabel = new Map<string, unknown>();
  let lastOutputLabel: string | undefined;

  for (const step of scenario.steps) {
    if (step.type === "expect") {
      const result = evaluateExpectation(step, outputsByLabel, lastOutputLabel);
      results.push(result);
      if (!result.success) break;
      continue;
    }

    if (step.type === "advanceTime") {
      const seconds = step.seconds ?? 0;
      const result = await adapter.advanceTime(seconds);
      results.push({
        label: step.label,
        type: step.type,
        success: result.success,
        output: result.timestamp ? result.timestamp.toString() : String(seconds),
        error: result.error,
      });
      if (!result.success) break;
      continue;
    }

    if (!step.contract || !step.function) {
      results.push({
        label: step.label,
        type: step.type,
        success: false,
        error: "Call/tx steps require contract and function fields",
      });
      break;
    }

    try {
      const contract = context.contracts[step.contract];
      if (!contract) {
        results.push({
          label: step.label,
          type: step.type,
          success: false,
          error: `Unknown contract alias: ${step.contract}`,
        });
        break;
      }

      const rawArgs = step.args ?? [];
      const prepared = prepareContractFunction({
        abi: contract.abi,
        functionIdentifier: step.function,
        args: rawArgs,
      });
      const { abiFunction, calldata } = prepared;

      if (step.type === "call") {
        const callResult = await adapter.call({
          to: contract.address,
          data: calldata,
          from: step.from ?? context.defaultSender,
          value: step.value ? BigInt(step.value) : undefined,
        });

        const success = callResult.success;
        const decodedOutput = decodeResult(abiFunction, callResult.returnData ?? "0x");
        const output = toJson(decodedOutput);
        outputsByLabel.set(step.label, decodedOutput);
        lastOutputLabel = step.label;

        results.push({
          label: step.label,
          type: step.type,
          success,
          output,
          gasUsed: callResult.gasUsed ? callResult.gasUsed.toString() : undefined,
          calldata,
          address: contract.address,
          error: callResult.error,
        });

        if (!success) break;
        continue;
      }

      if (step.type === "tx") {
        const txMode = step.txMode ?? context.txMode ?? "simulate";
        const txResult = await adapter.simulateTx({
          from:
            step.from ??
            context.defaultSender ??
            ("0x0000000000000000000000000000000000000001" as `0x${string}`),
          to: contract.address,
          data: calldata,
          value: step.value ? BigInt(step.value) : undefined,
          mode: txMode,
        });

        outputsByLabel.set(step.label, txResult.txHash ?? "0x");
        lastOutputLabel = step.label;

        results.push({
          label: step.label,
          type: step.type,
          success: txResult.success,
          output: txResult.txHash,
          gasUsed: txResult.gasUsed ? txResult.gasUsed.toString() : undefined,
          executionMode: txResult.executionMode,
          calldata,
          address: contract.address,
          txReceipt: txResult.receipt
            ? {
                status: txResult.receipt.status,
                blockNumber: txResult.receipt.blockNumber?.toString(),
                gasUsed: txResult.receipt.gasUsed?.toString(),
              }
            : undefined,
          error: txResult.error,
        });

        if (!txResult.success) break;
      }
    } catch (error) {
      results.push({
        label: step.label,
        type: step.type,
        success: false,
        error: String(error),
      });
      break;
    }
  }

  const success = results.every((r) => r.success);
  const endedAt = new Date().toISOString();

  return {
    scenarioId: scenario.id,
    scenarioVersion: scenario.version,
    chainKey: adapter.profile.key,
    chain: {
      key: adapter.profile.key,
      id: adapter.profile.id,
      name: adapter.profile.name,
      network: adapter.profile.network,
      rpcUrl: adapter.profile.rpcUrl,
    },
    startedAt,
    endedAt,
    success,
    results,
  };
}
