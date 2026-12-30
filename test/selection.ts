/**
 * Every file of a commit ends with a stated outcome, product code is read whatever its language, and a folder's name alone
 * never hides anything.
 */
import type { Snapshot } from "../src/types.ts";
import { expect } from "./expect.ts";
import { snapshotOf } from "./make-snapshot.ts";

/** Path → its text and what must happen to it: "read", or the reason why not. */
const REPOSITORY: Record<string, [text: string, outcome: string]> = {
  "package.json": ['{"name": "shop", "scripts": {"build": "node scripts/build.js"}}', "infrastructure"],
  "src/pages/Orders.tsx": ["export const Orders = () => <h1>Orders</h1>;", "read"],
  "src/pages/Orders.test.tsx": ['it("shows orders", () => {});', "test"],
  "src/docs/DocumentList.vue": ["<template><h1>Your documents</h1></template>", "read"],
  "src/examples/ExampleGallery.svelte": ["<h1>Start from an example</h1>", "read"],
  "src/tests/ExamScreen.tsx": ["export const Exam = () => <h1>Your test starts now</h1>;", "read"],
  "app/storage/buckets.py": ["def list_buckets(): return []", "read"],
  "server/scripts/ScriptEditor.php": ["<?php class ScriptEditor {}", "read"],
  "src/settings/SecuritySettings.tsx": ["export const Security = () => <h1>Sign-in</h1>;", "read"],
  "lib/changelog_page.dart": ["class ChangelogPage {}", "read"],
  LICENSE: ["Anyone may use this.", "documentation"],
  "scripts/build.js": ["#!/usr/bin/env node\nconsole.log(1);", "infrastructure"],
  "admin/src/index.js": ['import Form from "./forms/gift-form";\nrender(<Form />);', "read"],
  "admin/src/forms/gift-form/index.js": ['export default () => (\n  <Form className="gift" />\n);', "read"],
  "admin/src/forms/ribbon.js": [
    'import "./gift-form";\nexport const Ribbon = () => (\n  <Row />\n);',
    "read",
  ],
  "admin/src/forms/list.js": ['export const List = () => [\n  <Row />];\nimport("./ribbon");', "read"],
  "admin/src/old-form.js": ["export const OldForm = () => (\n  <Form />\n);", "not used"],
  "admin/src/page.js": ['import "./forms/list";\nexport const Page = () => (\n  <Main />\n);', "read"],
  "admin/src/start.js": ['import "./page";', "read"],
  "docs/setup.md": ["# How to install", "documentation"],
  "ios/TeamView.swift": ['struct TeamView: View { var body: some View { Text("Team") } }', "read"],
  "android/app/src/main/res/layout/team.xml": [
    '<LinearLayout><Button android:text="Invite"/></LinearLayout>',
    "read",
  ],
  "android/app/src/main/java/Team.kt": ["@Composable fun Team() { }", "read"],
  "lib/team_page.dart": ["class TeamPage extends StatelessWidget {}", "read"],
  "app/views/teams/show.html.erb": ["<h1>Team</h1>", "read"],
  "src/main/java/shop/TeamController.java": ["class TeamController {}", "read"],
  "Pages/Team.cshtml": ["<h1>Team</h1>", "read"],
  "cmd/invite.go": ["package cmd", "read"],
  "src/team.rs": ["fn invite() {}", "read"],
  "lib/shop_web/team_live.ex": ["defmodule Team do end", "read"],
  "src/legacy/panel.zig": ["const std = 1;", "read"],
  ".env": ["PASSWORD=x", "secret or key file"],
  ".github/workflows/ci.yml": ["on: push", "hidden file"],
  "certs/server.pem": ["x", "secret or key file"],
  "package-lock.json": ["{}", "dependency"],
  "node_modules/left/index.js": ["module.exports = 1;", "dependency"],
  "public/logo.png": ["\0\u0001", "binary"],
  "public/app.min.js": ["var a=1;", "generated"],
};

export async function checkSelection(): Promise<void> {
  const texts = Object.fromEntries(Object.entries(REPOSITORY).map(([path, [text]]) => [path, text]));
  const outcomes = outcomesIn(await snapshotOf(texts));
  for (const [path, [, outcome]] of Object.entries(REPOSITORY))
    expect(`${path}: ${outcome}`, outcomes.get(path), outcome);
}

function outcomesIn(snapshot: Snapshot): Map<string, string> {
  const outcomes = new Map<string, string>([...snapshot.files.keys()].map((path) => [path, "read"]));
  for (const { path, reason } of snapshot.leftOut)
    outcomes.set(path, outcomes.has(path) ? "two outcomes" : reason);
  return outcomes;
}
