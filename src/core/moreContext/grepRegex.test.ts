// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

import test from "node:test";
import assert from "node:assert/strict";
import {
  buildGrepRegex,
  escapeRegExp,
  parseGrepSearchOptions,
} from "./grepRegex";

test("parseGrepSearchOptions applies defaults and preserves provided flags", () => {
  const defaults = parseGrepSearchOptions({ pattern: "TODO" });
  assert.deepEqual(defaults, {
    pattern: "TODO",
    paths: [],
    ignoreCase: false,
    lineNumber: true,
    count: false,
    filesWithMatches: false,
    filesWithoutMatch: false,
    wordRegexp: false,
    fixedStrings: false,
    maxCount: undefined,
    invertMatch: false,
  });

  const explicit = parseGrepSearchOptions({
    pattern: "needle",
    paths: ["a.ts"],
    ignoreCase: true,
    lineNumber: false,
    count: true,
    filesWithMatches: true,
    filesWithoutMatch: false,
    wordRegexp: true,
    fixedStrings: true,
    maxCount: 3,
    invertMatch: true,
  });
  assert.equal(explicit.ignoreCase, true);
  assert.equal(explicit.lineNumber, false);
  assert.equal(explicit.maxCount, 3);
  assert.deepEqual(explicit.paths, ["a.ts"]);
});

test("parseGrepSearchOptions rejects empty pattern and invalid maxCount", () => {
  assert.throws(
    () => parseGrepSearchOptions({ pattern: "" }),
    /pattern must be a non-empty string/,
  );
  for (const bad of [0, -1, 1.5, Number.NaN]) {
    assert.throws(
      () => parseGrepSearchOptions({ pattern: "TODO", maxCount: bad }),
      /maxCount must be a positive integer/,
    );
  }
});

test("escapeRegExp escapes all regex metacharacters", () => {
  const special = ".*+?^${}()|[]\\";
  const escaped = escapeRegExp(special);
  const re = new RegExp(`^${escaped}$`);
  assert.equal(re.test(special), true);
  assert.equal(re.test("ax+?$"), false);
});

test("buildGrepRegex enables the m flag so ^ and $ match per line", () => {
  const re = buildGrepRegex({
    pattern: "^target$",
    ignoreCase: false,
    wordRegexp: false,
    fixedStrings: false,
  });
  assert.equal(re.multiline, true);
  assert.equal(re.global, false);
  assert.equal(re.test("before\ntarget\nafter"), true);
  assert.equal(re.test("before\ntargeted\nafter"), false);
  assert.equal(
    buildGrepRegex({
      pattern: "^start",
      ignoreCase: false,
      wordRegexp: false,
      fixedStrings: false,
    }).test("one\nstart two\nthree"),
    true,
  );
  assert.equal(
    buildGrepRegex({
      pattern: "end$",
      ignoreCase: false,
      wordRegexp: false,
      fixedStrings: false,
    }).test("one end\ntwo"),
    true,
  );
});

test("buildGrepRegex supports ignoreCase, fixedStrings, and wordRegexp", () => {
  const ci = buildGrepRegex({
    pattern: "Todo",
    ignoreCase: true,
    wordRegexp: false,
    fixedStrings: false,
  });
  assert.equal(ci.ignoreCase, true);
  assert.equal(ci.test("TODO"), true);

  const fixed = buildGrepRegex({
    pattern: "a.b[0]+(c)?^$",
    ignoreCase: false,
    wordRegexp: false,
    fixedStrings: true,
  });
  assert.equal(fixed.test("prefix a.b[0]+(c)?^$ suffix"), true);
  assert.equal(fixed.test("prefix axb0c suffix"), false);

  const word = buildGrepRegex({
    pattern: "foo|bar",
    ignoreCase: false,
    wordRegexp: true,
    fixedStrings: false,
  });
  assert.equal(word.test("use foo here"), true);
  assert.equal(word.test("use bar here"), true);
  assert.equal(word.test("foobar"), false);
  assert.equal(word.test("foo_1"), false);

  const fixedWord = buildGrepRegex({
    pattern: "fn()",
    ignoreCase: true,
    wordRegexp: true,
    fixedStrings: true,
  });
  assert.equal(fixedWord.test("call FN() now"), true);
  assert.equal(fixedWord.test("call myFN() now"), false);
});

test("buildGrepRegex throws on invalid regex syntax unless fixedStrings is set", () => {
  assert.throws(
    () =>
      buildGrepRegex({
        pattern: "[invalid",
        ignoreCase: false,
        wordRegexp: false,
        fixedStrings: false,
      }),
    SyntaxError,
  );
  const literal = buildGrepRegex({
    pattern: "[invalid",
    ignoreCase: false,
    wordRegexp: false,
    fixedStrings: true,
  });
  assert.equal(literal.test("[invalid"), true);
});
