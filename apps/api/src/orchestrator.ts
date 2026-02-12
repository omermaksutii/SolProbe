import {
  EvmAdapter,
  listChainProfiles,
  requireChainProfile,
} from "../../../packages/chain-adapters/src";
import type { AuditFinding, AuditReport, AuditToolRun } from "../../../packages/audit-core/src";
import { calculateRiskProfile, runAuditPipeline } from "../../../packages/audit-core/src";
import { executeScenario, validateScenario } from "../../../packages/simulation-core/src";
import { randomUUID } from "node:crypto";
import { startForkSession } from "./forkRunner";
import type {
  SolProbeCampaignReport,
  SolProbeCampaignRequest,
  SolProbeCampaignScenarioResult,
  SolProbeChainsResponse,
  SolProbeChainRun,
  SolProbeForkJobRequest,
  SolProbeJobRequest,
  SolProbeJobResult,
  SolProbeMultiChainJobRequest,
  SolProbeNormalizedReport,
} from "./types";

function resolveProfile(
  chainKey: string,
  overrides?: Record<string, { rpcUrl?: string; id?: number }>,
) {
  const base = requireChainProfile(chainKey);
  const override = overrides?.[chainKey];
  if (!override) return base;

  return {
    ...base,
    rpcUrl: override.rpcUrl ?? base.rpcUrl,
    id: override.id ?? base.id,
  };
}

export async function runSolProbeJob(input: SolProbeJobRequest): Promise<SolProbeJobResult> {
  const validationErrors = validateScenario(input.scenario);
  if (validationErrors.length) {
    throw new Error(`Invalid scenario: ${validationErrors.join("; ")}`);
  }

  const profile = resolveProfile(input.chainKey, input.chainOverrides);
  const adapter = new EvmAdapter(profile);

  const simulation = await executeScenario(adapter, input.scenario, input.context);
  const audit = await runAuditPipeline(input.audit);

  return { simulation, audit };
}

function dedupe(values: string[]): string[] {
  return [...new Set(values)];
}

function resolveContext(
  input: SolProbeMultiChainJobRequest,
  chainKey: string,
) {
  return input.contexts?.[chainKey] ?? input.context;
}

function buildComparison(chainRuns: SolProbeChainRun[]) {
  const totalGasByChain: Record<string, string> = {};
  const failingStepsByChain: Record<string, string[]> = {};

  for (const run of chainRuns) {
    if (!run.simulation) {
      failingStepsByChain[run.chainKey] = run.error ? [run.error] : [];
      totalGasByChain[run.chainKey] = "0";
      continue;
    }

    let gasSum = 0n;
    const failingSteps: string[] = [];

    for (const step of run.simulation.results) {
      if (step.gasUsed) {
        gasSum += BigInt(step.gasUsed);
      }
      if (!step.success) {
        failingSteps.push(step.label);
      }
    }

    totalGasByChain[run.chainKey] = gasSum.toString();
    failingStepsByChain[run.chainKey] = failingSteps;
  }

  const sortedByGas = Object.entries(totalGasByChain)
    .map(([chainKey, gas]) => ({ chainKey, gas: BigInt(gas) }))
    .sort((a, b) => (a.gas < b.gas ? -1 : a.gas > b.gas ? 1 : 0));

  return {
    totalGasByChain,
    failingStepsByChain,
    bestGasChain: sortedByGas.length ? sortedByGas[0].chainKey : undefined,
    worstGasChain: sortedByGas.length ? sortedByGas[sortedByGas.length - 1].chainKey : undefined,
  };
}

function aggregateAudit(
  reports: SolProbeCampaignScenarioResult[],
  startedAt: string,
  endedAt: string,
): AuditReport {
  const findings: AuditFinding[] = reports.flatMap((entry) => entry.report.audit.findings);
  const tools: AuditToolRun[] = reports.flatMap((entry) =>
    entry.report.audit.tools.map((tool) => ({
      ...tool,
      tool: `${entry.scenarioId}:${tool.tool}`,
    })),
  );
  const risk = calculateRiskProfile(findings);
  const averageScore = reports.length
    ? Math.round(
        reports.reduce((acc, entry) => acc + entry.report.audit.score, 0) / reports.length,
      )
    : 100;

  return {
    startedAt,
    endedAt,
    success: reports.every((entry) => entry.report.audit.success),
    findings,
    tools,
    score: averageScore,
    risk,
  };
}

function evaluateCampaignGates(
  input: SolProbeCampaignRequest,
  reports: SolProbeCampaignScenarioResult[],
): SolProbeCampaignReport["gateResults"] {
  const minAverageAuditScore = input.gates?.minAverageAuditScore ?? 70;
  const maxFailedScenarios = input.gates?.maxFailedScenarios ?? 0;
  const failOnAnyCritical = input.gates?.failOnAnyCritical ?? true;

  const averageAuditScore = reports.length
    ? reports.reduce((acc, entry) => acc + entry.report.audit.score, 0) / reports.length
    : 100;
  const failedScenarios = reports.filter((entry) => !entry.report.success).length;
  const criticalFindings = reports
    .flatMap((entry) => entry.report.audit.findings)
    .filter((finding) => finding.severity === "critical").length;

  const reasons: string[] = [];
  if (averageAuditScore < minAverageAuditScore) {
    reasons.push(
      `average audit score ${averageAuditScore.toFixed(2)} is below gate ${minAverageAuditScore}`,
    );
  }
  if (failedScenarios > maxFailedScenarios) {
    reasons.push(`failed scenarios ${failedScenarios} exceeds gate ${maxFailedScenarios}`);
  }
  if (failOnAnyCritical && criticalFindings > 0) {
    reasons.push(`critical findings detected: ${criticalFindings}`);
  }

  return {
    passed: reasons.length === 0,
    reasons,
    evaluated: {
      minAverageAuditScore,
      maxFailedScenarios,
      failOnAnyCritical,
      averageAuditScore: Number(averageAuditScore.toFixed(2)),
      failedScenarios,
      criticalFindings,
    },
  };
}

async function runChain(
  input: SolProbeMultiChainJobRequest,
  chainKey: string,
): Promise<SolProbeChainRun> {
  try {
    const context = resolveContext(input, chainKey);
    if (!context) {
      throw new Error(
        `Missing scenario context for chain ${chainKey}. Provide context or contexts[chainKey].`,
      );
    }

    const profile = resolveProfile(chainKey, input.chainOverrides);
    const adapter = new EvmAdapter(profile);
    const simulation = await executeScenario(adapter, input.scenario, context);

    return {
      chainKey,
      success: simulation.success,
      simulation,
    };
  } catch (error) {
    return {
      chainKey,
      success: false,
      error: String(error),
    };
  }
}

export async function runSolProbeMultiChainJob(
  input: SolProbeMultiChainJobRequest,
): Promise<SolProbeNormalizedReport> {
  if (!input.chainKeys.length) {
    throw new Error("Multi-chain job requires at least one chain key");
  }

  const validationErrors = validateScenario(input.scenario);
  if (validationErrors.length) {
    throw new Error(`Invalid scenario: ${validationErrors.join("; ")}`);
  }

  const chains = dedupe(input.chainKeys);
  const startedAt = new Date().toISOString();

  const chainRuns = await Promise.all(chains.map((chainKey) => runChain(input, chainKey)));
  const audit = await runAuditPipeline(input.audit);

  const passedChains = chainRuns.filter((run) => run.success).length;
  const failedChains = chainRuns.length - passedChains;
  const endedAt = new Date().toISOString();
  const comparison = buildComparison(chainRuns);

  return {
    jobId: randomUUID(),
    startedAt,
    endedAt,
    success: failedChains === 0 && audit.success,
    summary: {
      requestedChains: chains.length,
      passedChains,
      failedChains,
    },
    comparison,
    chains: chainRuns,
    audit,
  };
}

export async function runSolProbeCampaignJob(
  input: SolProbeCampaignRequest,
): Promise<SolProbeCampaignReport> {
  if (!input.chainKeys.length) {
    throw new Error("Campaign requires at least one chain key");
  }
  if (!input.scenarios.length) {
    throw new Error("Campaign requires at least one scenario");
  }

  const startedAt = new Date().toISOString();
  const scenarioResults: SolProbeCampaignScenarioResult[] = [];

  for (const item of input.scenarios) {
    const validationErrors = validateScenario(item.scenario);
    if (validationErrors.length) {
      throw new Error(
        `Invalid campaign scenario '${item.id}' (${item.scenario.id}): ${validationErrors.join("; ")}`,
      );
    }

    const report = await runSolProbeMultiChainJob({
      chainKeys: input.chainKeys,
      scenario: item.scenario,
      context: item.context ?? input.defaultContext,
      contexts: item.contexts,
      audit: input.audit,
      chainOverrides: input.chainOverrides,
    });

    scenarioResults.push({
      scenarioId: item.id,
      tags: item.tags ?? [],
      report,
    });
  }

  const passedScenarios = scenarioResults.filter((entry) => entry.report.success).length;
  const failedScenarios = scenarioResults.length - passedScenarios;
  const chainFailureHeatmap: Record<string, number> = {};

  for (const entry of scenarioResults) {
    for (const chain of entry.report.chains) {
      if (!chain.success) {
        chainFailureHeatmap[chain.chainKey] = (chainFailureHeatmap[chain.chainKey] ?? 0) + 1;
      }
    }
  }

  const endedAt = new Date().toISOString();
  const audit = aggregateAudit(scenarioResults, startedAt, endedAt);
  const gateResults = evaluateCampaignGates(input, scenarioResults);

  return {
    campaignRunId: randomUUID(),
    campaignId: input.campaignId,
    title: input.title,
    startedAt,
    endedAt,
    success: gateResults.passed,
    summary: {
      requestedScenarios: input.scenarios.length,
      passedScenarios,
      failedScenarios,
      requestedChains: input.chainKeys.length,
    },
    chainFailureHeatmap,
    scenarios: scenarioResults,
    audit,
    gateResults,
  };
}

export function getSupportedChains(): SolProbeChainsResponse {
  return {
    chains: listChainProfiles(),
  };
}

export async function runSolProbeForkJob(
  input: SolProbeForkJobRequest,
): Promise<SolProbeNormalizedReport> {
  const sourceProfile = requireChainProfile(input.sourceChainKey);
  const sourceRpcUrl = input.sourceRpcUrl ?? sourceProfile.rpcUrl;
  const chainKeys = input.chainKeys?.length ? [...new Set(input.chainKeys)] : ["anvil"];

  const session = await startForkSession({
    sourceRpcUrl,
    blockNumber: input.blockNumber,
  });

  try {
    const chainOverrides = {
      ...(input.chainOverrides ?? {}),
      anvil: {
        ...(input.chainOverrides?.anvil ?? {}),
        rpcUrl: session.rpcUrl,
        id: 31337,
      },
    };

    return await runSolProbeMultiChainJob({
      chainKeys,
      scenario: input.scenario,
      context: input.context,
      audit: input.audit,
      chainOverrides,
    });
  } finally {
    await session.stop();
  }
}
