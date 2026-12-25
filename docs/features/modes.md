# Context detail modes

## Available modes

The small dropdown button on the left of **Initial Context** sets how much the chatbot is encouraged to read per round. It shows the current mode as a letter: **S**, **N** or **L**.

| Mode       | What it does                                                                                                                                                                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Strict** | Minimal Read Blocks. The chatbot reads only files that clearly match the task, uses `cat` only for files up to 50 lines, and splits a task when its Write Block would reach about 200 lines. Higher accuracy, more copy-paste rounds.                                    |
| **Normal** | The default. Standard Read Blocks that balance accuracy and copy-paste rounds. Files up to 250 lines are read with `cat`, and a task is split when its Write Block would reach about 500 lines.                                                                          |
| **Lazy**   | Broader Read Blocks. The chatbot reads every file that might be related with `cat` (up to 1000 lines each) and splits a task only when its Write Block would reach about 1000 lines. Fewer copy-paste rounds, but the chatbot may lose focus on long chats or big tasks. |

## How modes affect initial context

The mode changes two things in the initial context:

- **The `## Workflow` section of AI instructions.** It is a numbered list of steps that is the same in every mode, except for two thresholds: when to split a task (about 200, 500 or 1000 lines of Write Block for Strict, Normal and Lazy) and how long a file may be and still be read fully with `cat` (50, 250 or 1000 lines). The rest of the built-in AI instructions is identical in every mode. If you replace the built-in instructions with `reptclip.aiInstructions`, there is no built-in Workflow, so the mode has no effect on it.
- **The file listing limit.** When the **Un-ignored files in the project** listing is estimated to exceed the limit, it collapses to the entries directly in the project root, with folders shown as `<name>/ (<file count>)`. Strict and Normal use `reptclip.fileListTokenLimit` (default 1000 tokens). Lazy uses `reptclip.lazyModeFileListTokenLimit` (default 5000 tokens), so larger projects keep their full listing.

## Persistence and exceptions

The chosen mode is saved per project in `.reptclip/ui-state.json` together with the other panel settings, and restored when you come back. For a project with no saved state, `reptclip.defaultRunMode` decides the starting mode. Pressing Enter in the attach field copies only the matched files, so it ignores the mode.
