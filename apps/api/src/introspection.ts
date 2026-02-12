type AbiParameter = {
  name?: string;
  type: string;
  components?: AbiParameter[];
};

type AbiFunction = {
  type: "function";
  name: string;
  stateMutability?: "pure" | "view" | "nonpayable" | "payable";
  inputs?: AbiParameter[];
  outputs?: AbiParameter[];
};

type IntrospectionSummary = {
  contractAlias: string;
  functions: Array<{
    name: string;
    stateMutability: "pure" | "view" | "nonpayable" | "payable";
    inputCount: number;
    outputCount: number;
    signature: string;
  }>;
  abi: AbiFunction[];
};

function splitTopLevelComma(input: string): string[] {
  const out: string[] = [];
  let current = "";
  let depth = 0;

  for (const char of input) {
    if (char === "(") depth += 1;
    if (char === ")") depth = Math.max(0, depth - 1);

    if (char === "," && depth === 0) {
      if (current.trim()) out.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }

  if (current.trim()) out.push(current.trim());
  return out;
}

function cleanParam(param: string): string {
  return param
    .replace(/\b(memory|calldata|storage|indexed)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseParameterList(raw: string): AbiParameter[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  return splitTopLevelComma(trimmed)
    .map(cleanParam)
    .filter(Boolean)
    .map((param, index) => {
      const tokens = param.split(" ").filter(Boolean);
      const type = tokens[0];
      const name = tokens[1] ?? `arg${index + 1}`;
      return { type, name };
    });
}

function mapStateMutability(fragment: string): "pure" | "view" | "nonpayable" | "payable" {
  if (/\bpure\b/.test(fragment)) return "pure";
  if (/\bview\b/.test(fragment)) return "view";
  if (/\bpayable\b/.test(fragment)) return "payable";
  return "nonpayable";
}

function inferAliasFromAbiPayload(input: unknown): string | undefined {
  if (!input || typeof input !== "object") return undefined;
  const obj = input as Record<string, unknown>;
  const contractName = obj.contractName;
  if (typeof contractName === "string" && contractName.trim()) {
    return contractName.trim();
  }
  if (obj.output && typeof obj.output === "object") {
    const output = obj.output as Record<string, unknown>;
    const outputContractName = output.contractName;
    if (typeof outputContractName === "string" && outputContractName.trim()) {
      return outputContractName.trim();
    }
  }
  if (obj.abi && typeof obj.abi === "object" && !Array.isArray(obj.abi)) {
    const nested = obj.abi as Record<string, unknown>;
    const nestedContractName = nested.contractName;
    if (typeof nestedContractName === "string" && nestedContractName.trim()) {
      return nestedContractName.trim();
    }
  }
  return undefined;
}

function extractAbiArray(input: unknown): unknown[] {
  if (Array.isArray(input)) {
    return input;
  }

  if (input && typeof input === "object") {
    const obj = input as Record<string, unknown>;

    if (Array.isArray(obj.abi)) {
      return obj.abi;
    }

    if (obj.abi && typeof obj.abi === "object" && !Array.isArray(obj.abi)) {
      const nestedAbi = (obj.abi as Record<string, unknown>).abi;
      if (Array.isArray(nestedAbi)) {
        return nestedAbi;
      }
    }

    if (obj.output && typeof obj.output === "object") {
      const output = obj.output as Record<string, unknown>;
      if (Array.isArray(output.abi)) {
        return output.abi;
      }
    }
  }

  throw new Error("ABI payload must be an array or an object containing an abi array");
}

function normalizeAbiFunctions(abi: unknown): AbiFunction[] {
  const abiArray = extractAbiArray(abi);

  const functions = abiArray.filter(
    (item): item is AbiFunction =>
      Boolean(item) &&
      typeof item === "object" &&
      (item as { type?: string }).type === "function" &&
      typeof (item as { name?: string }).name === "string",
  );

  if (!functions.length) {
    throw new Error("No function entries found in ABI payload");
  }

  return functions.map((item) => ({
    type: "function",
    name: item.name,
    stateMutability: item.stateMutability ?? "nonpayable",
    inputs: item.inputs ?? [],
    outputs: item.outputs ?? [],
  }));
}

export function parseSolidityToAbi(source: string): AbiFunction[] {
  const functions: AbiFunction[] = [];
  const regex =
    /function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*([^{};]*?)(?:returns\s*\(([^)]*)\))?\s*(?:\{|;)/g;

  for (const match of source.matchAll(regex)) {
    const name = match[1];
    const inputsRaw = match[2] ?? "";
    const middle = match[3] ?? "";
    const outputsRaw = match[4] ?? "";

    functions.push({
      type: "function",
      name,
      stateMutability: mapStateMutability(middle),
      inputs: parseParameterList(inputsRaw),
      outputs: parseParameterList(outputsRaw),
    });
  }

  if (!functions.length) {
    throw new Error("No Solidity functions detected. Ensure source contains contract functions.");
  }

  return functions;
}

function signatureOf(fn: AbiFunction): string {
  const inputTypes = (fn.inputs ?? []).map((item) => item.type).join(",");
  return `${fn.name}(${inputTypes})`;
}

function placeholderForType(type: string): unknown {
  if (/\[[0-9]*\]$/.test(type)) return [];
  if (type.startsWith("uint") || type.startsWith("int")) return "0";
  if (type === "bool") return false;
  if (type === "address") return "0x0000000000000000000000000000000000000001";
  if (type === "string") return "";
  if (type.startsWith("bytes")) return "0x";
  if (type === "tuple") return {};
  return "";
}

export function introspectAbi(input: {
  abi: unknown;
  contractAlias?: string;
}): IntrospectionSummary {
  const abi = normalizeAbiFunctions(input.abi);
  const inferredAlias = inferAliasFromAbiPayload(input.abi);
  const contractAlias = input.contractAlias?.trim() || inferredAlias || "TargetContract";

  return {
    contractAlias,
    functions: abi.map((fn) => ({
      name: fn.name,
      stateMutability: fn.stateMutability ?? "nonpayable",
      inputCount: (fn.inputs ?? []).length,
      outputCount: (fn.outputs ?? []).length,
      signature: signatureOf(fn),
    })),
    abi,
  };
}

export function introspectSolidity(input: {
  source: string;
  contractAlias?: string;
}): IntrospectionSummary {
  const abi = parseSolidityToAbi(input.source);
  const inferredAlias = (() => {
    const match = input.source.match(/\bcontract\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
    return match?.[1];
  })();
  const contractAlias = input.contractAlias?.trim() || inferredAlias || "TargetContract";

  return {
    contractAlias,
    functions: abi.map((fn) => ({
      name: fn.name,
      stateMutability: fn.stateMutability ?? "nonpayable",
      inputCount: (fn.inputs ?? []).length,
      outputCount: (fn.outputs ?? []).length,
      signature: signatureOf(fn),
    })),
    abi,
  };
}

export function buildAllFunctionsSmokeScenario(input: {
  scenarioId?: string;
  scenarioVersion?: string;
  contractAlias?: string;
  abi: AbiFunction[];
}): {
  id: string;
  version: string;
  description: string;
  steps: Array<Record<string, unknown>>;
} {
  const id = input.scenarioId?.trim() || "all-functions-smoke";
  const version = input.scenarioVersion?.trim() || "1.0.0";
  const alias = input.contractAlias?.trim() || "TargetContract";

  const steps = input.abi.map((fn, index) => {
    const args = (fn.inputs ?? []).map((param) => placeholderForType(param.type));
    const stateMutability = fn.stateMutability ?? "nonpayable";
    const isRead = stateMutability === "view" || stateMutability === "pure";
    const prefix = isRead ? "call" : "tx";

    return {
      type: isRead ? "call" : "tx",
      label: `${prefix}-${index + 1}-${fn.name}`,
      contract: alias,
      function: fn.name,
      args,
      ...(isRead ? {} : { txMode: "simulate" }),
    };
  });

  return {
    id,
    version,
    description: `Auto-generated smoke scenario for ${alias} (${input.abi.length} functions)`,
    steps,
  };
}
