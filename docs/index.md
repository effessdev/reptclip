# Getting started

Installing the extension adds a **ReptClip** tab to the bottom panel in VS Code.

## Step 1: Click the "Initial Context" button

This copies the initial context to the clipboard, and automatically starts watching the clipboard. By default, the initial context contains:

1. **AI instructions**: Rules the chatbot must follow.
2. **Project structure**: The project root directory name and relative file paths.

## Step 2: Paste it into your chatbot, type the prompt, and hit Send

The chatbot will give you a single code block.

## Step 3: Run the code block

There are two types of blocks:

1. **Read Blocks (starts with `block-type: read`)**: Reads files fully or partially and perform searches.
2. **Write Blocks (starts with `block-type: write`)**: To Edit, create, delete, move, or rename files.

Copy the code block to run it. ReptClip will automatically read it from the clipboard, runs it, and puts the output back to the clipboard. Paste it back to continue chatting.

Write Blocks can be reviewed and modified before applying, and Undo and Redo are available for applied changes. Click **Stop** to pause clipboard watching.

## Step 4: ReptClip Paste Assist (Optional, Highly Recommended)

[ReptClip Paste Assist](https://github.com/effessdev/reptclip-paste-assist) browser extension detects ReptClip output on your clipboard and automatically pastes and submits it on supported chatbot sites.

Before:

1. Copy the code block
2. Click the message box
3. Press Ctrl+V
4. Press Enter

After:

1. Copy the code block

No extra configuration required, just installing is enough.

## Official documentation website

If you are reading this from the README, please go to [effessdev.github.io/reptclip](https://effessdev.github.io/reptclip/) for a much better experience.
