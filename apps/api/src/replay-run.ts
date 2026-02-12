import { getRun, saveRun } from "./runStore";
import {
  runSolProbeCampaignJob,
  runSolProbeForkJob,
  runSolProbeJob,
  runSolProbeMultiChainJob,
} from "./orchestrator";
import type {
  SolProbeCampaignRequest,
  SolProbeForkJobRequest,
  SolProbeJobRequest,
  SolProbeMultiChainJobRequest,
} from "./types";

async function main(): Promise<void> {
  const runId = process.argv[2];
  if (!runId) {
    throw new Error("Usage: node --import tsx apps/api/src/replay-run.ts <run-id>");
  }

  const run = await getRun(runId);
  if (!run) {
    throw new Error(`Run not found: ${runId}`);
  }

  let replayResult;
  if (run.kind === "single") {
    replayResult = await runSolProbeJob(run.request as SolProbeJobRequest);
  } else if (run.kind === "multi") {
    replayResult = await runSolProbeMultiChainJob(run.request as SolProbeMultiChainJobRequest);
  } else if (run.kind === "campaign") {
    replayResult = await runSolProbeCampaignJob(run.request as SolProbeCampaignRequest);
  } else {
    replayResult = await runSolProbeForkJob(run.request as SolProbeForkJobRequest);
  }

  const replayRun = await saveRun({
    kind: run.kind,
    request: run.request,
    result: replayResult,
    replayOfRunId: runId,
  });

  process.stdout.write(
    `${JSON.stringify(
      {
        sourceRunId: runId,
        replayRunId: replayRun.id,
        replayRun,
      },
      (_, value) => (typeof value === "bigint" ? value.toString() : value),
      2,
    )}\n`,
  );
}

main().catch((error) => {
  process.stderr.write(`${String(error)}\n`);
  process.exit(1);
});
