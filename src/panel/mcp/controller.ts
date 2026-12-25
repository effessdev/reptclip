// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * Lifecycle of the MCP server inside VS Code: start/stop commands, the secret
 * token, and the client configuration the user copies.
 *
 * The server is off until the user starts it (or sets
 * `reptclip.mcp.autoStart`), and it serves exactly one workspace folder.
 */

import * as crypto from "crypto";
import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import { startMcpServer, type McpServer } from "../../core/mcp/httpServer";
import { createToolHost } from "../../core/mcp/tools";
import { copyPlainToClipboard } from "../clipboard";
import { createBackend, type PanelLink } from "./backend";
import { connectTool } from "./connect";

/** Key in VS Code's encrypted secret storage. */
const TOKEN_KEY = "reptclip.mcp.token";
export const DEFAULT_PORT = 39277;

/** Settings that only take effect when the server is (re)started. */
const RESTART_SETTINGS = [
  "port",
  "allowedHosts",
  "allowedOrigins",
  "allowTokenInUrl",
];

const settings = () => vscode.workspace.getConfiguration("reptclip.mcp");

export class McpController implements vscode.Disposable {
  private server: McpServer | undefined;
  private rootDir: string | undefined;
  /** Folder whose server is still starting; it can be closed meanwhile. */
  private starting: string | undefined;
  private bridgeReady = false;
  private statusBarItem: vscode.StatusBarItem | undefined;
  /** Start/stop requests run one at a time so two clicks cannot race. */
  private queue: Promise<unknown> = Promise.resolve();
  private readonly disposables: vscode.Disposable[] = [];

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly panel: PanelLink,
  ) {}

  register(): void {
    const command = (name: string, run: () => unknown) =>
      vscode.commands.registerCommand(`reptclip.mcp.${name}`, run);
    this.statusBarItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      90,
    );
    this.statusBarItem.command = "reptclip.mcp.menu";
    this.disposables.push(this.statusBarItem);
    this.disposables.push(
      command("menu", () => this.showMenu()),
      command("start", () => this.start()),
      command("stop", () => this.stop()),
      command("connect", () => this.connect()),
      command("copyConfig", () => this.copyConfig()),
      command("resetToken", () => this.resetToken()),
      // Never keep serving a folder the user has closed.
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        const target = this.rootDir ?? this.starting;
        const open = vscode.workspace.workspaceFolders?.some(
          (folder) => folder.uri.fsPath === target,
        );
        if (target !== undefined && !open) {
          void this.stop();
        }
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        const changed = RESTART_SETTINGS.some((name) =>
          event.affectsConfiguration(`reptclip.mcp.${name}`),
        );
        if (changed && this.isRunning()) {
          void this.restart();
        }
      }),
    );
    this.updateStatusBar();
    this.statusBarItem.show();
    if (settings().get<boolean>("autoStart", false)) {
      void this.start(true);
    }
  }

  isRunning(): boolean {
    return this.server !== undefined;
  }

  toggle(): Promise<void> {
    return this.isRunning() ? this.stop() : this.start();
  }

  /** `quiet` is for auto-start: no folder picker and no success message. */
  start(quiet = false): Promise<void> {
    return this.enqueue(async () => {
      if (this.server) {
        return;
      }
      const rootDir = await this.pickFolder(quiet);
      if (rootDir) {
        await this.listen(rootDir);
      }
    });
  }

  stop(): Promise<void> {
    return this.enqueue(async () => {
      const server = this.server;
      this.server = undefined;
      await server?.close();
      this.notify();
    });
  }

  dispose(): void {
    void this.stop();
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
  }

  private restart(): Promise<void> {
    return this.enqueue(async () => {
      if (!this.server || !this.rootDir) {
        return;
      }
      await this.server.close();
      this.server = undefined;
      await this.listen(this.rootDir);
    });
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private notify(): void {
    this.updateStatusBar();
  }

  private updateStatusBar(): void {
    if (!this.statusBarItem) {
      return;
    }
    const running = this.isRunning();
    this.statusBarItem.text = `$(plug) MCP: ${running ? "on" : "off"}`;
    this.statusBarItem.tooltip = running
      ? "ReptClip MCP is on. Click to manage the server and AI tool connection."
      : "ReptClip MCP is off. Click to manage the server and AI tool connection.";
  }

  private async showMenu(): Promise<void> {
    const actions = [
      { label: "Turn MCP on", action: "start" },
      { label: "Turn MCP off", action: "stop" },
      { label: "Connect AI tool", action: "connect" },
      { label: "Reset access token", action: "resetToken" },
    ] as const;
    const selected = await vscode.window.showQuickPick(actions, {
      placeHolder: `ReptClip MCP is ${this.isRunning() ? "on" : "off"}`,
    });
    if (!selected) {
      return;
    }
    switch (selected.action) {
      case "start":
        await this.start();
        return;
      case "stop":
        await this.stop();
        return;
      case "connect":
        await this.connect();
        return;
      case "resetToken":
        await this.resetToken();
        return;
    }
  }

  private async pickFolder(quiet: boolean): Promise<string | undefined> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    if (folders.length === 0) {
      if (!quiet) {
        void vscode.window.showWarningMessage(
          "ReptClip: open a folder before starting the MCP server.",
        );
      }
      return undefined;
    }
    if (folders.length === 1 || quiet) {
      return folders[0].uri.fsPath;
    }
    const picked = await vscode.window.showWorkspaceFolderPick({
      placeHolder: "Which folder should MCP clients work on?",
    });
    return picked?.uri.fsPath;
  }

  private async token(): Promise<string> {
    let token = await this.context.secrets.get(TOKEN_KEY);
    if (!token) {
      token = crypto.randomBytes(32).toString("base64url");
      await this.context.secrets.store(TOKEN_KEY, token);
    }
    return token;
  }

  /** Where the stdio bridge is copied: a path that survives extension updates. */
  private bridgePath(): string {
    return path.join(this.context.globalStorageUri.fsPath, "mcp-stdio.js");
  }

  private async listen(rootDir: string): Promise<void> {
    const config = settings();
    const port = config.get<number>("port", DEFAULT_PORT);
    this.starting = rootDir;
    try {
      const version = String(this.context.extension.packageJSON.version);
      this.server = await startMcpServer({
        host: createToolHost(createBackend(rootDir, this.panel), version),
        token: await this.token(),
        port,
        allowedHosts: config.get<string[]>("allowedHosts", []),
        allowedOrigins: config.get<string[]>("allowedOrigins", []),
        allowTokenInUrl: config.get<boolean>("allowTokenInUrl", false),
      });
    } catch (err) {
      // No automatic fallback port: clients would silently reach whichever
      // window holds the configured one, possibly a different project.
      const busy = (err as NodeJS.ErrnoException).code === "EADDRINUSE";
      const reason = busy
        ? `port ${port} is in use (another VS Code window?). Stop that server or change reptclip.mcp.port.`
        : err instanceof Error
          ? err.message
          : String(err);
      void vscode.window.showWarningMessage(
        `ReptClip: MCP server not started: ${reason}`,
      );
      this.starting = undefined;
      this.notify();
      return;
    }
    this.starting = undefined;
    // The folder may have been closed while the server was starting.
    const stillOpen = vscode.workspace.workspaceFolders?.some(
      (folder) => folder.uri.fsPath === rootDir,
    );
    if (!stillOpen) {
      const server = this.server;
      this.server = undefined;
      await server?.close();
      this.notify();
      return;
    }
    this.rootDir = rootDir;
    await this.installBridge();
    this.notify();
  }

  private async installBridge(): Promise<void> {
    this.bridgeReady = false;
    try {
      await fs.mkdir(path.dirname(this.bridgePath()), { recursive: true });
      await fs.copyFile(
        path.join(this.context.extensionUri.fsPath, "dist", "mcp-stdio.js"),
        this.bridgePath(),
      );
      this.bridgeReady = true;
    } catch (err) {
      // HTTP clients still work without it.
      console.warn("ReptClip MCP: could not install the stdio bridge.", err);
    }
  }

  async resetToken(): Promise<void> {
    const reset = "Reset access token";
    const choice = await vscode.window.showWarningMessage(
      "Reset the MCP access token?",
      {
        modal: true,
        detail:
          "This resets ReptClip's token only; it does not change settings in your AI tools. Existing MCP URLs and configs will stop working. After resetting, manually update the ReptClip URL or config in each AI tool and chatbot connector you have set up.",
      },
      reset,
    );
    if (choice !== reset) {
      return;
    }

    await this.context.secrets.delete(TOKEN_KEY);
    await this.restart();
    void vscode.window.showInformationMessage(
      "ReptClip: MCP token replaced. Update your MCP clients with the new config.",
    );
  }

  /** Starts the server if needed, then runs the guided setup. */
  async connect(): Promise<void> {
    await this.start(true);
    if (!this.server) {
      void vscode.window.showWarningMessage(
        "ReptClip: open a folder before connecting an AI tool.",
      );
      return;
    }
    await connectTool(
      {
        url: this.server.url,
        token: await this.token(),
        bridgePath: this.bridgeReady ? this.bridgePath() : undefined,
      },
      () => this.copyConfig(),
    );
  }

  private async copyConfig(): Promise<void> {
    if (!this.server) {
      void vscode.window.showWarningMessage(
        "ReptClip: start the MCP server first.",
      );
      return;
    }
    const token = await this.token();
    const url = this.server.url;
    const choices: Record<string, () => string> = {};
    const entry = (value: object) => () =>
      JSON.stringify({ mcpServers: { reptclip: value } }, null, 2);
    if (this.bridgeReady) {
      choices["Stdio (desktop apps that start a program)"] = entry({
        command: "node",
        args: [this.bridgePath()],
        env: { REPTCLIP_MCP_URL: url, REPTCLIP_MCP_TOKEN: token },
      });
    }
    choices["HTTP (editors and tools that accept a URL)"] = entry({
      type: "http",
      url,
      headers: { Authorization: `Bearer ${token}` },
    });
    if (settings().get<boolean>("allowTokenInUrl", false)) {
      choices["URL containing the token (web apps via a tunnel)"] = () =>
        `${url}/${token}`;
    }
    const picked = await vscode.window.showQuickPick(Object.keys(choices), {
      placeHolder: "Which kind of MCP client? The result contains your token.",
    });
    if (picked) {
      await copyPlainToClipboard(choices[picked]());
      void vscode.window.showInformationMessage(
        "ReptClip: MCP config copied. It contains a secret token, so do not share it.",
      );
    }
  }
}
