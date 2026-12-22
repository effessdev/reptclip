// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as path from "node:path";

/**
 * The last timeout flag wins. Node accepts both `--test-timeout=1000` and
 * `--test-timeout 1000`, plus the underscore alias, so a pin that reads only
 * the `=` form misses a larger space-separated flag appended after it. A
 * malformed value is kept as a value: the flag still wins, the number is
 * gone, and the caller must see that instead of an earlier valid flag. The
 * value ends at whitespace or a quote, so the same pin reads both a CLI
 * string and a quoted argument literal in source text.
 */
function timeoutFlagValues(text: string): string[] {
  return [...text.matchAll(/--test[-_]timeout(?:[=\s]+)([^\s"]*)/g)].map(
    (match) => match[1],
  );
}

/**
 * The effective ceiling, or undefined when the final flag is malformed.
 * Measured on Node v24.14.1: a malformed value does not fail the run — it
 * silently disables the ceiling, and even a valid flag before it is lost,
 * so such a config must not pass the pin.
 */
function effectiveTimeout(text: string): number | undefined {
  const last = timeoutFlagValues(text).at(-1);
  return last !== undefined && /^\d+$/.test(last) ? Number(last) : undefined;
}

/** Presence only: a malformed duplicate is still a second flag and must be seen. */
function timeoutFlagMentions(text: string): number {
  return [...text.matchAll(/--test[-_]timeout(?=[=\s])/g)].length;
}

/**
 * The gate's test spawn arguments as argv tokens. The pin must judge the
 * arguments Node actually runs, not the whole source text, where a comment
 * or an unrelated string could satisfy it by accident. String literals are
 * tokenized, so a flag written `"--test-timeout=30000"` and the split space
 * form `"--test-timeout", "30000"` read back as the same argv.
 */
function gateSpawnArgs(source: string): string[] | undefined {
  const literal = source.match(
    /spawn\(\s*process\.execPath\s*,\s*\[([^\]]*)\]/,
  )?.[1];
  if (literal === undefined) {
    return undefined;
  }
  const tokens: string[] = [];
  for (const element of literal.split(",")) {
    const token = element.trim().replace(/^"(.*)"$/, "$1");
    if (token) {
      tokens.push(token);
    }
  }
  return tokens;
}

/**
 * The manifest is a contract too: what the extension declares about itself is
 * enforced by VS Code before any of our code runs. These checks pin the
 * declarations that carry a security or support decision, so removing one is a
 * failing test rather than a silent regression.
 */
const pkg = JSON.parse(readFileSync(path.resolve("package.json"), "utf8")) as {
  capabilities?: {
    untrustedWorkspaces?: { supported?: unknown; description?: unknown };
  };
  engines?: { vscode?: string };
  scripts?: Record<string, string>;
};

test("the extension declares that it needs a trusted workspace", () => {
  const untrusted = pkg.capabilities?.untrustedWorkspaces;
  assert.ok(untrusted, "capabilities.untrustedWorkspaces is missing");
  assert.equal(untrusted.supported, false);
  assert.equal(typeof untrusted.description, "string");
  assert.ok(
    (untrusted.description as string).length > 20,
    "the trust prompt needs a sentence the user can act on",
  );
});

test("project instructions are enabled by default", () => {
  const manifest = JSON.parse(
    readFileSync(path.resolve("package.json"), "utf8"),
  ) as {
    contributes?: {
      configuration?: {
        properties?: Record<string, { default?: unknown }>;
      };
    };
  };
  const setting =
    manifest.contributes?.configuration?.properties?.[
      "reptclip.includeProjectInstructions"
    ];
  assert.ok(setting, "reptclip.includeProjectInstructions is missing");
  assert.equal(setting.default, true);
});

test("skills are enabled by default", () => {
  const manifest = JSON.parse(
    readFileSync(path.resolve("package.json"), "utf8"),
  ) as {
    contributes?: {
      configuration?: {
        properties?: Record<string, { default?: unknown }>;
      };
    };
  };
  const setting =
    manifest.contributes?.configuration?.properties?.["reptclip.includeSkills"];
  assert.ok(setting, "reptclip.includeSkills is missing");
  assert.equal(setting.default, true);
});

test("clipboard monitoring is controlled by the panel, not a setting", () => {
  const manifest = JSON.parse(
    readFileSync(path.resolve("package.json"), "utf8"),
  ) as {
    contributes?: {
      configuration?: { properties?: Record<string, unknown> };
    };
  };
  assert.equal(
    manifest.contributes?.configuration?.properties?.["reptclip.watchClipboard"],
    undefined,
  );
});

test("the Create Skill command is declared", () => {
  const manifest = JSON.parse(
    readFileSync(path.resolve("package.json"), "utf8"),
  ) as {
    contributes?: {
      commands?: Array<{ command?: string; title?: string; category?: string }>;
      menus?: {
        commandPalette?: Array<{ command?: string; when?: string }>;
      };
    };
  };
  const command = manifest.contributes?.commands?.find(
    (item) => item.command === "reptclip.createSkill",
  );
  assert.ok(command, "reptclip.createSkill is missing");
  assert.equal(command.title, "Create Skill");
  assert.equal(command.category, "ReptClip");
  assert.ok(
    manifest.contributes?.menus?.commandPalette?.some(
      (item) =>
        item.command === "reptclip.createSkill" &&
        item.when === "workspaceFolderCount != 0",
    ),
  );
});

test("the Create REPTCLIP.md command is declared", () => {
  const manifest = JSON.parse(
    readFileSync(path.resolve("package.json"), "utf8"),
  ) as {
    contributes?: {
      commands?: Array<{ command?: string; title?: string; category?: string }>;
      menus?: {
        commandPalette?: Array<{ command?: string; when?: string }>;
      };
    };
  };
  const command = manifest.contributes?.commands?.find(
    (item) => item.command === "reptclip.createReptclip",
  );
  assert.ok(command, "reptclip.createReptclip is missing");
  assert.equal(command.title, "Create REPTCLIP.md");
  assert.equal(command.category, "ReptClip");
  assert.ok(
    manifest.contributes?.menus?.commandPalette?.some(
      (item) =>
        item.command === "reptclip.createReptclip" &&
        item.when === "workspaceFolderCount != 0",
    ),
  );
});

test("the minimum editor version is still declared", () => {
  assert.match(pkg.engines?.vscode ?? "", /^\^1\.\d+\.0$/);
});

test("additional AI instructions default to empty", () => {
  const manifest = JSON.parse(
    readFileSync(path.resolve("package.json"), "utf8"),
  ) as {
    contributes?: {
      configuration?: {
        properties?: Record<
          string,
          { default?: unknown; editPresentation?: unknown }
        >;
      };
    };
  };
  const setting =
    manifest.contributes?.configuration?.properties?.[
      "reptclip.additionalAiInstructions"
    ];
  assert.ok(setting, "reptclip.additionalAiInstructions is missing");
  assert.equal(setting.default, "");
  assert.equal(setting.editPresentation, "multilineText");
});

test("the lazy mode file list token limit defaults to 5000", () => {
  const manifest = JSON.parse(
    readFileSync(path.resolve("package.json"), "utf8"),
  ) as {
    contributes?: {
      configuration?: {
        properties?: Record<
          string,
          { type?: unknown; default?: unknown; minimum?: unknown }
        >;
      };
    };
  };
  const setting =
    manifest.contributes?.configuration?.properties?.[
      "reptclip.lazyModeFileListTokenLimit"
    ];
  assert.ok(setting, "reptclip.lazyModeFileListTokenLimit is missing");
  assert.equal(setting.type, "number");
  assert.equal(setting.default, 5000);
  assert.equal(setting.minimum, 0);
});

test("the per-test ceiling is pinned in npm and in the CI gate", () => {
  assert.equal(
    effectiveTimeout(pkg.scripts?.test ?? ""),
    30000,
    "npm test lost its effective per-test ceiling",
  );
  const gate = readFileSync(
    path.resolve("scripts", "check-test-plan.mjs"),
    "utf8",
  );
  const gateArgv = gateSpawnArgs(gate);
  assert.ok(
    gateArgv !== undefined,
    "the gate's test spawn call was not found; re-pin the ceiling to the new invocation",
  );
  const gateArgs = gateArgv.join(" ");
  assert.equal(
    timeoutFlagMentions(gateArgs),
    1,
    "the gate should set the ceiling once; a second flag would win",
  );
  assert.equal(
    effectiveTimeout(gateArgs),
    30000,
    "the CI gate's effective ceiling is not 30 seconds",
  );
});

test("the pin sees a space-separated timeout flag", () => {
  // Node 24 accepted `--test-timeout 1000`, and the last flag won over an
  // earlier `--test-timeout=1000`. A pin must see the same effective value.
  const withLaterSpaceFlag =
    "tsx --test --test-timeout=30000 --test-timeout 600000";
  assert.equal(
    effectiveTimeout(withLaterSpaceFlag),
    600000,
    "a later space-separated flag wins in Node and must win in the pin",
  );
  assert.equal(timeoutFlagValues(withLaterSpaceFlag).length, 2);
  assert.equal(timeoutFlagMentions(withLaterSpaceFlag), 2);
  assert.equal(effectiveTimeout("tsx --test --test-timeout 30000"), 30000);

  // Measured on Node v24.14.1: a malformed value does not fail the run and
  // does not fall back — the malformed flag wins and the ceiling is gone,
  // so a hanging test holds the runner forever. The pin must treat such a
  // config as broken, not approve the earlier value.
  const malformed = "tsx --test --test-timeout=30000 --test-timeout=abc";
  assert.equal(timeoutFlagMentions(malformed), 2);
  assert.equal(effectiveTimeout(malformed), undefined);
  assert.equal(effectiveTimeout("tsx --test --test-timeout=abc"), undefined);
});

test("the pin sees Node's underscore alias for the timeout flag", () => {
  // Node normalises `--test_timeout` to `--test-timeout`; a dash-only pin would
  // let a second, larger flag pass silently.
  assert.equal(
    effectiveTimeout(
      "tsx --test --test-timeout=30000 --test_timeout=600000",
    ),
    600000,
  );
});

test("the pin reads the gate's spawn arguments as argv tokens", () => {
  // The gate may format the space-separated flag as two string literals; the
  // pin must read the argv Node receives, not the raw source bytes, or it
  // would reject a valid split-form ceiling as a false negative.
  const split =
    'spawn(process.execPath, [cli, "--test", "--test-timeout", "30000"], {});';
  const argv = gateSpawnArgs(split);
  assert.ok(argv !== undefined, "the spawn call was not found in the fixture");
  assert.equal(timeoutFlagMentions(argv.join(" ")), 1);
  assert.equal(effectiveTimeout(argv.join(" ")), 30000);

  // A malformed split-form value is still rejected end to end.
  const broken =
    'spawn(process.execPath, [cli, "--test", "--test-timeout", "abc"], {});';
  const brokenArgv = gateSpawnArgs(broken);
  assert.ok(brokenArgv !== undefined);
  assert.equal(effectiveTimeout(brokenArgv.join(" ")), undefined);
});
