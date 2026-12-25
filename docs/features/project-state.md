# Persisting project state: the .reptclip folder

## Initialization

**Run "ReptClip: Initialize Project" from the command palette to turn this on.** It creates a `.reptclip` folder in your project root and adds it to `.gitignore`. The first Write Block you apply in a project also creates the folder automatically.

## Stored files

Once initialized, this folder stores exactly three files — your UI state and project state, project-wise:

- `ui-state.json`: the panel's checkboxes, context detail mode and file patterns
- `last-applied.json`: the hash of the last applied diff (the "already applied" guard)
- `undo-redo.json`: the undo/redo checkpoint stacks

So, everything is right where you left it when you come back.

## Notes and disabling

A few things to know:

- The folder is hidden from the chatbot, just like `.git`: never read into context, never touched by a write block.
- If you don't initialize, your settings still work during the session, but nothing is saved, and you lose undo/redo history as soon as VS Code reloads.
- To disable this entirely, turn off `reptclip.storeProjectState`. Simply not initializing the project has the same effect — this setting is for when you already have a `.reptclip` folder in your project and want to make sure ReptClip never touches it.
