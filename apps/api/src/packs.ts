import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { SolProbePackManifest } from "./types";

const PACKS_ROOT = join(process.cwd(), "examples", "packs");

function isPackManifest(input: unknown): input is SolProbePackManifest {
  const value = input as Partial<SolProbePackManifest>;
  return (
    typeof value?.id === "string" &&
    typeof value?.name === "string" &&
    typeof value?.description === "string" &&
    typeof value?.version === "string" &&
    Array.isArray(value?.scenarios)
  );
}

export async function listScenarioPacks(): Promise<SolProbePackManifest[]> {
  let files: string[] = [];
  try {
    files = await readdir(PACKS_ROOT);
  } catch {
    return [];
  }

  const manifests = await Promise.all(
    files
      .filter((file) => file.endsWith(".json"))
      .map(async (file) => {
        const path = join(PACKS_ROOT, file);
        try {
          const payload = await readFile(path, "utf8");
          const parsed = JSON.parse(payload) as unknown;
          if (!isPackManifest(parsed)) return null;
          return parsed;
        } catch {
          return null;
        }
      }),
  );

  return manifests.filter((item): item is SolProbePackManifest => item !== null);
}
