// Two jobs: catch mistakes, and keep the promise that only `src/outbound/` opens a connection.
import tseslint from "typescript-eslint";

const NETWORK_MODULES = [
  "node:http",
  "node:https",
  "node:http2",
  "node:net",
  "node:tls",
  "node:dgram",
  "node:dns",
  "node:child_process",
  "node:worker_threads",
  "http",
  "https",
  "http2",
  "net",
  "tls",
  "dgram",
  "dns",
  "child_process",
  "undici",
  "@anthropic-ai/sdk",
];

export default tseslint.config(
  { ignores: ["node_modules", "**/*.mjs"] },
  ...tseslint.configs.recommended,
  {
    rules: {
      "no-empty": ["error", { allowEmptyCatch: false }],
      "max-lines": ["error", { max: 260, skipBlankLines: true, skipComments: true }],
      "max-statements-per-line": ["error", { max: 1 }],
      "no-eval": "error",
      "no-new-func": "error",
      eqeqeq: "error",
    },
  },
  {
    files: ["src/**/*.ts"],
    ignores: ["src/outbound/**"],
    rules: {
      "no-restricted-globals": ["error", "fetch", "WebSocket", "EventSource", "XMLHttpRequest"],
      "no-restricted-properties": [
        "error",
        { object: "globalThis", property: "fetch", message: "Only src/outbound/ opens a connection." },
      ],
      "no-restricted-imports": ["error", { paths: NETWORK_MODULES }],
    },
  },
);
