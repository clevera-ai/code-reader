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

function proofWith(control: string): object {
  const finished_by = { control, line: LINE };
  const empty = { needs: [], way: [], gone: [], look_up: [], fact: [] };
  return { proofs: [{ ref: "f1", decided_by: LINE, met_at: LINE, finished_by, result: "right", ...empty }] };
}

const saidIn = ({ told }: Reading): string[] => [...told.values()].map(({ fact }) => fact.statement);

async function readingWith(answers: Record<string, unknown>): Promise<Reading> {
  const reading = await makeReading({ [PAGE]: LINE }, (name) => answers[name], { hasOldCode: false });
  const task = {
    id: "task",
    does: "Invite someone",
    control: "Send invitation",
    unit: "unit",
    files: [PAGE],
  };
  reading.tasks.set(task.id, task);
  return reading;
}
