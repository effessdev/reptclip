# The panel

Dock the ReptClip tab wherever it suits you: the bottom panel, the sidebar, or right below the Explorer — keeping ReptClip, your files, and the terminal all in view at the same time. The UI adapts to fit its location and takes a very minimal amount of space, especially when **Files** is turned off. To save space in the sidebar, the **Initial Context** button shortens to **Context**.

The panel consists of four kinds of controls:

**Checkboxes**

| Checkbox            | What it does                                                                                                                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **AI instructions** | Turn this on so the chatbot knows you are using ReptClip and responds accordingly.                                                                                                            |
| **Project struct**  | Includes the project root directory name and relative paths of the project files, with line counts. When off while **AI instructions** is on, the section says it was turned off by the user. |
| **Files**           | Shows the file inputs and includes the attached files in the context.                                                                                                                         |

**Text boxes**

- **Files to attach:** specify which files to include in the context — relative file paths or glob patterns to match multiple files. Syntax highlighting and suggestions are supported. Press Enter to copy only the matched files, or click **Initial Context** for the full initial context with those files attached.
- **Files to exclude (hidden by default):** specify which files to remove from the attached files. Enable it with the `reptclip.showExcludeField` setting.

**Buttons**

| Button                              | What it does                                                                                                                                                                                                                                                                                 |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Initial Context / Apply**         | Copies the project context to your clipboard (and/or the output file). The dropdown button on its left picks the contex detail mode. While a Write Block diff preview is pending, this same button changes to **Apply** and accepts the proposed changes; closing the preview discards them. |
| **Start / Stop**                    | Starts or pauses clipboard watching. While started, newly copied `block-type: read` and `block-type: write` blocks run automatically. The outline uses the same active-state border as **MCP: on**.                                                                                          |
| **↶ (counterclockwise arrow icon)** | Undoes the last applied Write Block (supports up to the last 10 Write Blocks).                                                                                                                                                                                                               |
| **↷ (clockwise arrow icon)**        | Redoes the last undone Write Block.                                                                                                                                                                                                                                                          |

**Status** — displays status messages and errors beside the buttons, like the number of files attached or in the project info, rough token counts, and more.
