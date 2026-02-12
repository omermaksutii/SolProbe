import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type {
  SolProbeCampaignReport,
  SolProbeCampaignRequest,
  SolProbeForkJobRequest,
  SolProbeJobKind,
  SolProbeJobRequest,
  SolProbeJobResult,
  SolProbeMultiChainJobRequest,
  SolProbeNormalizedReport,
  SolProbeRiskDeltaResponse,
  SolProbeRiskResponse,
  SolProbePersistedRun,
  SolProbeRunDiff,
  SolProbeRunSummary,
} from "./types";

const STORE_ROOT = process.env.SOLPROBE_RUN_STORE_DIR ?? join(process.cwd(), ".solprobe-tmp", "runs");
const RUNS_DIR = join(STORE_ROOT, "items");
const INDEX_FILE = join(STORE_ROOT, "index.json");

type SaveRunInput = {
  kind: SolProbeJobKind;
  request:
    | SolProbeJobRequest
    | SolProbeMultiChainJobRequest
    | SolProbeForkJobRequest
    | SolProbeCampaignRequest;
  result: SolProbeJobResult | SolProbeNormalizedReport | SolProbeCampaignReport;
  replayOfRunId?: string;
};

async function ensureStore(): Promise<void> {
  await mkdir(RUNS_DIR, { recursive: true });
  if (!existsSync(INDEX_FILE)) {
    await writeFile(INDEX_FILE, "[]\n", "utf8");
  }
}

async function readIndex(): Promise<SolProbeRunSummary[]> {
  await ensureStore();
  const raw = await readFile(INDEX_FILE, "utf8");
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) return [];

  return parsed.map((entry) => normalizeSummary(entry));
}

async function writeIndex(index: SolProbeRunSummary[]): Promise<void> {
  await ensureStore();
  await writeFile(INDEX_FILE, `${JSON.stringify(index, null, 2)}\n`, "utf8");
}

function getScenarioId(input: SaveRunInput): string {
  if ("campaignId" in input.request) {
    return input.request.campaignId;
  }
  return input.request.scenario.id;
}

function getChainKeys(input: SaveRunInput): string[] {
  if ("chainKey" in input.request) {
    return [input.request.chainKey];
  }
  if ("sourceChainKey" in input.request) {
    return input.request.chainKeys?.length ? [...new Set(input.request.chainKeys)] : ["anvil"];
  }
  if ("campaignId" in input.request) {
    return [...new Set(input.request.chainKeys)];
  }
  return [...new Set(input.request.chainKeys)];
}

function getAuditScore(result: SaveRunInput["result"]): number {
  return result.audit.score;
}

function getSuccess(result: SaveRunInput["result"]): boolean {
  if ("simulation" in result) {
    return result.simulation.success && result.audit.success;
  }
  return result.success;
}

function stringifyWithBigInt(input: unknown): string {
  return JSON.stringify(input, (_, value) => (typeof value === "bigint" ? value.toString() : value), 2);
}

function toBigIntSafe(value: string | undefined): bigint {
  if (!value) return 0n;
  try {
    return BigInt(value);
  } catch {
    return 0n;
  }
}

function normalizeSummary(entry: unknown): SolProbeRunSummary {
  const value = (entry ?? {}) as Partial<SolProbeRunSummary>;
  return {
    id: value.id ?? "",
    kind: value.kind ?? "single",
    createdAt: value.createdAt ?? new Date(0).toISOString(),
    scenarioId: value.scenarioId ?? "unknown",
    success: Boolean(value.success),
    chainKeys: Array.isArray(value.chainKeys) ? value.chainKeys : [],
    auditScore: typeof value.auditScore === "number" ? value.auditScore : 0,
    riskDeltaFromPrevious:
      typeof value.riskDeltaFromPrevious === "number" ? value.riskDeltaFromPrevious : 0,
    riskTrend:
      value.riskTrend === "better" || value.riskTrend === "worse" || value.riskTrend === "flat"
        ? value.riskTrend
        : "flat",
    previousComparableRunId: value.previousComparableRunId,
    replayOfRunId: value.replayOfRunId,
    totalGasByChain:
      value.totalGasByChain && typeof value.totalGasByChain === "object" ? value.totalGasByChain : {},
    failingStepsByChain:
      value.failingStepsByChain && typeof value.failingStepsByChain === "object"
        ? value.failingStepsByChain
        : {},
  };
}

function extractComparison(input: SaveRunInput): {
  totalGasByChain: Record<string, string>;
  failingStepsByChain: Record<string, string[]>;
} {
  if ("campaignRunId" in input.result) {
    const totalGasByChain: Record<string, bigint> = {};
    const failingStepsByChain: Record<string, string[]> = {};

    for (const scenarioResult of input.result.scenarios) {
      const comparison = scenarioResult.report.comparison;
      for (const [chainKey, gasText] of Object.entries(comparison.totalGasByChain)) {
        totalGasByChain[chainKey] = (totalGasByChain[chainKey] ?? 0n) + toBigIntSafe(gasText);
      }
      for (const [chainKey, steps] of Object.entries(comparison.failingStepsByChain)) {
        const prefixed = steps.map((step) => `${scenarioResult.scenarioId}:${step}`);
        failingStepsByChain[chainKey] = [...(failingStepsByChain[chainKey] ?? []), ...prefixed];
      }
    }

    return {
      totalGasByChain: Object.fromEntries(
        Object.entries(totalGasByChain).map(([chainKey, gas]) => [chainKey, gas.toString()]),
      ),
      failingStepsByChain,
    };
  }

  if ("comparison" in input.result) {
    return {
      totalGasByChain: input.result.comparison.totalGasByChain,
      failingStepsByChain: input.result.comparison.failingStepsByChain,
    };
  }

  const chainKey = "chainKey" in input.request ? input.request.chainKey : "unknown";
  let gasSum = 0n;
  const failingSteps: string[] = [];

  for (const step of input.result.simulation.results) {
    gasSum += toBigIntSafe(step.gasUsed);
    if (!step.success) {
      failingSteps.push(step.label);
    }
  }

  return {
    totalGasByChain: {
      [chainKey]: gasSum.toString(),
    },
    failingStepsByChain: {
      [chainKey]: failingSteps,
    },
  };
}

function extractFindingCount(
  result: SolProbeJobResult | SolProbeNormalizedReport | SolProbeCampaignReport,
): number {
  return Array.isArray(result.audit.findings) ? result.audit.findings.length : 0;
}

function findPreviousComparableRun(
  index: SolProbeRunSummary[],
  kind: SolProbeJobKind,
  scenarioId: string,
  chainKeys: string[],
): SolProbeRunSummary | undefined {
  const normalized = [...chainKeys].sort().join(",");
  const reversed = [...index].reverse();
  return reversed.find((entry) => {
    if (entry.kind !== kind) return false;
    if (entry.scenarioId !== scenarioId) return false;
    return [...entry.chainKeys].sort().join(",") === normalized;
  });
}

export async function saveRun(input: SaveRunInput): Promise<SolProbePersistedRun> {
  await ensureStore();

  const index = await readIndex();
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const scenarioId = getScenarioId(input);
  const chainKeys = getChainKeys(input);
  const auditScore = getAuditScore(input.result);
  const success = getSuccess(input.result);
  const comparison = extractComparison(input);

  const previous = findPreviousComparableRun(index, input.kind, scenarioId, chainKeys);
  const riskDeltaFromPrevious = previous ? auditScore - previous.auditScore : 0;
  const riskTrend =
    riskDeltaFromPrevious > 0 ? "better" : riskDeltaFromPrevious < 0 ? "worse" : "flat";

  const summary: SolProbeRunSummary = {
    id,
    kind: input.kind,
    createdAt,
    scenarioId,
    success,
    chainKeys,
    auditScore,
    riskDeltaFromPrevious,
    riskTrend,
    previousComparableRunId: previous?.id,
    replayOfRunId: input.replayOfRunId,
    totalGasByChain: comparison.totalGasByChain,
    failingStepsByChain: comparison.failingStepsByChain,
  };

  const run: SolProbePersistedRun = {
    ...summary,
    request: input.request,
    result: input.result,
    replay: input.replayOfRunId
      ? {
          sourceRunId: input.replayOfRunId,
          replayedAt: createdAt,
        }
      : {},
  };

  const runFile = join(RUNS_DIR, `${id}.json`);
  await writeFile(runFile, `${stringifyWithBigInt(run)}\n`, "utf8");

  index.push(summary);
  await writeIndex(index);

  return run;
}

export async function listRuns(limit: number = 100): Promise<SolProbeRunSummary[]> {
  const index = await readIndex();
  const sorted = [...index].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return sorted.slice(0, Math.max(1, limit));
}

export async function getRun(id: string): Promise<SolProbePersistedRun | null> {
  await ensureStore();
  const runFile = join(RUNS_DIR, `${id}.json`);
  if (!existsSync(runFile)) return null;

  const raw = await readFile(runFile, "utf8");
  const parsed = JSON.parse(raw) as SolProbePersistedRun;
  return {
    ...parsed,
    ...normalizeSummary(parsed),
    replay: parsed.replay ?? {},
  };
}

export async function getRunDiff(
  runId: string,
  otherRunId: string,
): Promise<SolProbeRunDiff | null> {
  const [run, other] = await Promise.all([getRun(runId), getRun(otherRunId)]);
  if (!run || !other) return null;

  const runChains = new Set<string>([
    ...Object.keys(run.totalGasByChain),
    ...Object.keys(run.failingStepsByChain),
  ]);
  const otherChains = new Set<string>([
    ...Object.keys(other.totalGasByChain),
    ...Object.keys(other.failingStepsByChain),
  ]);
  const sharedChains = [...runChains].filter((chain) => otherChains.has(chain)).sort();
  const addedChains = [...otherChains].filter((chain) => !runChains.has(chain)).sort();
  const removedChains = [...runChains].filter((chain) => !otherChains.has(chain)).sort();

  const allChains = [...new Set([...runChains, ...otherChains])].sort();
  const perChain = allChains.map((chainKey) => {
    const gasBefore = run.totalGasByChain[chainKey] ?? "0";
    const gasAfter = other.totalGasByChain[chainKey] ?? "0";
    const gasDelta = (toBigIntSafe(gasAfter) - toBigIntSafe(gasBefore)).toString();

    const beforeFailing = new Set(run.failingStepsByChain[chainKey] ?? []);
    const afterFailing = new Set(other.failingStepsByChain[chainKey] ?? []);

    const failingStepsAdded = [...afterFailing].filter((step) => !beforeFailing.has(step));
    const failingStepsResolved = [...beforeFailing].filter((step) => !afterFailing.has(step));

    const successBefore =
      chainKey in run.totalGasByChain ? (run.failingStepsByChain[chainKey] ?? []).length === 0 : null;
    const successAfter =
      chainKey in other.totalGasByChain
        ? (other.failingStepsByChain[chainKey] ?? []).length === 0
        : null;

    return {
      chainKey,
      successBefore,
      successAfter,
      successChanged: successBefore !== successAfter,
      gasBefore,
      gasAfter,
      gasDelta,
      failingStepsAdded,
      failingStepsResolved,
    };
  });

  const runFindingCount = extractFindingCount(run.result);
  const otherFindingCount = extractFindingCount(other.result);
  const runSeverities = severityCountsFromResult(run.result);
  const otherSeverities = severityCountsFromResult(other.result);

  return {
    runId,
    otherRunId,
    scenarioIdPair: {
      run: run.scenarioId,
      other: other.scenarioId,
    },
    summary: {
      auditScoreDelta: other.auditScore - run.auditScore,
      findingCountDelta: otherFindingCount - runFindingCount,
      severityDelta: {
        critical: otherSeverities.critical - runSeverities.critical,
        high: otherSeverities.high - runSeverities.high,
        medium: otherSeverities.medium - runSeverities.medium,
        low: otherSeverities.low - runSeverities.low,
        info: otherSeverities.info - runSeverities.info,
      },
      sharedChains,
      addedChains,
      removedChains,
    },
    chains: perChain,
  };
}

function severityCountsFromResult(
  result: SolProbeJobResult | SolProbeNormalizedReport | SolProbeCampaignReport,
): Record<"critical" | "high" | "medium" | "low" | "info", number> {
  const counts = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };
  for (const finding of result.audit.findings ?? []) {
    counts[finding.severity] += 1;
  }
  return counts;
}

export async function getRunRiskDelta(
  baselineRunId: string,
  candidateRunId: string,
): Promise<SolProbeRiskDeltaResponse | null> {
  const [baseline, candidate] = await Promise.all([getRun(baselineRunId), getRun(candidateRunId)]);
  if (!baseline || !candidate) return null;

  const baselineSeverity = severityCountsFromResult(baseline.result);
  const candidateSeverity = severityCountsFromResult(candidate.result);

  const baselineCriticalIds = new Set(
    (baseline.result.audit.findings ?? [])
      .filter((finding) => finding.severity === "critical")
      .map((finding) => finding.id),
  );
  const candidateCriticalIds = (candidate.result.audit.findings ?? [])
    .filter((finding) => finding.severity === "critical")
    .map((finding) => finding.id);
  const newCriticalFindingIds = candidateCriticalIds.filter((id) => !baselineCriticalIds.has(id));

  const auditScoreDelta = candidate.auditScore - baseline.auditScore;
  const findingCountDelta = extractFindingCount(candidate.result) - extractFindingCount(baseline.result);
  const severityDelta = {
    critical: candidateSeverity.critical - baselineSeverity.critical,
    high: candidateSeverity.high - baselineSeverity.high,
    medium: candidateSeverity.medium - baselineSeverity.medium,
    low: candidateSeverity.low - baselineSeverity.low,
    info: candidateSeverity.info - baselineSeverity.info,
  };

  const reasons: string[] = [];
  if (auditScoreDelta < 0) {
    reasons.push(`audit score regressed by ${Math.abs(auditScoreDelta)}`);
  }
  if (newCriticalFindingIds.length > 0) {
    reasons.push(`new critical findings: ${newCriticalFindingIds.length}`);
  }

  return {
    baselineRunId,
    candidateRunId,
    auditScoreDelta,
    findingCountDelta,
    severityDelta,
    newCriticalFindingIds,
    gate: {
      passed: reasons.length === 0,
      reasons,
    },
  };
}

export async function getRunRisk(id: string): Promise<SolProbeRiskResponse | null> {
  const run = await getRun(id);
  if (!run) return null;

  return {
    runId: run.id,
    scenarioId: run.scenarioId,
    chainKeys: run.chainKeys,
    auditScore: run.auditScore,
    riskDeltaFromPrevious: run.riskDeltaFromPrevious,
    previousComparableRunId: run.previousComparableRunId,
    trend: run.riskTrend,
  };
}
