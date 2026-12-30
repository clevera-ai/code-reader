# How it works

A tour of the code in the order it runs. It takes about ten minutes. You need no knowledge of AI models: they are called in two files, and everything around them is ordinary TypeScript that Node runs as it is, without a build step.

Start with [`src/types.ts`](../src/types.ts). It holds the words used everywhere. The important one is `Result`: that is what Clevera receives at the end.

| Word | Meaning |
|---|---|
| **Fact** | One thing a customer of your app can see or do, in plain language |
| **Unit** | A group of files that are read together, usually a screen with the code it uses |
| **Notes** | What a finished run remembers for the next one: which unit each file is in, and which files each fact came from |
| **Checkpoint** | How far a run has got, saved on the way, so that the next run can continue |

## The tour

### 1. The workflow starts one program

[`.github/workflows/read.yml`](../.github/workflows/read.yml) downloads this repository, not yours, installs its packages without running install scripts, and starts [`src/main.ts`](../src/main.ts). That file is the whole run from top to bottom. The settings come from [`src/settings.ts`](../src/settings.ts).

With `preview: true`, [`src/preview.ts`](../src/preview.ts) lists the files and ends there.

### 2. Clevera says what there is to do

[`src/outbound/clevera.ts`](../src/outbound/clevera.ts) holds every call to Clevera. The first one, `start`, brings back the facts Clevera already has, the locked notes of the last run, and the checkpoint of a run that didn't finish. GitHub signs each call ([`github-identity.ts`](../src/outbound/github-identity.ts)), so there is no password.

From here on [`src/heartbeat.ts`](../src/heartbeat.ts) reports the progress every 20 seconds, renews the AI access before it ends, and saves a checkpoint at most once a minute.

### 3. Your code is fetched into memory

[`src/outbound/github.ts`](../src/outbound/github.ts) downloads the commit as an archive. [`src/fetch/tar.ts`](../src/fetch/tar.ts) unpacks it in memory. No file is written to disk and nothing in it is run.

[`src/fetch/snapshot.ts`](../src/fetch/snapshot.ts) then decides about every file:

1. Rules leave out what must not or need not be read. Each rule states its reason: by name in [`left-out.ts`](../src/select/left-out.ts), by folder in [`left-out-by-place.ts`](../src/select/left-out-by-place.ts), by content in [`left-out-by-content.ts`](../src/select/left-out-by-content.ts). Parts of screens that no other file uses any more are left out too ([`unused-parts.ts`](../src/select/unused-parts.ts)): no customer ever sees them. Plain scripts with elements in them count as screens as well; there our code follows the paths that other files import.
2. [`src/protect/secrets.ts`](../src/protect/secrets.ts) hides secrets in what is left.
3. Translation files are taken apart, so that each text goes along with the screen that shows it ([`wording.ts`](../src/select/wording.ts)). An app with several languages is read in English when it has most of its texts in English ([`source-wording.ts`](../src/select/source-wording.ts)).

### 4. The reading gets a starting point

[`src/read/start-reading.ts`](../src/read/start-reading.ts) puts the code, the notes and the checkpoint together:

- On the first run, a second AI model makes a plan from the names and sizes of your files and folders and the names of your packages ([`plan.ts`](../src/read/plan.ts)). It never sees contents.
- [`src/select/units.ts`](../src/select/units.ts) groups the files into units. Units last for years. Later runs keep them and only find a place for new files.
- [`src/update/what-changed.ts`](../src/update/what-changed.ts) compares each unit with the notes. A unit with the same contents is not read again, also when its files were moved, or when only the layout of the code changed.
- A very large file is read in parts. [`src/update/cut-files.ts`](../src/update/cut-files.ts) compares it as a whole, so text that only went from one part to the next is no change, and its facts go with it.

What is left is a list of units that wait to be read, the most useful first.

### 5. The units are read

[`src/read/read-code.ts`](../src/read/read-code.ts) lists the steps from here. First of all it works out what holds for the whole app, because the files of a screen rarely say so completely ([`app-rules.ts`](../src/read/app-rules.ts)): who may do what, how a customer gets to each part and what hides it, and which button keeps a change when it is in another file. [`select/code-about.ts`](../src/select/code-about.ts) brings all code about each of these subjects together ([`select/subjects.ts`](../src/select/subjects.ts)), and one question turns it into a list in plain words.

One more list says what there really is ([`what-exists.ts`](../src/read/what-exists.ts)). Code outlives what it was written for: a product that dropped its teams may still check team roles in a hundred places. So the model names the roles, plans, teams, editions and modes it finds, and asks for the lines that would create each. For this question alone it also gets your README and files such as `FEATURES.md` ([`select/about-files.ts`](../src/select/about-files.ts)), which may say what is not included. No fact is written from them.

The lists go along with every unit and every proof. They are kept in the notes, and later only code that changed is asked about again.

[`read-units.ts`](../src/read/read-units.ts) goes through the queue and [`read-unit.ts`](../src/read/read-unit.ts) reads one unit:

- **Known facts first.** The model gets the unit's files and the facts already known about them. For each one it answers: the same, only worded differently, changed in meaning, or no longer there ([`compare.ts`](../src/read/compare.ts)). That is how a fact keeps its identity and your approval.
- **Then new facts, tasks first.** The model lists what customers come to these files to do, one task for every form, main button or command, and writes each with its steps up to the control that finishes it. What else matters comes after that. A second look adds what is missing and drops what is no use ([`review-new.ts`](../src/read/review-new.ts)). The tasks are remembered ([`main-tasks.ts`](../src/read/main-tasks.ts)). A window or form that another screen opens comes with the lines that open it ([`select/openers.ts`](../src/select/openers.ts)), so that the steps can name the right button. A part that several screens share comes with every place that shows it and the window, tab or condition each stands in, so that a fact about it names the kinds of thing that have it.
- **Then every single thing on it.** Asked for what else matters, a model picks a few. So the last question ([`details.ts`](../src/read/details.ts)) makes it list everything a customer can set, choose or gets worked out, and say of each which fact tells what it does. What none tells is written now: what a choice changes, its default and limits, how a result comes about. What is listed and then still not told is asked for once more by name. For this the files come with lines of their other side ([`select/other-side.ts`](../src/select/other-side.ts)): the form that shows a setting and the code that acts on it share the name it is stored under, whatever language each is written in. This happens where code is read as a whole, not for a small change to a unit read before.

When a unit was read before and GitHub still has the old code, only the change is read ([`read-changes.ts`](../src/read/read-changes.ts)):

- **Known facts that rest on a changed file** are judged with the difference in view, together with the other files of the same change ([`whole-change.ts`](../src/update/whole-change.ts)). A fact counts as changed only when the model can name the changed line that made it wrong. Anything else it might say about the fact is ignored, and your approval stays.
- **New facts** are asked for once for the whole change, and each needs the changed line that brought it ([`news.ts`](../src/read/news.ts)). What was in the code all along is not reported as news. A changed settings file or list comes with the lines that use it ([`list-files.ts`](../src/update/list-files.ts)), because a new language or a new app is news too.
- **Changed facts are weighed** once more, by the old and the new text alone ([`weigh-changes.ts`](../src/read/weigh-changes.ts)). When the old one serves a customer just as well, it stays.
- News that several files show in parts becomes one fact ([`join-news.ts`](../src/read/join-news.ts)).

A unit is recorded when all of it is done. One that fails halfway leaves nothing behind and waits for another try.

The questions are Markdown files in [`src/read/prompts/`](../src/read/prompts). The shape of every answer is in [`answers.ts`](../src/read/answers.ts), and an answer of another shape is thrown away.

[`src/outbound/openai.ts`](../src/outbound/openai.ts) sends the questions. [`src/outbound/pace.ts`](../src/outbound/pace.ts) slows down when your AI account has a low limit, and sets money aside before each call, so that the spending limit holds. An answer that got lost counts with the most it can have cost. The model that reads is asked at half the price first, which OpenAI calls "flex": the same model and the same answers, only slower. When OpenAI has no room for that, when your account can't use it, or when half of the run's time is over, the question goes out at the normal price.

### 6. Every new text proves itself

[`src/read/prove.ts`](../src/read/prove.ts) asks for nothing but evidence, on a first reading right after a unit was read. For each new fact, and for what a change made of a known one, the model copies

- the line that decides it, and the line where a customer meets it;
- for a task, the control that finishes it. Our code checks that a step uses it and that it is in the code. Only what comes after it may have no text there, such as a question of the browser;
- a line for every role, plan and other thing that must be true before. These become the fields `roles`, `plans` and `needs` of the fact, and what has no line is left out;
- for a part that several screens or kinds of thing share, a line for every kind the fact names: the one that puts the part on the screen there. Our code looks up all those places. A kind without a place, or two names for one place, goes back to the model;
- in an update, the lines by which the change gets to a customer, starting with the changed one. A type or a filter that nothing uses gets to nobody. What else uses the functions next to a changed line is looked up beforehand ([`used-near.ts`](../src/update/used-near.ts)): when one check refuses, another may let the customer go on.

[`proof-check.ts`](../src/read/proof-check.ts) looks up each line in the code we showed ([`quotes.ts`](../src/read/quotes.ts)) and tells the model what is wrong. [`faults.ts`](../src/read/faults.ts) finds texts nobody could use: too long, with a placeholder, with pieces of JSON, or a task whose only step says its goal again. They are written again, never cut off. When the deciding line is somewhere else, the model names what to search for, and [`select/find-lines.ts`](../src/select/find-lines.ts) finds it for the next round. After three rounds, a new fact without proof is dropped.

Three things are easily passed over, so our own code points them out ([`evidence-checks.ts`](../src/read/evidence-checks.ts)): a condition around a quoted control that the model said nothing about, up to the page that shows it ([`shown-by.ts`](../src/read/shown-by.ts)); that a part is there for some kinds of thing only; and a line that stands only in a description of the API, which may be older than the code.

Some of it is known before the first question, and goes along with it ([`hidden-conditions.ts`](../src/read/hidden-conditions.ts)): what a setting depends on when a form is described as data and not laid out, the app's own help text beside it, a check further up that ends the work before it gets there, and words that a fact gives as those on the screen though the code has them nowhere.

When the deciding line reads a setting by its name in the code, [`behind-settings.ts`](../src/read/behind-settings.ts) finds the form that offers it: what it is called on screen, and what has to be chosen for it to show. The model is asked again when its answer says nothing about that.

**Other repositories.** When your workflow file names some, [`fetch/other-repositories.ts`](../src/fetch/other-repositories.ts) reads them into memory like yours. They are only searched. [`other-code.ts`](../src/read/other-code.ts) finds the names that a fact's files share with them, however each side writes them (`max-seats`, `max_seats`), and tells the model, which may then ask for the lines. The safety check goes through their code too, so nothing from it leaves by way of a fact. Of a file there, the lines are shown from where their function and their class begin, because the conditions stand above. The first run that has another repository holds the known facts that share names with it against that code once ([`first-look.ts`](../src/read/first-look.ts)). A fact that such a line proves remembers the name; when the lines behind it are different in a later run, the fact is looked at again with what changed.

A correction of a fact you approved has to keep everything that no changed line made false. [`kept-parts.ts`](../src/read/kept-parts.ts) lists what the new text leaves out, and each of those parts needs the line that ended it. Without one, a role, a plan, a condition or a value that went missing is put back as you approved it, and for anything else your text stays. When a correction doesn't hold, the news that had gone into it come back as facts of their own, so that no change is lost with it; and a correction that was proven once is not given up for a later one without proof. Nor does a fact go as a repeat of another one while it has a number that the other one lacks: a limit, a period or a price would be lost.

Known facts that no change touched don't go through this. You approved them.

### 7. Loose ends

| Question | File |
|---|---|
| A menu item got a new name. Which facts from other files mention it? | [`update/effects.ts`](../src/update/effects.ts) |
| Is this new fact one we know in other words? Then the known one stays as it is. | [`read/match-new.ts`](../src/read/match-new.ts) |
| A new fact and a known one can't both be right. Which one does the code show? | [`read/contested.ts`](../src/read/contested.ts) |
| Ten screens offer the same action, or two readers disagree. What is the one right fact? | [`read/join-repeats.ts`](../src/read/join-repeats.ts) |
| A fact's code isn't where it was. Is it gone, or did it move? | [`read/look-again.ts`](../src/read/look-again.ts) |
| A main task has no fact any more. Can it be written once more? | [`read/lost-tasks.ts`](../src/read/lost-tasks.ts) |
| Do the facts contradict each other? | [`read/check-facts.ts`](../src/read/check-facts.ts) |

A fact is called absent only when all code was read and one of two things is true: the places that showed it, all files it rests on and the places most like it were asked and none of them has it, its own place twice; or its files were deleted and no other place is like it. Anything less leaves it as it was.

The last question goes to the second model, `CHECKER` in [`src/outbound/openai.ts`](../src/outbound/openai.ts). It gets facts that pass the safety check, never code. What it wants to know about the code, it asks the first model: about new facts through the same proof, about known ones through [`look-again.ts`](../src/read/look-again.ts).

### 8. Only safe facts leave

[`src/protect/safety-check.ts`](../src/protect/safety-check.ts) compares every text of every fact with your code. [`src/read/release.ts`](../src/read/release.ts) has a fact that doesn't pass written once more in plain words, and holds it back if that doesn't help.

A name from your code may be in a fact only when your screens show it. Names of settings on the server and of fields in an API are held back too, unless a help text shows them. For a command-line tool the screen is its help, so [`src/protect/help-text.ts`](../src/protect/help-text.ts) finds the texts that `--help` prints. Console commands of a web framework don't count. Customers of a WordPress plugin type its shortcodes and their attributes, so [`src/protect/typed-names.ts`](../src/protect/typed-names.ts) finds those that the plugin registers.

[`src/report/result.ts`](../src/report/result.ts) puts the result together. The receipt in it counts what was read, what was left out, and what waits for the next run. [`src/notes/seal.ts`](../src/notes/seal.ts) locks the notes, with a key that is made from your repository's contents.

### When a run ends early

[`src/run-limits.ts`](../src/run-limits.ts) ends the reading at the time limit, at the spending limit, or when a provider is out of reach. The facts found by then are still checked and sent. The rest waits, and the next run continues there, also on the same commit. A run that is cancelled saves its place first. One that is killed loses about a minute of work.

## Which file keeps which promise

| Promise in the README | Kept by | Checked by |
|---|---|---|
| Your code is never sent to Clevera | [`outbound/clevera.ts`](../src/outbound/clevera.ts) has all calls; [`types.ts`](../src/types.ts) has what is in them | [`test/safety.ts`](../test/safety.ts) |
| Only the files in `outbound/` open a connection | [`eslint.config.js`](../eslint.config.js) | [`test/connections.ts`](../test/connections.ts) |
| Your code is not checked out, installed, built or run | [`read.yml`](../.github/workflows/read.yml), [`fetch/snapshot.ts`](../src/fetch/snapshot.ts) | [`test/archive.ts`](../test/archive.ts) |
| Files with keys, data and settings of tools are left out | [`select/left-out.ts`](../src/select/left-out.ts) | [`test/selection.ts`](../test/selection.ts) |
| Secrets are hidden before OpenAI sees a file | [`protect/secrets.ts`](../src/protect/secrets.ts), once when a file is read and once more before each call | [`test/secrets.ts`](../test/secrets.ts) |
| Facts that look like code are held back | [`protect/safety-check.ts`](../src/protect/safety-check.ts) | [`test/safety.ts`](../test/safety.ts) |
| The model that checks the facts never gets your code | [`read/plan.ts`](../src/read/plan.ts), [`read/check-facts.ts`](../src/read/check-facts.ts) | the replay |
| OpenAI is told not to store requests | [`outbound/openai.ts`](../src/outbound/openai.ts) (`store: false`) | |
| Other repositories are searched only when the workflow file names them, and nothing from them leaves | [`fetch/other-repositories.ts`](../src/fetch/other-repositories.ts), [`read/other-code.ts`](../src/read/other-code.ts) | [`test/others.ts`](../test/others.ts) |
| Clevera can't open the notes of a private repository | [`notes/seal.ts`](../src/notes/seal.ts) | [`test/seal.ts`](../test/seal.ts) |
| No shared password | [`outbound/github-identity.ts`](../src/outbound/github-identity.ts) | the replay |
| Your own key stays in the run | [`outbound/keys.ts`](../src/outbound/keys.ts) | |
| Later runs read only what changed | [`update/what-changed.ts`](../src/update/what-changed.ts) | the replay |
| A new fact rests on lines that are in your code | [`read/prove.ts`](../src/read/prove.ts) | [`test/proof.ts`](../test/proof.ts) |
| A task is told to its last step | [`read/proof-check.ts`](../src/read/proof-check.ts), [`read/main-tasks.ts`](../src/read/main-tasks.ts) | [`test/tasks.ts`](../test/tasks.ts) |
| A correction keeps what is still true | [`read/kept-parts.ts`](../src/read/kept-parts.ts) | [`test/updates.ts`](../test/updates.ts) |
| An update reports only what the change did | [`read/read-changes.ts`](../src/read/read-changes.ts), [`read/compare.ts`](../src/read/compare.ts) | the replay |
| A fact keeps its approval when code moves | [`read/compare.ts`](../src/read/compare.ts), [`read/match-new.ts`](../src/read/match-new.ts) | the replay |
| A run that ends early is continued | [`notes/checkpoint.ts`](../src/notes/checkpoint.ts) | the replay |

## Try it yourself

| Command | What it does |
|---|---|
| `npm ci --ignore-scripts && npm run check` | Types, style and the offline checks. `npm test -- proof tasks` runs some of them |
| `node dev/coverage.ts <clone>` | Which files of a clone would be read |
| `node dev/replay/replay.ts <clone> <empty folder> history revert killed` | The replay |
| `node dev/local.ts <clone> <commit> <folder>` | A real reading with your own AI key. Costs money, sends nothing to Clevera. `ONLY=<folder>` reads a part |

**The replay** runs the real reader over the history of a repository, with a scripted model and a scripted Clevera in place of the real ones. The model rewords facts at random, fails, answers nonsense and turns calls away. Runs are killed halfway. After each step all facts are compared with the truth: none lost, none doubled, none wrongly called absent. The situations are in [`dev/replay/scenarios.ts`](../dev/replay/scenarios.ts). It shows that the reader handles whatever a model answers. It says nothing about how good a real model's facts are.
