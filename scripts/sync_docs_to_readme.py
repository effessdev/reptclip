from __future__ import annotations

from pathlib import Path
import re
import sys

MARKER = "<!-- START_REPTCLIP_DOCUMENTATION -->"


def extract_nav_paths(mkdocs_text: str) -> list[str]:
    paths: list[str] = []
    in_nav = False
    nav_indent = 0

    for line in mkdocs_text.splitlines():
        stripped = line.lstrip(" ")
        indent = len(line) - len(stripped)

        if not in_nav:
            if re.match(r"^nav\s*:\s*$", line):
                in_nav = True
                nav_indent = indent
            continue

        if stripped and not stripped.startswith("#") and indent <= nav_indent:
            break

        match = re.match(r"^\s*-\s*(?:[^:\n]+:\s*)?(\S+\.md)\s*(?:#.*)?$", line)
        if match:
            paths.append(match.group(1))

    return paths


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    mkdocs_path = root / "mkdocs.yml"
    docs_dir = root / "docs"
    readme_path = root / "README.md"

    mkdocs_text = mkdocs_path.read_text(encoding="utf-8")
    nav_paths = extract_nav_paths(mkdocs_text)

    ordered_files: list[Path] = [docs_dir / "index.md"]
    for rel_path in nav_paths:
        doc_path = docs_dir / rel_path
        if doc_path != docs_dir / "index.md" and doc_path not in ordered_files:
            ordered_files.append(doc_path)

    sections: list[str] = []
    for doc_path in ordered_files:
        if not doc_path.exists():
            print(f"Missing doc file: {doc_path}", file=sys.stderr)
            return 1
        sections.append(doc_path.read_text(encoding="utf-8").strip())

    readme_text = readme_path.read_text(encoding="utf-8")
    marker_idx = readme_text.find(MARKER)
    if marker_idx == -1:
        print(f"Marker not found in {readme_path}: {MARKER}", file=sys.stderr)
        return 1

    prefix = readme_text[: marker_idx + len(MARKER)]
    body = "\n\n".join(sections)
    updated_readme = f"{prefix}\n\n{body}\n"

    readme_path.write_text(updated_readme, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())