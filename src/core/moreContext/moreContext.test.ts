// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import Module from "node:module";

const originalLoad = (Module as any)._load;
const fakeVscode = {
  Uri: {
    file: (absPath: string) => ({
      fsPath: absPath,
      path: absPath,
      toString: () => absPath,
    }),
  },
  workspace: {
    async applyEdit() {
      return true;
    },
    async openTextDocument() {
      return undefined;
    },
  },
  window: {
    async showTextDocument() {
      return undefined;
    },
  },
};

(Module as any)._load = function (
  request: string,
  parent: unknown,
  isMain: boolean,
) {
  if (request === "vscode") {
    return fakeVscode;
  }
  return originalLoad.call(this, request, parent, isMain);
};

test.after(() => {
  (Module as any)._load = originalLoad;
});

const { parseMoreContextCommands, moreContext } =
  require("./index") as typeof import("./index");

test("parseMoreContextCommands parses valid cat command", () => {
  const commands = parseMoreContextCommands("cat src/main.ts");
  assert.deepEqual(commands, [
    { kind: "cat", relPath: "src/main.ts", line: "cat src/main.ts" },
  ]);
});

test("parseMoreContextCommands parses valid grep command", () => {
  const commands = parseMoreContextCommands("grep -n TODO src/");
  assert.equal(commands.length, 1);
  assert.equal(commands[0].kind, "grep");
  const req = (commands[0] as any).request;
  assert.equal(req.pattern, "TODO");
  assert.deepEqual(req.paths, ["src/"]);
  assert.equal(req.lineNumber, true);
});

test("parseMoreContextCommands parses combined short flags", () => {
  const commands = parseMoreContextCommands("grep -rn TODO src/");
  const req = (commands[0] as any).request;
  assert.equal(req.pattern, "TODO");
  assert.equal(req.lineNumber, true);
});

test("parseMoreContextCommands parses value flags", () => {
  const commands = parseMoreContextCommands("grep -m 5 TODO");
  const req = (commands[0] as any).request;
  assert.equal(req.maxCount, 5);
});

test("parseMoreContextCommands parses quoted paths for cat", () => {
  const commands = parseMoreContextCommands('cat "my file.txt"');
  assert.equal((commands[0] as any).relPath, "my file.txt");
});

test("parseMoreContextCommands skips empty lines and exact duplicates", () => {
  const commands = parseMoreContextCommands("cat a.ts\n\n\ncat b.ts\ncat a.ts");
  assert.equal(commands.length, 2);
  assert.equal((commands[0] as any).relPath, "a.ts");
  assert.equal((commands[1] as any).relPath, "b.ts");
});

test("parseMoreContextCommands refuses the textbook nested-quantifier shape", () => {
  // A group repeated without bound whose body is one atom that is itself
  // unbounded. This is the shape the error message names, and the only one a
  // shape rule still refuses; everything else is bounded by a timeout.
  for (const pattern of [
    "(a+)+$",
    "(a*)*$",
    "(a+)*$",
    "((a+))+",
    "(?:(a+))+",
    "(a{1,3})+",
  ] as const) {
    assert.throws(
      () => parseMoreContextCommands(`grep "${pattern}" .`),
      /nested quantifiers/i,
      pattern,
    );
  }
  // Legal patterns that an earlier, wider rule refused. Each is linear or is
  // stopped by the timeout in runGrep; none of them is a shape refusal.
  for (const pattern of [
    "(a*b)*c",
    "((a+)b)+",
    "((a+)|b)+",
    "^(a?a)+$",
    "^(a+){20}$",
    "(\\d{1,3}\\.){3}\\d{1,3}",
    "^(\\w+)(\\.\\w+)*$",
    "^https?://[\\w-]+(\\.[\\w-]+)+([^\\s]*)?$",
  ] as const) {
    assert.equal(
      parseMoreContextCommands(`grep "${pattern}" .`).length,
      1,
      pattern,
    );
  }
});

test("a search that runs too long is stopped with a clear error", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-bound-"));
  await fs.mkdir(path.join(root, ".git"), { recursive: true });
  await fs.writeFile(path.join(root, ".git", "HEAD"), "ref: refs/heads/main\n");
  await fs.writeFile(path.join(root, "a.txt"), "a".repeat(60) + "!\n", "utf8");
  await fs.writeFile(path.join(root, "b.txt"), "hello\n", "utf8");

  await assert.rejects(
    () => moreContext(root, 'grep "^(.*a){10}$" .', { grepTimeoutMs: 300 }),
    /ran for more than 300 ms/,
  );

  const ok = await moreContext(root, 'grep "hello" .', { grepTimeoutMs: 3000 });
  assert.match(ok.markdown, /hello/);

  await fs.rm(root, { recursive: true, force: true });
});

test("the nested-quantifier check is about quantifiers, not punctuation", () => {
  // `?` after `(` is a group prefix, not a quantifier in the body; a quantifier
  // inside a character class or an escaped group is a literal.
  for (const pattern of [
    "(?:foo|bar)+",
    "(?=a)b",
    "(?<=a)b",
    "(?<!a)b",
    "(?<name>a)b",
    "[()]+",
    "\\(a+\\)",
    "(a)+?",
    "(a+)?",
    "(a{2})+",
    "(ab){2,3}",
  ]) {
    assert.equal(
      parseMoreContextCommands(`grep "${pattern}" .`).length,
      1,
      pattern,
    );
  }
});

test("the nested-quantifier check does not backtrack on its own input", () => {
  // The previous implementation used a regex with two overlapping alternatives,
  // so a run of backslashes inside parentheses made the *check* exponential:
  // 40 backslashes took over two seconds, and each 8 more multiplied it by ~46.
  // This pattern is not a nested quantifier and must return immediately.
  const pathological = `(${"\\".repeat(80)}a)`;
  const started = Date.now();
  assert.equal(parseMoreContextCommands(`grep "${pathological}" .`).length, 1);
  assert.ok(Date.now() - started < 2000, `${Date.now() - started} ms`);
});

test("parseMoreContextCommands throws for unknown command", () => {
  assert.throws(
    () => parseMoreContextCommands("find . -name x"),
    /unknown command "find"; expected cat, outline, grep, read-lines, or ls/,
  );
});

test("parseMoreContextCommands throws for cat with wrong number of args", () => {
  assert.throws(
    () => parseMoreContextCommands("cat"),
    /cat takes exactly one file path/,
  );
  assert.throws(
    () => parseMoreContextCommands("cat a b"),
    /cat takes exactly one file path/,
  );
});

test("parseMoreContextCommands throws for grep with unsupported flags", () => {
  assert.throws(
    () => parseMoreContextCommands("grep -C 3 TODO"),
    /context lines are not supported by grepts yet/,
  );
  assert.throws(
    () => parseMoreContextCommands("grep --no-ignore TODO"),
    /ignored files are never searched/,
  );
});

test("parseMoreContextCommands throws for grep with missing pattern", () => {
  assert.throws(
    () => parseMoreContextCommands("grep"),
    /grep requires a pattern/,
  );
});

test("parseMoreContextCommands handles -- end of flags", () => {
  const commands = parseMoreContextCommands("grep -- -TODO src/");
  assert.equal((commands[0] as any).request.pattern, "-TODO");
});

test("parseMoreContextCommands parses read-lines without end_line", () => {
  const commands = parseMoreContextCommands("read-lines src/main.ts 10");
  assert.deepEqual(commands, [
    {
      kind: "readLines",
      relPath: "src/main.ts",
      startLine: 10,
      endLine: undefined,
      line: "read-lines src/main.ts 10",
    },
  ]);
});

test("parseMoreContextCommands parses read-lines with end_line", () => {
  const commands = parseMoreContextCommands("read-lines src/main.ts 10 20");
  assert.equal(commands.length, 1);
  const cmd = commands[0] as any;
  assert.equal(cmd.kind, "readLines");
  assert.equal(cmd.startLine, 10);
  assert.equal(cmd.endLine, 20);
});

test("parseMoreContextCommands parses quoted paths for read-lines", () => {
  const commands = parseMoreContextCommands('read-lines "my file.txt" 1 5');
  assert.equal((commands[0] as any).relPath, "my file.txt");
});

test("parseMoreContextCommands throws for read-lines with wrong number of args", () => {
  assert.throws(
    () => parseMoreContextCommands("read-lines src/main.ts"),
    /read-lines requires <file_path> <start_line> \[end_line\]/,
  );
  assert.throws(
    () => parseMoreContextCommands("read-lines src/main.ts 1 2 3"),
    /read-lines requires <file_path> <start_line> \[end_line\]/,
  );
});

test("parseMoreContextCommands throws for read-lines with non-positive start_line", () => {
  assert.throws(
    () => parseMoreContextCommands("read-lines src/main.ts 0"),
    /start_line expects a positive integer/,
  );
  assert.throws(
    () => parseMoreContextCommands("read-lines src/main.ts -1"),
    /start_line expects a positive integer/,
  );
});

test("parseMoreContextCommands throws for read-lines with end_line below start_line", () => {
  assert.throws(
    () => parseMoreContextCommands("read-lines src/main.ts 10 5"),
    /end_line must be >= start_line/,
  );
});

test("moreContext runs valid cat command and returns markdown", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-morecat-"));
  const filePath = path.join(rootDir, "example.ts");
  await fs.writeFile(filePath, "console.log('hello');\n", "utf8");

  const result = await moreContext(rootDir, "cat example.ts");
  assert.equal(result.commandCount, 1);
  assert.equal(result.searchCount, 0);
  assert.equal(result.searchResultCount, 0);
  assert.deepEqual(result.attachedFiles, ["example.ts"]);
  assert.ok(result.markdown.startsWith("### example.ts"));
  assert.ok(result.markdown.includes("console.log('hello');"));
});

test("moreContext runs valid grep command and returns markdown", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-moregrep-"),
  );
  const filePath = path.join(rootDir, "example.ts");
  await fs.writeFile(
    filePath,
    "console.log('hello');\n// TODO: fix this\n",
    "utf8",
  );

  const result = await moreContext(rootDir, "grep TODO example.ts");
  assert.equal(result.commandCount, 1);
  assert.equal(result.searchCount, 1);
  assert.equal(result.searchResultCount, 1);
  assert.deepEqual(result.attachedFiles, []);
  assert.ok(result.markdown.startsWith("### grep TODO example.ts"));
  assert.ok(result.markdown.includes("TODO: fix this"));
});

test("moreContext leaves a legacy-encoded file out of grep results", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-moregrep-enc-"),
  );
  // "Привет TOKEN=1" in Windows-1251; the ASCII part still matches the grep.
  await fs.writeFile(
    path.join(rootDir, "ru.txt"),
    Buffer.concat([
      Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, 0x20]),
      Buffer.from("TOKEN=1\n", "ascii"),
    ]),
  );

  const result = await moreContext(rootDir, "grep TOKEN .");
  assert.ok(!result.markdown.includes("TOKEN=1"), result.markdown);
  assert.ok(!result.markdown.includes("\uFFFD"), result.markdown);
});

test("moreContext keeps grep hits from a text file above the embed limit", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-moregrep-big-"),
  );
  await fs.writeFile(
    path.join(rootDir, "big.txt"),
    "x".repeat(1024 * 1024 + 64) + "\nNEEDLE\n",
    "utf8",
  );

  const result = await moreContext(rootDir, "grep NEEDLE big.txt");
  // The section heading carries the pattern, so asserting the whole markdown
  // would pass on an empty body. Count the result and look at the body.
  assert.equal(result.searchResultCount, 1, result.markdown.slice(0, 200));
  // A line that is exactly the match: the heading `## grep NEEDLE big.txt`
  // cannot satisfy this, so an empty body fails.
  const withoutHeading = result.markdown.replace(/^## .*$/m, "");
  assert.ok(withoutHeading.includes("NEEDLE"), withoutHeading.slice(0, 200));
});

test("grep of a directory skips hidden files unless --hidden", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-grep-hidden-"),
  );
  await fs.writeFile(path.join(rootDir, "visible.ts"), "needle\n", "utf8");
  await fs.writeFile(path.join(rootDir, ".dotfile.ts"), "needle\n", "utf8");
  await fs.mkdir(path.join(rootDir, ".hidden"));
  await fs.writeFile(
    path.join(rootDir, ".hidden", "inside.ts"),
    "needle\n",
    "utf8",
  );

  const plain = await moreContext(rootDir, 'grep "needle" .');
  assert.ok(plain.markdown.includes("visible.ts"), plain.markdown);
  assert.ok(!plain.markdown.includes(".dotfile.ts"), plain.markdown);
  assert.ok(!plain.markdown.includes("inside.ts"), plain.markdown);

  const withHidden = await moreContext(rootDir, 'grep --hidden "needle" .');
  assert.ok(withHidden.markdown.includes(".dotfile.ts"), withHidden.markdown);
  assert.ok(
    withHidden.markdown.includes(".hidden/inside.ts"),
    withHidden.markdown,
  );
});

test("an explicitly named hidden file is still searchable without --hidden", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-grep-hidden-explicit-"),
  );
  await fs.writeFile(path.join(rootDir, ".env"), "API_KEY=secret\n", "utf8");

  const result = await moreContext(rootDir, 'grep "API_KEY" .env');
  assert.ok(result.markdown.includes("API_KEY=secret"), result.markdown);
});

test("grep --max-depth stops after the requested number of levels", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-grep-depth-"),
  );
  await fs.mkdir(path.join(rootDir, "one", "two"), { recursive: true });
  await fs.writeFile(path.join(rootDir, "a.txt"), "needle\n", "utf8");
  await fs.writeFile(path.join(rootDir, "one", "b.txt"), "needle\n", "utf8");
  await fs.writeFile(
    path.join(rootDir, "one", "two", "c.txt"),
    "needle\n",
    "utf8",
  );

  const result = await moreContext(rootDir, 'grep --max-depth 1 "needle" .');
  assert.ok(result.markdown.includes("a.txt"), result.markdown);
  assert.ok(result.markdown.includes("one/b.txt"), result.markdown);
  assert.ok(!result.markdown.includes("one/two/c.txt"), result.markdown);
});

test("grep -g only searches file names matching the glob", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-grep-glob-"),
  );
  await fs.writeFile(path.join(rootDir, "notes.md"), "needle\n", "utf8");
  await fs.writeFile(path.join(rootDir, "code.ts"), "needle\n", "utf8");

  const result = await moreContext(rootDir, 'grep -g "*.md" "needle" .');
  assert.ok(result.markdown.includes("notes.md"), result.markdown);
  assert.ok(!result.markdown.includes("code.ts"), result.markdown);

  const negated = await moreContext(rootDir, 'grep -g "!*.md" "needle" .');
  assert.ok(negated.markdown.includes("code.ts"), negated.markdown);
  assert.ok(!negated.markdown.includes("notes.md"), negated.markdown);
});

test("--max-depth is counted from the search target, not the project root", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-grep-depth-target-"),
  );
  await fs.mkdir(path.join(rootDir, "sub", "deep", "deeper"), {
    recursive: true,
  });
  await fs.writeFile(path.join(rootDir, "sub", "a.txt"), "needle\n", "utf8");
  await fs.writeFile(
    path.join(rootDir, "sub", "deep", "b.txt"),
    "needle\n",
    "utf8",
  );
  await fs.writeFile(
    path.join(rootDir, "sub", "deep", "deeper", "c.txt"),
    "needle\n",
    "utf8",
  );

  const result = await moreContext(rootDir, 'grep --max-depth 1 "needle" sub');
  assert.ok(result.markdown.includes("sub/a.txt"), result.markdown);
  assert.ok(result.markdown.includes("sub/deep/b.txt"), result.markdown);
  assert.ok(!result.markdown.includes("deeper/c.txt"), result.markdown);
});

test("grep of a hidden directory target still searches inside it", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-grep-hidden-target-"),
  );
  await fs.mkdir(path.join(rootDir, ".hidden-dir"));
  await fs.writeFile(
    path.join(rootDir, ".hidden-dir", "inside.txt"),
    "needle\n",
    "utf8",
  );

  const explicit = await moreContext(rootDir, 'grep "needle" .hidden-dir');
  assert.ok(
    explicit.markdown.includes(".hidden-dir/inside.txt"),
    explicit.markdown,
  );

  const fromRoot = await moreContext(rootDir, 'grep "needle" .');
  assert.ok(!fromRoot.markdown.includes("inside.txt"), fromRoot.markdown);
});

test("grep of a subdirectory works when the workspace is opened through a link", async (t) => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-grep-link-"));
  const real = path.join(base, "real");
  const link = path.join(base, "other", "link");
  await fs.mkdir(path.join(base, "other"));
  await fs.mkdir(real);
  try {
    await fs.symlink(
      real,
      link,
      process.platform === "win32" ? "junction" : "dir",
    );
  } catch {
    t.skip("this filesystem does not allow directory links");
    return;
  }
  await fs.mkdir(path.join(real, "sub"));
  await fs.writeFile(path.join(real, "sub", "a.txt"), "needle\n", "utf8");

  try {
    // The guard resolves the link, so the target's absolute path and the
    // workspace path the caller passed differ in spelling. A relative prefix
    // computed from the caller's spelling matches nothing.
    const result = await moreContext(link, 'grep "needle" sub');
    assert.ok(result.markdown.includes("sub/a.txt"), result.markdown);

    const fromRoot = await moreContext(link, 'grep "needle" .');
    assert.ok(fromRoot.markdown.includes("sub/a.txt"), fromRoot.markdown);
  } finally {
    await fs.rm(base, { force: true, recursive: true });
  }
});

test("grep returns the same hits whatever the batch size is", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-grep-batches-"),
  );
  for (let i = 0; i < 8; i++) {
    await fs.writeFile(
      path.join(rootDir, `f${i}.txt`),
      `needle ${i}\n` + "x".repeat(i * 100) + "\n",
      "utf8",
    );
  }

  const progress: number[] = [];
  const one = await moreContext(rootDir, 'grep "needle" .', {
    grepBatchBytes: 1,
    onSearchProgress: (percent) => progress.push(percent),
  });
  const all = await moreContext(rootDir, 'grep "needle" .', {
    grepBatchBytes: 1024 * 1024,
  });
  assert.equal(one.markdown, all.markdown);
  assert.equal(one.searchResultCount, 8);
  // Eight files and a one-byte budget: every file is its own batch, so the
  // progress callback proves batching actually split the search.
  assert.deepEqual(progress, [13, 25, 38, 50, 63, 75, 88, 100]);
});

test("moreContext runs read-lines command and returns the requested range", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-morereadlines-"),
  );
  const filePath = path.join(rootDir, "example.ts");
  await fs.writeFile(filePath, "line1\nline2\nline3\nline4\nline5\n", "utf8");

  const result = await moreContext(rootDir, "read-lines example.ts 2 4");
  assert.equal(result.commandCount, 1);
  assert.deepEqual(result.attachedFiles, ["example.ts"]);
  assert.ok(result.markdown.includes("## read-lines example.ts 2 4"));
  assert.ok(result.markdown.includes("line2\nline3\nline4"));
  assert.ok(!result.markdown.includes("line1"));
  assert.ok(!result.markdown.includes("line5"));
});

test("moreContext clamps end_line past the end of the file", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-morereadclamp-"),
  );
  const filePath = path.join(rootDir, "example.ts");
  await fs.writeFile(filePath, "line1\nline2\nline3\n", "utf8");

  const result = await moreContext(rootDir, "read-lines example.ts 2 100");
  assert.ok(result.markdown.includes("line2\nline3"));
  assert.ok(!result.markdown.includes("line1"));
});

test("moreContext reads to the end of the file when end_line is omitted", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-morereadnoend-"),
  );
  const filePath = path.join(rootDir, "example.ts");
  await fs.writeFile(filePath, "line1\nline2\nline3\n", "utf8");

  const result = await moreContext(rootDir, "read-lines example.ts 2");
  assert.ok(result.markdown.includes("line2\nline3"));
  assert.ok(!result.markdown.includes("line1"));
});

test("moreContext throws when path is ignored by .gitignore", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-moreignore-"),
  );
  await fs.writeFile(path.join(rootDir, ".gitignore"), "secret.txt\n", "utf8");
  await fs.writeFile(path.join(rootDir, "secret.txt"), "top secret\n", "utf8");

  await assert.rejects(
    () => moreContext(rootDir, "cat secret.txt"),
    /Cannot run commands: secret\.txt/,
  );
});

test("moreContext throws when cat path is absolute", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-moreabs-"));
  await fs.writeFile(path.join(rootDir, "example.ts"), "content\n", "utf8");

  await assert.rejects(
    () => moreContext(rootDir, `cat ${path.join(rootDir, "example.ts")}`),
    /Cannot run commands: .*absolute path/,
  );
});

test("moreContext throws when cat path escapes root", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-moreesc-"));

  await assert.rejects(
    () => moreContext(rootDir, "cat ../outside.ts"),
    /Cannot run commands: \.\.\/outside\.ts \(resolves outside the project root\)/,
  );
});

test("moreContext throws when cat path does not exist", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-morenofind-"),
  );

  await assert.rejects(
    () => moreContext(rootDir, "cat missing.ts"),
    /Cannot run commands: missing\.ts \(not found\)/,
  );
});

test("moreContext throws when cat path is a directory", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-moredir-"));
  await fs.mkdir(path.join(rootDir, "my-dir"), { recursive: true });

  await assert.rejects(
    () => moreContext(rootDir, "cat my-dir"),
    /Cannot run commands: my-dir \(not a file\)/,
  );
});

test("moreContext throws when grep path does not exist", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-moregrep-no-"),
  );

  await assert.rejects(
    () => moreContext(rootDir, "grep TODO missing-dir/"),
    /Cannot run commands: missing-dir\/ \(not found\)/,
  );
});

test("moreContext throws when read-lines start_line exceeds the file's line count", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-morereadover-"),
  );
  const filePath = path.join(rootDir, "example.ts");
  await fs.writeFile(filePath, "line1\nline2\n", "utf8");

  await assert.rejects(
    () => moreContext(rootDir, "read-lines example.ts 10"),
    /Cannot run commands: example\.ts \(start_line 10 exceeds file's line count of 2\)/,
  );
});

test("moreContext throws when grep pattern is invalid", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-morebadpattern-"),
  );
  await fs.writeFile(path.join(rootDir, "example.ts"), "content\n", "utf8");

  await assert.rejects(
    () => moreContext(rootDir, "grep -e '[invalid' example.ts"),
    /Invalid grep pattern/,
  );
});

test("moreContext throws on empty clipboard", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-moreempty-"),
  );

  await assert.rejects(
    () => moreContext(rootDir, "   \n\n"),
    /No read commands found in the clipboard\./,
  );
});

test("moreContext reads oversized file and returns placeholder", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-morelarge-"),
  );
  const filePath = path.join(rootDir, "large.ts");
  const largeContent = "a".repeat(1024 * 1024 + 100);
  await fs.writeFile(filePath, largeContent, "utf8");

  const result = await moreContext(rootDir, "cat large.ts");
  assert.ok(result.markdown.includes("File skipped: exceeds 1 MB"));
});

test("moreContext returns a placeholder for read-lines on an oversized file", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-morereadlarge-"),
  );
  const filePath = path.join(rootDir, "large.ts");
  const largeContent = "a".repeat(1024 * 1024 + 100);
  await fs.writeFile(filePath, largeContent, "utf8");

  const result = await moreContext(rootDir, "read-lines large.ts 1 5");
  assert.ok(result.markdown.includes("File skipped: exceeds 1 MB"));
});

test("moreContext reads binary file and returns placeholder", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-morebin-"));
  const filePath = path.join(rootDir, "binary.bin");
  await fs.writeFile(filePath, Buffer.from([0x00, 0x01, 0x02]), "utf8");

  const result = await moreContext(rootDir, "cat binary.bin");
  assert.ok(result.markdown.includes("File skipped: appears to be binary."));
});

test("moreContext grows fence length when file contains backticks", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-morefence-"),
  );
  const filePath = path.join(rootDir, "ticks.ts");
  await fs.writeFile(filePath, "```code\n```````", "utf8");

  const result = await moreContext(rootDir, "cat ticks.ts");
  assert.ok(result.markdown.includes("````````"));
  assert.ok(result.markdown.includes("## ticks.ts"));
});

test("moreContext drops grep matches containing NUL bytes", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-moregrep-bin-"),
  );
  const filePath = path.join(rootDir, "binary.ts");
  await fs.writeFile(filePath, Buffer.from("TODO\x00binary\n", "utf8"), "utf8");

  const result = await moreContext(rootDir, "grep TODO binary.ts");
  assert.ok(result.markdown.includes("(no matches)"));
});

test("moreContext keeps trailing whitespace in cat content", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-morecat-ws-"),
  );
  await fs.writeFile(path.join(rootDir, "ws.txt"), "line  \n\n", "utf8");

  const result = await moreContext(rootDir, "cat ws.txt");
  // Two trailing spaces on the line are part of the file; trimming them would
  // make More Context disagree with the main context for the same file.
  assert.match(result.markdown, /line {2}\n/);
});

test("the nested-quantifier check does not copy its input per brace", () => {
  // `pattern.slice(index)` inside the `{n,m}` check made a brace-heavy pattern
  // quadratic in bytes copied; 100k braces used to allocate gigabytes.
  const manyBraces = `${"{".repeat(100000)}a`;
  const started = Date.now();
  assert.equal(parseMoreContextCommands(`grep "${manyBraces}" .`).length, 1);
  assert.ok(Date.now() - started < 2000, `${Date.now() - started} ms`);
});

test("two spellings of one file are one attachment", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-attached-"),
  );
  await fs.writeFile(path.join(rootDir, "a.ts"), "x\n", "utf8");

  // The status counts files, not sections: `./a.ts` and `a.ts` resolve to the
  // same path, so the reader is told it got one file.
  const result = await moreContext(rootDir, "cat a.ts\ncat ./a.ts");
  assert.equal(result.attachedFiles.length, 1);
});

test(
  "case-different spellings are one attachment on Windows",
  { skip: process.platform !== "win32" },
  async () => {
    const rootDir = await fs.mkdtemp(
      path.join(os.tmpdir(), "reptclip-attached-case-"),
    );
    await fs.writeFile(path.join(rootDir, "a.ts"), "x\n", "utf8");

    // Windows opens both spellings as the same file; the count must agree.
    const result = await moreContext(rootDir, "cat A.ts\ncat a.ts");
    assert.equal(result.attachedFiles.length, 1);
  },
);

test("a linked path to an attached file counts once", async (t) => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-attached-link-"),
  );
  const real = path.join(rootDir, "real");
  await fs.mkdir(real);
  await fs.writeFile(path.join(real, "a.ts"), "x\n", "utf8");
  const alias = path.join(rootDir, "alias");
  try {
    await fs.symlink(
      real,
      alias,
      process.platform === "win32" ? "junction" : "dir",
    );
  } catch {
    t.skip("directory links are not supported in this environment");
    return;
  }

  // `realpath` is the identity: the alias is the same file on every platform,
  // without assuming a case-insensitive volume.
  const result = await moreContext(rootDir, "cat real/a.ts\ncat alias/a.ts");
  assert.equal(result.attachedFiles.length, 1);
});

test("grep matches per-line ^ and $ anchors on every line of a file", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-grep-anchors-"),
  );
  await fs.writeFile(
    path.join(rootDir, "lines.txt"),
    "before\ntarget\ntargeted\nafter\n",
    "utf8",
  );

  const exact = await moreContext(rootDir, 'grep "^target$" lines.txt');
  assert.equal(exact.searchResultCount, 1);
  assert.ok(exact.markdown.includes("lines.txt:2:target"), exact.markdown);
  assert.ok(!exact.markdown.includes("targeted"), exact.markdown);

  const startOnly = await moreContext(rootDir, 'grep "^target" lines.txt');
  assert.equal(startOnly.searchResultCount, 2);
  assert.ok(startOnly.markdown.includes("lines.txt:2:target"));
  assert.ok(startOnly.markdown.includes("lines.txt:3:targeted"));
});

test("grep supports -F, -i, -w, -v, -m, -c, -l, -N, and --files-without-match", async () => {
  const rootDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "reptclip-grep-flags-"),
  );
  await fs.writeFile(
    path.join(rootDir, "a.ts"),
    "foo.bar\nfooXbar\nAlpha\nalpha_2\nalpha\n",
    "utf8",
  );
  await fs.writeFile(path.join(rootDir, "b.ts"), "nothing here\n", "utf8");

  const fixed = await moreContext(rootDir, 'grep -F "foo.bar" a.ts');
  assert.ok(fixed.markdown.includes("a.ts:1:foo.bar"));
  assert.ok(!fixed.markdown.includes("fooXbar"));

  const noLineNums = await moreContext(rootDir, 'grep -NF "foo.bar" a.ts');
  assert.ok(noLineNums.markdown.includes("a.ts:foo.bar"));
  assert.ok(!noLineNums.markdown.includes("a.ts:1:foo.bar"));

  const wordAndCase = await moreContext(rootDir, 'grep -iw "alpha" a.ts');
  assert.equal(wordAndCase.searchResultCount, 2);
  assert.ok(wordAndCase.markdown.includes("a.ts:3:Alpha"));
  assert.ok(wordAndCase.markdown.includes("a.ts:5:alpha"));
  assert.ok(!wordAndCase.markdown.includes("alpha_2"));

  const invertedMax = await moreContext(rootDir, 'grep -v -m 1 "foo" a.ts');
  assert.equal(invertedMax.searchResultCount, 1);
  assert.ok(invertedMax.markdown.includes("a.ts:3:Alpha"));
  assert.ok(!invertedMax.markdown.includes("a.ts:4:"));

  const counted = await moreContext(rootDir, 'grep -c "foo" .');
  assert.equal(counted.searchResultCount, 2);
  assert.ok(counted.markdown.includes("a.ts:2"));
  assert.ok(!counted.markdown.includes("b.ts"));

  const withMatches = await moreContext(rootDir, 'grep -l "foo" .');
  assert.equal(withMatches.searchResultCount, 1);
  assert.ok(withMatches.markdown.includes("a.ts"));
  assert.ok(!withMatches.markdown.includes("b.ts"));

  const withoutMatch = await moreContext(
    rootDir,
    'grep --files-without-match "foo" .',
  );
  assert.equal(withoutMatch.searchResultCount, 1);
  assert.ok(withoutMatch.markdown.includes("b.ts"));
  assert.ok(!withoutMatch.markdown.includes("a.ts"));
});
