import { getRunRiskDelta } from "./runStore";

async function main(): Promise<void> {
  const baselineRunId = process.argv[2];
  const candidateRunId = process.argv[3];
  if (!baselineRunId || !candidateRunId) {
    throw new Error(
      "Usage: node --import tsx apps/api/src/risk-delta.ts <baseline-run-id> <candidate-run-id>",
    );
  }

  const result = await getRunRiskDelta(baselineRunId, candidateRunId);
  if (!result) {
    throw new Error("One or both run IDs were not found");
  }

  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (!result.gate.passed) {
    process.exit(1);
  }
}

main().catch((error) => {
  process.stderr.write(`${String(error)}\n`);
  process.exit(1);
});
