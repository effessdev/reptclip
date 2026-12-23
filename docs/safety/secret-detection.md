# Secret detection: text that looks like a secret asks before it is copied

Context and `block-type: read` results are built from your project, and the clipboard is how they reach a chat. Before that copy, ReptClip scans the text it is about to send for common credential shapes: private-key blocks, AWS/GitHub/Slack/Stripe/Google/OpenAI-style tokens, JWTs and bearer tokens, connection URLs with a password, and `KEY=…` / `password: "…"` assignments whose value looks real.

If something matches, a dialog names the file and the kind of secret (never the value) and asks before copying. **Cancel** leaves the clipboard and the output file untouched. The prompt covers both destinations: the clipboard and a file written with `reptclip.outputFile`. Placeholders such as `your-key`, `${TOKEN}` and `changeme` are ignored. `reptclip.warnOnSecrets` turns the prompt off entirely for the user; a value supplied by a workspace can turn it on but never off.

The scan does not trust the fences to decide whether to look: every line is checked except a real section heading and the fence lines themselves, so an unbalanced fence in a custom AI instructions example cannot hide the file bodies after it. A `## comment` line inside a file body is content, not a heading, and is checked like any other line. Fences only decide which section a match is reported under; if that state is wrong, the match is still reported, under the previous section.

The scan is a heuristic, not a guarantee: it knows the shapes listed above, and a credential in an unusual format can still pass. It also errs toward silence: an unquoted YAML value (`password: abcd1234efgh5678`) and a bearer token without a digit are not flagged, and only values with a digit are treated as secrets.
