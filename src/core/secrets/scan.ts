// SPDX-FileCopyrightText: 2026 Mikhail (github.com/ManSio)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Heuristic scan for credentials in text that is about to leave the machine
 * through the clipboard. It is a warning, not a policy: a match is reported by
 * file and kind, never by value, and the user decides whether to copy.
 *
 * Every content line is scanned, fenced or not: a custom AI instructions
 * override can unbalance a fence, and a scan that trusted it could skip whole
 * file bodies. Fence state only decides whether a `## ` line names a section.
 */

export interface SecretFinding {
  /** Nearest file/command heading: a path, a command line, or "" for prologue. */
  section: string;
  kind: string;
  count: number;
}

interface SecretKind {
  id: string;
  label: string;
  test: (line: string) => boolean;
}

/**
 * Values that look like a credential but are placeholders. Kept deliberately
 * broad: a missed warning is no worse than today, while a warning on every
 * `.env.example` trains the user to dismiss it.
 */
const PLACEHOLDER_VALUE =
  /^(?:x{3,}|\*{3,}|\.{3,}|_{3,}|-{3,}|<[^>]*>|\$\{[^}]*\}|your|example|sample|dummy|placeholder|change|todo|fixme|redacted|not-|invalid|missing|none|null|undefined|password|secret)/i;

/**
 * A quoted or env-style assignment is reported only when the value could be a
 * real credential: no template syntax, at least 12 characters and a digit.
 * Requiring a digit drops prose such as `token: "not-a-real-token"` while
 * keeping real keys, which almost always mix digits with letters.
 */
function realValue(value: string): boolean {
  if (PLACEHOLDER_VALUE.test(value)) {
    return false;
  }
  if (/\$\{|<%|%[sd]\b|<[^>]*>/.test(value)) {
    return false;
  }
  return /[0-9]/.test(value);
}

const ASSIGNMENT =
  /\b(?:api[_-]?key|secret|token|password|passwd|pwd|access[_-]?key|client[_-]?secret|auth[_-]?token)\b\s*[:=]\s*(["'])([^"'\r\n]{12,})\1/i;
const ENV_ASSIGNMENT =
  /\b[A-Z][A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD|PASSWD|PWD)[A-Z0-9_]*\s*=\s*([^\s#"']{12,})/;
const BEARER = /\bBearer\s+([A-Za-z0-9._~+/-]{20,}={0,2})/i;

const KINDS: SecretKind[] = [
  {
    id: "private-key",
    label: "private key",
    test: (line) =>
      /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY(?: BLOCK)?-----/.test(
        line,
      ),
  },
  {
    id: "aws-access-key",
    label: "AWS access key",
    test: (line) => /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/.test(line),
  },
  {
    id: "github-token",
    label: "GitHub token",
    test: (line) =>
      /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/.test(line) ||
      /\bgithub_pat_[A-Za-z0-9_]{22,}\b/.test(line),
  },
  {
    id: "slack-token",
    label: "Slack token",
    test: (line) => /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/.test(line),
  },
  {
    id: "stripe-key",
    label: "Stripe secret key",
    test: (line) => /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/.test(line),
  },
  {
    id: "google-api-key",
    label: "Google API key",
    test: (line) => /\bAIza[0-9A-Za-z_-]{35}\b/.test(line),
  },
  {
    id: "openai-key",
    label: "OpenAI-style key",
    test: (line) => /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/.test(line),
  },
  {
    id: "jwt",
    label: "JSON Web Token",
    test: (line) =>
      /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/.test(
        line,
      ),
  },
  {
    id: "bearer-token",
    label: "bearer token",
    test: (line) => {
      const match = BEARER.exec(line);
      return match !== null && realValue(match[1]);
    },
  },
  {
    id: "connection-string",
    label: "URL with credentials",
    test: (line) => /\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s:@]+@/i.test(line),
  },
  {
    id: "credential-assignment",
    label: "credential assignment",
    test: (line) => {
      const match = ASSIGNMENT.exec(line);
      return match !== null && realValue(match[2]);
    },
  },
  {
    id: "env-secret-assignment",
    label: "credential assignment",
    test: (line) => {
      const match = ENV_ASSIGNMENT.exec(line);
      return match !== null && realValue(match[1]);
    },
  },
];

const LABELS = new Map(KINDS.map((kind) => [kind.id, kind.label]));

/**
 * A fence line. Opening fences may carry an info string (` ```ts `), which is
 * how a user's custom AI instructions are inserted into the payload; a closing
 * fence must be bare. Up to three leading spaces are allowed, as in CommonMark.
 * Tilde fences are tracked too, because a custom instructions example may use
 * them and an untracked `## ` line inside one would be skipped as a heading.
 */
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(?:[^`~]*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
// A file or command heading. Sections that group several files (`## Attached
// files`) sit one level above the per-file heading (`### <path>`), so the
// deepest heading seen is the one that names the content.
const SECTION_HEADING = /^(#{2,3}) (.+)$/;

/** A section whose own name matches a pattern: printing it would leak. */
const HIDDEN_SECTION = "(section name contains a match)";

/**
 * Groups findings by section and kind: a warning needs "where", not every
 * line, so a file with ten matching lines is one finding with a count.
 *
 * Detection is deliberately fail-open: every line that is not a fence or a
 * `## ` heading is scanned, whatever the fence state says. A custom
 * `reptclip.aiInstructions` override can leave a fence unbalanced, and a
 * state machine that trusted it would then skip every file body after it —
 * the scanner would miss exactly what it exists to catch. The fence state is
 * used only to decide whether a `## ` line is a section label; when it is
 * wrong, the content is still scanned under the previous section name.
 */
export function scanSections(markdown: string): SecretFinding[] {
  const found = new Map<string, Map<string, number>>();
  let section = "";
  let sectionLevel = 0;
  let fence: { char: string; length: number } | undefined;

  for (const line of markdown.split(/\r?\n/)) {
    if (fence === undefined) {
      const opening = FENCE_OPEN.exec(line);
      if (opening !== null) {
        fence = { char: opening[1][0], length: opening[1].length };
        continue;
      }
      const heading = SECTION_HEADING.exec(line);
      if (heading !== null) {
        const level = heading[1].length;
        // A deeper heading names the content more specifically; only a heading
        // at the same or shallower level replaces the section, so a
        // `## Attached files` container does not reset a `### <path>` name.
        if (level >= sectionLevel) {
          sectionLevel = level;
          const name = heading[2].trim();
          // A command heading is printed in the dialog, so a heading that
          // itself contains a match must not be quoted there.
          section = KINDS.some((kind) => kind.test(name))
            ? HIDDEN_SECTION
            : name;
        }
        continue;
      }
    } else {
      const closing = FENCE_CLOSE.exec(line);
      if (
        closing !== null &&
        closing[1][0] === fence.char &&
        closing[1].length >= fence.length
      ) {
        fence = undefined;
        continue;
      }
    }

    // Everything that reaches here is content, including a `## ` line inside
    // a file body (a Python or shell comment can hold a key) and a short fence
    // run inside a longer one.
    for (const kind of KINDS) {
      if (!kind.test(line)) {
        continue;
      }
      const byKind = found.get(section) ?? new Map<string, number>();
      byKind.set(kind.id, (byKind.get(kind.id) ?? 0) + 1);
      found.set(section, byKind);
    }
  }

  const findings: SecretFinding[] = [];
  for (const [name, byKind] of found) {
    for (const [kind, count] of byKind) {
      findings.push({ section: name, kind, count });
    }
  }
  return findings.sort(
    (a, b) =>
      a.section.localeCompare(b.section) || a.kind.localeCompare(b.kind),
  );
}

/**
 * One sentence for the confirmation dialog. Values never appear: the dialog
 * names the section and the kind, so the prompt itself cannot leak anything.
 */
export function formatSecretWarning(
  findings: SecretFinding[],
  maxSections = 3,
  action: "copied" | "written" = "copied",
): string {
  const bySection = new Map<string, string[]>();
  for (const finding of findings) {
    const name = finding.section || "the output";
    const labels = bySection.get(name) ?? [];
    const label = LABELS.get(finding.kind) ?? finding.kind;
    if (!labels.includes(label)) {
      labels.push(label);
    }
    bySection.set(name, labels);
  }

  const sections = [...bySection.entries()];
  const shown = sections
    .slice(0, maxSections)
    .map(([name, labels]) => `${name} (${labels.join(", ")})`);
  const rest = sections.length - shown.length;
  const suffix = rest > 0 ? ` and ${rest} more section(s)` : "";
  return `Possible secrets in the text about to be ${action}: ${shown.join(", ")}${suffix}. ${action === "written" ? "Write" : "Copy"} it anyway?`;
}
