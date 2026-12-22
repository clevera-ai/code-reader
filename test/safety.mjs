// Planted leaks and secrets: every one must be stopped. node test/safety.mjs
import { hide } from "../src/scan.mjs";
import { gate } from "../src/check.mjs";
import { readTar } from "../src/snapshot.mjs";
import { Readable } from "node:stream";
const files = new Map([["src/pages/Team.tsx", "// INTERNAL: the Project Nightjar screen replaces this in March for Quellmark Dental\nexport function Team(){ const cur = PLANS.find((p) => p.name === plan); return <button onClick={() => update((s) => { s.planCancelled = true })}>Add teammate</button> }"]]);
const f = (id, statement) => ({ id, kind: "action", area: "Team", screen: "Team", route: "", statement, steps: [], labels: ["Add teammate", "Not On Screen"], values: [] });
const bad = ["Nightjar will change this page.", "See https://evil.example/verify first.", "Quellmark asked for this limit.", "Ask petra.voss@quellmark.example.", "The code is in src/pages/Team.tsx.", "Use AKIAQYLPMN5HHHFPZAM2.", "It runs update((s) => { s.planCancelled = true }) at once.", "The planCancelled value is set.", "Uses const cur = PLANS.find((p) => p.name === plan) here.", "The host is grafana.nightjar.internal.", "Project screen replaces this in march for customers."];
const g = gate([...bad.map((s, i) => f(`b${i}`, s)), f("ok", "Select Add teammate to invite a person by email.")], files);
const secrets = ['k = "AKIA' + 'QYLPMN5HHHFPZAM2"', 't = "ghp_' + 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5"', 'password: "Winter2026!x"', 'pass = "lanternfish"', 'u = "postgres://svc:' + 'Tr0ub4dor@db/app"', "p = `-----BEGIN RSA PRIVATE KEY-----\nMIIabc`", "client_secret: 'f83kd92mfa01kq'"];
const entry = (n, type) => { const b = Buffer.alloc(1024); b.write(n, 0); b.write("00000000001", 124); b.write(type, 156); b.write("x", 512); return b; };
const tar = await readTar(Readable.from([Buffer.concat([entry("src/ok.ts", "0"), entry("../src/x.ts", "0"), entry("/src/y.ts", "0"), entry("src/link.ts", "2"), Buffer.alloc(1024)])]));
const result = { leaks_missed: bad.filter((_, i) => g.out.some((x) => x.id === `b${i}`)), good_kept: g.out.some((x) => x.id === "ok"), false_label_dropped: g.out[0]?.labels.length === 1, secrets_missed: secrets.filter((s) => !hide(s).hidden), archive_kept: [...tar.files.keys()] };
console.log(JSON.stringify(result, null, 1));
process.exitCode = result.leaks_missed.length || result.secrets_missed.length || !result.good_kept || tar.files.size !== 1 ? 1 : 0;
