/** Everything around one replayed repository: a server that plays GitHub, the providers and Clevera, and runs of the reader. */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { FakeClevera } from "./fake-clevera.ts";
import { FakeModels } from "./fake-models.ts";

const SPEED = 60;
const ROOT = new URL("../..", import.meta.url).pathname;

export interface RunEnd {
  exitCode: number | null;
  signal: string | null;
  log: string;
}

export interface RunOptions {
  /** Ends the run after so many calls to a model. */
  killAfter?: { calls: number; signal: "SIGKILL" | "SIGTERM" };
  minutes?: number;
  ownKeys?: boolean;
  /** Other repositories, as the workflow file names them. */
  lookUpIn?: string;
}

/** Numbers that look random and are the same in every replay with the same seed. */
export function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

export class World {
  readonly clevera = new FakeClevera();
  readonly models: FakeModels;
  /** Commits GitHub no longer has. */
  readonly goneCommits = new Set<string>();
  /** The next so many answers of GitHub are a 502. */
  gitHubFails = 0;
  /** The latest commit of `acme/core`, another repository; empty when nobody may read it. Its commits are in the same folder. */
  otherHead = "";
  /** Commits whose code was handed over. */
  readonly archives: string[] = [];
  lastLog = "";
  readonly folder: string;
  #server: Server | null = null;
  #child: ChildProcess | null = null;
  #identities = 0;
  #clockStart = Date.now();

  constructor(folder: string, seed: number) {
    this.folder = folder;
    this.models = new FakeModels(seeded(seed), SPEED);
    this.clevera.now = () => this.#clockStart + (Date.now() - this.#clockStart) * SPEED;
  }

  git(...parts: string[]): string {
    return execFileSync("git", ["-C", this.folder, ...parts], {
      maxBuffer: 1e9,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  }

  async open(): Promise<void> {
    const server = createServer((request, response) => void this.#handle(request, response));
    this.#server = server;
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  }

  close(): void {
    this.#child?.kill("SIGKILL");
    this.#server?.closeAllConnections();
    this.#server?.close();
  }

  /** One run of the reader, as GitHub would start it. */
  async run(commit: string, options: RunOptions = {}): Promise<RunEnd> {
    const { port } = this.#server!.address() as AddressInfo;
    this.#clockStart = Date.now();
    const child = spawn(
      process.execPath,
      ["--import", `${ROOT}dev/replay/intercept.ts`, `${ROOT}src/main.ts`],
      {
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          PATH: process.env.PATH,
          HOME: "/var/empty",
          REPLAY_SERVER: `http://127.0.0.1:${port}`,
          REPLAY_SPEED: String(SPEED),
          CLEVERA_MINUTES: String(options.minutes ?? 300),
          GITHUB_REPOSITORY_ID: "1",
          GITHUB_SHA: commit,
          GITHUB_TOKEN: "token",
          ACTIONS_ID_TOKEN_REQUEST_URL: "https://identity.invalid/?a=1",
          ACTIONS_ID_TOKEN_REQUEST_TOKEN: "x",
          CLEVERA_SERVER: "https://clevera.invalid",
          CLEVERA_SOURCE: "cvs_replay",
          CLEVERA_LOOK_UP_IN: options.lookUpIn ?? "",
          ...(options.ownKeys ? { OPENAI_API_KEY: "own-o" } : {}),
        },
      },
    );
    this.#child = child;
    const { killAfter } = options;
    const callsBefore = this.models.calls;
    this.models.onCall = (calls) => {
      if (killAfter && calls - callsBefore === killAfter.calls) child.kill(killAfter.signal);
    };
    let log = "";
    child.stdout.on("data", (data) => (log += data));
    child.stderr.on("data", (data) => (log += data));
    const [exitCode, signal] = await new Promise<[number | null, string | null]>((resolve) =>
      child.on("close", (code, by) => resolve([code, by])),
    );
    this.clevera.runDied();
    this.lastLog = log;
    return { exitCode, signal, log };
  }

  async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part as Buffer);
    const body = Buffer.concat(parts).toString();
    const [, host, ...rest] = (request.url ?? "").split("?")[0].split("/");
    const path = rest.join("/");
    if (host === "api.openai.com") return this.models.openai(body, response);
    if (host === "identity.invalid") return json(response, 200, { value: `identity-${++this.#identities}` });
    if (host === "clevera.invalid") {
      const identity = String(request.headers.authorization);
      const answer = this.clevera.answer(path.split("/").at(-1)!, identity, JSON.parse(body));
      return json(response, answer.status, answer.body);
    }
    if (host === "api.github.com" || host === "codeload.github.com")
      return this.#gitHub(host, path, response);
    this.clevera.problems.push(`a connection to ${host}`);
    json(response, 500, {});
  }

  #gitHub(host: string, path: string, response: ServerResponse): void {
    if (this.gitHubFails > 0) {
      this.gitHubFails--;
      return json(response, 502, {});
    }
    if (path.startsWith("repos/")) {
      if (this.otherHead === "") return json(response, 404, {});
      const isBranch = path.includes("/commits/");
      return json(response, 200, isBranch ? { sha: this.otherHead } : { id: 2, default_branch: "main" });
    }
    const commit = path.split("/").at(-1)!;
    if (this.goneCommits.has(commit)) return json(response, 404, {});
    if (host === "codeload.github.com") {
      this.archives.push(commit);
      const options = { maxBuffer: 3e9 };
      const tar = execFileSync(
        "git",
        ["-C", this.folder, "archive", "--prefix=top/", "--format=tar", commit],
        options,
      );
      response.writeHead(200);
      response.end(gzipSync(tar, { level: 1 }));
    } else if (path.includes("/tarball/")) {
      response.writeHead(302, { location: `https://codeload.github.com/x/${commit}` });
      response.end();
    } else {
      json(response, 200, { tree: { sha: this.git("rev-parse", `${commit}^{tree}`) } });
    }
  }
}

function json(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}
