/** What the workflow file and GitHub tell this run, from the environment. `github-identity.ts` and `log.ts` read the few names they need themselves. */
import { readFileSync } from "node:fs";
import type { OwnKeys } from "./outbound/keys.ts";

export interface Settings {
  /** Names the repository in Clevera. */
  source: string;
  server: string;
  preview: boolean;
  /** Null: Clevera gives this run temporary passes. */
  ownKeys: OwnKeys | null;
  repositoryId: string;
  commit: string;
  gitHubToken: string;
  /** Other repositories to look things up in: `acme/core`, or `acme/core@branch`. From the workflow file only, never from Clevera. */
  lookUpIn: string[];
  /** May read those; empty when they are public. */
  lookUpToken: string;
  /** How long the run may take. Less than the time limit of the job in `read.yml`, so that it ends by itself. */
  minutes: number;
  version: string;
}

const DEFAULT_MINUTES = 300;

export function readSettings(env: NodeJS.ProcessEnv): Settings {
  const about = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  return {
    source: env.CLEVERA_SOURCE ?? "",
    server: env.CLEVERA_SERVER || "https://app.clevera.ai",
    preview: env.CLEVERA_PREVIEW === "true",
    ownKeys: env.OPENAI_API_KEY ? { openai: env.OPENAI_API_KEY } : null,
    repositoryId: env.GITHUB_REPOSITORY_ID ?? "",
    commit: env.GITHUB_SHA ?? "",
    gitHubToken: env.GITHUB_TOKEN ?? "",
    lookUpIn: (env.CLEVERA_LOOK_UP_IN ?? "").split(/[\s,]+/).filter((name) => name !== ""),
    lookUpToken: env.CLEVERA_LOOK_UP_TOKEN ?? "",
    minutes: Number(env.CLEVERA_MINUTES) || DEFAULT_MINUTES,
    version: about.version,
  };
}
