import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";

let server: Server;
let baseUrl = "";
let runStoreDir = "";
let startSolProbeServer: (port?: number, host?: string) => Promise<Server>;

const hasAnvil = spawnSync("anvil", ["--version"], { stdio: "ignore" }).status === 0;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        if (!address || typeof address === "string") {
          reject(new Error("Failed to allocate free port"));
          return;
        }
        resolve(address.port);
      });
    });
  });
}

async function waitForRpc(url: string, attempts: number = 40): Promise<void> {
  for (let index = 0; index < attempts; index += 1) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          id: 1,
          jsonrpc: "2.0",
          method: "eth_blockNumber",
          params: [],
        }),
      });

      if (response.ok) return;
    } catch {
      // retry
    }
    await wait(200);
  }
  throw new Error(`RPC not ready: ${url}`);
}

async function startAnvilNode(port: number): Promise<{
  rpcUrl: string;
  process: ChildProcess;
  stop: () => Promise<void>;
}> {
  const rpcUrl = `http://127.0.0.1:${port}`;
  const child = spawn(
    "anvil",
    ["--host", "127.0.0.1", "--port", String(port), "--chain-id", "1337"],
    { stdio: ["ignore", "ignore", "pipe"], env: process.env },
  );

  let stderr = "";
  child.stderr.on("data", (chunk: Uint8Array) => {
    stderr += chunk.toString();
  });

  try {
    await waitForRpc(rpcUrl);
  } catch (error) {
    child.kill();
    throw new Error(`Failed to start anvil source: ${String(error)}\n${stderr}`);
  }

  return {
    rpcUrl,
    process: child,
    stop: async () => {
      await new Promise<void>((resolve) => {
        if (child.killed) {
          resolve();
          return;
        }
        child.once("exit", () => resolve());
        child.kill();
        setTimeout(() => {
          if (!child.killed) child.kill("SIGKILL");
          resolve();
        }, 1000).unref();
      });
    },
  };
}

before(async () => {
  runStoreDir = await mkdtemp(join(tmpdir(), "solprobe-runs-"));
  process.env.SOLPROBE_RUN_STORE_DIR = runStoreDir;

  ({ startSolProbeServer } = await import("../src/server"));

  server = await startSolProbeServer(0, "127.0.0.1");
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });

  if (runStoreDir) {
    await rm(runStoreDir, { recursive: true, force: true });
  }
});

describe("SolProbe API", () => {
  it("returns health status", async () => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);

    const body = (await response.json()) as {
      ok: boolean;
      service: string;
      version: string;
      time: string;
    };

    assert.equal(body.ok, true);
    assert.equal(body.service, "solprobe-api");
    assert.ok(body.version.length > 0);
    assert.ok(body.time.length > 0);
  });

  it("returns API metadata and capability list", async () => {
    const response = await fetch(`${baseUrl}/api/v1/meta`);
    assert.equal(response.status, 200);

    const body = (await response.json()) as {
      ok: boolean;
      service: string;
      version: string;
      capabilities: string[];
      docs: { api: string };
      time: string;
    };

    assert.equal(body.ok, true);
    assert.equal(body.service, "solprobe-api");
    assert.ok(body.version.length > 0);
    assert.ok(body.capabilities.includes("functions"));
    assert.ok(body.capabilities.includes("campaigns"));
    assert.equal(body.docs.api, "/docs/API.md");
    assert.ok(body.time.length > 0);
  });

  it("returns supported chains including berachain and anvil", async () => {
    const response = await fetch(`${baseUrl}/api/v1/chains`);
    assert.equal(response.status, 200);

    const body = (await response.json()) as {
      chains: Array<{ key: string }>;
    };

    const keys = body.chains.map((chain) => chain.key);
    assert.ok(keys.includes("berachain"));
    assert.ok(keys.includes("anvil"));
  });

  it("returns scenario packs", async () => {
    const response = await fetch(`${baseUrl}/api/v1/packs`);
    assert.equal(response.status, 200);

    const body = (await response.json()) as {
      packs: Array<{ id: string }>;
    };

    assert.ok(Array.isArray(body.packs));
    assert.ok(body.packs.some((pack) => pack.id === "core-security"));
    assert.ok(body.packs.some((pack) => pack.id === "counter-basics"));
  });

  it("introspects abi and generates all-function smoke scenario", async () => {
    const abi = [
      {
        type: "function",
        name: "setValue",
        stateMutability: "nonpayable",
        inputs: [{ name: "newValue", type: "uint256" }],
        outputs: [],
      },
      {
        type: "function",
        name: "value",
        stateMutability: "view",
        inputs: [],
        outputs: [{ name: "", type: "uint256" }],
      },
    ];

    const introspect = await fetch(`${baseUrl}/api/v1/introspect/abi`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contractAlias: "Vault",
        abi,
      }),
    });
    assert.equal(introspect.status, 200);
    const introspectBody = (await introspect.json()) as {
      contractAlias: string;
      functions: Array<{ signature: string }>;
    };
    assert.equal(introspectBody.contractAlias, "Vault");
    assert.ok(introspectBody.functions.some((fn) => fn.signature === "setValue(uint256)"));

    const smoke = await fetch(`${baseUrl}/api/v1/scenarios/smoke`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sourceType: "abi",
        contractAlias: "Vault",
        scenarioId: "vault-smoke",
        abi,
      }),
    });
    assert.equal(smoke.status, 200);
    const smokeBody = (await smoke.json()) as {
      scenario: {
        id: string;
        version: string;
        steps: Array<{ type: string; contract: string }>;
      };
    };
    assert.equal(smokeBody.scenario.id, "vault-smoke");
    assert.equal(smokeBody.scenario.version, "1.0.0");
    assert.ok(smokeBody.scenario.steps.some((step) => step.type === "tx"));
    assert.ok(smokeBody.scenario.steps.some((step) => step.type === "call"));
    assert.ok(smokeBody.scenario.steps.every((step) => step.contract === "Vault"));

    const wrapped = await fetch(`${baseUrl}/api/v1/introspect/abi`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contractAlias: "Vault",
        abi: {
          contractName: "Vault",
          abi,
        },
      }),
    });
    assert.equal(wrapped.status, 200);
    const wrappedBody = (await wrapped.json()) as {
      contractAlias: string;
      functions: Array<{ signature: string }>;
    };
    assert.equal(wrappedBody.contractAlias, "Vault");
    assert.ok(wrappedBody.functions.some((fn) => fn.signature === "setValue(uint256)"));

    const rootArtifact = await fetch(`${baseUrl}/api/v1/introspect/abi`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contractName: "SeniorVault",
        abi,
      }),
    });
    assert.equal(rootArtifact.status, 200);
    const rootArtifactBody = (await rootArtifact.json()) as {
      contractAlias: string;
      functions: Array<{ signature: string }>;
    };
    assert.equal(rootArtifactBody.contractAlias, "SeniorVault");
    assert.ok(rootArtifactBody.functions.some((fn) => fn.signature === "value()"));

    const rootSmoke = await fetch(`${baseUrl}/api/v1/scenarios/smoke`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contractName: "SeniorVault",
        abi,
        scenarioId: "senior-smoke",
      }),
    });
    assert.equal(rootSmoke.status, 200);
    const rootSmokeBody = (await rootSmoke.json()) as {
      scenario: {
        id: string;
        steps: Array<{ contract: string }>;
      };
    };
    assert.equal(rootSmokeBody.scenario.id, "senior-smoke");
    assert.ok(rootSmokeBody.scenario.steps.every((step) => step.contract === "SeniorVault"));
  });

  it("prepares and decodes function payloads for ABI-driven function UI", async () => {
    const abi = [
      {
        type: "function",
        name: "setValue",
        stateMutability: "nonpayable",
        inputs: [{ name: "newValue", type: "uint256" }],
        outputs: [],
      },
      {
        type: "function",
        name: "setValue",
        stateMutability: "nonpayable",
        inputs: [{ name: "enabled", type: "bool" }],
        outputs: [],
      },
      {
        type: "function",
        name: "value",
        stateMutability: "view",
        inputs: [],
        outputs: [{ name: "", type: "uint256" }],
      },
    ];

    const prepare = await fetch(`${baseUrl}/api/v1/functions/run`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        runMode: "prepare",
        contractAddress: "0x2222222222222222222222222222222222222222",
        abi: {
          contractName: "Vault",
          abi,
        },
        functionIdentifier: "setValue(bool)",
        args: ["true"],
      }),
    });
    assert.equal(prepare.status, 200);
    const prepareBody = (await prepare.json()) as {
      mode: string;
      function: {
        alias: string;
        signature: string;
        callKind: string;
        calldata: string;
      };
      scenario: {
        steps: Array<{ function: string }>;
      };
    };
    assert.equal(prepareBody.mode, "prepare");
    assert.equal(prepareBody.function.alias, "Vault");
    assert.equal(prepareBody.function.signature, "setValue(bool)");
    assert.equal(prepareBody.function.callKind, "tx");
    assert.ok(prepareBody.function.calldata.startsWith("0x"));
    assert.equal(prepareBody.scenario.steps[0]?.function, "setValue(bool)");

    const decode = await fetch(`${baseUrl}/api/v1/functions/decode`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        abi,
        functionIdentifier: "value()",
        args: [],
        returnData: "0x000000000000000000000000000000000000000000000000000000000000002a",
      }),
    });
    assert.equal(decode.status, 200);
    const decodeBody = (await decode.json()) as {
      functionSignature: string;
      decoded: string;
    };
    assert.equal(decodeBody.functionSignature, "value()");
    assert.equal(decodeBody.decoded, "42");

    const run = await fetch(`${baseUrl}/api/v1/functions/run`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        runMode: "backend-simulate",
        chainKey: "anvil",
        contractAddress: "0x2222222222222222222222222222222222222222",
        abi,
        functionIdentifier: "value()",
      }),
    });
    assert.equal(run.status, 200);
    const runBody = (await run.json()) as {
      mode: string;
      chainKey: string;
      result: {
        simulation: {
          scenarioId: string;
          results: Array<{ calldata?: string }>;
        };
      };
    };
    assert.equal(runBody.mode, "backend-simulate");
    assert.equal(runBody.chainKey, "anvil");
    assert.equal(runBody.result.simulation.scenarioId, "function-value");
    assert.ok(runBody.result.simulation.results[0]?.calldata?.startsWith("0x"));
  });

  it("returns 400 for invalid single-job payload", async () => {
    const response = await fetch(`${baseUrl}/api/v1/jobs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ chainKey: "ethereum" }),
    });

    assert.equal(response.status, 400);
    const body = (await response.json()) as {
      ok: boolean;
      error: string;
    };
    assert.equal(body.ok, false);
    assert.ok(body.error.length > 0);
  });

  it("persists runs and exposes runs, diff, risk, replay endpoints", async () => {
    const payload = {
      chainKeys: ["anvil"],
      scenario: {
        id: "phase2-history-smoke",
        version: "1.0.0",
        description: "Exercise phase 2 persistence/diff endpoints",
        steps: [
          {
            type: "expect",
            label: "expect-no-source",
            expect: {
              op: "=",
              value: "0",
            },
          },
        ],
      },
      context: {
        contracts: {},
      },
      audit: {
        contractsRoot: "does-not-exist",
      },
    };

    const runOne = await fetch(`${baseUrl}/api/v1/jobs/multi-chain`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    assert.equal(runOne.status, 200);

    const runTwo = await fetch(`${baseUrl}/api/v1/jobs/multi-chain`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    assert.equal(runTwo.status, 200);

    const runsResponse = await fetch(`${baseUrl}/api/v1/runs?limit=10`);
    assert.equal(runsResponse.status, 200);
    const runsBody = (await runsResponse.json()) as {
      runs: Array<{
        id: string;
        scenarioId: string;
        totalGasByChain: Record<string, string>;
      }>;
    };
    assert.ok(runsBody.runs.length >= 2);

    const [latest, previous] = runsBody.runs;
    assert.equal(latest.scenarioId, "phase2-history-smoke");
    assert.ok(typeof latest.totalGasByChain === "object");

    const runDetailsResponse = await fetch(`${baseUrl}/api/v1/runs/${latest.id}`);
    assert.equal(runDetailsResponse.status, 200);
    const runDetails = (await runDetailsResponse.json()) as {
      id: string;
      request: { scenario: { id: string } };
      replay: { sourceRunId?: string };
    };
    assert.equal(runDetails.id, latest.id);
    assert.equal(runDetails.request.scenario.id, "phase2-history-smoke");

    const diffResponse = await fetch(`${baseUrl}/api/v1/runs/${previous.id}/diff/${latest.id}`);
    assert.equal(diffResponse.status, 200);
    const diffBody = (await diffResponse.json()) as {
      summary: {
        auditScoreDelta: number;
        findingCountDelta: number;
        severityDelta: {
          critical: number;
        };
      };
      chains: unknown[];
    };
    assert.ok(typeof diffBody.summary.auditScoreDelta === "number");
    assert.ok(typeof diffBody.summary.findingCountDelta === "number");
    assert.ok(typeof diffBody.summary.severityDelta.critical === "number");
    assert.ok(Array.isArray(diffBody.chains));

    const riskDeltaResponse = await fetch(`${baseUrl}/api/v1/runs/${previous.id}/risk-delta/${latest.id}`);
    assert.equal(riskDeltaResponse.status, 200);
    const riskDeltaBody = (await riskDeltaResponse.json()) as {
      baselineRunId: string;
      candidateRunId: string;
      gate: {
        passed: boolean;
        reasons: string[];
      };
    };
    assert.equal(riskDeltaBody.baselineRunId, previous.id);
    assert.equal(riskDeltaBody.candidateRunId, latest.id);
    assert.equal(typeof riskDeltaBody.gate.passed, "boolean");
    assert.ok(Array.isArray(riskDeltaBody.gate.reasons));

    const riskResponse = await fetch(`${baseUrl}/api/v1/runs/${latest.id}/risk`);
    assert.equal(riskResponse.status, 200);
    const riskBody = (await riskResponse.json()) as {
      runId: string;
      trend: "better" | "worse" | "flat";
    };
    assert.equal(riskBody.runId, latest.id);
    assert.ok(["better", "worse", "flat"].includes(riskBody.trend));

    const replayResponse = await fetch(`${baseUrl}/api/v1/runs/${latest.id}/replay`, {
      method: "POST",
    });
    assert.equal(replayResponse.status, 200);
    const replayBody = (await replayResponse.json()) as {
      sourceRunId: string;
      replayRunId: string;
      replayRun: {
        replayOfRunId?: string;
        replay: {
          sourceRunId?: string;
        };
      };
    };
    assert.equal(replayBody.sourceRunId, latest.id);
    assert.ok(replayBody.replayRunId.length > 0);
    assert.equal(replayBody.replayRun.replayOfRunId, latest.id);
    assert.equal(replayBody.replayRun.replay.sourceRunId, latest.id);
  });

  it("runs phase-3 campaign endpoint and returns gate results", async () => {
    const payload = {
      campaignId: "phase3-campaign-smoke",
      title: "Phase 3 Smoke",
      chainKeys: ["anvil"],
      scenarios: [
        {
          id: "reentrancy-smoke",
          tags: ["reentrancy"],
          scenario: {
            id: "reentrancy-smoke",
            version: "1.0.0",
            description: "Campaign scenario one",
            steps: [
              {
                type: "expect",
                label: "expect-zero",
                expect: {
                  op: "=",
                  value: "0",
                },
              },
            ],
          },
          context: {
            contracts: {},
          },
        },
        {
          id: "oracle-smoke",
          tags: ["oracle"],
          scenario: {
            id: "oracle-smoke",
            version: "1.0.0",
            description: "Campaign scenario two",
            steps: [
              {
                type: "expect",
                label: "expect-zero",
                expect: {
                  op: "=",
                  value: "0",
                },
              },
            ],
          },
          context: {
            contracts: {},
          },
        },
      ],
      gates: {
        minAverageAuditScore: 0,
        maxFailedScenarios: 2,
        failOnAnyCritical: true,
      },
      audit: {
        contractsRoot: "does-not-exist",
      },
    };

    const response = await fetch(`${baseUrl}/api/v1/campaigns/run`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    assert.equal(response.status, 200);

    const body = (await response.json()) as {
      campaignId: string;
      summary: {
        requestedScenarios: number;
      };
      gateResults: {
        passed: boolean;
        reasons: string[];
      };
      audit: {
        risk: {
          points: number;
        };
      };
    };
    assert.equal(body.campaignId, "phase3-campaign-smoke");
    assert.equal(body.summary.requestedScenarios, 2);
    assert.equal(typeof body.gateResults.passed, "boolean");
    assert.ok(Array.isArray(body.gateResults.reasons));
    assert.equal(typeof body.audit.risk.points, "number");

    const runsResponse = await fetch(`${baseUrl}/api/v1/runs?limit=20`);
    assert.equal(runsResponse.status, 200);
    const runsBody = (await runsResponse.json()) as {
      runs: Array<{ kind: string; scenarioId: string }>;
    };
    assert.ok(
      runsBody.runs.some((run) => run.kind === "campaign" && run.scenarioId === "phase3-campaign-smoke"),
    );
  });

  it(
    "runs forked job endpoint with local source chain",
    { skip: !hasAnvil },
    async () => {
      const sourcePort = await findFreePort();
      const source = await startAnvilNode(sourcePort);

      try {
        const payload = {
          sourceChainKey: "anvil",
          sourceRpcUrl: source.rpcUrl,
          chainKeys: ["anvil"],
          scenario: {
            id: "fork-smoke",
            version: "1.0.0",
            description: "Fork endpoint smoke test",
            steps: [
              {
                type: "advanceTime",
                label: "warp-1s",
                seconds: 1,
              },
            ],
          },
          context: {
            contracts: {},
          },
          audit: {
            contractsRoot: "does-not-exist",
          },
        };

        const response = await fetch(`${baseUrl}/api/v1/jobs/forked`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });

        assert.equal(response.status, 200);
        const body = (await response.json()) as {
          summary: {
            requestedChains: number;
          };
        };
        assert.equal(body.summary.requestedChains, 1);
      } finally {
        await source.stop();
      }
    },
  );
});
