# Clevera code reader

[![Check](https://github.com/clevera-ai/code-reader/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/clevera-ai/code-reader/actions/workflows/check.yml)
[![Release](https://img.shields.io/github/v/tag/clevera-ai/code-reader?label=release&sort=semver)](https://github.com/clevera-ai/code-reader/tags)

[Clevera](https://clevera.ai) writes help articles for software products. To get the details right, it needs to know how your app really behaves: the steps of a task, the limits, who may do what, and what an error message means. Your source code has those answers.

This reader finds them **inside your own GitHub Actions run** and sends Clevera short, plain-language facts. **Your code is never sent to Clevera.** The files it selects go from your run straight to OpenAI, with detected secrets hidden. Everything the reader does is in this repository, so your team can check it: [How it works](docs/HOW-IT-WORKS.md) is a ten-minute tour of the code.

> [!NOTE]
> Code reading is in early testing and is not open to every Clevera workspace yet. Ask [support@clevera.ai](mailto:support@clevera.ai) about access.

**Contents:** [How it works](#how-it-works) · [Set it up](#set-it-up) · [Preview](#see-what-would-be-read) · [What goes where](#what-goes-where) · [Security](#how-your-code-is-protected) · [What is read](#what-is-read) · [Options](#options) · [Versions](#versions) · [Problems](#if-something-goes-wrong)

## How it works

```mermaid
flowchart TB
  subgraph GH["Inside your GitHub Actions run"]
    direction LR
    A["Read your code<br/>in memory"] --> B["Leave out files,<br/>hide secrets"] --> C["AI models write<br/>and check facts"] --> D["Hold back<br/>unsafe facts"]
  end
  GH -- "Facts only, never code" --> F["You approve them in Clevera"]
  F --> G["Help articles"]
```

1. You merge to the branch you chose, and the run starts.
2. The reader leaves out files that say nothing about your product or must stay private, and hides the secrets it finds in the rest.
3. An OpenAI model reads those files and writes the facts. A second, stronger one checks the facts without seeing the code.
4. A safety check holds back facts that look like code or internal details. The rest go to Clevera.
5. You approve, edit or hide each fact. **Only approved facts are used in articles.**

The first run reads the whole app. Later runs read only what changed, and a fact you approved stays approved when its code is moved or renamed. A run that ends early, at its time or spending limit for example, saves its place, and the next one continues there.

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

| | Your GitHub run | OpenAI | Clevera |
|---|---|---|---|
| **Source code** | Read in memory | Gets the selected files, with detected secrets hidden | **Never** |
| **File names** | Yes | Yes | **Only encrypted.** Clevera gets no key ([who can open them](#who-can-open-the-notes)) |
| **Facts** | Written and checked here | Yes, to write and check them | Yes, after the safety check |
| **Repository name, branch, commit id** | Yes | No | Yes |
| **Who started the run** (GitHub user name), workflow file, run number | Yes | No | Yes, in the identity that GitHub signs |
| **Progress, counts and AI cost** | Yes | No | Yes |

- **Another repository**, when your workflow file [names one](#a-product-in-several-repositories), is treated like this one: read in memory, with the same files left out and secrets hidden. OpenAI gets only the lines that were looked up, and Clevera never gets any.
- **OpenAI** is the only AI provider. One of its models reads the selected files and writes the facts. When code changed, it also gets the lines that were removed or added. Requests are sent with response storage turned off (`store: false`).
- **A second OpenAI model** plans the reading and checks the facts, and is never given code. It sees the names and sizes of files and folders and the names of your packages, to plan the reading. It sees the facts that passed the safety check, to check them.
- **Downloads.** The run gets this reader from GitHub and its packages from the npm registry.

### Who can open the notes

Notes for the next run say which files each fact came from. They are encrypted in your run before Clevera stores them. The key is made from an id that Git computes from your repository's contents ([`src/notes/seal.ts`](src/notes/seal.ts)). When a fact rests on [another repository](#a-product-in-several-repositories), they hold that one's name, its commit id and the names that both have in their code. Everyone who can read your repository can work out that key. For a private repository that is your team, and Clevera is never sent the id. For a public repository it is everyone.

## How your code is protected

- **Read-only access.** The workflow has `contents: read`. `id-token: write` only lets the run prove its identity to Clevera; it can't change your repository.
- **Your code is never run.** It is not checked out, installed, built or executed. The AI models have no tools.
- **Private files are left out** ([`src/select/left-out.ts`](src/select/left-out.ts)): hidden files such as `.env`, keys and certificates, and data files. Also left out: lock files, tests, infrastructure, dependencies, build output and documentation. The one exception is your README and files such as `FEATURES.md` ([`src/select/about-files.ts`](src/select/about-files.ts)): the reader model gets them for a single question, what your app includes and what not, and no fact is written from them. Every rule states its reason, and a [preview](#see-what-would-be-read) shows the outcome for your repository.
- **Secrets are hidden** in every selected file before OpenAI sees it ([`src/protect/secrets.ts`](src/protect/secrets.ts)).
- **Facts are checked before they reach Clevera** ([`src/protect/safety-check.ts`](src/protect/safety-check.ts)). A fact is held back when the check finds copied code or comments, a file name, an internal name, a private link, an email address or a secret.
- **No shared password.** Each request to Clevera carries a short-lived identity signed by GitHub ([`src/outbound/clevera.ts`](src/outbound/clevera.ts)).
- **Temporary AI access.** Unless you use your own key, Clevera gives the run AI access that lasts an hour at most, and only to a released version of this workflow on a GitHub-hosted runner.

Automatic checks lower the risk but can't catch everything. These secrets are **not** recognised: a password in a comment or passed to a function without a telling name, a key made only of letters, and a short key without a telling name. Keep secrets out of your code, and review each fact before you approve it.

Text in your code could also try to instruct the AI model. The model has no tools, so such a text can change what the facts say but can't make it do anything else. The safety check still applies, and you see every fact before you approve it.

Found a security problem? See [SECURITY.md](SECURITY.md).

## What is read

The reader starts from every file in your repository and leaves out what it must not or need not read. It is not tied to a framework.

| | |
|---|---|
| **Languages** | More than 60, among them TypeScript, JavaScript, PHP, Ruby, Python, Go, Java, Kotlin, C#, Swift and Dart. Code in a language the reader doesn't know is still read, folder by folder |
| **Screens** | Found by how frameworks name and place them, for web, mobile and desktop apps, and read with the code they use |
| **Text on screen** | Taken from your translation files and read with the screens that show it |
| **Not read** | SQL, files without an extension, styles, pictures, code files over 2 MB and translation files over 20 MB |

- The result in Clevera names the languages that were found and which were not read.
- Git submodules and files stored with Git LFS are not part of what GitHub hands over, so they are not read.
- It works on GitHub.com, not yet on GitHub Enterprise Server.

## Options

Set these under `with:` in your workflow file.

| Option | Default | What it does |
|---|---|---|
| `source` | Required | Names this repository in Clevera |
| `preview` | `false` | Lists the files that would be read, then stops |
| `look-up-in` | Empty | Other repositories of the same product to [look things up in](#a-product-in-several-repositories) |
| `runner` | `ubuntu-24.04` | Uses your own runner, by its label. Needs your own AI key |
| `server` | `https://app.clevera.ai` | The Clevera address. Leave it out unless Clevera filled it in |

### Use your own AI key

To use your own OpenAI account, save its key as a repository secret and add this block to the `read` job, at the same level as `with:`:

```yaml
    secrets:
      openai-api-key: ${{ secrets.OPENAI_API_KEY }}
```

The key is used in your run and never sent to Clevera. OpenAI bills you, and Clevera sets a spending limit for each run.

### A product in several repositories

A plugin runs in its core, and an app asks its server. What decides a fact about one is then in the code of the other: which orders count, or who may do something. Name that repository, and the reader looks such things up there:

```yaml
    with:
      source: cvs_xxxxxxxx
      look-up-in: acme/core
    secrets:
      look-up-token: ${{ secrets.CLEVERA_LOOK_UP_TOKEN }}
```

- **It is only searched.** The reader shows the model the lines that a fact hangs on, and writes no facts about that repository. To have its own facts too, add it to Clevera as well.
- **The token** is needed for a private repository, because GitHub lets a run read only its own. Make a [fine-grained token](https://github.com/settings/personal-access-tokens/new) for that one repository with **Contents: Read-only** and nothing else, and save it as a secret of this repository. Such a token covers one owner's repositories and ends after a year at most. It goes to GitHub only, never to Clevera or OpenAI. A public repository needs none.
- **You decide which.** Only your workflow file names repositories. Clevera can't make a run read another one.
- Up to three, separated by commas. `acme/core@develop` names a branch; without one, it is the default branch.
- When a repository can't be had, because the token has expired for example, the run goes on without it and says so.
- **The first run with it** also looks again at the facts you have that share names with that code, and corrects those that lack something.
- **When its code changes**, the facts that rest on the changed lines are looked at again after the next merge here.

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
| Nothing could be looked up in another repository | Check its name under `look-up-in`, and that the token hasn't expired and may read its contents |
| No product code was found | Run a [preview](#see-what-would-be-read). It shows what was left out, and why |
| Some parts are not read yet | Run the workflow again. It continues where the last run ended; so does your next merge |
| The AI provider did not answer | Run it again later. With your own key, check that it works and has credit |

Still stuck? Write to [support@clevera.ai](mailto:support@clevera.ai) with the code shown in the run's summary.

## Stop using it

Delete `.github/workflows/clevera.yml`, then remove the repository in Clevera. Its facts and notes are deleted. Articles you already published stay.
