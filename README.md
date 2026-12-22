# Clevera code reader

Clevera writes help articles. This reader gives it the facts it needs from your app's source code (what a screen does, its steps, limits, permissions and error messages) **without your code ever reaching Clevera's servers**.

It runs in your own GitHub Actions. You add one file; everything it does is in this repository for you to read.

## Set it up

Clevera makes this file for you under **Autopilot › Code**, with your own `source` filled in:

```yaml
# .github/workflows/clevera.yml
name: Clevera
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
  id-token: write
jobs:
  read:
    uses: clevera-ai/code-reader/.github/workflows/read.yml@v1
    with:
      source: cvs_xxxxxxxx
```

Commit it to the branch it names. The first run reads the app; later runs read only what changed. The facts then wait for your approval in Clevera, and only approved facts are used in articles.

It works on GitHub.com, not yet on GitHub Enterprise Server.

## Look before you run it

Add `preview: true` under `with:`. The run then lists the files it would read, in its own summary, and stops. It contacts neither Clevera nor an AI provider.

## What goes where

| | Your GitHub run | AI provider | Clevera |
|---|---|---|---|
| Source code | Read in memory | Files that describe your product, with secrets removed | **Never** |
| File names | Yes | Yes | **Never in readable form** |
| Facts | Written here | Yes | Yes, for your approval |
| Repository name, branch, commit id, counts | Yes | No | Yes |

- **OpenAI** reads the files. **Anthropic** sees file names, to plan the reading, and the facts, to check them.
- Notes for the next update name files. They are encrypted in your run with a key made from your repository's contents. Clevera stores them and cannot open them ([`src/seal.mjs`](src/seal.mjs)).

## What protects your code

- **Read-only.** The workflow has `contents: read`. `id-token: write` lets the run prove its identity; it gives no write access to your repository.
- **Nothing of yours is run.** Your code is not checked out, installed, built or executed. The AI models have no tools.
- **Files left out:** configuration and environment files, keys, database dumps, tests, infrastructure, dependencies and documentation ([`src/select.mjs`](src/select.mjs)).
- **Secrets are removed** from every file before an AI provider sees it ([`src/scan.mjs`](src/scan.mjs)).
- **Facts are checked before they leave.** One that contains code, a file name, an internal name, a link, a secret or wording from a comment is held back ([`src/check.mjs`](src/check.mjs)).
- **No stored secret.** Each request carries a short-lived identity signed by GitHub ([`src/clevera.mjs`](src/clevera.mjs)).

These checks lower the risk; no automatic check catches everything. That is why facts wait for a person.

## Versions

- `@v1` follows our fixes automatically.
- To approve every update yourself, use a full commit id of a [release](../../tags) in place of `v1`.

## Your own AI keys

By default the run gets temporary AI access from Clevera. To use your own accounts, add two repository secrets and this block under the job:

```yaml
    secrets:
      openai-api-key: ${{ secrets.OPENAI_API_KEY }}
      anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}
```

With your own keys you can also use your own runner: add `runner: your-label` under `with:`.

## If something goes wrong

| The run says | Do this |
|---|---|
| GitHub gave this run no identity | Add `id-token: write` under `permissions` |
| GitHub did not hand over the code | Add `contents: read` under `permissions` |
| The workflow is not allowed | An organization owner allows `clevera-ai/code-reader`, `actions/checkout` and `actions/setup-node` under Settings › Actions |
| Wrong repository or branch | Copy the file again from Clevera; each repository has its own |

## Stop using it

Delete the workflow file, and remove the repository in Clevera. Its facts and notes are deleted; published articles stay.

Security reports: security@clevera.ai
