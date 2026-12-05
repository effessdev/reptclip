// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as path from "node:path";

/**
 * The last `--test-timeout=` wins, so a pin must assert the effective value:
 * appending a larger one would keep the literal present and the run unbounded.
 */
function effectiveTimeout(text: string): number | undefined {
  const values = [...text.matchAll(/--test[-_]timeout=(\d+)/g)].map((match) =>
    Number(match[1]),
  );
  return values.at(-1);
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

test("the AI instructions line threshold defaults to 500", () => {
  const manifest = JSON.parse(
    readFileSync(path.resolve("package.json"), "utf8"),
  ) as {
    contributes?: {
      configuration?: {
        properties?: Record<string, { default?: unknown; minimum?: unknown }>;
      };
    };
  };
  const setting =
    manifest.contributes?.configuration?.properties?.[
      "reptclip.aiInstructionsLineThreshold"
    ];
  assert.ok(setting, "reptclip.aiInstructionsLineThreshold is missing");
  assert.equal(setting.default, 500);
  assert.equal(setting.minimum, 1);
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
  assert.equal(
    [...gate.matchAll(/--test[-_]timeout=/g)].length,
    1,
    "the gate should set the ceiling once; a second flag would win",
  );
  assert.equal(
    effectiveTimeout(gate),
    30000,
    "the CI gate's effective ceiling is not 30 seconds",
  );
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
