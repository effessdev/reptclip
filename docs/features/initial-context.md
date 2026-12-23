# Generating the initial context

The generated context has the following sections, each of which can be toggled ON or OFF from the panel:

- **AI instructions:**
  - **AI instructions from ReptClip:** defines how to generate Read and Write blocks and other ReptClip tool-specific info. It also explains the **Project struct** listing when that section is on, and how to use skills (under `### Using skills`) when the project has any.
  - **AI instructions from the user:** added via the `reptclip.additionalAiInstructions` setting.
  - Project-specific instructions from `REPTCLIP.md`, when present.
    `REPTCLIP.md` supports `@path/to/file.md` references relative to the project root. Each referenced file is subject to the same ignore, path, size, and text-safety checks; references in code are left as-is.
  - Skills found in `.agent/skills/<name>/SKILL.md`, when present.
- **Project struct:**
  1. The project root directory name.
  2. A list of the relative file paths of all un-ignored files in the project.
- **Attached files:** along with their relative paths.

Unchecking the **AI instructions** checkbox removes the whole `# AI instructions` section from the initial context, including `REPTCLIP.md` and skills. If **Project struct** is also off, its section is omitted; if **Project struct** is off while **AI instructions** is on, `# Project structure` remains and says `Turned off by the user.` instead of listing project files. Unchecking **Files** hides the text areas to attach files and also ensures no files are attached. The explanation of the file listing normally lives in AI instructions; with AI instructions off, or replaced by `reptclip.aiInstructions`, it stays under `## Un-ignored files in the project`.

Example generated context when all sections are enabled and only `AGENTS.md` is attached:

````markdown
# Initial context

## AI instructions

### AI instructions from ReptClip

[Skipped here due to large length]
[It will be included in the actual context]

### AI instructions from the user

[Content of `reptclip.additionalAiInstructions`]
[Shown only when the setting is not empty]

### Project specific instructions from user

These are instructions specific to this project only, specified by the user. The content comes from REPTCLIP.md, with headings lowered to preserve the hierarchy.

[Content of REPTCLIP.md]

### Skills

[A list of skills]

## Project structure

### Project root directory name

reptclip

### Un-ignored files in the project

```
.gitignore (12)
AGENTS.md (9)
media/icon.png
src/main.py (387)
```

## Attached files

### AGENTS.md

```
Do not make mistakes.
```

# Prompt
````

You can type your prompt in the `# Prompt` section.

To view the full contents of the "AI instructions" section, see `src/core/context/ai-instructions.md`.
