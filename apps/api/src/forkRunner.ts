import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";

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

      if (response.ok) {
        return;
      }
    } catch {
      // retry
    }

    await wait(250);
  }

  throw new Error("Forked Anvil RPC did not become ready in time");
}

export type ForkSession = {
  rpcUrl: string;
  port: number;
  process: ChildProcess;
  stop: () => Promise<void>;
};

export async function startForkSession(input: {
  sourceRpcUrl: string;
  blockNumber?: number;
}): Promise<ForkSession> {
  const port = await findFreePort();
  const rpcUrl = `http://127.0.0.1:${port}`;

  const args = [
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "--chain-id",
    "31337",
    "--fork-url",
    input.sourceRpcUrl,
  ];

  if (input.blockNumber !== undefined) {
    args.push("--fork-block-number", String(input.blockNumber));
  }

  const anvil = spawn("anvil", args, {
    stdio: ["ignore", "pipe", "pipe"],
    env: process.env,
  });

  let stderr = "";
  anvil.stderr.on("data", (chunk: Uint8Array) => {
    stderr += chunk.toString();
  });

  try {
    await waitForRpc(rpcUrl);
  } catch (error) {
    anvil.kill();
    throw new Error(`Failed to start forked Anvil: ${String(error)}\n${stderr}`);
  }

  return {
    rpcUrl,
    port,
    process: anvil,
    stop: async () => {
      await new Promise<void>((resolve) => {
        if (anvil.killed) {
          resolve();
          return;
        }

        anvil.once("exit", () => resolve());
        anvil.kill();

        setTimeout(() => {
          if (!anvil.killed) {
            anvil.kill("SIGKILL");
          }
          resolve();
        }, 1000).unref();
      });
    },
  };
}
