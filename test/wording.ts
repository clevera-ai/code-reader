/** Text on screen is found for the code that uses it: in every usual format, in the app's own language, for each app. */
import { wordingFor } from "../src/select/wording.ts";
import { expect } from "./expect.ts";
import { snapshotOf } from "./make-snapshot.ts";

/** Each case: the text file, the code that uses it, and the line the reader gets. */
const FORMATS: [name: string, files: Record<string, string>, line: string][] = [
  [
    "JSON",
    { "locales/en.json": '{"team": {"invite": "Invite people to your team"}}', "a.tsx": 't("team.invite")' },
    "team.invite = Invite people to your team",
  ],
  [
    "YAML",
    {
      "config/locales/en.yml": "en:\n  team:\n    invite: Invite people to your team",
      "a.rb": "t('team.invite')",
    },
    "team.invite = Invite people to your team",
  ],
  [
    "PHP",
    {
      "lang/en/team.php": "<?php return ['invite' => 'Invite people to your team'];",
      "a.php": "__('team.invite')",
    },
    "team.invite = Invite people to your team",
  ],
  [
    "gettext",
    {
      "locale/de/LC_MESSAGES/django.po": 'msgid "Invite people"\nmsgstr "Leute einladen"',
      "a.py": '_("Invite people")',
    },
    "Invite people = Leute einladen",
  ],
  [
    "properties",
    { "src/messages.properties": "team.invite=Invite people to your team", "A.java": 'get("team.invite")' },
    "team.invite = Invite people to your team",
  ],
  [
    "resx",
    {
      "Team.resx": '<root><data name="Team.Invite"><value>Invite people to your team</value></data></root>',
      "A.cs": 'L["Team.Invite"]',
    },
    "Team.Invite = Invite people to your team",
  ],
  [
    "Android",
    {
      "app/src/main/res/values/strings.xml":
        '<resources><string name="team_invite">Invite people to your team</string></resources>',
      "A.kt": "R.string.team_invite",
    },
    "team_invite = Invite people to your team",
  ],
  [
    "Apple",
    {
      "en.lproj/Localizable.strings": '"team.invite" = "Invite people to your team";',
      "A.swift": 'Text("team.invite")',
    },
    "team.invite = Invite people to your team",
  ],
  [
    "Flutter",
    { "lib/l10n/app_en.arb": '{"teamInvite": "Invite people to your team"}', "a.dart": "l10n.teamInvite" },
    "teamInvite = Invite people to your team",
  ],
];

export async function checkWording(): Promise<void> {
  for (const [name, files, line] of FORMATS) {
    const snapshot = await snapshotOf(files);
    expect(`${name}: the text is found`, wordingFor({ files: [...snapshot.files.keys()] }, snapshot), line);
  }

  const german = await snapshotOf({
    "locales/de.json": '{"save": "Speichern", "open": "Öffnen", "new": "Neu hier"}',
    "locales/en.json": '{"save": "Save"}',
    "a.vue": "{{ $t('save') }} {{ $t('new') }}",
  });
  expect(
    "an app written in German is read in German",
    wordingFor({ files: ["a.vue"] }, german),
    "save = Speichern\nnew = Neu hier",
  );

  const twoApps = await snapshotOf({
    "apps/shop/package.json": "{}",
    "apps/shop/locales/en.json": '{"page.title": "Welcome to the shop"}',
    "apps/shop/a.tsx": 't("page.title")',
    "apps/admin/package.json": "{}",
    "apps/admin/locales/en.json": '{"page.title": "Orders of all customers"}',
    "apps/admin/b.tsx": 't("page.title")',
  });
  expect(
    "each app has its own text",
    wordingFor({ files: ["apps/admin/b.tsx"] }, twoApps),
    "page.title = Orders of all customers",
  );
}
