// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as path from "node:path";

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

test("clipboard monitoring is enabled by default and follows the write preview setting", () => {
  const manifest = JSON.parse(
    readFileSync(path.resolve("package.json"), "utf8"),
  ) as {
    contributes?: {
      configuration?: {
        properties?: Record<
          string,
          { default?: unknown; markdownDescription?: unknown }
        >;
      };
    };
  };
  const setting =
    manifest.contributes?.configuration?.properties?.["reptclip.watchClipboard"];
  assert.ok(setting, "reptclip.watchClipboard is missing");
  assert.equal(setting.default, true);
  assert.match(String(setting.markdownDescription), /follow \*\*Preview Before Apply\*\*/i);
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
