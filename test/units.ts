/** Units stay the same for years: when files are added, moved, renamed, edited, split or deleted. */
import { NO_RULES } from "../src/read/plan.ts";
import { makeUnits } from "../src/select/units.ts";
import type { Notes, ReadingPlan, Snapshot, Unit } from "../src/types.ts";
import { expect } from "./expect.ts";
import { snapshotOf } from "./make-snapshot.ts";

const PLAN: ReadingPlan = {
  product: "",
  shared: ["src/lib/api.ts"],
  skip: [{ path: "src/admin", reason: "for staff" }],
  appRules: NO_RULES,
};
/** About 9,000 tokens, so that screens do not all fit into one unit. */
const filler = (word: string) =>
  `// ${word}\n${`export const ${word} = "${word} on the page";\n`.repeat(700)}`;

const NEW_PARTS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

const FILES: Record<string, string> = {
  "package.json": "{}",
  "src/lib/api.ts": "export const api = 1;",
  "src/admin/Staff.tsx": "export const Staff = 1;",
  "src/pages/team/Team.tsx": `import { Invite } from "../../parts/Invite";\n${filler("team")}`,
  "src/parts/Invite.tsx": filler("invite"),
  "src/pages/bills/Bills.tsx": `import { Total } from "../../parts/Total";\n${filler("bills")}`,
  "src/parts/Total.tsx": filler("total"),
};

export async function checkUnits(): Promise<void> {
  const snapshot = await snapshotOf(FILES);
  const units = makeUnits(snapshot, PLAN, null);
  const notes = notesOf(snapshot, units);
  const team = idOf(units, "src/pages/team/Team.tsx");
  const bills = idOf(units, "src/pages/bills/Bills.tsx");

  expect("a screen is read with what it uses", idOf(units, "src/parts/Invite.tsx"), team);
  expect("two large screens are two units", team === bills, false);
  expect(
    "shared and skipped files are in no unit",
    placed(units).filter((path) => /api|Staff/.test(path)),
    [],
  );

  const after = async (change: (files: Record<string, string>) => void): Promise<Unit[]> => {
    const files = { ...FILES };
    change(files);
    const next = await snapshotOf(files);
    const result = makeUnits(next, PLAN, notes);
    const expected = [...next.files.keys()].filter((path) => !/api|Staff/.test(path)).sort();
    expect(
      "every file has a place after the change",
      [...new Set(placed(result))].filter((path) => expected.includes(path)).sort(),
      expected,
    );
    return result;
  };

  expect("nothing changed: the same units", idsOf(await after(() => {})), idsOf(units));

  const moved = await after((files) => move(files, "src/pages/team/Team.tsx", "src/areas/people/Team.tsx"));
  expect("moved: the same unit", idOf(moved, "src/areas/people/Team.tsx"), team);

  const renamed = await after((files) => {
    for (const path of Object.keys(files)) {
      if (path.startsWith("src/")) move(files, path, path.replace(/^src\//, "web/"));
    }
    files["web/lib/api.ts"] = "export const api = 1;";
    delete files["web/admin/Staff.tsx"];
    files["web/pages/bills/Bills.tsx"] += "// edited on the way";
  });
  expect("a whole folder renamed: the same unit", idOf(renamed, "web/pages/team/Team.tsx"), team);
  expect("renamed and edited together: the same unit", idOf(renamed, "web/pages/bills/Bills.tsx"), bills);

  const added = await after((files) => {
    files["src/parts/Role.tsx"] = "export const Role = 1;";
    files["src/parts/Invite.tsx"] = `import { Role } from "./Role";\n${files["src/parts/Invite.tsx"]}`;
  });
  expect("a new file joins the screen that uses it", idOf(added, "src/parts/Role.tsx"), team);
  expect("and makes no new unit", idsOf(added), idsOf(units));

  const deleted = await after((files) => {
    delete files["src/pages/bills/Bills.tsx"];
    delete files["src/parts/Total.tsx"];
  });
  expect(
    "deleted: only its unit goes",
    idsOf(deleted),
    idsOf(units).filter((id) => id !== bills),
  );

  const grown = await after((files) => {
    for (const word of NEW_PARTS) files[`src/parts/${word}.tsx`] = filler(word);
    files["src/pages/team/Team.tsx"] =
      NEW_PARTS.map((word) => `import "../../parts/${word}";`).join("\n") + files["src/pages/team/Team.tsx"];
  });
  expect("grown too large: the screen keeps its unit", idOf(grown, "src/pages/team/Team.tsx"), team);
  expect("and the rest gets a new one", grown.length > units.length, true);
}

function move(files: Record<string, string>, from: string, to: string): void {
  files[to] = files[from]!;
  delete files[from];
}

function idOf(units: Unit[], path: string): string | undefined {
  return units.find((unit) => unit.files.includes(path))?.id;
}

function idsOf(units: Unit[]): string[] {
  return units.map((unit) => unit.id).sort();
}

function placed(units: Unit[]): string[] {
  return units.flatMap((unit) => unit.files);
}

/** The notes a run leaves for the next one, as far as units need them. */
export function notesOf(snapshot: Snapshot, units: Unit[]): Notes {
  const hashesOf = (unit: Unit) => unit.files.map((path) => [path, snapshot.files.get(path)!.hash]);
  return {
    version: 2,
    commit: snapshot.commit,
    product: "",
    plannedFiles: snapshot.files.size,
    units: units.map((unit) => ({
      ...unit,
      hashes: Object.fromEntries(hashesOf(unit)),
      wording: "",
      state: "read",
    })),
    shared: [],
    evidence: {},
    skipped: [],
    unsettled: [],
    unchecked: [],
    gone: [],
  };
}
