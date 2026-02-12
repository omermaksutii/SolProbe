import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

export type CommandResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

function extendPath(): string {
  const home = process.env.HOME ?? "";
  const additions = [
    `${home}/.foundry/bin`,
    `${home}/Library/Python/3.9/bin`,
    `${home}/.local/bin`,
  ];
  const existing = process.env.PATH ?? "";
  const merged = [...additions, existing].filter(Boolean).join(":");
  return merged;
}

export async function runCommand(
  command: string,
  args: string[],
  options?: { cwd?: string },
): Promise<CommandResult> {
  const cwd = options?.cwd ?? process.cwd();
  const virtualEnv = `${cwd}/.solprobe-python`;
  mkdirSync(virtualEnv, { recursive: true });

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        PATH: extendPath(),
        VIRTUAL_ENV: process.env.VIRTUAL_ENV ?? virtualEnv,
      },
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk: Uint8Array) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk: Uint8Array) => {
      stderr += chunk.toString();
    });

    child.on("error", reject);

    child.on("close", (exitCode) => {
      resolve({
        exitCode: exitCode ?? 1,
        stdout,
        stderr,
      });
    });
  });
}

export async function commandExists(command: string): Promise<boolean> {
  const result = await runCommand("which", [command]);
  return result.exitCode === 0;
}
