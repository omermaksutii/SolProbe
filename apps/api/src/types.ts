import type { AuditPipelineOptions, AuditReport } from "../../../packages/audit-core/src";
import type { ChainProfile } from "../../../packages/chain-adapters/src";
import type {
  ScenarioContext,
  ScenarioDefinition,
  SimulationReport,
} from "../../../packages/simulation-core/src";

export type SolProbeJobRequest = {
  chainKey: string;
  scenario: ScenarioDefinition;
  context: ScenarioContext;
  audit?: AuditPipelineOptions;
  chainOverrides?: Record<string, { rpcUrl?: string; id?: number }>;
};

export type SolProbeJobResult = {
  simulation: SimulationReport;
  audit: AuditReport;
};

export type SolProbeMultiChainJobRequest = {
  chainKeys: string[];
  scenario: ScenarioDefinition;
  context?: ScenarioContext;
  contexts?: Record<string, ScenarioContext>;
  audit?: AuditPipelineOptions;
  chainOverrides?: Record<string, { rpcUrl?: string; id?: number }>;
};

export type SolProbeForkJobRequest = {
  sourceChainKey: string;
  sourceRpcUrl?: string;
  blockNumber?: number;
  chainKeys?: string[];
  scenario: ScenarioDefinition;
  context: ScenarioContext;
  audit?: AuditPipelineOptions;
  chainOverrides?: Record<string, { rpcUrl?: string; id?: number }>;
};

export type SolProbeChainRun = {
  chainKey: string;
  success: boolean;
  simulation?: SimulationReport;
  error?: string;
};

export type SolProbeNormalizedReport = {
  jobId: string;
  startedAt: string;
  endedAt: string;
  success: boolean;
  summary: {
    requestedChains: number;
    passedChains: number;
    failedChains: number;
  };
  comparison: {
    totalGasByChain: Record<string, string>;
    failingStepsByChain: Record<string, string[]>;
    bestGasChain?: string;
    worstGasChain?: string;
  };
  chains: SolProbeChainRun[];
  audit: AuditReport;
};

export type SolProbeCampaignScenario = {
  id: string;
  tags?: string[];
  scenario: ScenarioDefinition;
  context?: ScenarioContext;
  contexts?: Record<string, ScenarioContext>;
};

export type SolProbeCampaignGates = {
  minAverageAuditScore?: number;
  maxFailedScenarios?: number;
  failOnAnyCritical?: boolean;
};

export type SolProbeCampaignRequest = {
  campaignId: string;
  title?: string;
  chainKeys: string[];
  scenarios: SolProbeCampaignScenario[];
  defaultContext?: ScenarioContext;
  audit?: AuditPipelineOptions;
  chainOverrides?: Record<string, { rpcUrl?: string; id?: number }>;
  gates?: SolProbeCampaignGates;
};

export type SolProbeCampaignScenarioResult = {
  scenarioId: string;
  tags: string[];
  report: SolProbeNormalizedReport;
};

export type SolProbeCampaignReport = {
  campaignRunId: string;
  campaignId: string;
  title?: string;
  startedAt: string;
  endedAt: string;
  success: boolean;
  summary: {
    requestedScenarios: number;
    passedScenarios: number;
    failedScenarios: number;
    requestedChains: number;
  };
  chainFailureHeatmap: Record<string, number>;
  scenarios: SolProbeCampaignScenarioResult[];
  audit: AuditReport;
  gateResults: {
    passed: boolean;
    reasons: string[];
    evaluated: {
      minAverageAuditScore: number;
      maxFailedScenarios: number;
      failOnAnyCritical: boolean;
      averageAuditScore: number;
      failedScenarios: number;
      criticalFindings: number;
    };
  };
};

export type SolProbeChainsResponse = {
  chains: ChainProfile[];
};

export type SolProbeJobKind = "single" | "multi" | "forked" | "campaign";

export type SolProbeRunSummary = {
  id: string;
  kind: SolProbeJobKind;
  createdAt: string;
  scenarioId: string;
  success: boolean;
  chainKeys: string[];
  auditScore: number;
  riskDeltaFromPrevious: number;
  riskTrend: "better" | "worse" | "flat";
  previousComparableRunId?: string;
  replayOfRunId?: string;
  totalGasByChain: Record<string, string>;
  failingStepsByChain: Record<string, string[]>;
};

export type SolProbePersistedRun = SolProbeRunSummary & {
  request:
    | SolProbeJobRequest
    | SolProbeMultiChainJobRequest
    | SolProbeForkJobRequest
    | SolProbeCampaignRequest;
  result: SolProbeJobResult | SolProbeNormalizedReport | SolProbeCampaignReport;
  replay: {
    sourceRunId?: string;
    replayedAt?: string;
  };
};

export type SolProbeRunsResponse = {
  runs: SolProbeRunSummary[];
};

export type SolProbeRunDiff = {
  runId: string;
  otherRunId: string;
  scenarioIdPair: {
    run: string;
    other: string;
  };
  summary: {
    auditScoreDelta: number;
    findingCountDelta: number;
    severityDelta: {
      critical: number;
      high: number;
      medium: number;
      low: number;
      info: number;
    };
    sharedChains: string[];
    addedChains: string[];
    removedChains: string[];
  };
  chains: Array<{
    chainKey: string;
    successBefore: boolean | null;
    successAfter: boolean | null;
    successChanged: boolean;
    gasBefore: string;
    gasAfter: string;
    gasDelta: string;
    failingStepsAdded: string[];
    failingStepsResolved: string[];
  }>;
};

export type SolProbeRiskResponse = {
  runId: string;
  scenarioId: string;
  chainKeys: string[];
  auditScore: number;
  riskDeltaFromPrevious: number;
  previousComparableRunId?: string;
  trend: "better" | "worse" | "flat";
};

export type SolProbeRiskDeltaResponse = {
  baselineRunId: string;
  candidateRunId: string;
  auditScoreDelta: number;
  findingCountDelta: number;
  severityDelta: {
    critical: number;
    high: number;
    medium: number;
    low: number;
    info: number;
  };
  newCriticalFindingIds: string[];
  gate: {
    passed: boolean;
    reasons: string[];
  };
};

export type SolProbePackManifest = {
  id: string;
  name: string;
  description: string;
  version: string;
  scenarios: string[];
};

export type SolProbePackDiscoveryResponse = {
  packs: SolProbePackManifest[];
};

export type SolProbeFunctionRunMode =
  | "prepare"
  | "backend-simulate"
  | "backend-execute"
  | "backend-fork";

export type SolProbeFunctionRunRequest = {
  runMode: SolProbeFunctionRunMode;
  chainKey?: string;
  sourceChainKey?: string;
  sourceRpcUrl?: string;
  blockNumber?: number;
  contractAlias?: string;
  contractAddress: `0x${string}`;
  abi: unknown;
  functionIdentifier: string;
  args?: unknown[];
  sender?: `0x${string}`;
  value?: string;
  includeAudit?: boolean;
  audit?: AuditPipelineOptions;
  chainOverrides?: Record<string, { rpcUrl?: string; id?: number }>;
};

export type SolProbeFunctionPrepared = {
  alias: string;
  address: `0x${string}`;
  name: string;
  signature: string;
  stateMutability: "pure" | "view" | "nonpayable" | "payable";
  callKind: "call" | "tx";
  args: unknown[];
  calldata: `0x${string}`;
};

export type SolProbeFunctionRunResponse = {
  ok: true;
  mode: SolProbeFunctionRunMode;
  chainKey?: string;
  sourceChainKey?: string;
  function: SolProbeFunctionPrepared;
  scenario: ScenarioDefinition;
  context: ScenarioContext;
  result?: SolProbeJobResult | SolProbeNormalizedReport;
};

export type SolProbeFunctionDecodeRequest = {
  abi: unknown;
  functionIdentifier: string;
  args?: unknown[];
  returnData: `0x${string}`;
};

export type SolProbeFunctionDecodeResponse = {
  ok: true;
  functionSignature: string;
  functionName: string;
  decoded: unknown;
};
