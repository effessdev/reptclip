# Customizing the instructions

Three sources let you feed your own instructions into the context: a `REPTCLIP.md` file, skills, and a VS Code setting.

## Project instructions via REPTCLIP.md

Create a `REPTCLIP.md` file in the project root to include persistent project instructions in the generated initial context. ReptClip adds the file under `## Project specific instructions from user` inside `# AI instructions`, with all headings normalized to preserve the hierarchy. Nested `REPTCLIP.md` files are not included.

This feature is enabled by default with `reptclip.includeProjectInstructions`. It requires the **AI instructions** checkbox to be enabled — with AI instructions off, the `REPTCLIP.md` section is omitted.

To create it quickly, run **ReptClip: Create REPTCLIP.md** from the Command Palette. ReptClip creates `REPTCLIP.md` in the project root with the project directory name as a level-one heading and a placeholder instruction. Running the command when `REPTCLIP.md` already exists opens the existing file instead of overwriting it.

## Skills via .agent/skills

A skill is a reusable set of instructions the chatbot reads only when the task needs it. Create one folder per skill, each with a `SKILL.md`:

```
.agent/skills/release-notes/SKILL.md
```

```markdown
---
name: release-notes
description: Use when writing a changelog entry or release notes.
---

# Release notes

Steps and conventions the chatbot should follow...
```

The initial context lists each skill under `## Skills` inside `# AI instructions`. The section shows the name, applicable description and `SKILL.md` path for each skill. How to use them is explained once, under `# Using skills` in the AI instructions from ReptClip, which tells the chatbot to read a matching skill with `cat` before starting, follow it, and not read skills that do not apply. That subsection appears only when the project has skills. If `reptclip.aiInstructions` replaces the built-in instructions, the explanation stays in the Skills section itself. The body of `SKILL.md` is not included in the initial context.

- `name` and `description` are optional. A missing `name` falls back to the folder name, and a missing `description` to the first line of text in the file. Long descriptions are shortened to 400 characters.
- Only `.agent/skills/<name>/SKILL.md` is recognized. Other files in a skill folder are not listed, but the chatbot can read them like any other un-ignored file.
- Skills excluded by `.gitignore` or `.reptclipignore` are never listed, and the chatbot cannot read them.
- Skills are listed only when **AI instructions** is enabled. The instruction for reading them is added only when the project has skills, so projects without skills add nothing to the context.

This feature is enabled by default with `reptclip.includeSkills`.

To create a skill quickly, run **ReptClip: Create Skill** from the Command Palette. Enter a folder name, and ReptClip creates `.agent/skills/<name>/SKILL.md` with placeholder frontmatter and instructions, then opens it for editing. Running the command with an existing skill name opens the existing file instead of overwriting it.

## Your own AI instructions

Set `reptclip.additionalAiInstructions` in VS Code settings to append your own Markdown under `## AI instructions from the user`, inside `# AI instructions`. Leave the setting empty to omit that subsection. (To replace the built-in instructions entirely instead of appending, use `reptclip.aiInstructions`.)

ReptClip lowers all headings outside code fences until the highest heading is level 3. If the additional instructions contain at least one level 1 ATX heading (`# Heading`), ReptClip lowers every heading outside code fences by one level before adding it to the context. For example, `# Rules` becomes `## Rules` and `## Details` becomes `# Details`. Headings already inside code fences are unchanged.

This custom section is omitted when the **AI instructions** checkbox is disabled.
