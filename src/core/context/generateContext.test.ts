// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import * as esbuild from "esbuild";

/**
 * `generateContext` is bundled with esbuild before it is required here, so the
 * test exercises the same module graph the extension ships (see `esbuild.js`).
 * It is the entry point the "Context" button uses, so it should not be
 * untested.
 */
async function loadGenerateContext(): Promise<{
  generateContext: (
    root: string,
    state: unknown,
    showLineCounts?: boolean,
    aiInstructions?: string,
    scanner?: unknown,
    onProgress?: (text: string) => void,
    includePromptSection?: boolean,
    includeProjectInstructions?: boolean,
    additionalAiInstructions?: string,
    includeSkills?: boolean,
    fileListTokenLimit?: number,
  ) => Promise<{
    markdown: string;
    allFiles: string[];
    attachedFiles: string[];
  }>;
  generateFilesContext: (
    root: string,
    state: unknown,
    scanner?: unknown,
    onProgress?: (text: string) => void,
    includePromptSection?: boolean,
  ) => Promise<{
    markdown: string;
    allFiles: string[];
    attachedFiles: string[];
    tokenCount: number;
  }>;
}> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-gen-bundle-"));
  const outfile = path.join(dir, "generateContext.cjs");
  await esbuild.build({
    entryPoints: [path.join(__dirname, "generateContext.ts")],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile,
    loader: { ".md": "text" },
    logLevel: "silent",
  });
  return require(outfile);
}

test("generateContext lists every file, counts its lines and embeds the content", async () => {
  const { generateContext } = await loadGenerateContext();
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-gen-tree-"));
  await fs.mkdir(path.join(root, ".git"), { recursive: true });
  await fs.writeFile(path.join(root, ".git", "HEAD"), "ref: refs/heads/main\n");
  await fs.mkdir(path.join(root, "src"), { recursive: true });

  const expected: Array<[string, string, number]> = [];
  for (let index = 0; index < 40; index += 1) {
    const name = `f${index}.txt`;
    // One line per file index, so a line count read from the wrong file shows.
    const lines = Array.from(
      { length: index + 1 },
      (_, line) => `row ${line} of ${name}`,
    );
    const content = `${lines.join("\n")}\n`;
    await fs.writeFile(path.join(root, "src", name), content, "utf8");
    expected.push([`src/${name}`, content, index + 1]);
  }

  const result = await generateContext(
    root,
    {
      attach: "src/**/*.txt",
      exclude: "",
      files: true,
      projectStructure: true,
      diffFormat: false,
    },
    true,
  );

  assert.equal(result.allFiles.length, expected.length);
  assert.equal(result.attachedFiles.length, expected.length);

  for (const [relPath, content, lineCount] of expected) {
    assert.ok(
      result.markdown.includes(content.split("\n")[0]),
      `content of ${relPath} missing`,
    );
    assert.ok(
      result.markdown.includes(`${relPath} (${lineCount})`),
      `line count for ${relPath} missing`,
    );
  }

  await fs.rm(root, { recursive: true, force: true });
});

test("generateContext does not depend on the order files are read in", async () => {
  const { generateContext } = await loadGenerateContext();
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-gen-order-"));
  await fs.mkdir(path.join(root, ".git"), { recursive: true });
  await fs.writeFile(path.join(root, ".git", "HEAD"), "ref: refs/heads/main\n");

  for (const name of ["a.txt", "b.txt", "c.txt", "d.txt"]) {
    await fs.writeFile(path.join(root, name), `content-${name}\n`, "utf8");
  }

  const state = {
    attach: "*.txt",
    exclude: "",
    files: true,
    projectStructure: false,
    diffFormat: false,
  };

  const first = await generateContext(root, state, false);
  const second = await generateContext(root, state, false);
  assert.equal(first.markdown, second.markdown);
  assert.deepEqual(first.attachedFiles, ["a.txt", "b.txt", "c.txt", "d.txt"]);
  for (const name of ["a.txt", "b.txt", "c.txt", "d.txt"]) {
    assert.ok(first.markdown.includes(`content-${name}`), name);
  }

  await fs.rm(root, { recursive: true, force: true });
});

test("generateContext collapses the file listing to root entries once fileListTokenLimit is exceeded", async () => {
  const { generateContext } = await loadGenerateContext();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-gen-collapse-"),
  );
  await fs.mkdir(path.join(root, ".git"), { recursive: true });
  await fs.writeFile(path.join(root, ".git", "HEAD"), "ref: refs/heads/main\n");
  await fs.mkdir(path.join(root, "src"), { recursive: true });
  await fs.writeFile(path.join(root, "src", "a.ts"), "const a = 1;\n");
  await fs.writeFile(path.join(root, "src", "b.ts"), "const b = 2;\n");
  await fs.writeFile(path.join(root, "notes.md"), "notes\n");

  const state = {
    attach: "",
    exclude: "",
    files: false,
    projectStructure: true,
    diffFormat: false,
  };

  const result = await generateContext(
    root,
    state,
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    1,
  );

  assert.ok(!result.markdown.includes("src/a.ts"));
  assert.ok(!result.markdown.includes("src/b.ts"));
  assert.ok(result.markdown.includes("src/ (2)"));
  assert.ok(result.markdown.includes("notes.md"));
  assert.ok(result.markdown.includes("too many files to list individually"));

  await fs.rm(root, { recursive: true, force: true });
});

test("generateContext keeps the full file listing when under fileListTokenLimit", async () => {
  const { generateContext } = await loadGenerateContext();
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-gen-nocollapse-"),
  );
  await fs.mkdir(path.join(root, ".git"), { recursive: true });
  await fs.writeFile(path.join(root, ".git", "HEAD"), "ref: refs/heads/main\n");
  await fs.mkdir(path.join(root, "src"), { recursive: true });
  await fs.writeFile(path.join(root, "src", "a.ts"), "const a = 1;\n");

  const state = {
    attach: "",
    exclude: "",
    files: false,
    projectStructure: true,
    diffFormat: false,
  };

  const result = await generateContext(root, state, true);

  assert.ok(result.markdown.includes("src/a.ts"));
  assert.ok(!result.markdown.includes("too many files to list individually"));

  await fs.rm(root, { recursive: true, force: true });
});

async function makeFilesOnlyRoot(prefix: string): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  await fs.mkdir(path.join(root, ".git"), { recursive: true });
  await fs.writeFile(path.join(root, ".git", "HEAD"), "ref: refs/heads/main\n");
  await fs.mkdir(path.join(root, "src"), { recursive: true });
  await fs.writeFile(path.join(root, "src", "a.ts"), "const aaa = 1;\n");
  await fs.writeFile(path.join(root, "src", "b.ts"), "const bbb = 2;\n");
  await fs.writeFile(path.join(root, "notes.md"), "NOTES-NOT-MATCHED\n");
  return root;
}

test("generateContext keeps a disabled project structure notice when AI instructions are enabled", async () => {
  const { generateContext } = await loadGenerateContext();
  const root = await makeFilesOnlyRoot("reptclip-structure-disabled-");
  const result = await generateContext(
    root,
    {
      attach: "",
      exclude: "",
      files: false,
      projectStructure: false,
      diffFormat: true,
    },
    false,
  );

  assert.ok(result.markdown.includes("# AI instructions"));
  assert.ok(result.markdown.includes("# Project structure\n\nTurned off by the user."));
  assert.ok(!result.markdown.includes("src/a.ts"));

  await fs.rm(root, { recursive: true, force: true });
});

test("generateFilesContext embeds only the matched files, with no scaffolding", async () => {
  const { generateFilesContext } = await loadGenerateContext();
  const root = await makeFilesOnlyRoot("reptclip-files-only-");

  // Every scaffolding flag is on: the files-only path must ignore them all.
  const result = await generateFilesContext(root, {
    attach: "src/**/*.ts",
    exclude: "src/b.ts",
    files: false,
    projectStructure: true,
    diffFormat: true,
  });

  assert.deepEqual(result.attachedFiles, ["src/a.ts"]);
  assert.ok(result.markdown.includes("const aaa = 1;"));
  assert.ok(!result.markdown.includes("const bbb = 2;"), "excluded file");
  assert.ok(!result.markdown.includes("NOTES-NOT-MATCHED"), "unmatched file");
  assert.ok(result.markdown.startsWith("# Attached files"));
  assert.ok(!result.markdown.includes("# AI instructions"));

  assert.ok(!result.markdown.includes("# Project-specific instructions"));
  assert.ok(result.markdown.trimEnd().endsWith("# Prompt"));

  await fs.rm(root, { recursive: true, force: true });
});

test("generateFilesContext omits the Prompt section when the setting is off", async () => {
  const { generateFilesContext } = await loadGenerateContext();
  const root = await makeFilesOnlyRoot("reptclip-files-no-prompt-");

  const result = await generateFilesContext(
    root,
    {
      attach: "src/a.ts",
      exclude: "",
      files: true,
      projectStructure: false,
      diffFormat: false,
    },
    {},
    undefined,
    false,
  );

  assert.ok(result.markdown.includes("const aaa = 1;"));
  assert.ok(!result.markdown.includes("# Prompt"));

  await fs.rm(root, { recursive: true, force: true });
});

test("generateFilesContext reports a token count for exactly what it produced", async () => {
  const { generateFilesContext } = await loadGenerateContext();
  const root = await makeFilesOnlyRoot("reptclip-files-tokens-");

  const result = await generateFilesContext(root, {
    attach: "src/a.ts",
    exclude: "",
    files: true,
    projectStructure: false,
    diffFormat: false,
  });

  assert.equal(result.tokenCount, Math.ceil(result.markdown.length / 4));

  await fs.rm(root, { recursive: true, force: true });
});

test("generateFilesContext refuses to produce an empty result", async () => {
  const { generateFilesContext } = await loadGenerateContext();
  const root = await makeFilesOnlyRoot("reptclip-files-none-");

  await assert.rejects(
    generateFilesContext(root, {
      attach: "nothing-matches-this.xyz",
      exclude: "",
      files: true,
      projectStructure: false,
      diffFormat: false,
    }),
    /No files match/,
  );

  await fs.rm(root, { recursive: true, force: true });
});
