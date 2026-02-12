import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import { decodeFunctionCallResult, runFunctionJob } from "./functionRunner";
import {
  getSupportedChains,
  runSolProbeCampaignJob,
  runSolProbeForkJob,
  runSolProbeJob,
  runSolProbeMultiChainJob,
} from "./orchestrator";
import { listScenarioPacks } from "./packs";
import { getRun, getRunDiff, getRunRisk, getRunRiskDelta, listRuns, saveRun } from "./runStore";
import {
  buildAllFunctionsSmokeScenario,
  introspectAbi,
  introspectSolidity,
} from "./introspection";
import type {
  SolProbeCampaignRequest,
  SolProbeFunctionDecodeRequest,
  SolProbeFunctionRunRequest,
  SolProbeForkJobRequest,
  SolProbeJobRequest,
  SolProbeMultiChainJobRequest,
} from "./types";

const DEFAULT_PORT = Number(process.env.SOLPROBE_API_PORT ?? 4100);
const DEFAULT_HOST = "127.0.0.1";
const API_VERSION = process.env.SOLPROBE_VERSION ?? "0.1.0";
const API_CAPABILITIES = [
  "chains",
  "introspection",
  "functions",
  "jobs",
  "campaigns",
  "runs",
  "diff",
  "replay",
  "risk-delta",
  "packs",
];

function setCorsHeaders(response: ServerResponse): void {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function writeJson(response: ServerResponse, statusCode: number, body: unknown): void {
  setCorsHeaders(response);
  response.statusCode = statusCode;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.end(
    JSON.stringify(body, (_, value) => (typeof value === "bigint" ? value.toString() : value)),
  );
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let raw = "";

    request.on("data", (chunk: Buffer) => {
      raw += chunk.toString("utf8");
      if (raw.length > 2_000_000) {
        reject(new Error("Request body exceeds 2MB limit"));
      }
    });

    request.on("end", () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });

    request.on("error", reject);
  });
}

export async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const method = request.method ?? "GET";
  const parsedUrl = new URL(request.url ?? "/", "http://127.0.0.1");
  const url = parsedUrl.pathname;
  const routeParts = url.split("/").filter(Boolean);

  if (method === "OPTIONS") {
    setCorsHeaders(response);
    response.statusCode = 204;
    response.end();
    return;
  }

  if (method === "GET" && url === "/health") {
    writeJson(response, 200, {
      ok: true,
      service: "solprobe-api",
      version: API_VERSION,
      time: new Date().toISOString(),
    });
    return;
  }

  if (method === "GET" && url === "/api/v1/meta") {
    writeJson(response, 200, {
      ok: true,
      service: "solprobe-api",
      version: API_VERSION,
      capabilities: API_CAPABILITIES,
      docs: {
        api: "/docs/API.md",
      },
      time: new Date().toISOString(),
    });
    return;
  }

  if (method === "GET" && url === "/api/v1/chains") {
    writeJson(response, 200, getSupportedChains());
    return;
  }

  if (method === "GET" && url === "/api/v1/packs") {
    const packs = await listScenarioPacks();
    writeJson(response, 200, { packs });
    return;
  }

  if (method === "POST" && url === "/api/v1/introspect/abi") {
    try {
      const payload = (await readJsonBody(request)) as Record<string, unknown>;
      const summary = introspectAbi({
        abi: payload,
        contractAlias:
          typeof payload.contractAlias === "string" ? payload.contractAlias : undefined,
      });
      writeJson(response, 200, summary);
      return;
    } catch (error) {
      writeJson(response, 400, {
        ok: false,
        error: String(error),
      });
      return;
    }
  }

  if (method === "POST" && url === "/api/v1/introspect/solidity") {
    try {
      const payload = (await readJsonBody(request)) as {
        source: string;
        contractAlias?: string;
      };
      const summary = introspectSolidity({
        source: payload.source,
        contractAlias: payload.contractAlias,
      });
      writeJson(response, 200, summary);
      return;
    } catch (error) {
      writeJson(response, 400, {
        ok: false,
        error: String(error),
      });
      return;
    }
  }

  if (method === "POST" && url === "/api/v1/scenarios/smoke") {
    try {
      const payload = (await readJsonBody(request)) as Record<string, unknown>;

      const sourceType =
        (payload.sourceType as "abi" | "solidity" | undefined) ??
        (typeof payload.source === "string" && payload.source.trim() ? "solidity" : "abi");

      const summary =
        sourceType === "solidity"
          ? introspectSolidity({
              source: typeof payload.source === "string" ? payload.source : "",
              contractAlias:
                typeof payload.contractAlias === "string" ? payload.contractAlias : undefined,
            })
          : introspectAbi({
              abi: payload,
              contractAlias:
                typeof payload.contractAlias === "string" ? payload.contractAlias : undefined,
            });

      const scenario = buildAllFunctionsSmokeScenario({
        scenarioId: typeof payload.scenarioId === "string" ? payload.scenarioId : undefined,
        scenarioVersion:
          typeof payload.scenarioVersion === "string" ? payload.scenarioVersion : undefined,
        contractAlias: summary.contractAlias,
        abi: summary.abi,
      });

      writeJson(response, 200, {
        contractAlias: summary.contractAlias,
        functions: summary.functions,
        abi: summary.abi,
        scenario,
      });
      return;
    } catch (error) {
      writeJson(response, 400, {
        ok: false,
        error: String(error),
      });
      return;
    }
  }

  if (method === "POST" && url === "/api/v1/functions/run") {
    try {
      const payload = (await readJsonBody(request)) as SolProbeFunctionRunRequest;
      const report = await runFunctionJob(payload);
      writeJson(response, 200, report);
      return;
    } catch (error) {
      writeJson(response, 400, {
        ok: false,
        error: String(error),
      });
      return;
    }
  }

  if (method === "POST" && url === "/api/v1/functions/decode") {
    try {
      const payload = (await readJsonBody(request)) as SolProbeFunctionDecodeRequest;
      const decoded = decodeFunctionCallResult(payload);
      writeJson(response, 200, decoded);
      return;
    } catch (error) {
      writeJson(response, 400, {
        ok: false,
        error: String(error),
      });
      return;
    }
  }

  if (method === "POST" && url === "/api/v1/jobs") {
    try {
      const payload = (await readJsonBody(request)) as SolProbeJobRequest;
      const report = await runSolProbeJob(payload);
      await saveRun({
        kind: "single",
        request: payload,
        result: report,
      });
      writeJson(response, 200, report);
      return;
    } catch (error) {
      writeJson(response, 400, {
        ok: false,
        error: String(error),
      });
      return;
    }
  }

  if (method === "POST" && url === "/api/v1/jobs/multi-chain") {
    try {
      const payload = (await readJsonBody(request)) as SolProbeMultiChainJobRequest;
      const report = await runSolProbeMultiChainJob(payload);
      await saveRun({
        kind: "multi",
        request: payload,
        result: report,
      });
      writeJson(response, 200, report);
      return;
    } catch (error) {
      writeJson(response, 400, {
        ok: false,
        error: String(error),
      });
      return;
    }
  }

  if (method === "POST" && url === "/api/v1/jobs/forked") {
    try {
      const payload = (await readJsonBody(request)) as SolProbeForkJobRequest;
      const report = await runSolProbeForkJob(payload);
      await saveRun({
        kind: "forked",
        request: payload,
        result: report,
      });
      writeJson(response, 200, report);
      return;
    } catch (error) {
      writeJson(response, 400, {
        ok: false,
        error: String(error),
      });
      return;
    }
  }

  if (method === "POST" && url === "/api/v1/campaigns/run") {
    try {
      const payload = (await readJsonBody(request)) as SolProbeCampaignRequest;
      const report = await runSolProbeCampaignJob(payload);
      await saveRun({
        kind: "campaign",
        request: payload,
        result: report,
      });
      writeJson(response, 200, report);
      return;
    } catch (error) {
      writeJson(response, 400, {
        ok: false,
        error: String(error),
      });
      return;
    }
  }

  if (method === "GET" && url === "/api/v1/runs") {
    const limit = Number(parsedUrl.searchParams.get("limit") ?? "100");
    const runs = await listRuns(Number.isFinite(limit) ? limit : 100);
    writeJson(response, 200, { runs });
    return;
  }

  if (routeParts[0] === "api" && routeParts[1] === "v1" && routeParts[2] === "runs") {
    const runId = routeParts[3];
    if (!runId) {
      writeJson(response, 404, { ok: false, error: "Route not found" });
      return;
    }

    if (method === "GET" && routeParts.length === 4) {
      const run = await getRun(runId);
      if (!run) {
        writeJson(response, 404, { ok: false, error: "Run not found" });
        return;
      }
      writeJson(response, 200, run);
      return;
    }

    if (method === "GET" && routeParts.length === 6 && routeParts[4] === "diff") {
      const otherId = routeParts[5];
      const diff = await getRunDiff(runId, otherId);
      if (!diff) {
        writeJson(response, 404, { ok: false, error: "One or both runs not found" });
        return;
      }
      writeJson(response, 200, diff);
      return;
    }

    if (method === "GET" && routeParts.length === 6 && routeParts[4] === "risk-delta") {
      const otherId = routeParts[5];
      const riskDelta = await getRunRiskDelta(runId, otherId);
      if (!riskDelta) {
        writeJson(response, 404, { ok: false, error: "One or both runs not found" });
        return;
      }
      writeJson(response, 200, riskDelta);
      return;
    }

    if (method === "GET" && routeParts.length === 5 && routeParts[4] === "risk") {
      const risk = await getRunRisk(runId);
      if (!risk) {
        writeJson(response, 404, { ok: false, error: "Run not found" });
        return;
      }
      writeJson(response, 200, risk);
      return;
    }

    if (method === "POST" && routeParts.length === 5 && routeParts[4] === "replay") {
      const run = await getRun(runId);
      if (!run) {
        writeJson(response, 404, { ok: false, error: "Run not found" });
        return;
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

      writeJson(response, 200, {
        sourceRunId: runId,
        replayRunId: replayRun.id,
        replayRun,
      });
      return;
    }
  }

  writeJson(response, 404, {
    ok: false,
    error: "Route not found",
  });
}

export function createSolProbeServer(): Server {
  return createServer((request, response) => {
    handleRequest(request, response).catch((error) => {
      writeJson(response, 500, {
        ok: false,
        error: `Unexpected server error: ${String(error)}`,
      });
    });
  });
}

export async function startSolProbeServer(
  port: number = DEFAULT_PORT,
  host: string = DEFAULT_HOST,
): Promise<Server> {
  const server = createSolProbeServer();

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  return server;
}

const isMain = process.argv[1]
  ? import.meta.url === pathToFileURL(process.argv[1]).href
  : false;

if (isMain) {
  startSolProbeServer().then(() => {
    process.stdout.write(
      `[solprobe-api] listening on http://${DEFAULT_HOST}:${DEFAULT_PORT} (meta, chains, introspection, functions, jobs, campaigns, packs, runs/diff/replay)\n`,
    );
  });
}
