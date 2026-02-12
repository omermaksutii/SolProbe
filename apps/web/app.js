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
      from: "0x1111111111111111111111111111111111111111",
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

const DEFAULT_SENDER = "0x1111111111111111111111111111111111111111";

const state = {
  activeAbi: COUNTER_ABI,
  activeAlias: "Counter",
  introspection: null,
  chains: [],
  wallet: {
    address: null,
    chainId: null,
    listenersBound: false,
  },
};

const nodes = {
  apiBase: document.getElementById("apiBase"),
  contractAlias: document.getElementById("contractAlias"),
  contractAddress: document.getElementById("contractAddress"),
  senderAddress: document.getElementById("senderAddress"),
  txMode: document.getElementById("txMode"),
  scenarioId: document.getElementById("scenarioId"),
  scenarioJson: document.getElementById("scenarioJson"),
  runButton: document.getElementById("runButton"),
  runCampaignButton: document.getElementById("runCampaignButton"),
  sampleButton: document.getElementById("sampleButton"),
  statefulSampleButton: document.getElementById("statefulSampleButton"),
  contractInputType: document.getElementById("contractInputType"),
  contractFileInput: document.getElementById("contractFileInput"),
  contractSourceInput: document.getElementById("contractSourceInput"),
  analyzeContractButton: document.getElementById("analyzeContractButton"),
  generateSmokeScenarioButton: document.getElementById("generateSmokeScenarioButton"),
  singleChainSelect: document.getElementById("singleChainSelect"),
  contractSelect: document.getElementById("contractSelect"),
  functionSelect: document.getElementById("functionSelect"),
  functionRunMode: document.getElementById("functionRunMode"),
  functionCatalog: document.getElementById("functionCatalog"),
  functionArgsContainer: document.getElementById("functionArgsContainer"),
  functionValueWei: document.getElementById("functionValueWei"),
  includeAuditOnFunctionRun: document.getElementById("includeAuditOnFunctionRun"),
  runFunctionButton: document.getElementById("runFunctionButton"),
  functionResultOutput: document.getElementById("functionResultOutput"),
  connectWalletButton: document.getElementById("connectWalletButton"),
  walletStatus: document.getElementById("walletStatus"),
  introspectionOutput: document.getElementById("introspectionOutput"),
  summary: document.getElementById("summary"),
  historyRunId: document.getElementById("historyRunId"),
  diffOtherRunId: document.getElementById("diffOtherRunId"),
  refreshRunsButton: document.getElementById("refreshRunsButton"),
  replayRunButton: document.getElementById("replayRunButton"),
  loadDiffButton: document.getElementById("loadDiffButton"),
  loadPacksButton: document.getElementById("loadPacksButton"),
  runsOutput: document.getElementById("runsOutput"),
  chainsOutput: document.getElementById("chainsOutput"),
  comparisonOutput: document.getElementById("comparisonOutput"),
  auditOutput: document.getElementById("auditOutput"),
  campaignOutput: document.getElementById("campaignOutput"),
  diffOutput: document.getElementById("diffOutput"),
  packsOutput: document.getElementById("packsOutput"),
};

function apiBase() {
  return nodes.apiBase.value.trim().replace(/\/+$/, "");
}

function selectedChains() {
  return [...document.querySelectorAll('.chain-grid input[type="checkbox"]')]
    .filter((node) => node.checked)
    .map((node) => node.value);
}

function selectedSingleChainKey() {
  const value = nodes.singleChainSelect.value.trim();
  if (value) return value;

  const checked = selectedChains();
  if (checked.length) return checked[0];

  const first = state.chains[0]?.key;
  if (first) return first;

  throw new Error("No chain available. Check API /api/v1/chains");
}

function functionSignature(abiFunction) {
  const inputTypes = (abiFunction.inputs ?? []).map((input) => input.type).join(",");
  return `${abiFunction.name}(${inputTypes})`;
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
  if (isBooleanType(type)) return "true|false";
  if (type === "address") return "0x0000000000000000000000000000000000000001";
  if (isHexType(type)) return "0x";
  return "";
}

function coerceArgInput(type, rawValue) {
  const trimmed = rawValue.trim();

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
      throw new Error(`Invalid JSON for ${type}: ${trimmed}`);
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

function safeJsonParse(text, errorPrefix) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${errorPrefix}: invalid JSON`);
  }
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

function extractAbiArrayFromPayload(input) {
  if (Array.isArray(input)) return input;
  if (!input || typeof input !== "object") {
    throw new Error("ABI payload must be an array or artifact object");
  }

  if (Array.isArray(input.abi)) {
    return input.abi;
  }

  if (input.abi && typeof input.abi === "object" && Array.isArray(input.abi.abi)) {
    return input.abi.abi;
  }

  if (input.output && typeof input.output === "object" && Array.isArray(input.output.abi)) {
    return input.output.abi;
  }

  throw new Error("ABI payload must include an abi array");
}

function inferAliasFromAbiPayload(input, overrideAlias) {
  if (overrideAlias?.trim()) return overrideAlias.trim();

  if (!input || typeof input !== "object") return "TargetContract";

  const direct = input.contractAlias ?? input.contractName;
  if (typeof direct === "string" && direct.trim()) return direct.trim();

  if (input.abi && typeof input.abi === "object" && !Array.isArray(input.abi)) {
    const nested = input.abi.contractName;
    if (typeof nested === "string" && nested.trim()) return nested.trim();
  }

  if (input.output && typeof input.output === "object") {
    const nested = input.output.contractName;
    if (typeof nested === "string" && nested.trim()) return nested.trim();
  }

  return "TargetContract";
}

function compactAbiPayload(parsed, alias) {
  const abi = extractAbiArrayFromPayload(parsed);
  const inferredAlias = inferAliasFromAbiPayload(parsed, alias);
  return {
    contractName: inferredAlias,
    abi,
    ...(alias ? { contractAlias: alias } : {}),
  };
}

function localIntrospectAbiPayload(payload, aliasOverride) {
  const abi = extractAbiArrayFromPayload(payload)
    .filter((item) => item?.type === "function" && typeof item.name === "string")
    .map((item) => ({
      ...item,
      stateMutability: item.stateMutability ?? "nonpayable",
      inputs: item.inputs ?? [],
      outputs: item.outputs ?? [],
    }));

  if (!abi.length) {
    throw new Error("No functions found in uploaded ABI");
  }

  const contractAlias = inferAliasFromAbiPayload(payload, aliasOverride);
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
    steps: scenario.steps.map((step) =>
      step.type === "tx" && !step.txMode
        ? {
            ...step,
            txMode,
          }
        : step,
    ),
  };
}

function applySummaryMetrics(values) {
  [...nodes.summary.querySelectorAll(".metric strong")].forEach((strongNode, index) => {
    strongNode.textContent = String(values[index] ?? "-");
  });
}

function renderSummary(report) {
  applySummaryMetrics([
    report.summary.requestedChains,
    report.summary.passedChains,
    report.summary.failedChains,
    report.audit.score,
  ]);
}

function renderSingleSummary(result) {
  applySummaryMetrics([
    1,
    result.simulation.success ? 1 : 0,
    result.simulation.success ? 0 : 1,
    result.audit.score,
  ]);
}

function renderCampaignSummary(result) {
  applySummaryMetrics([
    result.summary.requestedChains,
    result.summary.passedScenarios,
    result.summary.failedScenarios,
    result.audit.score,
  ]);
}

function renderChains(report) {
  nodes.chainsOutput.textContent = JSON.stringify(report.chains, null, 2);
}

function renderComparison(report) {
  nodes.comparisonOutput.textContent = JSON.stringify(report.comparison, null, 2);
}

function renderAudit(report) {
  const output = {
    score: report.audit.score,
    risk: report.audit.risk,
    tools: report.audit.tools,
    findings: report.audit.findings,
  };
  nodes.auditOutput.textContent = JSON.stringify(output, null, 2);
}

function renderFromRunRecord(run) {
  if (!run || !run.result) return;

  if (run.kind === "single") {
    renderSingleSummary(run.result);
    nodes.chainsOutput.textContent = JSON.stringify([run.result.simulation], null, 2);
    nodes.comparisonOutput.textContent = JSON.stringify(
      {
        totalGasByChain: run.totalGasByChain,
        failingStepsByChain: run.failingStepsByChain,
      },
      null,
      2,
    );
    renderAudit(run.result);
    return;
  }

  if (run.kind === "campaign") {
    renderCampaignSummary(run.result);
    nodes.campaignOutput.textContent = JSON.stringify(run.result, null, 2);
    renderAudit(run.result);
    return;
  }

  renderSummary(run.result);
  renderChains(run.result);
  renderComparison(run.result);
  renderAudit(run.result);
}

function showError(message) {
  const text = `<span class="error">${message}</span>`;
  nodes.chainsOutput.innerHTML = text;
  nodes.comparisonOutput.innerHTML = text;
}

function currentAlias() {
  const alias = nodes.contractAlias.value.trim() || state.activeAlias;
  if (!alias) {
    throw new Error("Contract alias is required");
  }
  return alias;
}

function optionalAlias() {
  const alias = nodes.contractAlias.value.trim();
  return alias || undefined;
}

function buildPayload() {
  const chains = selectedChains();
  if (!chains.length) {
    throw new Error("Select at least one chain");
  }

  const txMode = nodes.txMode.value;
  const scenario = withTxMode(safeJsonParse(nodes.scenarioJson.value, "Scenario JSON"), txMode);
  const alias = currentAlias();
  const address = nodes.contractAddress.value.trim();
  if (!address) {
    throw new Error("Contract address is required");
  }

  return {
    chainKeys: chains,
    scenario,
    context: {
      defaultSender: nodes.senderAddress.value.trim() || DEFAULT_SENDER,
      txMode,
      contracts: {
        [alias]: {
          address,
          abi: state.activeAbi,
        },
      },
    },
    audit: {
      contractsRoot: "contracts",
    },
  };
}

function buildCampaignPayload() {
  const chains = selectedChains();
  if (!chains.length) {
    throw new Error("Select at least one chain");
  }

  const txMode = nodes.txMode.value;
  const scenario = withTxMode(safeJsonParse(nodes.scenarioJson.value, "Scenario JSON"), txMode);
  const alias = currentAlias();
  const address = nodes.contractAddress.value.trim();
  if (!address) {
    throw new Error("Contract address is required");
  }

  const context = {
    defaultSender: nodes.senderAddress.value.trim() || DEFAULT_SENDER,
    txMode,
    contracts: {
      [alias]: {
        address,
        abi: state.activeAbi,
      },
    },
  };

  return {
    campaignId: `${scenario.id}-campaign`,
    title: `Campaign: ${scenario.id}`,
    chainKeys: chains,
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
}

function populateRunSelect(runs) {
  const previousValue = nodes.historyRunId.value;
  nodes.historyRunId.innerHTML = "";

  if (!runs.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "No runs";
    nodes.historyRunId.append(option);
    return;
  }

  runs.forEach((run) => {
    const option = document.createElement("option");
    option.value = run.id;
    option.textContent = `${run.id.slice(0, 8)} | ${run.kind} | ${run.scenarioId}`;
    nodes.historyRunId.append(option);
  });

  nodes.historyRunId.value = runs.some((run) => run.id === previousValue) ? previousValue : runs[0].id;
}

function getFunctionEntries() {
  return (state.activeAbi ?? [])
    .filter((item) => item?.type === "function" && typeof item.name === "string")
    .map((item) => ({
      ...item,
      signature: functionSignature(item),
      stateMutability: item.stateMutability ?? "nonpayable",
      inputs: item.inputs ?? [],
      outputs: item.outputs ?? [],
    }));
}

function syncContractSelect() {
  const alias = currentAlias();
  nodes.contractSelect.innerHTML = "";

  const option = document.createElement("option");
  option.value = alias;
  option.textContent = alias;
  nodes.contractSelect.append(option);
}

function selectedFunctionEntry() {
  const signature = nodes.functionSelect.value;
  return getFunctionEntries().find((item) => item.signature === signature);
}

function renderFunctionInputs() {
  const fn = selectedFunctionEntry();
  nodes.functionArgsContainer.innerHTML = "";

  if (!fn) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = "No function selected.";
    nodes.functionArgsContainer.append(empty);
    return;
  }

  if (!fn.inputs.length) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = "This function has no inputs.";
    nodes.functionArgsContainer.append(empty);
    return;
  }

  fn.inputs.forEach((input, index) => {
    const wrapper = document.createElement("div");
    wrapper.className = "arg-field";

    const label = document.createElement("label");
    const argName = input.name?.trim() || `arg${index + 1}`;
    label.textContent = `${argName} (${input.type})`;

    const isComplex = isArrayType(input.type) || isTupleType(input.type);
    const field = isComplex ? document.createElement("textarea") : document.createElement("input");
    field.dataset.paramIndex = String(index);
    field.dataset.paramType = input.type;
    field.placeholder = placeholderForType(input.type);
    field.className = "arg-input";

    if (!isComplex) {
      field.type = "text";
    }

    if (isBooleanType(input.type)) {
      field.value = "false";
    }

    wrapper.append(label, field);
    nodes.functionArgsContainer.append(wrapper);
  });
}

function renderFunctionCatalog() {
  if (!nodes.functionCatalog) return;
  const functions = getFunctionEntries();
  const selectedSignature = nodes.functionSelect.value;
  nodes.functionCatalog.innerHTML = "";

  if (!functions.length) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = "No functions detected yet.";
    nodes.functionCatalog.append(empty);
    return;
  }

  functions.forEach((fn) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = `function-item${fn.signature === selectedSignature ? " active" : ""}`;

    const signature = document.createElement("div");
    signature.className = "function-signature";
    signature.textContent = fn.signature;

    const meta = document.createElement("div");
    meta.className = "function-meta";
    meta.textContent = `${fn.stateMutability} | in:${fn.inputs.length} out:${fn.outputs.length}`;

    card.append(signature, meta);
    card.addEventListener("click", () => {
      nodes.functionSelect.value = fn.signature;
      renderFunctionInputs();
      renderFunctionCatalog();
    });

    nodes.functionCatalog.append(card);
  });
}

function syncFunctionSelect() {
  const previous = nodes.functionSelect.value;
  nodes.functionSelect.innerHTML = "";

  const functions = getFunctionEntries();
  if (!functions.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "No functions found";
    nodes.functionSelect.append(option);
    renderFunctionInputs();
    renderFunctionCatalog();
    return;
  }

  functions.forEach((fn) => {
    const option = document.createElement("option");
    option.value = fn.signature;
    option.textContent = `${fn.signature} [${fn.stateMutability}]`;
    nodes.functionSelect.append(option);
  });

  nodes.functionSelect.value = functions.some((fn) => fn.signature === previous)
    ? previous
    : functions[0].signature;

  renderFunctionInputs();
  renderFunctionCatalog();
}

function applyIntrospection(json) {
  state.introspection = json;
  state.activeAbi = json.abi;
  state.activeAlias = json.contractAlias;

  nodes.contractAlias.value = json.contractAlias;
  nodes.contractSelect.value = json.contractAlias;
  nodes.introspectionOutput.textContent = JSON.stringify(json, null, 2);

  syncContractSelect();
  syncFunctionSelect();
}

function buildAbiPayloadFromText(sourceText, alias) {
  const parsed = safeJsonParse(sourceText, "ABI input");
  return compactAbiPayload(parsed, alias);
}

async function analyzeContract() {
  const sourceType = nodes.contractInputType.value;
  const sourceText = nodes.contractSourceInput.value.trim();
  const alias = optionalAlias();

  if (!sourceText) {
    throw new Error("Provide ABI JSON or Solidity source");
  }

  if (sourceType === "abi") {
    const payload = buildAbiPayloadFromText(sourceText, alias);

    try {
      const response = await fetch(`${apiBase()}/api/v1/introspect/abi`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await readResponseJson(response);
      if (!response.ok) {
        throw new Error(json.error ?? "Contract analysis failed");
      }
      applyIntrospection(json);
      return;
    } catch (error) {
      const summary = localIntrospectAbiPayload(payload, alias);
      applyIntrospection(summary);
      nodes.introspectionOutput.textContent = JSON.stringify(
        {
          ...summary,
          note: `Local fallback used because API introspection failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        },
        null,
        2,
      );
      return;
    }
  }

  const payload = {
    source: sourceText,
    contractAlias: alias,
  };

  const response = await fetch(`${apiBase()}/api/v1/introspect/solidity`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await readResponseJson(response);
  if (!response.ok) {
    throw new Error(json.error ?? "Contract analysis failed");
  }

  applyIntrospection(json);
}

async function generateAllFunctionScenario() {
  const sourceType = nodes.contractInputType.value;
  const sourceText = nodes.contractSourceInput.value.trim();
  const alias = optionalAlias();
  const scenarioId = nodes.scenarioId.value.trim() || "all-functions-smoke";

  if (!sourceText) {
    throw new Error("Provide ABI JSON or Solidity source");
  }

  if (sourceType === "abi") {
    const abiPayload = buildAbiPayloadFromText(sourceText, alias);
    const payload = {
      sourceType: "abi",
      scenarioId,
      scenarioVersion: "1.0.0",
      ...abiPayload,
    };

    try {
      const response = await fetch(`${apiBase()}/api/v1/scenarios/smoke`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await readResponseJson(response);
      if (!response.ok) {
        throw new Error(json.error ?? "Scenario generation failed");
      }

      applyIntrospection(json);
      nodes.scenarioJson.value = JSON.stringify(json.scenario, null, 2);
      nodes.functionResultOutput.textContent = `Scenario generated: ${json.scenario.id} (${json.scenario.steps.length} steps). Select a function below and click Run Selected Function.`;
      return;
    } catch (error) {
      const summary = localIntrospectAbiPayload(abiPayload, alias);
      const scenario = buildLocalSmokeScenario(summary, scenarioId);

      applyIntrospection(summary);
      nodes.scenarioJson.value = JSON.stringify(scenario, null, 2);
      nodes.introspectionOutput.textContent = JSON.stringify(
        {
          ...summary,
          scenario,
          note: `Local fallback used because scenario API failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        },
        null,
        2,
      );
      nodes.functionResultOutput.textContent = `Scenario generated locally: ${scenario.id} (${scenario.steps.length} steps). Select a function card and run it.`;
      return;
    }
  }

  const payload = {
    sourceType: "solidity",
    source: sourceText,
    contractAlias: alias,
    scenarioId,
    scenarioVersion: "1.0.0",
  };

  const response = await fetch(`${apiBase()}/api/v1/scenarios/smoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await readResponseJson(response);
  if (!response.ok) {
    throw new Error(json.error ?? "Scenario generation failed");
  }

  applyIntrospection(json);
  nodes.scenarioJson.value = JSON.stringify(json.scenario, null, 2);
  nodes.functionResultOutput.textContent = `Scenario generated: ${json.scenario.id} (${json.scenario.steps.length} steps).`;
}

function collectFunctionArgs() {
  const fn = selectedFunctionEntry();
  if (!fn) {
    throw new Error("No function selected");
  }

  return fn.inputs.map((input, index) => {
    const node = nodes.functionArgsContainer.querySelector(`[data-param-index="${index}"]`);
    if (!node) {
      throw new Error(`Missing input field for argument #${index + 1}`);
    }

    const raw = "value" in node ? node.value : "";
    return coerceArgInput(input.type, String(raw));
  });
}

function buildFunctionRunPayload(runMode) {
  const fn = selectedFunctionEntry();
  if (!fn) {
    throw new Error("No function selected");
  }

  const address = nodes.contractAddress.value.trim();
  if (!address) {
    throw new Error("Contract address is required");
  }

  const sender = nodes.senderAddress.value.trim() || DEFAULT_SENDER;
  const value = nodes.functionValueWei.value.trim();
  const chainKey = selectedSingleChainKey();

  const payload = {
    runMode,
    chainKey,
    sourceChainKey: chainKey,
    contractAlias: nodes.contractSelect.value || currentAlias(),
    contractAddress: address,
    abi: state.activeAbi,
    functionIdentifier: fn.signature,
    args: collectFunctionArgs(),
    sender,
    includeAudit: nodes.includeAuditOnFunctionRun.checked,
    ...(nodes.includeAuditOnFunctionRun.checked
      ? {
          audit: {
            contractsRoot: "contracts",
          },
        }
      : {}),
    ...(value ? { value } : {}),
  };

  return payload;
}

function renderFunctionRunOutput(json) {
  nodes.functionResultOutput.textContent = JSON.stringify(json, null, 2);

  if (json?.result?.simulation && json?.result?.audit) {
    renderSingleSummary(json.result);
    nodes.chainsOutput.textContent = JSON.stringify([json.result.simulation], null, 2);
    renderAudit(json.result);
    return;
  }

  if (json?.result?.summary && json?.result?.chains && json?.result?.audit) {
    renderSummary(json.result);
    renderChains(json.result);
    renderComparison(json.result);
    renderAudit(json.result);
  }
}

async function runFunctionBackend(uiMode) {
  const payload = buildFunctionRunPayload(uiMode);
  const response = await fetch(`${apiBase()}/api/v1/functions/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const json = await response.json();
  if (!response.ok) {
    throw new Error(json.error ?? "Function run failed");
  }

  renderFunctionRunOutput(json);
  await refreshRuns({ focusLatest: true });
}

function walletProvider() {
  const provider = window.ethereum;
  if (!provider || typeof provider.request !== "function") {
    return null;
  }
  return provider;
}

function chainNameFromId(chainId) {
  if (!chainId) return "";
  const numeric = Number.parseInt(chainId, 16);
  const chain = state.chains.find((item) => item.id === numeric);
  return chain ? `${chain.name} (${chain.key})` : `chainId ${chainId}`;
}

function renderWalletStatus() {
  if (!state.wallet.address) {
    nodes.walletStatus.textContent = "Wallet: not connected";
    return;
  }

  const chainText = chainNameFromId(state.wallet.chainId);
  nodes.walletStatus.textContent = chainText
    ? `Wallet: ${state.wallet.address} | ${chainText}`
    : `Wallet: ${state.wallet.address}`;
}

async function bindWalletListeners(provider) {
  if (state.wallet.listenersBound || typeof provider.on !== "function") {
    return;
  }

  provider.on("accountsChanged", (accounts) => {
    state.wallet.address = accounts?.[0] ?? null;
    if (state.wallet.address) {
      nodes.senderAddress.value = state.wallet.address;
    }
    renderWalletStatus();
  });

  provider.on("chainChanged", (chainId) => {
    state.wallet.chainId = chainId;
    renderWalletStatus();
  });

  state.wallet.listenersBound = true;
}

async function connectWallet() {
  const provider = walletProvider();
  if (!provider) {
    throw new Error("No EVM wallet found in browser. Install MetaMask or Rabby.");
  }

  const accounts = await provider.request({ method: "eth_requestAccounts" });
  const chainId = await provider.request({ method: "eth_chainId" });

  state.wallet.address = accounts?.[0] ?? null;
  state.wallet.chainId = chainId ?? null;

  if (state.wallet.address) {
    nodes.senderAddress.value = state.wallet.address;
  }

  await bindWalletListeners(provider);
  renderWalletStatus();
}

function toHexQuantity(valueText) {
  const parsed = BigInt(valueText);
  return `0x${parsed.toString(16)}`;
}

async function ensureWalletOnSelectedChain(chainKey) {
  const provider = walletProvider();
  if (!provider) {
    throw new Error("Wallet provider unavailable");
  }

  const chain = state.chains.find((item) => item.key === chainKey);
  if (!chain) {
    throw new Error(`Chain profile not found: ${chainKey}`);
  }

  const targetHex = `0x${chain.id.toString(16)}`;
  const currentHex = await provider.request({ method: "eth_chainId" });
  if (String(currentHex).toLowerCase() === targetHex.toLowerCase()) {
    state.wallet.chainId = currentHex;
    return;
  }

  try {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: targetHex }],
    });
  } catch (error) {
    const code = error?.code;
    if (code !== 4902) {
      throw error;
    }

    await provider.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: targetHex,
          chainName: chain.name,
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
      params: [{ chainId: targetHex }],
    });
  }

  state.wallet.chainId = targetHex;
}

async function decodeWalletCall(payload, returnData) {
  const response = await fetch(`${apiBase()}/api/v1/functions/decode`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      abi: payload.abi,
      functionIdentifier: payload.functionIdentifier,
      args: payload.args,
      returnData,
    }),
  });

  const json = await response.json();
  if (!response.ok) {
    return {
      decoded: returnData,
      decodeError: json.error ?? "Decode failed",
    };
  }

  return {
    decoded: json.decoded,
  };
}

async function runFunctionWithWallet() {
  const provider = walletProvider();
  if (!provider) {
    throw new Error("No wallet provider found");
  }
  if (!state.wallet.address) {
    await connectWallet();
  }

  const payload = buildFunctionRunPayload("prepare");
  await ensureWalletOnSelectedChain(payload.chainKey);

  const preparedResponse = await fetch(`${apiBase()}/api/v1/functions/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const preparedJson = await preparedResponse.json();
  if (!preparedResponse.ok) {
    throw new Error(preparedJson.error ?? "Failed to prepare function call");
  }

  const tx = {
    from: state.wallet.address,
    to: payload.contractAddress,
    data: preparedJson.function.calldata,
    ...(payload.value ? { value: toHexQuantity(payload.value) } : {}),
  };

  if (preparedJson.function.callKind === "call") {
    const returnData = await provider.request({
      method: "eth_call",
      params: [tx, "latest"],
    });

    const decoded = await decodeWalletCall(payload, returnData);

    const output = {
      ok: true,
      mode: "wallet",
      chainKey: payload.chainKey,
      function: preparedJson.function,
      returnData,
      ...decoded,
    };
    renderFunctionRunOutput(output);
    return;
  }

  const txHash = await provider.request({
    method: "eth_sendTransaction",
    params: [tx],
  });

  const output = {
    ok: true,
    mode: "wallet",
    chainKey: payload.chainKey,
    function: preparedJson.function,
    txHash,
  };
  renderFunctionRunOutput(output);
}

async function runSelectedFunction() {
  const uiMode = nodes.functionRunMode.value;
  nodes.runFunctionButton.disabled = true;
  nodes.runFunctionButton.textContent = "Running...";
  nodes.functionResultOutput.textContent = "Executing function...";

  try {
    if (uiMode === "wallet") {
      await runFunctionWithWallet();
    } else {
      await runFunctionBackend(uiMode);
    }
  } catch (error) {
    nodes.functionResultOutput.innerHTML = `<span class="error">${
      error instanceof Error ? error.message : String(error)
    }</span>`;
  } finally {
    nodes.runFunctionButton.disabled = false;
    nodes.runFunctionButton.textContent = "Run Selected Function";
  }
}

function defaultSingleChainKey() {
  const previous = nodes.singleChainSelect.value;
  if (previous && state.chains.some((item) => item.key === previous)) {
    return previous;
  }

  const checked = selectedChains();
  if (checked.length && state.chains.some((item) => item.key === checked[0])) {
    return checked[0];
  }

  if (state.chains.some((item) => item.key === "berachain")) {
    return "berachain";
  }

  return state.chains[0]?.key ?? "";
}

function renderSingleChainSelect() {
  const selected = defaultSingleChainKey();
  nodes.singleChainSelect.innerHTML = "";

  state.chains.forEach((chain) => {
    const option = document.createElement("option");
    option.value = chain.key;
    option.textContent = `${chain.name} (${chain.key})`;
    nodes.singleChainSelect.append(option);
  });

  if (selected) {
    nodes.singleChainSelect.value = selected;
  }
}

async function loadChainsCatalog() {
  const response = await fetch(`${apiBase()}/api/v1/chains`);
  const json = await response.json();
  if (!response.ok) {
    throw new Error(json.error ?? "Failed to load chains");
  }

  state.chains = json.chains ?? [];
  renderSingleChainSelect();
}

async function refreshRuns({ focusLatest = false } = {}) {
  const response = await fetch(`${apiBase()}/api/v1/runs?limit=25`);
  const json = await response.json();
  if (!response.ok) {
    throw new Error(json.error ?? "Failed to fetch runs");
  }

  const runs = json.runs ?? [];
  nodes.runsOutput.textContent = JSON.stringify(runs, null, 2);
  populateRunSelect(runs);

  if (focusLatest && runs.length) {
    nodes.historyRunId.value = runs[0].id;
    nodes.diffOtherRunId.value = runs[0].id;
  }
}

async function replaySelectedRun() {
  const runId = nodes.historyRunId.value.trim();
  if (!runId) {
    throw new Error("Select a run to replay");
  }

  const response = await fetch(`${apiBase()}/api/v1/runs/${runId}/replay`, { method: "POST" });
  const json = await response.json();
  if (!response.ok) {
    throw new Error(json.error ?? "Replay failed");
  }

  nodes.runsOutput.textContent = JSON.stringify(json, null, 2);
  renderFromRunRecord(json.replayRun);
  nodes.diffOtherRunId.value = runId;
  await refreshRuns({ focusLatest: true });
}

async function loadDiff() {
  const runId = nodes.historyRunId.value.trim();
  const otherId = nodes.diffOtherRunId.value.trim();
  if (!runId || !otherId) {
    throw new Error("Provide both run IDs for diff");
  }

  const response = await fetch(`${apiBase()}/api/v1/runs/${runId}/diff/${otherId}`);
  const json = await response.json();
  if (!response.ok) {
    throw new Error(json.error ?? "Diff request failed");
  }
  nodes.diffOutput.textContent = JSON.stringify(json, null, 2);
}

async function loadPacks() {
  const response = await fetch(`${apiBase()}/api/v1/packs`);
  const json = await response.json();
  if (!response.ok) {
    throw new Error(json.error ?? "Pack discovery failed");
  }
  nodes.packsOutput.textContent = JSON.stringify(json.packs ?? [], null, 2);
}

async function runProbe() {
  nodes.runButton.disabled = true;
  nodes.runButton.textContent = "Running...";
  nodes.chainsOutput.textContent = "Running simulation across selected chains...";
  nodes.comparisonOutput.textContent = "Computing chain comparison...";
  nodes.auditOutput.textContent = "Waiting for audit pipeline...";

  try {
    const payload = buildPayload();
    const response = await fetch(`${apiBase()}/api/v1/jobs/multi-chain`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const json = await response.json();
    if (!response.ok) {
      throw new Error(json.error ?? "API request failed");
    }

    renderSummary(json);
    renderChains(json);
    renderComparison(json);
    renderAudit(json);
    await refreshRuns({ focusLatest: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    showError(message);
    nodes.auditOutput.innerHTML = `<span class="error">${message}</span>`;
  } finally {
    nodes.runButton.disabled = false;
    nodes.runButton.textContent = "Run Multi-Chain Probe";
  }
}

async function runCampaign() {
  nodes.runCampaignButton.disabled = true;
  nodes.runCampaignButton.textContent = "Running Campaign...";
  nodes.campaignOutput.textContent = "Executing security campaign...";

  try {
    const payload = buildCampaignPayload();
    const response = await fetch(`${apiBase()}/api/v1/campaigns/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const json = await response.json();
    if (!response.ok) {
      throw new Error(json.error ?? "Campaign API request failed");
    }

    nodes.campaignOutput.textContent = JSON.stringify(json, null, 2);
    renderCampaignSummary(json);
    renderAudit(json);
    await refreshRuns({ focusLatest: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    nodes.campaignOutput.innerHTML = `<span class="error">${message}</span>`;
  } finally {
    nodes.runCampaignButton.disabled = false;
    nodes.runCampaignButton.textContent = "Run Security Campaign";
  }
}

nodes.runButton.addEventListener("click", runProbe);
nodes.runCampaignButton.addEventListener("click", runCampaign);

nodes.sampleButton.addEventListener("click", () => {
  nodes.txMode.value = "simulate";
  nodes.contractAlias.value = "Counter";
  state.activeAlias = "Counter";
  state.activeAbi = COUNTER_ABI;
  nodes.contractSourceInput.value = JSON.stringify(COUNTER_ABI, null, 2);
  nodes.contractInputType.value = "abi";
  nodes.scenarioJson.value = JSON.stringify(DRY_RUN_SCENARIO, null, 2);
  syncContractSelect();
  syncFunctionSelect();
});

nodes.statefulSampleButton.addEventListener("click", () => {
  nodes.txMode.value = "execute";
  nodes.contractAlias.value = "Counter";
  state.activeAlias = "Counter";
  state.activeAbi = COUNTER_ABI;
  nodes.contractSourceInput.value = JSON.stringify(COUNTER_ABI, null, 2);
  nodes.contractInputType.value = "abi";
  nodes.senderAddress.value = "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266";
  nodes.scenarioJson.value = JSON.stringify(STATEFUL_SCENARIO, null, 2);
  syncContractSelect();
  syncFunctionSelect();
});

nodes.refreshRunsButton.addEventListener("click", async () => {
  try {
    await refreshRuns();
  } catch (error) {
    nodes.runsOutput.innerHTML = `<span class="error">${
      error instanceof Error ? error.message : String(error)
    }</span>`;
  }
});

nodes.replayRunButton.addEventListener("click", async () => {
  try {
    await replaySelectedRun();
  } catch (error) {
    nodes.runsOutput.innerHTML = `<span class="error">${
      error instanceof Error ? error.message : String(error)
    }</span>`;
  }
});

nodes.loadDiffButton.addEventListener("click", async () => {
  try {
    await loadDiff();
  } catch (error) {
    nodes.diffOutput.innerHTML = `<span class="error">${
      error instanceof Error ? error.message : String(error)
    }</span>`;
  }
});

nodes.loadPacksButton.addEventListener("click", async () => {
  try {
    await loadPacks();
  } catch (error) {
    nodes.packsOutput.innerHTML = `<span class="error">${
      error instanceof Error ? error.message : String(error)
    }</span>`;
  }
});

nodes.analyzeContractButton.addEventListener("click", async () => {
  const original = nodes.analyzeContractButton.textContent;
  nodes.analyzeContractButton.disabled = true;
  nodes.analyzeContractButton.textContent = "Analyzing...";
  try {
    await analyzeContract();
  } catch (error) {
    nodes.introspectionOutput.innerHTML = `<span class="error">${
      error instanceof Error ? error.message : String(error)
    }</span>`;
  } finally {
    nodes.analyzeContractButton.disabled = false;
    nodes.analyzeContractButton.textContent = original;
  }
});

nodes.generateSmokeScenarioButton.addEventListener("click", async () => {
  const original = nodes.generateSmokeScenarioButton.textContent;
  nodes.generateSmokeScenarioButton.disabled = true;
  nodes.generateSmokeScenarioButton.textContent = "Generating...";
  try {
    await generateAllFunctionScenario();
  } catch (error) {
    nodes.introspectionOutput.innerHTML = `<span class="error">${
      error instanceof Error ? error.message : String(error)
    }</span>`;
  } finally {
    nodes.generateSmokeScenarioButton.disabled = false;
    nodes.generateSmokeScenarioButton.textContent = original;
  }
});

nodes.contractFileInput.addEventListener("change", async (event) => {
  const input = event.target;
  const file = input.files?.[0];
  if (!file) return;

  const text = await file.text();
  nodes.contractSourceInput.value = text;
  if (file.name.toLowerCase().endsWith(".sol")) {
    nodes.contractInputType.value = "solidity";
  } else if (file.name.toLowerCase().endsWith(".json")) {
    nodes.contractInputType.value = "abi";
  }

  try {
    await analyzeContract();
    nodes.functionResultOutput.textContent = "Contract analyzed. Select a function card and click Run Selected Function.";
  } catch (error) {
    nodes.introspectionOutput.innerHTML = `<span class="error">${
      error instanceof Error ? error.message : String(error)
    }</span>`;
  }
});

nodes.functionSelect.addEventListener("change", () => {
  renderFunctionInputs();
  renderFunctionCatalog();
});

nodes.runFunctionButton.addEventListener("click", async () => {
  await runSelectedFunction();
});

nodes.connectWalletButton.addEventListener("click", async () => {
  try {
    await connectWallet();
  } catch (error) {
    nodes.walletStatus.innerHTML = `<span class="error">${
      error instanceof Error ? error.message : String(error)
    }</span>`;
  }
});

nodes.contractAlias.addEventListener("change", () => {
  state.activeAlias = nodes.contractAlias.value.trim() || state.activeAlias;
  syncContractSelect();
});

nodes.singleChainSelect.addEventListener("change", () => {
  const selected = nodes.singleChainSelect.value;
  [...document.querySelectorAll('.chain-grid input[type="checkbox"]')].forEach((node) => {
    if (node.value === selected) {
      node.checked = true;
    }
  });
});

nodes.scenarioJson.value = JSON.stringify(DRY_RUN_SCENARIO, null, 2);
nodes.contractSourceInput.value = JSON.stringify(COUNTER_ABI, null, 2);
nodes.senderAddress.value = DEFAULT_SENDER;

syncContractSelect();
syncFunctionSelect();
renderWalletStatus();

Promise.all([loadChainsCatalog(), refreshRuns()])
  .then(() => {
    nodes.functionResultOutput.textContent = "No function run yet.";
  })
  .catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    nodes.runsOutput.innerHTML = `<span class="error">${message}</span>`;
  });
