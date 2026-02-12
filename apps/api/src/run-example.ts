import { readFile } from "node:fs/promises";
import { runSolProbeJob } from "./orchestrator";
import type { SolProbeJobRequest } from "./types";

async function main(): Promise<void> {
  const path = process.argv[2] ?? "examples/jobs/counter-job.json";
  const payload = await readFile(path, "utf8");
  const input = JSON.parse(payload) as SolProbeJobRequest;

  const result = await runSolProbeJob(input);
  process.stdout.write(
    `${JSON.stringify(
      result,
      (_, value) => (typeof value === "bigint" ? value.toString() : value),
      2,
    )}\n`,
  );
}

main().catch((error) => {
  process.stderr.write(`${String(error)}\n`);
  process.exit(1);
});

