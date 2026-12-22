# Security

## Report a problem

Write to [security@clevera.ai](mailto:security@clevera.ai). Please don't open a public issue, and don't include real secrets or customer data.

Tell us what you found, how to repeat it, and the version or commit id you used.

## What matters most here

- Source code, file names or secrets reaching Clevera
- A secret that reaches an AI provider without being hidden
- A run that gets AI access from Clevera without being a released version of this workflow
- Code from a customer's repository being run

Fixes are released under the `v1` tag, so workflows that use `@v1` get them on their next run. If you use a full commit id, update it yourself.

How the reader protects your code: [README](README.md#how-your-code-is-protected).
