# Secret detection

Before copying context or `block-type: read` results to the clipboard (or writing them to `reptclip.outputFile`), ReptClip scans the output for text that looks like a credential.

## What is scanned

The scanner checks for common credential patterns:

- Private-key blocks
- Cloud and API tokens (AWS, GitHub, Slack, Stripe, Google, and OpenAI-style formats)
- JWTs and bearer tokens
- Connection URLs containing a password
- Assignments such as `KEY=…` or `password: "…"` with realistic-looking values

Placeholder values—such as `your-key`, `${TOKEN}`, and `changeme`—are ignored.

## When a match is found

A confirmation dialog displays the **file name** and the **kind of secret** (never the value itself). Choosing **Cancel** leaves both the clipboard and the output file untouched.

You can control this prompt with `reptclip.warnOnSecrets`:

- **User settings:** Can turn the prompt off entirely.
- **Workspace settings:** Can turn the prompt on, but can never turn it off.

## How fence tracking works

The scanner does not rely on Markdown code fences to decide what to check. Every line is scanned except real section headings and the fence lines themselves, so an unbalanced fence inside custom AI instructions cannot hide subsequent file bodies.

- A `## comment` line inside a file body is treated as content and scanned normally.
- Fences are only used to determine which section name to report for a match. If fence state falls out of sync, the match is still reported under the previous section.

## Limitations

Secret detection is a heuristic, not a guarantee:

- Credentials in unusual formats may not be detected.
- Detection errs toward silence to reduce false positives: unquoted YAML values (such as `password: abcd1234efgh5678`) and bearer tokens without a digit are not flagged, and only values containing a digit are treated as secrets.
