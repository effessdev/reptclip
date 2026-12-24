# Generating the initial context

The generated context has the following sections:

- **AI instructions:**
  - **AI instructions from ReptClip:** defines how to generate Read and Write blocks and other ReptClip tool-specific info. It also explains the "Project structure" section and how to use skills.
  - **AI instructions from the user:** added via the `reptclip.additionalAiInstructions` setting. Omitted when that setting is empty. Headings are lowered to preserve hirearchy.
  - **Project-specific instructions from user:** Content of `REPTCLIP.md`, when present. `REPTCLIP.md` supports `@path/to/file.md` references relative to the project root. Headings are lowered to preserve hirearchy.
  - **Skills:** Skills found in `.agent/skills/<name>/SKILL.md`.
- **Project struct:**
  1. The project root directory name.
  2. A list of the relative file paths of all un-ignored files in the project.
- **Attached files:** along with their relative paths.

Example generated context:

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
