# About this project (ReptClip)

ReptClip is a Visual Studio Code extension that helps users share project context with chatbots and apply chatbot-generated changes to their workspace. It generates clean Markdown context from project files and supports executing structured read and edit blocks directly from the clipboard.

Installing the extension adds a **ReptClip** tab to the bottom panel in VS Code. When the user clicks the "Initial Context" button, ReptClip copies the initial context to the clipboard. By default, it contains:

1. **AI instructions**: Rules the chatbot must follow.
2. **Project info**: A list of the relative paths to all unignored files, along with a raw line count.

Then, the user pastes this initial context into their chatbot, types the prompt, and hits Send. The chatbot will output a single code block and ask the user to copy that block and click the "Execute Block" button. The chatbot knows it should do this because the AI instructions section (defined in `ai-instructions.md`) explicitly asks it to.

Then, the user can copy the code block and click **Execute Block**. There are two types of blocks:

1. **Read Blocks (start with `block-type: read`)**: Read files fully or partially and perform searches.
2. **Edit Blocks (start with `block-type: write`)**: Edit, create, delete, move, or rename files.

Clicking Execute will execute whatever that block was meant to do and write the output back to the clipboard. The user can paste it back into the chatbot to continue to the next task.

## Important note

This is the source code for ReptClip, and I'm using ReptClip to develop ReptClip itself. Therefore, you should follow the AI instructions provided by ReptClip rather than those in this project, as the latter may not reflect the latest version.
