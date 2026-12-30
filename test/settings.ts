/** What a setting depends on is found, wherever the form that offers it is described. */
import type { Proof } from "../src/read/answers.ts";
import { behindSettings } from "../src/read/behind-settings.ts";
import { aboutControls } from "../src/read/hidden-conditions.ts";
import { ShownText } from "../src/read/quotes.ts";
import { placesNaming } from "../src/select/find-lines.ts";
import type { Fact } from "../src/types.ts";
import { expect } from "./expect.ts";
import { snapshotOf } from "./make-snapshot.ts";

/** A form that is described as data, and code that gives up before it gets there. */
export async function checkSettings(): Promise<void> {
  const FORM = "src/gift-form.php";
  const snapshot = await snapshotOf({
    [FORM]: [
      "function fields() {",
      "    if ( ! shop_has_gifts() ) {",
      "        return;",
      "    }",
      "    return [",
      "        [",
      "            'label' => 'Gift message',",
      "            'condition' => [",
      "                'wrapping' => 'paper',",
      "            ],",
      "            'description' => 'At most 200 letters.',",
      "        ],",
      "        [",
      "            'label' => 'Ribbon',",
      "            'condition' => [],",
      "        ],",
      "    ];",
      "}",
    ].join("\n"),
    "src/ribbon.php": [
      "$form->add( 'gift_ribbon', [",
      "    'label' => 'Ribbon colour',",
      "    'condition' => [ 'gift_wrapping' => 'paper' ],",
      "] );",
    ].join("\n"),
    "src/gift-card.php": "$width = get( type() . '_width' );",
    "src/defaults.php": "$defaults = [ 'gift_width' => 5 ];",
  });
  const fact = { labels: [] as string[], statement: "", steps: [] as string[] } as Fact;
  const about = (...labels: string[]) => aboutControls({ ...fact, labels }, [FORM], snapshot);
  const inSentence = { ...fact, statement: "Gift message is printed on the card." };
  expect(
    "a proof hears what a setting depends on, its help text, and what ends the work before it",
    ["'wrapping' => 'paper'", "At most 200 letters.", "shop_has_gifts"].map((text) =>
      about("Gift message").includes(text),
    ),
    [true, true, true],
  );
  expect(
    "also when the fact comes from another file, and names the setting only in its sentence",
    aboutControls(inSentence, ["src/gift-card.php"], snapshot).includes("paper"),
    true,
  );
  const reads = (needs: string) =>
    behindSettings(
      { decided_by: "$w = get( 'gift_ribbon' );", met_at: "", needs } as unknown as Proof,
      snapshot,
    ).length;
  expect("a setting that the deciding line reads by its code name is found", reads(""), 1);
  expect("and is no question once the proof has its condition", reads("'gift_wrapping' => 'paper'"), 0);
  expect("but not what belongs to its neighbour", about("Ribbon").includes("paper"), false);
  expect(
    "words that nobody wrote are pointed out",
    [about("Gift text").includes("Gift text"), about("Ribbon").includes("nowhere")],
    [true, false],
  );
  expect(
    "a name that code puts together is found by its end",
    placesNaming("gift_width", snapshot, () => false).map(({ path }) => path),
    ["src/defaults.php", "src/gift-card.php"],
  );
  expect(
    "a line copied with quote marks around it is still that line",
    new ShownText(["Go to the settings of the shop"]).has('"Go to the settings of the shop"'),
    true,
  );
}
