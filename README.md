# Clevera code reader

[![Check](https://github.com/clevera-ai/code-reader/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/clevera-ai/code-reader/actions/workflows/check.yml)
[![Release](https://img.shields.io/github/v/tag/clevera-ai/code-reader?label=release&sort=semver)](https://github.com/clevera-ai/code-reader/tags)

[Clevera](https://clevera.ai) writes help articles for software products. To get the details right, it needs to know how your app really behaves: the steps of a task, the limits, who may do what, and what an error message means. Your source code has those answers.

This reader finds them **inside your own GitHub Actions run** and sends Clevera short, plain-language facts. **Your code is never sent to Clevera.** The files it selects go from your run straight to OpenAI, with detected secrets hidden. Everything the reader does is in this repository, so your team can check it.

> [!NOTE]
> Code reading is in early testing and is not open to every Clevera workspace yet. Ask [support@clevera.ai](mailto:support@clevera.ai) about access.

**Contents:** [How it works](#how-it-works) · [Set it up](#set-it-up) · [Preview](#see-what-would-be-read) · [What goes where](#what-goes-where) · [Security](#how-your-code-is-protected) · [Supported apps](#supported-apps) · [Options](#options) · [Versions](#versions) · [Problems](#if-something-goes-wrong)

## How it works

```mermaid
flowchart TB
  subgraph GH["Inside your GitHub Actions run"]
    direction LR
    A["Read your code<br/>in memory"] --> B["Leave out files,<br/>hide secrets"] --> C["AI providers write<br/>and check facts"] --> D["Hold back<br/>unsafe facts"]
  end
  GH -- "Facts only, never code" --> F["You approve them in Clevera"]
  F --> G["Help articles"]
```

1. You merge to the branch you chose, and the run starts.
2. The reader picks the files that describe your product and hides the secrets it finds in them.
3. An OpenAI model reads those files and writes the facts. An Anthropic model checks the facts without seeing the code.
4. A safety check holds back facts that look like code or internal details. The rest go to Clevera.
5. You approve, edit or hide each fact. **Only approved facts are used in articles.**

The first run reads the whole app. Later runs read only what changed.

A fact looks like this (made-up example):

> **Team · Invite a teammate**<br>
> Owners and admins can invite people by email. An invitation expires after 7 days.<br>
> *Steps:* Open Settings → Select Team → Select Invite → Enter the email address → Select Send

## Set it up

1. In Clevera, open **Autopilot › Code** and add your repository and its branch.
2. Clevera makes the workflow file for you, with your own `source` filled in. Commit it to that branch:

   ```yaml
   # .github/workflows/clevera.yml
   name: Clevera
   on:
     push:
       branches: ["main"]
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

3. Follow the run in your repository's **Actions** tab. Its summary links to the facts when they are ready to review.

There is no GitHub App to install, and by default no key to store. `source` is not a secret: it works only from your repository.

## See what would be read

Add `preview: true` under `with:` and run the workflow. The run's summary lists the files the reader would pick, then the run stops. Nothing is sent to Clevera or to an AI provider.

## What goes where

| | Your GitHub run | AI providers | Clevera |
|---|---|---|---|
| **Source code** | Read in memory | OpenAI gets the selected files, with detected secrets hidden | **Never** |
| **File names** | Yes | Yes | **Only encrypted**, and Clevera has no key |
| **Facts** | Written and checked here | Yes, to write and check them | Yes, after the safety check |
| **Repository name, branch, commit id** | Yes | No | Yes |
| **Progress, counts and AI cost** | Yes | No | Yes |

- **OpenAI** reads the selected files and writes the facts. Requests are sent with response storage turned off (`store: false`).
- **Anthropic** never gets your code. It sees file names and sizes, to plan the reading, and the facts, to check them.
- **Notes for the next run** say which files each fact came from. They are encrypted in your run with a key made from your repository's contents ([`src/seal.mjs`](src/seal.mjs)).

## How your code is protected

- **Read-only access.** The workflow has `contents: read`. `id-token: write` only lets the run prove its identity to Clevera; it can't change your repository.
- **Your code is never run.** It is not checked out, installed, built or executed. The AI models have no tools.
- **Files are chosen from an allow-list** ([`src/select.mjs`](src/select.mjs)). Always left out: hidden files such as `.env`, keys and certificates, database files, lock files, tests, scripts, infrastructure, dependencies, build output and documentation.
- **Secrets are hidden** in every selected file before an AI provider sees it ([`src/scan.mjs`](src/scan.mjs)).
- **Facts are checked before they reach Clevera** ([`src/check.mjs`](src/check.mjs)). A fact is held back when the check finds copied code or comments, a file name, an internal name, a private link, an email address or a secret.
- **No shared password.** Each request to Clevera carries a short-lived identity signed by GitHub ([`src/clevera.mjs`](src/clevera.mjs)).
- **Temporary AI access.** Unless you use your own keys, Clevera gives the run AI access that lasts an hour at most, and only to a released version of this workflow on a GitHub-hosted runner.

Automatic checks lower the risk but can't catch everything. Keep secrets out of your code, and review each fact before you approve it.

Found a security problem? See [SECURITY.md](SECURITY.md).

## Supported apps

| Works with | What it reads |
|---|---|
| React, Vue, Svelte | Screens, components, and TypeScript or JavaScript in the usual app folders (`src`, `app`, `pages`, `lib` and similar) |
| Laravel | Blade, Livewire and Filament screens, controllers, form requests, policies, rules, enums and routes |
| Ruby on Rails | ERB and Haml views, and routes |
| Any of these | Interface text in translation files, and app settings such as limits and feature flags in `config` folders (`.json`, `.ts`, `.js`) |

- Other languages, such as Python, Go, Java, Swift and Kotlin, are not read yet.
- Files over 600 KB are left out.
- It works on GitHub.com, not yet on GitHub Enterprise Server.

## Options

Set these under `with:` in your workflow file.

| Option | Default | What it does |
|---|---|---|
| `source` | Required | Names this repository in Clevera |
| `preview` | `false` | Lists the files that would be read, then stops |
| `runner` | `ubuntu-24.04` | Uses your own runner, by its label. Needs your own AI keys |
| `server` | `https://app.clevera.ai` | The Clevera address. Leave it out unless Clevera filled it in |

### Use your own AI keys

To use your own OpenAI and Anthropic accounts, save both keys as repository secrets and add this block to the `read` job, at the same level as `with:`:

```yaml
    secrets:
      openai-api-key: ${{ secrets.OPENAI_API_KEY }}
      anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}
```

You need both keys. They are used in your run and never sent to Clevera. Your providers bill you, and Clevera sets a spending limit for each run.

## Versions

- **`@v1`** gets our fixes automatically. This is the default.
- **A full commit id** never changes. Take it from a [release tag](https://github.com/clevera-ai/code-reader/tags) and use it in place of `v1` if you want to review each update first.

## If something goes wrong

The run's summary says what happened. The most common causes:

| The run says | Do this |
|---|---|
| GitHub gave this run no identity | Add `id-token: write` under `permissions` |
| GitHub did not hand over the code | Add `contents: read` under `permissions` |
| The workflow or an action is not allowed | Ask an organization owner to allow `clevera-ai/code-reader`, `actions/checkout` and `actions/setup-node` in the Actions settings |
| Wrong repository or branch | Copy the file from Clevera again. Each repository has its own |
| No app screens or product code were found | Check [Supported apps](#supported-apps), then run a [preview](#see-what-would-be-read) |
| The AI provider did not answer | Run it again later. With your own keys, check that both work and have credit |

Still stuck? Write to [support@clevera.ai](mailto:support@clevera.ai) with the code shown in the run's summary.

## Stop using it

Delete `.github/workflows/clevera.yml`, then remove the repository in Clevera. Its facts and notes are deleted. Articles you already published stay.
