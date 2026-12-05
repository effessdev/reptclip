// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only
//
// A green run with zero tests is not a pass: `node --test` exits 0 when it finds
// nothing, so a broken discovery pattern (or a deleted test tree) would publish
// a release. This runs the suite, reads the TAP plan the runner prints, and
// refuses a run that executed fewer tests than the floor.
//
// It spawns the runner itself instead of relying on shell redirection, because
// PowerShell 5 writes `>` as UTF-16 and the parse would fail on the plan line.
//
// The floor is deliberately explicit. Lowering it is a decision someone has to
// make in a review, not something that happens by accident.
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";

/**
 * Tests the suite is expected to run, and the number of files it expects to
 * find. main runs 395 tests in 33 files; this branch adds tests to existing
 * files and runs 416. A total floor alone cannot see a lost small
 * file: half the files hold seven tests or fewer, and the slack that keeps
 * normal growth green also hides their absence. The file count closes that
 * hole; it does not change as tests are added to existing files. Deliberate
 * removals have to lower these constants in review.
 */
const MIN_TESTS = 290;
const MIN_TEST_FILES = 35;

/**
 * A few tests are platform-gated (NTFS alternate data streams skip on Linux,
 * the POSIX filename test skips on Windows), so a small number is normal.
 * Linux currently skips 11 (the extra one is the Windows case-fold test for
 * the retry key), Windows 3. Marking whole files skipped to go green would
 * exceed this.
 */
const MAX_SKIPPED = 11;

/**
 * A test file that terminates its own process hides every test after it: the
 * runner only counts what it saw, so the plan shrinks by a few and the floor's
 * slack absorbs it. Measured: a file whose second test calls `process.exit(0)`
 * left the run green with one test missing from the plan.
 */
const FORBIDDEN_IN_TESTS = /process\.(exit|abort|kill)\s*\(/;

const require = createRequire(import.meta.url);
let cli;
try {
  const tsxPackage = require.resolve("tsx/package.json");
  cli = path.join(path.dirname(tsxPackage), "dist", "cli.mjs");
} catch {
  console.error("tsx is not installed; run npm ci first");
  process.exit(2);
}

function findTests(dir, found = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findTests(full, found);
    } else if (/\.test\.(ts|tsx|js|mjs|cjs)$/.test(entry.name)) {
      found.push(full);
    }
  }
  return found;
}

let offenders = 0;
const testFiles = findTests(process.cwd());
if (testFiles.length < MIN_TEST_FILES) {
  console.error(
    `only ${testFiles.length} test files found, the suite expects at least ` +
      `${MIN_TEST_FILES}. A lost file takes its tests with it; restore it or ` +
      "lower MIN_TEST_FILES in this file.",
  );
  process.exit(1);
}
for (const file of testFiles) {
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  lines.forEach((line, index) => {
    if (FORBIDDEN_IN_TESTS.test(line)) {
      console.error(
        `${path.relative(process.cwd(), file)}:${index + 1}: a test must not ` +
          "terminate the process; it hides the remaining tests in the file",
      );
      offenders += 1;
    }
  });
}
if (offenders > 0) {
  process.exit(1);
}

// The ceiling matches `npm test`: a test that never settles must fail by name,
// not hold the job until the CI timeout, which reports only "cancelled".
const child = spawn(
  process.execPath,
  [cli, "--test", "--test-reporter=tap", "--test-timeout=30000"],
  {
    stdio: ["ignore", "pipe", "pipe"],
  },
);

let stdout = "";
let stderr = "";
child.stdout.on("data", (chunk) => {
  stdout += chunk;
});
child.stderr.on("data", (chunk) => {
  stderr += chunk;
});

child.on("close", (code, signal) => {
  process.stdout.write(stdout);
  process.stderr.write(stderr);

  // Set the exit code instead of calling process.exit: stdout is written
  // asynchronously, and exiting here truncates the TAP tail (the plan and the
  // summary) exactly when the gate needs it.
  const fail = (message) => {
    console.error(message);
    process.exitCode = 1;
  };

  // A runner killed by a signal (OOM, a step timeout) produces a truncated TAP
  // stream and no failing test, which looks like a mysterious exit 1. Name it.
  if (signal) {
    console.error(
      `the test runner was killed by ${signal} (exit code ${code ?? "null"}). ` +
        "This is not a test failure; check the runner's memory and time limits.",
    );
  }

  const plan = /^1\.\.(\d+)\s*$/m.exec(stdout);
  if (plan === null) {
    fail(
      `no TAP plan in the runner output: the test command found no tests or ` +
        `was interrupted (exit code ${code ?? "null"}${signal ? `, signal ${signal}` : ""}). ` +
        "This is not a pass.",
    );
    return;
  }

  const total = Number(plan[1]);
  if (!Number.isFinite(total) || total < MIN_TESTS) {
    fail(
      `only ${total} tests ran, the suite expects at least ${MIN_TESTS}. ` +
        "If tests were removed on purpose, lower MIN_TESTS in this file.",
    );
    return;
  }

  const failed = /^# fail (\d+)\s*$/m.exec(stdout);
  if (failed !== null && Number(failed[1]) > 0) {
    fail(`${failed[1]} test(s) failed`);
    return;
  }

  const cancelled = /^# cancelled (\d+)\s*$/m.exec(stdout);
  if (cancelled !== null && Number(cancelled[1]) > 0) {
    fail(
      `${cancelled[1]} test(s) were cancelled: a test or its parent did not ` +
        "finish. The runner exits 1 for this even with `# fail 0`.",
    );
    return;
  }

  const skipped = /^# skipped (\d+)\s*$/m.exec(stdout);
  if (skipped !== null && Number(skipped[1]) > MAX_SKIPPED) {
    fail(
      `${skipped[1]} tests skipped, at most ${MAX_SKIPPED} are expected from ` +
        "platform gates. Skipped tests do not prove anything.",
    );
    return;
  }

  console.log(
    `TAP plan: ${total} tests, ${skipped === null ? 0 : skipped[1]} skipped, none failed (floor ${MIN_TESTS})`,
  );
  if ((code ?? 0) !== 0) {
    console.error(
      `the test runner exited ${code} although the TAP summary has no failing ` +
        "or cancelled test; the child's stderr above is the only clue.",
    );
  }
  process.exitCode = code ?? 1;
});
