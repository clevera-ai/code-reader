/** The tasks customers come for stay until the end, and no fact leaves with a text nobody could read. */
import { faultsIn } from "../src/read/faults.ts";
import { writeLostTasks } from "../src/read/lost-tasks.ts";
import { joinRepeats } from "../src/read/join-repeats.ts";
import { type Reading, tell } from "../src/read/reading.ts";
import type { Fact } from "../src/types.ts";
import { expect } from "./expect.ts";
import { factSaying, makeReading } from "./make-reading.ts";

const PAGE = "src/pages/invite.tsx";
const LINE = "<button onClick={send}>Send invitation</button>";
const INVITE: Fact = {
  ...factSaying("Invite someone to the team by email."),
  kind: "task",
  steps: ["Open Team.", 'Enter an address under "Email".', "Click Send invitation."],
};

export async function checkTasks(): Promise<void> {
  checkTexts();

  const lost = await readingWith({
    write_again: { tasks: [{ ref: "t1", fact: { ...INVITE, files: [PAGE] } }] },
    prove: proofWith("Send invitation"),
  });
  await writeLostTasks(lost);
  expect("a main task that no fact tells is written once more", saidIn(lost), [INVITE.statement]);

  const halfway = { ...INVITE, steps: INVITE.steps.slice(0, 2) };
  const unfinished = await readingWith({
    write_again: { tasks: [{ ref: "t1", fact: { ...halfway, files: [PAGE] } }] },
    prove: proofWith("Send invitation"),
  });
  await writeLostTasks(unfinished);
  expect("one that stops before its last control doesn't leave", saidIn(unfinished), []);

  const drag = { ...INVITE, statement: "Invite someone by dropping a contact on the team." };
  const joined = async (better: Fact) => {
    const reading = await readingWith({
      repeats: {
        facts: [
          { ref: "f1", same_as: "", lost: "" },
          { ref: "f2", same_as: "f1", lost: "Dropping a contact." },
        ],
        better: [{ ref: "f1", fact: { ...better, files: [] } }],
        conflicts: [],
      },
    });
    for (const [id, fact] of Object.entries({ first: INVITE, second: drag })) {
      const tasks = id === "first" ? ["task"] : [];
      tell(reading, { id, fact, change: "new", why: "", unit: "unit", files: [PAGE], proven: true, tasks });
    }
    await joinRepeats(reading);
    return saidIn(reading);
  };
  const both = { ...INVITE, statement: "Invite someone to the team by email, or drop a contact on it." };
  expect("two facts become one that keeps what both say", await joined(both), [both.statement]);
  expect(
    "a joined text that loses the last step is not taken",
    await joined({ ...both, steps: halfway.steps }),
    [INVITE.statement, drag.statement],
  );
  await checkNumbers();
  await checkEndings();
}

/** A limit with its number is never dropped as a repeat of a fact without it. */
async function checkNumbers(): Promise<void> {
  const week = factSaying("The invitation to the team expires after 7 days.");
  const vague = factSaying("The invitation to the team expires.");
  const reading = await readingWith({
    repeats: {
      facts: [
        { ref: "f1", same_as: "", lost: "" },
        { ref: "f2", same_as: "f1", lost: "" },
      ],
      better: [],
      conflicts: [],
    },
  });
  for (const [id, fact] of Object.entries({ vague, week }))
    tell(reading, { id, fact, change: "new", why: "", unit: "unit", files: [PAGE], proven: true });
  await joinRepeats(reading);
  expect("a fact with a number of its own stays", saidIn(reading), [vague.statement, week.statement]);
}

/** The browser asks whether one is sure, and nobody finds that button in the code. */
async function checkEndings(): Promise<void> {
  const confirmed = { ...INVITE, steps: [...INVITE.steps, "Confirm it."] };
  const written = { write_again: { tasks: [{ ref: "t1", fact: { ...confirmed, files: [PAGE] } }] } };
  const asked = await readingWith({ ...written, prove: proofWith("") });
  await writeLostTasks(asked);
  expect("a task may end with a question of the browser", saidIn(asked), [INVITE.statement]);
  const madeUp = await readingWith({ ...written, prove: proofWith("Confirm it", "nowhere") });
  await writeLostTasks(madeUp);
  expect("but not with a button that isn't in the code", saidIn(madeUp), []);
}

function checkTexts(): void {
  const faults = (change: Partial<Fact>) => faultsIn({ ...INVITE, ...change }).length;
  expect("a plain text has no faults", faults({}), 0);
  expect("a text that is too long is written again", faults({ statement: "word ".repeat(100) }), 1);
  expect("a placeholder is not for customers", faults({ statement: "At most {0} people can join." }), 1);
  expect("nor is one of a template", faults({ steps: ["Click {{ label }}."] }), 1);
  expect("an address may have a name in braces", faults({ steps: ["GET /v2/teams/{id}/members"] }), 0);
  expect("nor is a piece of JSON", faults({ steps: ['"labels": ["Save"],'] }), 1);
  expect("a message says which one it is", faults({ kind: "message", statement: "This error appears." }), 1);
  expect("a label may end with dots", faults({ labels: ["Rename…"] }), 0);
}

function proofWith(control: string, line = LINE): object {
  const finished_by = { controls: [control], line };
  const empty = { needs: [], there_for: [], way: [], gone: [], look_up: [], fact: [] };
  return { proofs: [{ ref: "f1", decided_by: LINE, met_at: LINE, finished_by, result: "right", ...empty }] };
}

const saidIn = ({ told }: Reading): string[] => [...told.values()].map(({ fact }) => fact.statement);

async function readingWith(answers: Record<string, unknown>): Promise<Reading> {
  const reading = await makeReading({ [PAGE]: LINE }, (name) => answers[name], { hasOldCode: false });
  const task = {
    id: "task",
    does: "Invite someone",
    controls: ["Send invitation"],
    unit: "unit",
    files: [PAGE],
  };
  reading.tasks.set(task.id, task);
  return reading;
}
