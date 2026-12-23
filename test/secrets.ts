/**
 * Secrets are hidden before an AI provider sees a file, in every way people write them down; words are not.
 * The keys below are made up. They are put together here so that no tool mistakes this file for a leak.
 */
import { hideSecrets } from "../src/protect/secrets.ts";
import { expect } from "./expect.ts";

const HEX = "9f8b3c1d".repeat(4);
const KEY = "f83kd92mfa01kq";
const PASSWORD = "Winter2026!x";
const LONG = "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY";

const SECRETS: Record<string, string> = {
  "hex key": `const MAILER_KEY = "${HEX}"`,
  "hex key without a telling name": `export const SIGNING = '${HEX}${HEX}'`,
  "value to fall back on": `const k = process.env.STRIPE_KEY || "${HEX}"`,
  "PHP env": `'key' => env('PUSHER_APP_KEY', '${HEX}')`,
  "PHP define": `define('DB_PASSWORD', '${PASSWORD}');`,
  "Python env": `os.environ.get("API_TOKEN", "${KEY}")`,
  Go: `password := "${PASSWORD}"`,
  "Go with a type": `const password string = "${PASSWORD}"`,
  YAML: `password: ${PASSWORD}\n`,
  properties: `spring.datasource.password=${PASSWORD}\n`,
  XML: `<password>${PASSWORD}</password>`,
  ".NET settings": `<add key="ApiKey" value="${KEY}"/>`,
  "Android texts": `<string name="api_secret">${KEY}</string>`,
  "Apple settings": `<key>ApiSecret</key>\n<string>${KEY}</string>`,
  Swift: `let apiKey: String = "${KEY}"`,
  Kotlin: `val apiKey = "${KEY}"`,
  Rust: `const API_KEY: &str = "${KEY}";`,
  Ruby: `:secret_key => "${KEY}"`,
  "SQL Server connection": `"Server=db;User Id=sa;Password=${PASSWORD};"`,
  "Azure connection": `"AccountName=a;AccountKey=${LONG}${LONG}==;"`,
  "database address": `postgres://svc:${PASSWORD.replace("!", "")}@db/app`,
  "JSX attribute": `<Client apiKey={"${KEY}"} />`,
  "sign-in header": `Authorization: "Basic dXNlcjpwYXNzd29yZDEyMw=="`,
  "address with a key": `https://api.example.com/?api_key=${KEY}zz"`,
  "address with a token": `git clone https://${KEY}@github.com/acme/app.git`,
  "password with an accent": `password = "geheimniß9"`,
  "simple password": `password = "letmein"`,
  "password of several words": `password = "correct horse battery staple"`,
  "key in a translation file": `{"maps":{"title":"AI${"za"}SyA1234567890abcdefghijklmnopqrstuv"}}`,
  GitLab: `x = "gl${"pat"}-aB3dE5fG7hJ9kL1mN3pQ"`,
  Stripe: `x = "sk_${"live"}_aB3dE5fG7hJ9kL1mN3pQ"`,
  "private key": `-----BEGIN RSA ${"PRIVATE"} KEY-----\nMIIE\nabc\n-----END RSA ${"PRIVATE"} KEY-----`,
};

const NOT_SECRETS: string[] = [
  `{ password: "Password", newPassword: "New password" }`,
  `'password' => 'Passwort'`,
  `"password": "Contraseña"`,
  `'password' => 'required|min:8|confirmed'`,
  `password: z.string().min(8, "At least 8 characters")`,
  `<input type="password" name="password" placeholder="Enter your password">`,
  `token: 'auth.token-label'`,
  `const token = await getToken(user)`,
  `const href = "settings/billing/invoices/Export2024Q1"`,
  `className="grid-cols-2 xl:gap-4 rounded-lg"`,
  `secret: "client-secret:show"`,
  `DB_PASSWORD=\${DB_PASSWORD}`,
  `password: <your-password>`,
  `func signIn(password: String, token: Token)`,
  `maxTokens: 4096`,
  `ssh://deploy-production@example.com/app`,
  `if (key === "Enter") submit()`,
  `<h2 key="limits">Up to 10 teammates</h2>`,
];

export function checkSecrets(): void {
  for (const [name, text] of Object.entries(SECRETS)) {
    const result = hideSecrets(text);
    expect(`hidden: ${name}`, [result.hidden, hideSecrets(result.text).hidden], [1, 0]);
  }
  for (const text of NOT_SECRETS) expect(`left as it is: ${text}`, hideSecrets(text).text, text);
}
