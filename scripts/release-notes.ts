#!/usr/bin/env node
/**
 * Copies one version's notes from the local, gitignored CHANGELOG.md into the
 * GitHub release body, where the app's "What's new" window reads them.
 *
 *   node scripts/release-notes.ts 1.0.6           # updates release v1.0.6 with gh
 *   node scripts/release-notes.ts 1.0.6 --print   # only prints the notes
 *
 * Run it after the release workflow has created the release (draft or not).
 * The notes go between <!-- whats-new --> markers at the top of the body;
 * running it again replaces them. Needs the GitHub CLI signed in.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { changelogSection, PORTUGUESE_NOTES, withNotes } from "../src/utils/releaseNotes.ts";

const [version, flag] = process.argv.slice(2);
if (!version) {
    console.error("Usage: node scripts/release-notes.ts <version> [--print]");
    process.exit(1);
}
const notes = changelogSection(readFileSync("CHANGELOG.md", "utf8"), version.replace(/^v/, ""));
if (!notes) {
    console.error(`CHANGELOG.md has no "## [${version}]" section.`);
    process.exit(1);
}
if (!notes.split(PORTUGUESE_NOTES)[1]?.trim()) {
    console.error(`The notes of ${version} have no Portuguese part after "${PORTUGUESE_NOTES}".`);
    process.exit(1);
}
if (flag === "--print") {
    console.log(notes);
    process.exit(0);
}
const tag = "v" + version.replace(/^v/, "");
const repo = ["-R", "7-Studios/cookieboard"];
const body = execFileSync(
    "gh",
    ["release", "view", tag, ...repo, "--json", "body", "-q", ".body"],
    {
        encoding: "utf8",
    },
);
execFileSync("gh", ["release", "edit", tag, ...repo, "--notes-file", "-"], {
    input: withNotes(body, notes),
    stdio: ["pipe", "inherit", "inherit"],
});
console.log(`Updated the notes of ${tag}.`);
