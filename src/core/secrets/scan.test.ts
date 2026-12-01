// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import { formatSecretWarning, scanSections } from "./scan";

// Assembled from pieces: the runtime value has the full key shape, while the
// repository's own prepush secret scan does not flag the test fixtures.
const awsKey = ["AKIA", "ABCDEFGHIJKLMNOP"].join("");
const awsKey2 = ["AKIA", "QRSTUVWXYZABCDEF"].join("");
const pem = (kind: string) =>
  ["-----BEGIN ", kind, " PRIVATE KEY-----"].join("");
const ghToken = ["ghp_", "abcdefghijklmnopqrstuvwxyz0123456789"].join("");
const patToken = ["github_pat_", "abcdefghijklmnopqrstuv_0123456789"].join("");
const slackToken = ["xoxb-", "123456789012-abcdefghijkl"].join("");
const stripeKey = ["sk_live_", "abcdefghijklmnop1234"].join("");
const googleKey = ["AIza", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6qR7"].join("");
const openaiKey = ["sk-proj-", "abcdefghijklmnopqrstuvwxyz012345"].join("");
const assignment = `const ${"apiKey"} = "abcd1234efgh5678";`;
const tokenLine = `${"token"}: "your-token-here-1234"`;

const fence = (body: string, ticks = "```") => `${ticks}\n${body}\n${ticks}`;

const section = (heading: string, body: string, ticks = "```") =>
  `## ${heading}\n\n${fence(body, ticks)}`;

function kinds(markdown: string): string[] {
  return scanSections(markdown).map((finding) => finding.kind);
}

test("detects each supported kind", () => {
  const cases: Array<[string, string]> = [
    ["private-key", pem("RSA")],
    ["private-key", pem("OPENSSH")],
    ["aws-access-key", `const id = '${awsKey}';`],
    ["github-token", ghToken],
    ["github-token", patToken],
    ["slack-token", slackToken],
    ["stripe-key", stripeKey],
    ["google-api-key", googleKey],
    ["openai-key", openaiKey],
    [
      "jwt",
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
    ],
    ["bearer-token", "Authorization: Bearer abcd1234efgh5678ijkl"],
    ["connection-string", "postgres://app:hunter2@db.example.com/app"],
    ["credential-assignment", assignment],
    ["env-secret-assignment", "AWS_SECRET_ACCESS_KEY=abcd1234efgh5678ijkl"],
  ];
  for (const [kind, line] of cases) {
    const found = kinds(section("src/config.ts", line));
    assert.ok(
      found.includes(kind),
      `${line} should be ${kind}, got ${JSON.stringify(found)}`,
    );
  }
});

test("ignores placeholders, templates and non-secret code", () => {
  const lines = [
    'const apiKey = process.env.API_KEY;',
    'const token = "${TOKEN}";',
    'const password = "correcthorsebattery";',
    'const password = "hunter2";',
    tokenLine,
    "PLACEHOLDER_KEY=changeme1234",
    "API_KEY=<your-key-1234>",
    'password: "not-a-real-token"',
    "-----BEGIN PUBLIC KEY-----",
    "AKIA123",
    "ghp_short",
    "sk-learn-until-you-drop",
    "xoxb-",
    "Bearer ${ACCESS_TOKEN}",
    openaiKey,
  ];
  const found = kinds(section("src/config.ts", lines.join("\n")));
  // `sk-proj-...` looks like an OpenAI key and is not a placeholder; every
  // other line must stay quiet.
  assert.deepEqual(found, ["openai-key"]);
});

test("reports one finding per section and kind with a count", () => {
  const body = [
    awsKey,
    awsKey2,
    pem("EC"),
  ].join("\n");
  const findings = scanSections(section("deploy/config.ts", body));
  assert.deepEqual(findings, [
    { section: "deploy/config.ts", kind: "aws-access-key", count: 2 },
    { section: "deploy/config.ts", kind: "private-key", count: 1 },
  ]);
});

test("attributes each match to its own section", () => {
  const markdown = [
    section("src/a.ts", awsKey),
    "",
    section("src/b.ts", pem("OPENSSH")),
  ].join("\n");
  const findings = scanSections(markdown);
  assert.deepEqual(
    findings.map(({ section: name, kind }) => [name, kind]),
    [
      ["src/a.ts", "aws-access-key"],
      ["src/b.ts", "private-key"],
    ],
  );
});

test("a heading or a short fence inside a file body does not start a section", () => {
  const body = [
    "## not/a-real-heading.ts",
    "```",
    awsKey,
  ].join("\n");
  const markdown = section("src/a.ts", body, "````");
  assert.deepEqual(scanSections(markdown), [
    { section: "src/a.ts", kind: "aws-access-key", count: 1 },
  ]);
});

test("content outside a fence is scanned too, so a broken fence cannot hide it", () => {
  // Fail-open: a line that is neither a fence nor a `## ` heading is content,
  // even when it sits in the project listing or in prose.
  const markdown = [
    "# Project structure",
    "",
    `src/${awsKey}.ts`,
    "",
    "# Prompt",
    "",
    `deploy ${pem("RSA")}`,
  ].join("\n");
  assert.deepEqual(scanSections(markdown), [
    { section: "", kind: "aws-access-key", count: 1 },
    { section: "", kind: "private-key", count: 1 },
  ]);
});

test("prologue content before the first section is reported as the output", () => {
  const markdown = `# AI instructions\n\n${fence("Run " + ghToken + " if needed.")}`;
  const findings = scanSections(markdown);
  assert.deepEqual(findings, [
    { section: "", kind: "github-token", count: 1 },
  ]);
  assert.match(formatSecretWarning(findings), /the output \(GitHub token\)/);
});

test("CRLF and empty input are handled", () => {
  assert.deepEqual(scanSections(""), []);
  const markdown = `## src/a.ts\r\n\r\n\`\`\`\r\n${awsKey}\r\n\`\`\`\r\n`;
  assert.deepEqual(scanSections(markdown), [
    { section: "src/a.ts", kind: "aws-access-key", count: 1 },
  ]);
});

test("an info-string fence in custom AI instructions does not hide the files", () => {
  // `buildMarkdown` inserts a custom AI instructions override raw, so its
  // examples may open fences with a language tag.
  const markdown = [
    "## AI instructions",
    "",
    "```ts",
    'export const example = "not a secret";',
    "```",
    "",
    "# Files",
    "",
    section("src/a.ts", awsKey),
  ].join("\n");
  assert.deepEqual(scanSections(markdown), [
    { section: "src/a.ts", kind: "aws-access-key", count: 1 },
  ]);
});

test("an unclosed fence in custom AI instructions cannot hide the files", () => {
  // A pasted example whose closing fence was lost. The fence state is wrong
  // for everything after it, so detection must not depend on that state.
  const markdown = [
    "## AI instructions",
    "",
    "```ts",
    "const example = 1;",
    "",
    "# Files",
    "",
    section("src/a.ts", awsKey),
  ].join("\n");
  const findings = scanSections(markdown);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kind, "aws-access-key");
  // The label falls back to the previous section when the state is wrong;
  // the match itself is what must not be lost.
  assert.equal(findings[0].section, "AI instructions");
  assert.match(formatSecretWarning(findings), /Possible secrets/);
});

test("a heading-shaped line inside a file body is still scanned", () => {
  // Inside a fence a `## ` line is content: Python, shell and Markdown all
  // use it for comments, and a comment can hold a key.
  const cases: Array<[string, string]> = [
    ["src/a.py", `## token ${ghToken}`],
    ["deploy.sh", "## export STRIPE_SECRET_KEY=abcd1234efgh5678ijkl"],
    ["notes.md", `## ${awsKey}`],
  ];
  for (const [file, line] of cases) {
    assert.equal(
      scanSections(section(file, line)).length,
      1,
      `${file}: ${JSON.stringify(scanSections(section(file, line)))}`,
    );
  }
});

test("a heading-shaped line is scanned even when a custom fence is unbalanced", () => {
  const markdown = [
    "## AI instructions",
    "",
    "```ts",
    "const example = 1;",
    "",
    `## ${ghToken}`,
  ].join("\n");
  assert.deepEqual(
    scanSections(markdown).map((finding) => finding.kind),
    ["github-token"],
  );
});

test("an unclosed bare fence in custom AI instructions cannot hide the files", () => {
  const markdown = [
    "## AI instructions",
    "",
    "```",
    "const example = 1;",
    "",
    section("src/a.ts", awsKey),
  ].join("\n");
  assert.deepEqual(
    scanSections(markdown).map((finding) => finding.kind),
    ["aws-access-key"],
  );
});

test("an unclosed indented fence in custom AI instructions cannot hide the files", () => {
  const markdown = [
    "## AI instructions",
    "",
    "  ```ts",
    "  const example = 1;",
    "",
    section("src/a.ts", awsKey),
  ].join("\n");
  assert.deepEqual(
    scanSections(markdown).map((finding) => finding.kind),
    ["aws-access-key"],
  );
});

test("a fenced example inside a section does not leak into the next one", () => {
  const markdown = [
    "## Reading files",
    "",
    "```bash",
    "cat a.ts",
    "```",
    "",
    section("src/a.ts", awsKey),
  ].join("\n");
  assert.deepEqual(scanSections(markdown), [
    { section: "src/a.ts", kind: "aws-access-key", count: 1 },
  ]);
});

test("an indented fence is still a fence", () => {
  // The closer is bare, so only an indentation-aware opener keeps the state
  // in sync and the finding attributed to the file rather than the preamble.
  const markdown = [
    "## AI instructions",
    "",
    "  ```ts",
    "  const header = 1;",
    "```",
    "",
    section("src/a.ts", awsKey),
  ].join("\n");
  assert.deepEqual(scanSections(markdown), [
    { section: "src/a.ts", kind: "aws-access-key", count: 1 },
  ]);
});

test("a section name that itself matches is never quoted", () => {
  const markdown = section(
    `grep -F ${awsKey} src`,
    `src/a.ts: ${awsKey}`,
  );
  const findings = scanSections(markdown);
  assert.deepEqual(findings, [
    {
      section: "(section name contains a match)",
      kind: "aws-access-key",
      count: 1,
    },
  ]);
  const warning = formatSecretWarning(findings);
  assert.doesNotMatch(warning, /AKIA/);
  assert.match(warning, /section name contains a match/);
});

test("a tilde fence is tracked like a backtick fence", () => {
  // Without tilde tracking this `## …` line would be read as a heading and
  // skipped, which is the same miss as an untracked backtick example.
  const markdown = ["## notes", "", "~~~", `## ${ghToken}`, "~~~", ""].join(
    "\n",
  );
  assert.deepEqual(scanSections(markdown), [
    { section: "notes", kind: "github-token", count: 1 },
  ]);
});

test("a tilde and a backtick fence do not close each other", () => {
  const markdown = [
    "## notes",
    "",
    "~~~",
    "```",
    `## ${ghToken}`,
    "~~~",
    "",
  ].join("\n");
  assert.deepEqual(scanSections(markdown), [
    { section: "notes", kind: "github-token", count: 1 },
  ]);
});

test("the warning names sections and kinds, never a value", () => {
  const secret = ghToken;
  const findings = scanSections(
    [
      section("src/a.ts", secret),
      section("src/b.ts", awsKey),
      section("src/c.ts", pem("RSA")),
      section("src/d.ts", slackToken),
    ].join("\n"),
  );
  const warning = formatSecretWarning(findings);
  assert.doesNotMatch(warning, /ghp_|AKIA|xoxb|PRIVATE KEY/);
  assert.match(warning, /src\/a\.ts \(GitHub token\)/);
  assert.match(warning, /and 1 more section/);
});

test("the warning is empty-safe", () => {
  assert.match(
    formatSecretWarning([{ section: "", kind: "jwt", count: 1 }]),
    /the output \(JSON Web Token\).*Copy it anyway\?/,
  );
});
