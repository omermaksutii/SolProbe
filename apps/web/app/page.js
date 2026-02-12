"use client";

import { useEffect, useMemo, useRef, useState } from "react";

const DEFAULT_API_BASE = "http://127.0.0.1:4100";
const DEFAULT_CONTRACT_ADDRESS = "0x2222222222222222222222222222222222222222";
const DEFAULT_SENDER = "0x1111111111111111111111111111111111111111";
const DEFAULT_CHAIN_KEYS = ["ethereum", "arbitrum", "base", "berachain"];
const FALLBACK_CHAIN_OPTIONS = [
  "ethereum",
  "arbitrum",
  "base",
  "berachain",
  "polygon",
  "bsc",
  "anvil",
];

const COUNTER_ABI = [
  {
    inputs: [],
    name: "increment",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [],
    name: "number",
    outputs: [{ internalType: "uint256", name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
];

const DRY_RUN_SCENARIO = {
  id: "counter-dry-run",
  version: "1.0.0",
  description: "Dry-run probe for function behavior across chains",
  steps: [
    {
      type: "tx",
      label: "increment-dry",
      contract: "Counter",
      function: "increment()",
      args: [],
      from: DEFAULT_SENDER,
      txMode: "simulate",
    },
    {
      type: "call",
      label: "read-number",
      contract: "Counter",
      function: "number()",
      args: [],
    },
    {
      type: "expect",
      label: "number-should-be-empty",
      expect: { op: "=", value: "0x" },
    },
  ],
};

const STATEFUL_SCENARIO = {
  id: "counter-stateful",
  version: "1.0.0",
  description: "Execute stateful tx then validate storage update",
  steps: [
    {
      type: "tx",
      label: "increment-exec",
      contract: "Counter",
      function: "increment()",
      args: [],
      from: "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266",
      txMode: "execute",
    },
    {
      type: "call",
      label: "read-number-after-exec",
      contract: "Counter",
      function: "number()",
      args: [],
    },
    {
      type: "expect",
      label: "number-should-be-1",
      expect: { op: "=", value: "1" },
    },
  ],
};

function prettyJson(value) {
  try {
    return JSON.stringify(
      value,
      (_, current) => (typeof current === "bigint" ? current.toString() : current),
      2,
    );
  } catch {
    return String(value);
  }
}

function safeJsonParse(text, label) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label}: invalid JSON`);
  }
}

function functionSignature(fn) {
  const types = (fn.inputs ?? []).map((item) => item.type).join(",");
  return `${fn.name}(${types})`;
}

function isArrayType(type) {
  return /\[[0-9]*\]$/.test(type);
}

function isTupleType(type) {
  return type.startsWith("tuple");
}

function isNumericType(type) {
  return type.startsWith("uint") || type.startsWith("int");
}

function isBooleanType(type) {
  return type === "bool";
}

function isHexType(type) {
  return type === "bytes" || type.startsWith("bytes");
}

function placeholderForType(type) {
  if (isTupleType(type)) return '{"field": "value"}';
  if (isArrayType(type)) return "[\"value\"]";
  if (isNumericType(type)) return "0";
  if (isBooleanType(type)) return "false";
  if (type === "address") return "0x0000000000000000000000000000000000000001";
  if (isHexType(type)) return "0x";
  return "";
}

function coerceArgInput(type, rawValue) {
  const trimmed = String(rawValue ?? "").trim();

  if (!trimmed) {
    if (isArrayType(type)) return [];
    if (isTupleType(type)) return {};
    if (isBooleanType(type)) return false;
    if (isNumericType(type)) return "0";
    if (isHexType(type)) return "0x";
    return "";
  }

  if (isArrayType(type) || isTupleType(type)) {
    try {
      return JSON.parse(trimmed);
    } catch {
      throw new Error(`Invalid JSON value for ${type}: ${trimmed}`);
    }
  }

  if (isBooleanType(type)) {
    const normalized = trimmed.toLowerCase();
    if (normalized === "true" || normalized === "1") return true;
    if (normalized === "false" || normalized === "0") return false;
    throw new Error(`Invalid boolean: ${trimmed}`);
  }

  if (isNumericType(type)) {
    return trimmed;
  }

  return trimmed;
}

function extractAbiArrayFromPayload(input) {
  if (Array.isArray(input)) return input;
  if (!input || typeof input !== "object") {
    throw new Error("ABI payload must be an array or object");
  }

  if (Array.isArray(input.abi)) return input.abi;

  if (input.abi && typeof input.abi === "object" && Array.isArray(input.abi.abi)) {
    return input.abi.abi;
  }

  if (input.output && typeof input.output === "object" && Array.isArray(input.output.abi)) {
    return input.output.abi;
  }

  throw new Error("ABI payload must include an abi array");
}

function inferAliasFromPayload(payload, overrideAlias) {
  if (overrideAlias?.trim()) return overrideAlias.trim();

  if (!payload || typeof payload !== "object") return "TargetContract";

  const direct = payload.contractAlias ?? payload.contractName;
  if (typeof direct === "string" && direct.trim()) return direct.trim();

  if (payload.abi && typeof payload.abi === "object" && !Array.isArray(payload.abi)) {
    const nested = payload.abi.contractName;
    if (typeof nested === "string" && nested.trim()) return nested.trim();
  }

  if (payload.output && typeof payload.output === "object") {
    const nested = payload.output.contractName;
    if (typeof nested === "string" && nested.trim()) return nested.trim();
  }

  return "TargetContract";
}

function compactAbiPayload(parsed, alias) {
  const abi = extractAbiArrayFromPayload(parsed);
  const contractName = inferAliasFromPayload(parsed, alias);
  return {
    contractName,
    abi,
    ...(alias ? { contractAlias: alias } : {}),
  };
}

function localIntrospectAbiPayload(payload, alias) {
  const abi = extractAbiArrayFromPayload(payload)
    .filter((item) => item?.type === "function" && typeof item.name === "string")
    .map((fn) => ({
      ...fn,
      stateMutability: fn.stateMutability ?? "nonpayable",
      inputs: fn.inputs ?? [],
      outputs: fn.outputs ?? [],
    }));

  if (!abi.length) {
    throw new Error("No functions found in ABI payload");
  }

  const contractAlias = inferAliasFromPayload(payload, alias);

  return {
    contractAlias,
    abi,
    functions: abi.map((fn) => ({
      name: fn.name,
      stateMutability: fn.stateMutability,
      inputCount: fn.inputs.length,
      outputCount: fn.outputs.length,
      signature: functionSignature(fn),
    })),
  };
}

function scenarioPlaceholderForType(type) {
  if (isArrayType(type)) return [];
  if (isTupleType(type)) return {};
  if (isNumericType(type)) return "0";
  if (isBooleanType(type)) return false;
  if (type === "address") return "0x0000000000000000000000000000000000000001";
  if (isHexType(type)) return "0x";
  return "";
}

function buildLocalSmokeScenario(summary, scenarioId) {
  const id = scenarioId || "all-functions-smoke";

  const steps = summary.abi.map((fn, index) => {
    const mutability = fn.stateMutability ?? "nonpayable";
    const isRead = mutability === "view" || mutability === "pure";
    return {
      type: isRead ? "call" : "tx",
      label: `${isRead ? "call" : "tx"}-${index + 1}-${fn.name}`,
      contract: summary.contractAlias,
      function: functionSignature(fn),
      args: (fn.inputs ?? []).map((input) => scenarioPlaceholderForType(input.type)),
      ...(isRead ? {} : { txMode: "simulate" }),
    };
  });

  return {
    id,
    version: "1.0.0",
    description: `Auto-generated smoke scenario for ${summary.contractAlias} (${steps.length} functions)`,
    steps,
  };
}

function withTxMode(scenario, txMode) {
  return {
    ...scenario,
    steps: (scenario.steps ?? []).map((step) =>
      step.type === "tx" && !step.txMode
        ? {
            ...step,
            txMode,
          }
        : step,
    ),
  };
}

function runSummaryFromMulti(report) {
  return {
    requested: report?.summary?.requestedChains ?? "-",
    passed: report?.summary?.passedChains ?? "-",
    failed: report?.summary?.failedChains ?? "-",
    score: report?.audit?.score ?? "-",
  };
}

function runSummaryFromSingle(result) {
  const ok = Boolean(result?.simulation?.success);
  return {
    requested: 1,
    passed: ok ? 1 : 0,
    failed: ok ? 0 : 1,
    score: result?.audit?.score ?? "-",
  };
}

async function readResponseJson(response) {
  const text = await response.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { error: text };
  }
}

export default function Page() {
  const [apiBase, setApiBase] = useState(DEFAULT_API_BASE);

  const [chains, setChains] = useState([]);
  const [selectedChains, setSelectedChains] = useState(DEFAULT_CHAIN_KEYS);
  const [singleChainKey, setSingleChainKey] = useState("berachain");

  const [contractAlias, setContractAlias] = useState("");
  const [contractAddress, setContractAddress] = useState(DEFAULT_CONTRACT_ADDRESS);
  const [senderAddress, setSenderAddress] = useState(DEFAULT_SENDER);
  const [txMode, setTxMode] = useState("simulate");

  const [scenarioId, setScenarioId] = useState("all-functions-smoke");
  const [scenarioText, setScenarioText] = useState(prettyJson(DRY_RUN_SCENARIO));

  const [sourceType, setSourceType] = useState("abi");
  const [sourceText, setSourceText] = useState(prettyJson(COUNTER_ABI));

  const [activeAlias, setActiveAlias] = useState("Counter");
  const [activeAbi, setActiveAbi] = useState(COUNTER_ABI);

  const [functionRunMode, setFunctionRunMode] = useState("backend-simulate");
  const [functionValueWei, setFunctionValueWei] = useState("");
  const [includeAudit, setIncludeAudit] = useState(false);
  const [selectedFunctionSignature, setSelectedFunctionSignature] = useState("");
  const [functionArgs, setFunctionArgs] = useState([]);

  const [summary, setSummary] = useState({ requested: "-", passed: "-", failed: "-", score: "-" });

  const [introspectionOutput, setIntrospectionOutput] = useState("No contract analyzed yet.");
  const [functionResultOutput, setFunctionResultOutput] = useState("No function run yet.");
  const [chainsOutput, setChainsOutput] = useState("No run yet.");
  const [comparisonOutput, setComparisonOutput] = useState("No run yet.");
  const [auditOutput, setAuditOutput] = useState("No run yet.");
  const [campaignOutput, setCampaignOutput] = useState("No campaign run yet.");
  const [runsOutput, setRunsOutput] = useState("No runs loaded yet.");
  const [diffOutput, setDiffOutput] = useState("No diff loaded yet.");
  const [packsOutput, setPacksOutput] = useState("No packs loaded yet.");

  const [runs, setRuns] = useState([]);
  const [historyRunId, setHistoryRunId] = useState("");
  const [diffOtherRunId, setDiffOtherRunId] = useState("");

  const [walletAddress, setWalletAddress] = useState("");
  const [walletChainId, setWalletChainId] = useState("");
  const [notice, setNotice] = useState("");

  const [loading, setLoading] = useState({
    chains: false,
    runs: false,
    analyze: false,
    generate: false,
    probe: false,
    campaign: false,
    runFn: false,
    connectWallet: false,
    replay: false,
    diff: false,
    packs: false,
  });

  const walletListenersBound = useRef(false);

  const functionEntries = useMemo(() => {
    return (activeAbi ?? [])
      .filter((item) => item?.type === "function" && typeof item.name === "string")
      .map((item) => ({
        ...item,
        signature: functionSignature(item),
        stateMutability: item.stateMutability ?? "nonpayable",
        inputs: item.inputs ?? [],
        outputs: item.outputs ?? [],
      }));
  }, [activeAbi]);

  const selectedFunction = useMemo(() => {
    return functionEntries.find((entry) => entry.signature === selectedFunctionSignature) ?? null;
  }, [functionEntries, selectedFunctionSignature]);

  const normalizedApiBase = apiBase.trim().replace(/\/+$/, "");

  const walletStatus = walletAddress
    ? `Wallet: ${walletAddress}${walletChainId ? ` | chainId ${walletChainId}` : ""}`
    : "Wallet: not connected";

  useEffect(() => {
    if (!functionEntries.length) {
      setSelectedFunctionSignature("");
      setFunctionArgs([]);
      return;
    }

    if (!functionEntries.some((item) => item.signature === selectedFunctionSignature)) {
      const first = functionEntries[0];
      setSelectedFunctionSignature(first.signature);
      setFunctionArgs((first.inputs ?? []).map((input) => placeholderForType(input.type)));
    }
  }, [functionEntries, selectedFunctionSignature]);

  useEffect(() => {
    if (!selectedFunction) return;
    setFunctionArgs((selectedFunction.inputs ?? []).map((input) => placeholderForType(input.type)));
  }, [selectedFunctionSignature]);

  useEffect(() => {
    if (!selectedChains.length) return;
    if (!selectedChains.includes(singleChainKey)) {
      setSingleChainKey(selectedChains[0]);
    }
  }, [selectedChains, singleChainKey]);

  useEffect(() => {
    setContractAlias(activeAlias);
  }, [activeAlias]);

  async function request(path, options = {}) {
    const response = await fetch(`${normalizedApiBase}${path}`, options);
    const json = await readResponseJson(response);
    if (!response.ok) {
      throw new Error(json.error ?? `${path} failed (${response.status})`);
    }
    return json;
  }

  function setLoadingKey(key, value) {
    setLoading((prev) => ({ ...prev, [key]: value }));
  }

  function onSelectChain(chainKey) {
    setSelectedChains((prev) => {
      const has = prev.includes(chainKey);
      if (has) {
        const next = prev.filter((item) => item !== chainKey);
        return next.length ? next : [chainKey];
      }
      return [...prev, chainKey];
    });
  }

  function resolveSingleChain() {
    if (singleChainKey) return singleChainKey;
    if (selectedChains.length) return selectedChains[0];
    if (chains[0]?.key) return chains[0].key;
    return "berachain";
  }

  function selectedAlias() {
    return contractAlias.trim() || activeAlias || "TargetContract";
  }

  function buildScenarioContext(alias, address, abi, mode, sender) {
    return {
      defaultSender: sender || DEFAULT_SENDER,
      txMode: mode,
      contracts: {
        [alias]: {
          address,
          abi,
        },
      },
    };
  }

  function collectFunctionArgs() {
    if (!selectedFunction) {
      throw new Error("No function selected");
    }

    return selectedFunction.inputs.map((input, index) =>
      coerceArgInput(input.type, functionArgs[index] ?? ""),
    );
  }

  function currentAbiPayload() {
    const parsed = safeJsonParse(sourceText, "ABI input");
    return compactAbiPayload(parsed, contractAlias);
  }

  function applyIntrospection(data) {
    setActiveAlias(data.contractAlias);
    setActiveAbi(data.abi);
    setIntrospectionOutput(prettyJson(data));
    setNotice(`Detected ${data.functions?.length ?? data.abi?.length ?? 0} functions on ${data.contractAlias}.`);
  }

  async function loadChainsCatalog() {
    setLoadingKey("chains", true);
    try {
      const json = await request("/api/v1/chains");
      const list = Array.isArray(json.chains) ? json.chains : [];
      setChains(list);

      if (list.length) {
        const defaults = DEFAULT_CHAIN_KEYS.filter((key) => list.some((chain) => chain.key === key));
        setSelectedChains(defaults.length ? defaults : [list[0].key]);

        if (list.some((chain) => chain.key === "berachain")) {
          setSingleChainKey("berachain");
        } else {
          setSingleChainKey(list[0].key);
        }
      }
    } catch (error) {
      const fallback = FALLBACK_CHAIN_OPTIONS.map((key) => ({ key, name: key }));
      setChains(fallback);
      setNotice(`Chains API unavailable, using fallback list: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setLoadingKey("chains", false);
    }
  }

  async function refreshRuns({ focusLatest = false } = {}) {
    setLoadingKey("runs", true);
    try {
      const json = await request("/api/v1/runs?limit=25");
      const list = Array.isArray(json.runs) ? json.runs : [];
      setRuns(list);
      setRunsOutput(prettyJson(list));

      if (!list.length) {
        setHistoryRunId("");
        setDiffOtherRunId("");
        return;
      }

      if (focusLatest) {
        setHistoryRunId(list[0].id);
        setDiffOtherRunId(list[0].id);
        return;
      }

      if (!historyRunId || !list.some((run) => run.id === historyRunId)) {
        setHistoryRunId(list[0].id);
      }
      if (!diffOtherRunId || !list.some((run) => run.id === diffOtherRunId)) {
        setDiffOtherRunId(list[0].id);
      }
    } catch (error) {
      setRunsOutput(`<error> ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setLoadingKey("runs", false);
    }
  }

  async function analyzeContract() {
    setLoadingKey("analyze", true);
    setNotice("");
    try {
      if (sourceType === "abi") {
        const payload = currentAbiPayload();

        try {
          const json = await request("/api/v1/introspect/abi", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          applyIntrospection(json);
        } catch (apiError) {
          const local = localIntrospectAbiPayload(payload, contractAlias);
          applyIntrospection({
            ...local,
            note: `Local fallback used because API introspect failed: ${
              apiError instanceof Error ? apiError.message : String(apiError)
            }`,
          });
        }
      } else {
        const json = await request("/api/v1/introspect/solidity", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source: sourceText,
            contractAlias: contractAlias || undefined,
          }),
        });
        applyIntrospection(json);
      }
    } catch (error) {
      setIntrospectionOutput(`<error> ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setLoadingKey("analyze", false);
    }
  }

  async function generateScenario() {
    setLoadingKey("generate", true);
    setNotice("");
    try {
      if (sourceType === "abi") {
        const payload = currentAbiPayload();

        try {
          const json = await request("/api/v1/scenarios/smoke", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              sourceType: "abi",
              scenarioId,
              scenarioVersion: "1.0.0",
              ...payload,
            }),
          });

          applyIntrospection(json);
          setScenarioText(prettyJson(json.scenario));
          setFunctionResultOutput(
            `Scenario generated: ${json.scenario.id} (${json.scenario.steps.length} steps). Select function and run.`,
          );
        } catch (apiError) {
          const localSummary = localIntrospectAbiPayload(payload, contractAlias);
          const scenario = buildLocalSmokeScenario(localSummary, scenarioId);
          applyIntrospection({
            ...localSummary,
            scenario,
            note: `Local fallback used because scenario API failed: ${
              apiError instanceof Error ? apiError.message : String(apiError)
            }`,
          });
          setScenarioText(prettyJson(scenario));
          setFunctionResultOutput(
            `Scenario generated locally: ${scenario.id} (${scenario.steps.length} steps).`,
          );
        }
      } else {
        const json = await request("/api/v1/scenarios/smoke", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sourceType: "solidity",
            source: sourceText,
            contractAlias: contractAlias || undefined,
            scenarioId,
            scenarioVersion: "1.0.0",
          }),
        });
        applyIntrospection(json);
        setScenarioText(prettyJson(json.scenario));
      }
    } catch (error) {
      setFunctionResultOutput(`<error> ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setLoadingKey("generate", false);
    }
  }

  function buildMultiChainPayload() {
    const scenario = withTxMode(safeJsonParse(scenarioText, "Scenario JSON"), txMode);
    const alias = selectedAlias();
    const address = contractAddress.trim();

    if (!address) {
      throw new Error("Contract address is required");
    }

    return {
      chainKeys: selectedChains,
      scenario,
      context: buildScenarioContext(alias, address, activeAbi, txMode, senderAddress),
      audit: {
        contractsRoot: "contracts",
      },
    };
  }

  async function runProbe() {
    setLoadingKey("probe", true);
    setChainsOutput("Running simulation across selected chains...");
    setComparisonOutput("Computing chain comparison...");
    setAuditOutput("Waiting for audit pipeline...");

    try {
      const payload = buildMultiChainPayload();
      const json = await request("/api/v1/jobs/multi-chain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      setSummary(runSummaryFromMulti(json));
      setChainsOutput(prettyJson(json.chains));
      setComparisonOutput(prettyJson(json.comparison));
      setAuditOutput(
        prettyJson({
          score: json.audit?.score,
          risk: json.audit?.risk,
          tools: json.audit?.tools,
          findings: json.audit?.findings,
        }),
      );
      await refreshRuns({ focusLatest: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setChainsOutput(`<error> ${message}`);
      setComparisonOutput(`<error> ${message}`);
      setAuditOutput(`<error> ${message}`);
    } finally {
      setLoadingKey("probe", false);
    }
  }

  async function runCampaign() {
    setLoadingKey("campaign", true);
    setCampaignOutput("Running security campaign...");

    try {
      const scenario = withTxMode(safeJsonParse(scenarioText, "Scenario JSON"), txMode);
      const alias = selectedAlias();
      const address = contractAddress.trim();

      if (!address) {
        throw new Error("Contract address is required");
      }

      const context = buildScenarioContext(alias, address, activeAbi, txMode, senderAddress);
      const payload = {
        campaignId: `${scenario.id}-campaign`,
        title: `Campaign: ${scenario.id}`,
        chainKeys: selectedChains,
        scenarios: [
          {
            id: `${scenario.id}-baseline`,
            tags: ["baseline"],
            scenario,
            context,
          },
        ],
        gates: {
          minAverageAuditScore: 70,
          maxFailedScenarios: 0,
          failOnAnyCritical: true,
        },
        audit: {
          contractsRoot: "contracts",
        },
      };

      const json = await request("/api/v1/campaigns/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      setCampaignOutput(prettyJson(json));
      setSummary({
        requested: json.summary?.requestedChains ?? "-",
        passed: json.summary?.passedScenarios ?? "-",
        failed: json.summary?.failedScenarios ?? "-",
        score: json.audit?.score ?? "-",
      });
      setAuditOutput(
        prettyJson({
          score: json.audit?.score,
          risk: json.audit?.risk,
          tools: json.audit?.tools,
          findings: json.audit?.findings,
        }),
      );
      await refreshRuns({ focusLatest: true });
    } catch (error) {
      setCampaignOutput(`<error> ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setLoadingKey("campaign", false);
    }
  }

  function updateArgValue(index, value) {
    setFunctionArgs((prev) => {
      const next = [...prev];
      next[index] = value;
      return next;
    });
  }

  function buildFunctionRunPayload(mode) {
    if (!selectedFunction) {
      throw new Error("No function selected");
    }

    const address = contractAddress.trim();
    if (!address) {
      throw new Error("Contract address is required");
    }

    const chainKey = resolveSingleChain();
    const args = collectFunctionArgs();

    return {
      runMode: mode,
      chainKey,
      sourceChainKey: chainKey,
      contractAlias: selectedAlias(),
      contractAddress: address,
      abi: activeAbi,
      functionIdentifier: selectedFunction.signature,
      args,
      sender: senderAddress.trim() || DEFAULT_SENDER,
      ...(functionValueWei.trim() ? { value: functionValueWei.trim() } : {}),
      includeAudit,
      ...(includeAudit ? { audit: { contractsRoot: "contracts" } } : {}),
    };
  }

  function applyFunctionRunResult(json) {
    setFunctionResultOutput(prettyJson(json));

    if (json?.result?.simulation && json?.result?.audit) {
      setSummary(runSummaryFromSingle(json.result));
      setChainsOutput(prettyJson([json.result.simulation]));
      setAuditOutput(
        prettyJson({
          score: json.result.audit?.score,
          risk: json.result.audit?.risk,
          tools: json.result.audit?.tools,
          findings: json.result.audit?.findings,
        }),
      );
      return;
    }

    if (json?.result?.summary && json?.result?.chains) {
      setSummary(runSummaryFromMulti(json.result));
      setChainsOutput(prettyJson(json.result.chains));
      setComparisonOutput(prettyJson(json.result.comparison));
      setAuditOutput(
        prettyJson({
          score: json.result.audit?.score,
          risk: json.result.audit?.risk,
          tools: json.result.audit?.tools,
          findings: json.result.audit?.findings,
        }),
      );
    }
  }

  async function runFunctionBackend(mode) {
    const payload = buildFunctionRunPayload(mode);
    const json = await request("/api/v1/functions/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    applyFunctionRunResult(json);
    await refreshRuns({ focusLatest: true });
  }

  function getWalletProvider() {
    if (typeof window === "undefined") return null;
    const provider = window.ethereum;
    if (!provider || typeof provider.request !== "function") return null;
    return provider;
  }

  async function bindWalletListeners(provider) {
    if (walletListenersBound.current || typeof provider.on !== "function") {
      return;
    }

    provider.on("accountsChanged", (accounts) => {
      const address = accounts?.[0] ?? "";
      setWalletAddress(address);
      if (address) setSenderAddress(address);
    });

    provider.on("chainChanged", (chainId) => {
      setWalletChainId(chainId ?? "");
    });

    walletListenersBound.current = true;
  }

  async function connectWallet() {
    setLoadingKey("connectWallet", true);
    try {
      const provider = getWalletProvider();
      if (!provider) {
        throw new Error("No wallet detected. Install MetaMask or Rabby.");
      }

      const accounts = await provider.request({ method: "eth_requestAccounts" });
      const chainId = await provider.request({ method: "eth_chainId" });

      const address = accounts?.[0] ?? "";
      setWalletAddress(address);
      setWalletChainId(chainId ?? "");
      if (address) setSenderAddress(address);

      await bindWalletListeners(provider);
      setNotice(`Wallet connected: ${address}`);
      return address;
    } catch (error) {
      setNotice(`Wallet connection failed: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    } finally {
      setLoadingKey("connectWallet", false);
    }
  }

  function toHexQuantity(value) {
    return `0x${BigInt(value).toString(16)}`;
  }

  async function ensureWalletOnChain(chainKey) {
    const provider = getWalletProvider();
    if (!provider) {
      throw new Error("Wallet provider unavailable");
    }

    const chain = chains.find((item) => item.key === chainKey);
    if (!chain) {
      throw new Error(`Chain profile not found: ${chainKey}`);
    }

    const target = `0x${Number(chain.id).toString(16)}`;
    const current = await provider.request({ method: "eth_chainId" });
    if (String(current).toLowerCase() === target.toLowerCase()) {
      setWalletChainId(current);
      return;
    }

    try {
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: target }],
      });
    } catch (error) {
      if (error?.code !== 4902) {
        throw error;
      }

      await provider.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: target,
            chainName: chain.name || chain.key,
            rpcUrls: [chain.rpcUrl],
            nativeCurrency: {
              name: "Native",
              symbol: "NATIVE",
              decimals: 18,
            },
          },
        ],
      });

      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: target }],
      });
    }

    setWalletChainId(target);
  }

  async function decodeWalletCall(payload, returnData) {
    try {
      const json = await request("/api/v1/functions/decode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          abi: payload.abi,
          functionIdentifier: payload.functionIdentifier,
          args: payload.args,
          returnData,
        }),
      });

      return {
        decoded: json.decoded,
      };
    } catch (error) {
      return {
        decoded: returnData,
        decodeError: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async function runFunctionWallet() {
    const provider = getWalletProvider();
    if (!provider) {
      throw new Error("No wallet provider found");
    }

    let currentWalletAddress = walletAddress;
    if (!currentWalletAddress) {
      currentWalletAddress = await connectWallet();
    }

    const payload = buildFunctionRunPayload("prepare");
    await ensureWalletOnChain(payload.chainKey);

    const prepared = await request("/api/v1/functions/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const tx = {
      from: currentWalletAddress || senderAddress,
      to: payload.contractAddress,
      data: prepared.function.calldata,
      ...(payload.value ? { value: toHexQuantity(payload.value) } : {}),
    };

    if (prepared.function.callKind === "call") {
      const returnData = await provider.request({
        method: "eth_call",
        params: [tx, "latest"],
      });

      const decoded = await decodeWalletCall(payload, returnData);
      applyFunctionRunResult({
        ok: true,
        mode: "wallet",
        chainKey: payload.chainKey,
        function: prepared.function,
        returnData,
        ...decoded,
      });
      return;
    }

    const txHash = await provider.request({
      method: "eth_sendTransaction",
      params: [tx],
    });

    applyFunctionRunResult({
      ok: true,
      mode: "wallet",
      chainKey: payload.chainKey,
      function: prepared.function,
      txHash,
    });
  }

  async function runFunction() {
    setLoadingKey("runFn", true);
    setFunctionResultOutput("Executing function...");

    try {
      if (functionRunMode === "wallet") {
        await runFunctionWallet();
      } else {
        await runFunctionBackend(functionRunMode);
      }
    } catch (error) {
      setFunctionResultOutput(`<error> ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setLoadingKey("runFn", false);
    }
  }

  async function replayRun() {
    if (!historyRunId) {
      setRunsOutput("<error> Select a run to replay");
      return;
    }

    setLoadingKey("replay", true);
    try {
      const json = await request(`/api/v1/runs/${historyRunId}/replay`, {
        method: "POST",
      });

      setRunsOutput(prettyJson(json));

      const replayRunData = json.replayRun;
      if (replayRunData?.kind === "single") {
        setSummary(runSummaryFromSingle(replayRunData.result));
        setChainsOutput(prettyJson([replayRunData.result.simulation]));
      } else if (replayRunData?.kind === "campaign") {
        setSummary({
          requested: replayRunData.result?.summary?.requestedChains ?? "-",
          passed: replayRunData.result?.summary?.passedScenarios ?? "-",
          failed: replayRunData.result?.summary?.failedScenarios ?? "-",
          score: replayRunData.result?.audit?.score ?? "-",
        });
        setCampaignOutput(prettyJson(replayRunData.result));
      } else if (replayRunData?.result?.summary) {
        setSummary(runSummaryFromMulti(replayRunData.result));
        setChainsOutput(prettyJson(replayRunData.result.chains));
        setComparisonOutput(prettyJson(replayRunData.result.comparison));
      }

      await refreshRuns({ focusLatest: true });
    } catch (error) {
      setRunsOutput(`<error> ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setLoadingKey("replay", false);
    }
  }

  async function loadDiff() {
    if (!historyRunId || !diffOtherRunId) {
      setDiffOutput("<error> Provide both run IDs for diff");
      return;
    }

    setLoadingKey("diff", true);
    try {
      const json = await request(`/api/v1/runs/${historyRunId}/diff/${diffOtherRunId}`);
      setDiffOutput(prettyJson(json));
    } catch (error) {
      setDiffOutput(`<error> ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setLoadingKey("diff", false);
    }
  }

  async function loadPacks() {
    setLoadingKey("packs", true);
    try {
      const json = await request("/api/v1/packs");
      setPacksOutput(prettyJson(json.packs ?? []));
    } catch (error) {
      setPacksOutput(`<error> ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setLoadingKey("packs", false);
    }
  }

  function handleFileUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    file.text().then((text) => {
      setSourceText(text);
      if (file.name.toLowerCase().endsWith(".sol")) {
        setSourceType("solidity");
      } else {
        setSourceType("abi");
      }
      setTimeout(() => {
        analyzeContract();
      }, 0);
    });
  }

  function loadDryScenario() {
    setTxMode("simulate");
    setActiveAlias("Counter");
    setActiveAbi(COUNTER_ABI);
    setContractAlias("Counter");
    setSourceType("abi");
    setSourceText(prettyJson(COUNTER_ABI));
    setScenarioText(prettyJson(DRY_RUN_SCENARIO));
  }

  function loadStatefulScenario() {
    setTxMode("execute");
    setActiveAlias("Counter");
    setActiveAbi(COUNTER_ABI);
    setContractAlias("Counter");
    setSourceType("abi");
    setSourceText(prettyJson(COUNTER_ABI));
    setSenderAddress("0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266");
    setScenarioText(prettyJson(STATEFUL_SCENARIO));
  }

  useEffect(() => {
    loadChainsCatalog();
    refreshRuns();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="shell">
      <header className="hero">
        <div>
          <p className="kicker">SolProbe</p>
          <h1>Advanced Contract Test Console</h1>
          <p>
            Upload ABI, auto-detect all functions, run simulate/execute/fork/wallet flows, and track
            risk history across chains.
          </p>
          <div className="hero-tags">
            <span className="hero-tag">Function Studio</span>
            <span className="hero-tag">Fork Simulation</span>
            <span className="hero-tag">Auto Audit</span>
            <span className="hero-tag">Berachain Ready</span>
          </div>
        </div>
        <aside className="hero-side">
          <h3>Workflow</h3>
          <div className="flow">
            <span>Upload ABI</span>
            <span>Analyze</span>
            <span>Generate Scenario</span>
            <span>Run + Compare</span>
          </div>
        </aside>
      </header>

      {notice ? <div className="notice">{notice}</div> : null}

      <div className="layout">
        <section className="stack">
          <article className="panel">
            <div className="panel-head">
              <div>
                <h3>Control</h3>
                <p>API, chain scope, and scenario runner</p>
              </div>
              <span className="badge">Orchestrator</span>
            </div>

            <div className="field">
              <label>API Base URL</label>
              <input value={apiBase} onChange={(event) => setApiBase(event.target.value)} />
            </div>

            <div className="field">
              <label>Chains</label>
              <div className="chain-grid">
                {(chains.length
                  ? chains.map((chain) => chain.key)
                  : FALLBACK_CHAIN_OPTIONS
                ).map((chainKey) => (
                  <label key={chainKey} className="chain-pill">
                    <input
                      type="checkbox"
                      checked={selectedChains.includes(chainKey)}
                      onChange={() => onSelectChain(chainKey)}
                    />
                    {chainKey}
                  </label>
                ))}
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Contract Alias</label>
                <input
                  value={contractAlias}
                  onChange={(event) => setContractAlias(event.target.value)}
                  placeholder="Auto-detect from ABI/Solidity"
                />
              </div>
              <div className="field">
                <label>Contract Address</label>
                <input
                  value={contractAddress}
                  onChange={(event) => setContractAddress(event.target.value)}
                />
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Default Sender</label>
                <input
                  value={senderAddress}
                  onChange={(event) => setSenderAddress(event.target.value)}
                />
              </div>
              <div className="field">
                <label>Transaction Mode</label>
                <select value={txMode} onChange={(event) => setTxMode(event.target.value)}>
                  <option value="simulate">Dry Run (no state mutation)</option>
                  <option value="execute">Execute (stateful tx)</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label>Scenario JSON</label>
              <textarea value={scenarioText} onChange={(event) => setScenarioText(event.target.value)} />
            </div>

            <div className="btn-row">
              <button onClick={runProbe} disabled={loading.probe}>
                {loading.probe ? "Running..." : "Run Multi-Chain Probe"}
              </button>
              <button onClick={runCampaign} disabled={loading.campaign}>
                {loading.campaign ? "Running..." : "Run Security Campaign"}
              </button>
            </div>

            <div className="btn-row" style={{ marginTop: "0.5rem" }}>
              <button className="ghost" onClick={loadDryScenario}>
                Load Dry Scenario
              </button>
              <button className="ghost" onClick={loadStatefulScenario}>
                Load Stateful Scenario
              </button>
            </div>
          </article>

          <article className="panel">
            <div className="panel-head">
              <div>
                <h3>Run History</h3>
                <p>Replay, compare, and inspect previous runs</p>
              </div>
              <button className="ghost" onClick={() => refreshRuns()} disabled={loading.runs}>
                {loading.runs ? "Refreshing..." : "Refresh"}
              </button>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Run ID</label>
                <select value={historyRunId} onChange={(event) => setHistoryRunId(event.target.value)}>
                  {runs.length ? (
                    runs.map((run) => (
                      <option value={run.id} key={run.id}>
                        {run.id.slice(0, 8)} | {run.kind} | {run.scenarioId}
                      </option>
                    ))
                  ) : (
                    <option value="">No runs</option>
                  )}
                </select>
              </div>
              <div className="field">
                <label>Diff Against</label>
                <input
                  value={diffOtherRunId}
                  onChange={(event) => setDiffOtherRunId(event.target.value)}
                  placeholder="another run id"
                />
              </div>
            </div>

            <div className="btn-row">
              <button className="ghost" onClick={replayRun} disabled={loading.replay}>
                {loading.replay ? "Replaying..." : "Replay Selected Run"}
              </button>
              <button className="ghost" onClick={loadDiff} disabled={loading.diff}>
                {loading.diff ? "Loading..." : "Load Diff"}
              </button>
              <button className="ghost" onClick={loadPacks} disabled={loading.packs}>
                {loading.packs ? "Loading..." : "Load Packs"}
              </button>
            </div>

            <div className="outputs" style={{ marginTop: "0.7rem" }}>
              <div className="out-card">
                <h4>Runs</h4>
                <pre>{runsOutput}</pre>
              </div>
              <div className="out-card">
                <h4>Diff / Packs</h4>
                <pre>{`${diffOutput}\n\nPacks:\n${packsOutput}`}</pre>
              </div>
            </div>
          </article>
        </section>

        <section className="stack">
          <article className="panel">
            <div className="panel-head">
              <div>
                <h2>ABI Function Studio</h2>
                <p>Upload ABI or Solidity, auto-detect functions, and test each one directly</p>
              </div>
              <span className="badge">Advanced UI</span>
            </div>

            <div className="grid-3">
              <div className="field">
                <label>Input Type</label>
                <select value={sourceType} onChange={(event) => setSourceType(event.target.value)}>
                  <option value="abi">ABI JSON</option>
                  <option value="solidity">Solidity Source</option>
                </select>
              </div>
              <div className="field">
                <label>Single Test Chain</label>
                <select
                  value={resolveSingleChain()}
                  onChange={(event) => setSingleChainKey(event.target.value)}
                >
                  {(chains.length ? chains : FALLBACK_CHAIN_OPTIONS.map((key) => ({ key, name: key }))).map(
                    (chain) => (
                      <option key={chain.key} value={chain.key}>
                        {chain.name || chain.key} ({chain.key})
                      </option>
                    ),
                  )}
                </select>
              </div>
              <div className="field">
                <label>Scenario ID</label>
                <input value={scenarioId} onChange={(event) => setScenarioId(event.target.value)} />
              </div>
            </div>

            <div className="field" style={{ marginTop: "0.72rem" }}>
              <label>Upload ABI/Solidity file</label>
              <input type="file" onChange={handleFileUpload} />
            </div>

            <div className="field" style={{ marginTop: "0.72rem" }}>
              <label>{sourceType === "abi" ? "ABI JSON" : "Solidity Source"}</label>
              <textarea value={sourceText} onChange={(event) => setSourceText(event.target.value)} />
            </div>

            <div className="btn-row" style={{ marginTop: "0.7rem" }}>
              <button className="ghost" onClick={analyzeContract} disabled={loading.analyze}>
                {loading.analyze ? "Analyzing..." : "Analyze Contract"}
              </button>
              <button className="ghost" onClick={generateScenario} disabled={loading.generate}>
                {loading.generate ? "Generating..." : "Generate All-Function Scenario"}
              </button>
              <button className="ghost" onClick={connectWallet} disabled={loading.connectWallet}>
                {loading.connectWallet ? "Connecting..." : "Connect Wallet"}
              </button>
            </div>

            <p className="status" style={{ marginTop: "0.65rem" }}>
              {walletStatus}
            </p>

            <div className="field" style={{ marginTop: "0.72rem" }}>
              <label>Detected Functions</label>
              <div className="function-catalog">
                {functionEntries.length ? (
                  functionEntries.map((fn) => (
                    <button
                      key={fn.signature}
                      type="button"
                      className={`function-card${selectedFunctionSignature === fn.signature ? " active" : ""}`}
                      onClick={() => setSelectedFunctionSignature(fn.signature)}
                    >
                      <div className="signature">{fn.signature}</div>
                      <div className="meta">
                        {fn.stateMutability} | in:{fn.inputs.length} out:{fn.outputs.length}
                      </div>
                    </button>
                  ))
                ) : (
                  <div className="notice">No functions detected yet. Upload and analyze ABI first.</div>
                )}
              </div>
            </div>

            <div className="grid-3" style={{ marginTop: "0.72rem" }}>
              <div className="field">
                <label>Function</label>
                <select
                  value={selectedFunctionSignature}
                  onChange={(event) => setSelectedFunctionSignature(event.target.value)}
                >
                  {functionEntries.length ? (
                    functionEntries.map((fn) => (
                      <option key={fn.signature} value={fn.signature}>
                        {fn.signature} [{fn.stateMutability}]
                      </option>
                    ))
                  ) : (
                    <option value="">No functions found</option>
                  )}
                </select>
              </div>

              <div className="field">
                <label>Run Mode</label>
                <select value={functionRunMode} onChange={(event) => setFunctionRunMode(event.target.value)}>
                  <option value="backend-simulate">Backend Simulate</option>
                  <option value="backend-execute">Backend Execute</option>
                  <option value="backend-fork">Fork + Simulate</option>
                  <option value="wallet">Wallet (Read/Write)</option>
                </select>
              </div>

              <div className="field">
                <label>Value (wei, optional)</label>
                <input
                  value={functionValueWei}
                  onChange={(event) => setFunctionValueWei(event.target.value)}
                  placeholder="0"
                />
              </div>
            </div>

            <div className="field" style={{ marginTop: "0.72rem" }}>
              <label>Function Inputs</label>
              <div className="args-grid">
                {selectedFunction?.inputs?.length ? (
                  selectedFunction.inputs.map((input, index) => {
                    const complex = isArrayType(input.type) || isTupleType(input.type);
                    const value = functionArgs[index] ?? "";
                    const argName = input.name?.trim() || `arg${index + 1}`;

                    return (
                      <div className="arg-item" key={`${argName}-${index}`}>
                        <label>
                          {argName} ({input.type})
                        </label>
                        {complex ? (
                          <textarea
                            value={value}
                            onChange={(event) => updateArgValue(index, event.target.value)}
                            placeholder={placeholderForType(input.type)}
                          />
                        ) : (
                          <input
                            value={value}
                            onChange={(event) => updateArgValue(index, event.target.value)}
                            placeholder={placeholderForType(input.type)}
                          />
                        )}
                      </div>
                    );
                  })
                ) : (
                  <div className="notice">This function has no inputs.</div>
                )}
              </div>
            </div>

            <div className="inline" style={{ marginTop: "0.7rem" }}>
              <input
                type="checkbox"
                checked={includeAudit}
                onChange={(event) => setIncludeAudit(event.target.checked)}
              />
              <span>Include audit on function run</span>
            </div>

            <div className="btn-row" style={{ marginTop: "0.7rem" }}>
              <button onClick={runFunction} disabled={loading.runFn}>
                {loading.runFn ? "Running..." : "Run Selected Function"}
              </button>
            </div>

            <div className="outputs" style={{ marginTop: "0.78rem" }}>
              <div className="out-card">
                <h4>Introspection</h4>
                <pre>{introspectionOutput}</pre>
              </div>
              <div className="out-card">
                <h4>Function Result</h4>
                <pre>{functionResultOutput}</pre>
              </div>
            </div>
          </article>

          <article className="panel">
            <div className="panel-head">
              <div>
                <h2>Results Center</h2>
                <p>Chain-by-chain execution, comparison and audit output</p>
              </div>
              <span className="badge">Live Metrics</span>
            </div>

            <div className="metrics">
              <article className="metric">
                <h4>Requested Chains</h4>
                <strong>{summary.requested}</strong>
              </article>
              <article className="metric">
                <h4>Passed</h4>
                <strong>{summary.passed}</strong>
              </article>
              <article className="metric">
                <h4>Failed</h4>
                <strong>{summary.failed}</strong>
              </article>
              <article className="metric">
                <h4>Audit Score</h4>
                <strong>{summary.score}</strong>
              </article>
            </div>

            <div className="results-grid" style={{ marginTop: "0.8rem" }}>
              <div className="out-card">
                <h4>Per-Chain</h4>
                <pre>{chainsOutput}</pre>
              </div>
              <div className="out-card">
                <h4>Comparison</h4>
                <pre>{comparisonOutput}</pre>
              </div>
              <div className="out-card">
                <h4>Audit Findings</h4>
                <pre>{auditOutput}</pre>
              </div>
              <div className="out-card">
                <h4>Campaign Output</h4>
                <pre>{campaignOutput}</pre>
              </div>
            </div>
          </article>
        </section>
      </div>
    </main>
  );
}
