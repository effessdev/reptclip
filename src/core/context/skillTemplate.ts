// SPDX-License-Identifier: GPL-3.0-only

export function validateSkillName(name: string): string | undefined {
  const trimmed = name.trim();
  if (!trimmed) {
    return "Enter a skill name.";
  }
  if (trimmed === "." || trimmed === "..") {
    return "The skill name cannot be . or ..";
  }
  if (/[/\\<>:"|?*\u0000-\u001f]/.test(trimmed)) {
    return "The skill name cannot contain /, \\, or reserved filename characters.";
  }
  return undefined;
}

export function buildSkillTemplate(name: string): string {
  return `---
name: ${name}
description: Describe when this skill applies.
---

# ${name}

Add instructions for this skill.
`;
}
