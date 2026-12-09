// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildGrepRegex, parseGrepSearchOptions } from "./grepRegex";
import {
  formatGrepResult,
  matchLines,
  searchGrepFiles,
  splitGrepLines,
} from "./grepSearch";

test("splitGrepLines handles empty files, trailing newlines, and CRLF", () => {
  assert.deepEqual(splitGrepLines(""), []);
  assert.deepEqual(splitGrepLines("\n"), [""]);
  assert.deepEqual(splitGrepLines("\r\n"), [""]);
  assert.deepEqual(splitGrepLines("a\nb\n"), ["a", "b"]);
  assert.deepEqual(splitGrepLines("a\r\nb\r\n"), ["a", "b"]);
  assert.deepEqual(splitGrepLines("a\n\n"), ["a", ""]);
  assert.deepEqual(splitGrepLines("a\nb"), ["a", "b"]);
});

test("matchLines handles per-line ^ and $ anchors across LF and CRLF", () => {
  const regex = buildGrepRegex({
    pattern: "^target$",
    ignoreCase: false,
    wordRegexp: false,
    fixedStrings: false,
  });

  const lf = matchLines("first\ntarget\nlast\n", regex, {
    invertMatch: false,
    filesWithMatches: false,
    filesWithoutMatch: false,
  });
  assert.deepEqual(lf, {
    matches: [{ lineNumber: 2, line: "target" }],
    matchCount: 1,
  });

  const crlf = matchLines("first\r\ntarget\r\nlast\r\n", regex, {
    invertMatch: false,
    filesWithMatches: false,
    filesWithoutMatch: false,
  });
  assert.deepEqual(crlf, {
    matches: [{ lineNumber: 2, line: "target" }],
    matchCount: 1,
  });
});

test("matchLines supports invertMatch, maxCount, and stateful global regexes", () => {
  const globalRegex = /hit/g;
  const normal = matchLines("hit 1\nhit 2\nmiss\nhit 3\n", globalRegex, {
    invertMatch: false,
    filesWithMatches: false,
    filesWithoutMatch: false,
  });
  assert.deepEqual(normal.matches, [
    { lineNumber: 1, line: "hit 1" },
    { lineNumber: 2, line: "hit 2" },
    { lineNumber: 4, line: "hit 3" },
  ]);

  const capped = matchLines("hit 1\nhit 2\nhit 3\n", /hit/m, {
    invertMatch: false,
    maxCount: 2,
    filesWithMatches: false,
    filesWithoutMatch: false,
  });
  assert.deepEqual(capped, {
    matches: [
      { lineNumber: 1, line: "hit 1" },
      { lineNumber: 2, line: "hit 2" },
    ],
    matchCount: 2,
  });

  const inverted = matchLines("hit 1\nmiss 1\nhit 2\nmiss 2\n", /hit/m, {
    invertMatch: true,
    maxCount: 1,
    filesWithMatches: false,
    filesWithoutMatch: false,
  });
  assert.deepEqual(inverted, {
    matches: [{ lineNumber: 2, line: "miss 1" }],
    matchCount: 1,
  });

  const emptyInverted = matchLines("", /hit/m, {
    invertMatch: true,
    filesWithMatches: false,
    filesWithoutMatch: false,
  });
  assert.deepEqual(emptyInverted, { matches: [], matchCount: 0 });
});

test("formatGrepResult formats ripgrep-style outputs for all modes", () => {
  const sample = {
    filePath: "src/a.ts",
    matches: [
      { lineNumber: 2, line: "TODO: one" },
      { lineNumber: 5, line: "TODO: two" },
    ],
    matchCount: 2,
  };
  const empty = { filePath: "src/clean.ts", matches: [], matchCount: 0 };

  assert.equal(
    formatGrepResult(sample, {
      lineNumber: true,
      count: false,
      filesWithMatches: false,
      filesWithoutMatch: false,
    }),
    "src/a.ts:2:TODO: one\nsrc/a.ts:5:TODO: two",
  );

  assert.equal(
    formatGrepResult(sample, {
      lineNumber: false,
      count: false,
      filesWithMatches: false,
      filesWithoutMatch: false,
    }),
    "src/a.ts:TODO: one\nsrc/a.ts:TODO: two",
  );

  assert.equal(
    formatGrepResult(sample, {
      lineNumber: true,
      count: true,
      filesWithMatches: false,
      filesWithoutMatch: false,
    }),
    "src/a.ts:2",
  );

  assert.equal(
    formatGrepResult(sample, {
      lineNumber: true,
      count: false,
      filesWithMatches: true,
      filesWithoutMatch: false,
    }),
    "src/a.ts",
  );

  assert.equal(
    formatGrepResult(empty, {
      lineNumber: true,
      count: false,
      filesWithMatches: false,
      filesWithoutMatch: true,
    }),
    "src/clean.ts",
  );

  assert.equal(
    formatGrepResult(sample, {
      lineNumber: true,
      count: false,
      filesWithMatches: false,
      filesWithoutMatch: true,
    }),
    "",
  );

  assert.equal(
    formatGrepResult(empty, {
      lineNumber: true,
      count: true,
      filesWithMatches: false,
      filesWithoutMatch: false,
    }),
    "",
  );
});

test("searchGrepFiles searches files and skips missing paths", async () => {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "reptclip-gs-"));
  try {
    const aPath = path.join(rootDir, "a.ts");
    const bPath = path.join(rootDir, "b.ts");
    const missingPath = path.join(rootDir, "missing.ts");
    await fs.writeFile(aPath, "alpha\nbeta\n", "utf8");
    await fs.writeFile(bPath, "gamma\n", "utf8");

    const hits = searchGrepFiles(
      parseGrepSearchOptions({
        pattern: "^beta$",
        paths: [aPath, bPath, missingPath],
      }),
    );
    assert.deepEqual(hits, [
      {
        filePath: aPath,
        matches: [{ lineNumber: 2, line: "beta" }],
        matchCount: 1,
      },
    ]);

    const misses = searchGrepFiles(
      parseGrepSearchOptions({
        pattern: "beta",
        paths: [aPath, bPath, missingPath],
        filesWithoutMatch: true,
      }),
    );
    assert.deepEqual(misses, [{ filePath: bPath, matches: [], matchCount: 0 }]);
  } finally {
    await fs.rm(rootDir, { recursive: true, force: true });
  }
});
