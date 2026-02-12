import { readdir } from "node:fs/promises";
import { commandExists, runCommand } from "./command";
import { calculateRiskProfile } from "./score";
import type { AuditFinding, AuditPipelineOptions, AuditReport, AuditToolRun } from "./types";

type ToolRunnerResult = {
  findings: AuditFinding[];
  run: AuditToolRun;
};

function toFindingId(tool: string, rule: string, index: number): string {
  return `${tool}-${rule}-${index + 1}`.toLowerCase().replace(/[^a-z0-9-]/g, "-");
}

async function hasSoliditySources(root: string): Promise<boolean> {
  const queue = [root];

  try {
    while (queue.length > 0) {
      const current = queue.pop();
      if (!current) continue;

      const entries = await readdir(current, { withFileTypes: true });
      for (const entry of entries) {
        const nextPath = `${current}/${entry.name}`;
        if (entry.isDirectory()) {
          queue.push(nextPath);
        } else if (entry.isFile() && entry.name.endsWith(".sol")) {
          return true;
        }
      }
    }
  } catch {
    return false;
  }

  return false;
}

async function hasPatternInTestFiles(root: string, pattern: RegExp): Promise<boolean> {
  const queue = [`${root}/test`];

  try {
    while (queue.length > 0) {
      const current = queue.pop();
      if (!current) continue;

      const entries = await readdir(current, { withFileTypes: true });
      for (const entry of entries) {
        const nextPath = `${current}/${entry.name}`;
        if (entry.isDirectory()) {
          queue.push(nextPath);
          continue;
        }

        if (!entry.isFile() || !entry.name.endsWith(".sol")) {
          continue;
        }

        const result = await runCommand("sed", ["-n", "1,220p", nextPath]);
        if (pattern.test(`${result.stdout}\n${result.stderr}`)) {
          return true;
        }
      }
    }
  } catch {
    return false;
  }

  return false;
}

function mapSlitherSeverity(impact: string | undefined): AuditFinding["severity"] {
  const normalized = String(impact ?? "info").toLowerCase();
  if (normalized === "high") return "high";
  if (normalized === "medium") return "medium";
  if (normalized === "low") return "low";
  return "info";
}

function parseSlitherJsonPayload(combined: string): unknown {
  const lines = combined
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    if (line.startsWith("{") && line.endsWith("}")) {
      try {
        return JSON.parse(line);
      } catch {
        // Keep scanning for the actual JSON line.
      }
    }
  }

  const firstBrace = combined.indexOf("{");
  const lastBrace = combined.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return JSON.parse(combined.slice(firstBrace, lastBrace + 1));
  }

  throw new Error("No JSON object found in slither output");
}

async function runSlither(contractsRoot: string): Promise<ToolRunnerResult> {
  const startedAt = Date.now();
  const installed = await commandExists("slither");
  if (!installed) {
    return {
      findings: [],
      run: {
        tool: "slither",
        status: "skipped",
        summary: "slither not found in PATH",
        durationMs: Date.now() - startedAt,
      },
    };
  }

  if (!(await hasSoliditySources(contractsRoot))) {
    return {
      findings: [],
      run: {
        tool: "slither",
        status: "skipped",
        summary: `no Solidity files found in ${contractsRoot}`,
        durationMs: Date.now() - startedAt,
      },
    };
  }

  let result;
  try {
    result = await runCommand("slither", [contractsRoot, "--json", "-"]);
  } catch (error) {
    return {
      findings: [
        {
          id: "slither-exec-error",
          tool: "slither",
          rule: "runtime",
          severity: "medium",
          category: "static-analysis",
          exploitability: "possible",
          confidence: "medium",
          blastRadius: "protocol",
          message: `Failed to execute slither: ${String(error)}`,
        },
      ],
      run: {
        tool: "slither",
        status: "failed",
        summary: "slither command failed to start",
        durationMs: Date.now() - startedAt,
      },
    };
  }
  const combined = `${result.stdout}\n${result.stderr}`;
  const hasAnyJson = combined.includes("{") && combined.includes("}");

  if (result.exitCode !== 0 && !hasAnyJson) {
    return {
      findings: [
        {
          id: "slither-runtime-error",
          tool: "slither",
          rule: "runtime",
          severity: "medium",
          category: "static-analysis",
          exploitability: "possible",
          confidence: "medium",
          blastRadius: "protocol",
          message: combined.trim() || "Slither failed",
        },
      ],
      run: {
        tool: "slither",
        status: "failed",
        summary: "slither execution failed",
        durationMs: Date.now() - startedAt,
      },
    };
  }

  try {
    const payload = parseSlitherJsonPayload(combined) as {
      results?: {
        detectors?: Array<{
          check?: string;
          impact?: string;
          description?: string;
          first_markdown_element?: string;
        }>;
      };
    };
    const detectors: Array<{
      check?: string;
      impact?: string;
      description?: string;
      first_markdown_element?: string;
    }> = payload?.results?.detectors ?? [];

    const findings = detectors.map((detector, index) => {
      const severity = mapSlitherSeverity(detector.impact);
      const exploitability = severity === "high" ? ("likely" as const) : ("possible" as const);
      const blastRadius = severity === "high" ? ("protocol" as const) : ("single-user" as const);

      return {
        id: toFindingId("slither", detector.check ?? "detector", index),
        tool: "slither",
        rule: detector.check ?? "detector",
        severity,
        category: "static-analysis",
        exploitability,
        confidence: "medium" as const,
        blastRadius,
        message: detector.description?.trim() || "Slither detector reported an issue",
        reference: detector.first_markdown_element,
      };
    });

    return {
      findings,
      run: {
        tool: "slither",
        status: findings.length ? "failed" : "passed",
        summary: findings.length
          ? `${findings.length} finding(s) reported`
          : "no findings reported",
        durationMs: Date.now() - startedAt,
      },
    };
  } catch {
    return {
      findings: [
        {
          id: "slither-parse-error",
          tool: "slither",
          rule: "parse",
          severity: "medium",
          category: "static-analysis",
          exploitability: "possible",
          confidence: "medium",
          blastRadius: "protocol",
          message: "Failed to parse Slither JSON output",
        },
      ],
      run: {
        tool: "slither",
        status: "failed",
        summary: "unable to parse slither output",
        durationMs: Date.now() - startedAt,
      },
    };
  }
}

function parseFoundryFailures(stdout: string, stderr: string): string[] {
  const combined = `${stdout}\n${stderr}`;
  const lines = combined.split("\n");
  const failures: string[] = [];

  for (const line of lines) {
    if (line.includes("[FAIL")) {
      failures.push(line.trim());
    }
  }

  return failures;
}

async function runFoundryTests(contractsRoot: string): Promise<ToolRunnerResult> {
  const startedAt = Date.now();
  const installed = await commandExists("forge");
  if (!installed) {
    return {
      findings: [],
      run: {
        tool: "foundry",
        status: "skipped",
        summary: "forge not found in PATH",
        durationMs: Date.now() - startedAt,
      },
    };
  }

  if (!(await hasSoliditySources(contractsRoot))) {
    return {
      findings: [],
      run: {
        tool: "foundry",
        status: "skipped",
        summary: `no Solidity files found in ${contractsRoot}`,
        durationMs: Date.now() - startedAt,
      },
    };
  }

  let result;
  try {
    result = await runCommand("forge", ["test", "--root", contractsRoot, "--offline"]);
  } catch (error) {
    return {
      findings: [
        {
          id: "foundry-exec-error",
          tool: "foundry",
          rule: "runtime",
          severity: "medium",
          category: "unit-tests",
          exploitability: "possible",
          confidence: "medium",
          blastRadius: "protocol",
          message: `Failed to execute forge: ${String(error)}`,
        },
      ],
      run: {
        tool: "foundry",
        status: "failed",
        summary: "forge command failed to start",
        durationMs: Date.now() - startedAt,
      },
    };
  }
  if (result.exitCode === 0) {
    return {
      findings: [],
      run: {
        tool: "foundry",
        status: "passed",
        summary: "all forge tests passed",
        durationMs: Date.now() - startedAt,
      },
    };
  }

  const failureLines = parseFoundryFailures(result.stdout, result.stderr);
  const findings =
    failureLines.length > 0
      ? failureLines.map((line, index) => ({
          id: toFindingId("foundry", "test-failure", index),
          tool: "foundry",
          rule: "test-failure",
          severity: "high" as const,
          category: "unit-tests",
          exploitability: "likely" as const,
          confidence: "high" as const,
          blastRadius: "protocol" as const,
          message: line,
        }))
      : [
          {
            id: "foundry-runtime-error",
            tool: "foundry",
            rule: "runtime",
            severity: "medium" as const,
            category: "unit-tests",
            exploitability: "possible" as const,
            confidence: "medium" as const,
            blastRadius: "protocol" as const,
            message: (result.stderr || result.stdout || "forge test failed").trim(),
          },
        ];

  return {
    findings,
    run: {
      tool: "foundry",
      status: "failed",
      summary: `${findings.length} failure finding(s)`,
      durationMs: Date.now() - startedAt,
    },
  };
}

async function runFoundryProfile(
  contractsRoot: string,
  profileName: "invariant" | "fuzz",
  pattern: string,
  detectorPattern: RegExp,
): Promise<ToolRunnerResult> {
  const startedAt = Date.now();
  const installed = await commandExists("forge");
  if (!installed) {
    return {
      findings: [],
      run: {
        tool: `foundry-${profileName}`,
        status: "skipped",
        summary: "forge not found in PATH",
        durationMs: Date.now() - startedAt,
      },
    };
  }

  if (!(await hasSoliditySources(contractsRoot))) {
    return {
      findings: [],
      run: {
        tool: `foundry-${profileName}`,
        status: "skipped",
        summary: `no Solidity files found in ${contractsRoot}`,
        durationMs: Date.now() - startedAt,
      },
    };
  }

  const hasMatchingTests = await hasPatternInTestFiles(contractsRoot, detectorPattern);
  if (!hasMatchingTests) {
    return {
      findings: [],
      run: {
        tool: `foundry-${profileName}`,
        status: "skipped",
        summary: `no ${profileName} tests detected`,
        durationMs: Date.now() - startedAt,
      },
    };
  }

  let result;
  try {
    result = await runCommand("forge", [
      "test",
      "--root",
      contractsRoot,
      "--offline",
      "--match-test",
      pattern,
    ]);
  } catch (error) {
    return {
      findings: [
        {
          id: `foundry-${profileName}-exec-error`,
          tool: `foundry-${profileName}`,
          rule: "runtime",
          severity: "medium",
          category: `foundry-${profileName}`,
          exploitability: "possible",
          confidence: "medium",
          blastRadius: "protocol",
          message: `Failed to execute forge ${profileName} profile: ${String(error)}`,
        },
      ],
      run: {
        tool: `foundry-${profileName}`,
        status: "failed",
        summary: "forge command failed to start",
        durationMs: Date.now() - startedAt,
      },
    };
  }

  const combined = `${result.stdout}\n${result.stderr}`;
  if (combined.includes("No tests match the provided pattern")) {
    return {
      findings: [],
      run: {
        tool: `foundry-${profileName}`,
        status: "skipped",
        summary: `no ${profileName} tests matched`,
        durationMs: Date.now() - startedAt,
      },
    };
  }

  if (result.exitCode === 0) {
    return {
      findings: [],
      run: {
        tool: `foundry-${profileName}`,
        status: "passed",
        summary: `${profileName} profile passed`,
        durationMs: Date.now() - startedAt,
      },
    };
  }

  const failureLines = parseFoundryFailures(result.stdout, result.stderr);
  const findings =
    failureLines.length > 0
      ? failureLines.map((line, index) => ({
          id: toFindingId(`foundry-${profileName}`, "test-failure", index),
          tool: `foundry-${profileName}`,
          rule: "test-failure",
          severity: "high" as const,
          category: `foundry-${profileName}`,
          exploitability: "likely" as const,
          confidence: "high" as const,
          blastRadius: "protocol" as const,
          message: line,
        }))
      : [
          {
            id: `foundry-${profileName}-runtime-error`,
            tool: `foundry-${profileName}`,
            rule: "runtime",
            severity: "medium" as const,
            category: `foundry-${profileName}`,
            exploitability: "possible" as const,
            confidence: "medium" as const,
            blastRadius: "protocol" as const,
            message: combined.trim() || `forge ${profileName} profile failed`,
          },
        ];

  return {
    findings,
    run: {
      tool: `foundry-${profileName}`,
      status: "failed",
      summary: `${findings.length} ${profileName} finding(s)`,
      durationMs: Date.now() - startedAt,
    },
  };
}

export async function runAuditPipeline(options?: AuditPipelineOptions): Promise<AuditReport> {
  const contractsRoot = options?.contractsRoot ?? "contracts";
  const startedAt = new Date().toISOString();

  const runs = await Promise.all([
    runSlither(contractsRoot),
    runFoundryTests(contractsRoot),
    runFoundryProfile(contractsRoot, "invariant", "^invariant_", /function\s+invariant_/),
    runFoundryProfile(contractsRoot, "fuzz", "^testFuzz_", /function\s+testFuzz_/),
  ]);
  const findings = runs.flatMap((run) => run.findings);
  const tools = runs.map((run) => run.run);

  const risk = calculateRiskProfile(findings);
  const score = risk.score;
  const success = tools.every((tool) => tool.status !== "failed");
  const endedAt = new Date().toISOString();

  return {
    startedAt,
    endedAt,
    success,
    findings,
    tools,
    score,
    risk,
  };
}
