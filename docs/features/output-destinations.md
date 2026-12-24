# Writing output to a file

Specify a relative or absolute path in `reptclip.outputFile` (for example, `out.md`) to write generated output to a file. An empty value disables file output.

- **Path resolution:** Relative paths resolve against the workspace root.
- **Security restriction:** A path outside the workspace is honored only when configured in user settings; a workspace setting can only write inside the project.
- **File-only output:** `reptclip.copyToClipboard` is enabled by default. Turn it off if you want output written exclusively to the file instead of also copying it to the clipboard.
