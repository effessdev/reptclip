// SPDX-FileCopyrightText: 2026 Faseeh Zaman F S <effessdev@gmail.com> (github.com/effessdev)
// SPDX-License-Identifier: GPL-3.0-only

/**
 * "Connect AI tool": the guided setup. Desktop apps get their config written
 * for them; websites, which run in the cloud, are walked through a public link.
 */

import { execFile } from "child_process";
import * as os from "os";
import * as vscode from "vscode";
import {
  addServerToConfigs,
  findConfigFiles,
  tunnelHost,
  type ClientApp,
} from "../../core/mcp/clientConfig";
import { copyToClipboard } from "../clipboard";

/** What the running server looks like to a client. */
export interface ConnectionInfo {
  url: string;
  token: string;
  /** Missing when the stdio bridge could not be installed. */
  bridgePath?: string;
}

const settings = () => vscode.workspace.getConfiguration("reptclip.mcp");

const save = (name: string, value: unknown) =>
  settings().update(name, value, vscode.ConfigurationTarget.Global);

/** The bridge uses the built-in `fetch`, which needs Node 18 or newer. */
function hasUsableNode(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile("node", ["--version"], (error, stdout) => {
      const major = Number(/^v(\d+)\./.exec(stdout.trim())?.[1]);
      resolve(!error && major >= 18);
    });
  });
}

async function connectDesktopApp(
  app: ClientApp,
  label: string,
  info: ConnectionInfo,
  copyConfig: () => Promise<void>,
): Promise<void> {
  const offerCopy = async (problem: string) => {
    const copy = "Copy config instead";
    if ((await vscode.window.showWarningMessage(problem, copy)) === copy) {
      await copyConfig();
    }
  };

  // In WSL, SSH or a container the extension cannot see the app's files.
  if (vscode.env.remoteName) {
    return offerCopy(
      `ReptClip: this window is remote, so ${label} has to be set up by hand.`,
    );
  }
  const files = await findConfigFiles(app, {
    platform: process.platform,
    home: os.homedir(),
    env: process.env,
  });
  if (files.length === 0) {
    return offerCopy(
      `ReptClip: ${label} was not found. Install it, open it once, then try again.`,
    );
  }
  // Claude Desktop starts the bridge with Node; Cursor talks HTTP itself.
  const usesBridge = app === "claude-desktop";
  if (usesBridge && !(await hasUsableNode())) {
    return offerCopy(
      `ReptClip: ${label} needs Node.js 18 or newer. Install it from nodejs.org, restart VS Code and try again.`,
    );
  }

  const bridgePath = info.bridgePath;
  if (usesBridge && !bridgePath) {
    return offerCopy(
      `ReptClip: the connection helper for ${label} could not be installed. Copy the HTTP config instead.`,
    );
  }

  const always = "Connect and start automatically";
  const once = "Just connect";
  const choice = await vscode.window.showInformationMessage(
    `Add ReptClip to ${label}?`,
    {
      modal: true,
      detail: `This edits:\n${files.join("\n")}\n\nYour other settings are kept and a backup is made. "Start automatically" turns the MCP server on whenever VS Code opens a folder.`,
    },
    always,
    once,
  );
  if (!choice) {
    return;
  }

  const entry = usesBridge
    ? {
        command: "node",
        args: [bridgePath!],
        env: { REPTCLIP_MCP_URL: info.url, REPTCLIP_MCP_TOKEN: info.token },
      }
    : { url: info.url, headers: { Authorization: `Bearer ${info.token}` } };
  try {
    await addServerToConfigs(files, entry);
  } catch (err) {
    return offerCopy(
      `ReptClip: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (choice === always) {
    await save("autoStart", true);
  }
  void vscode.window.showInformationMessage(
    `ReptClip: done. Quit ${label} completely, open it again, and ask it to "list my project files with reptclip".`,
  );
}

interface WebApp {
  label: string;
  /** Page where the user adds the server. */
  page: string;
  steps: string;
}

const CLAUDE_WEB: WebApp = {
  label: "claude.ai",
  page: "https://claude.ai/customize/connectors",
  steps:
    "Add custom connector → paste as the URL → authentication: No sign-in → Add",
};

const CHATGPT_WEB: WebApp = {
  label: "ChatGPT",
  page: "https://chatgpt.com/plugins",
  steps:
    "Add custom MCP server → paste as Server URL → Authentication: No authentication → create",
};

/** Tunnel hostnames change between runs, so old ones are dropped. */
const TUNNEL_DOMAINS = [".devtunnels.ms", ".trycloudflare.com"];

/**
 * Web apps run on the internet and cannot reach this computer. VS Code's own
 * port forwarding provides the public address, so nothing has to be installed.
 * Making the port public stays a manual step on purpose.
 */
async function connectWebApp(app: WebApp, info: ConnectionInfo): Promise<void> {
  const proceed = "Continue";
  const choice = await vscode.window.showWarningMessage(
    `Connect ${app.label}?`,
    {
      modal: true,
      detail:
        "A website can only reach your project through a public link. Anyone who gets the link can use it, so keep it private and stop forwarding the port when you finish.\n\nVS Code creates the link for you (it may ask you to sign in to GitHub).",
    },
    proceed,
  );
  if (choice !== proceed) {
    return;
  }

  const { port, origin } = new URL(info.url);
  // The Ports view is built in; if a fork of VS Code lacks it, the input box
  // below still accepts an address from any other tunnel.
  await vscode.commands
    .executeCommand("~remote.forwardedPorts.focus")
    .then(undefined, () => undefined);
  const address = await vscode.window.showInputBox({
    title: `Connect ${app.label}`,
    prompt: `In the Ports tab below: Forward a Port → ${port} → right-click it → Port Visibility → Public. Then paste the Forwarded Address here`,
    placeHolder: `https://….devtunnels.ms (or any https tunnel to ${origin})`,
    ignoreFocusOut: true,
    validateInput: (value) =>
      !value || tunnelHost(value) ? undefined : "Paste the full https address",
  });
  const host = address ? tunnelHost(address) : undefined;
  if (!host) {
    return;
  }

  const hosts = settings().get<string[]>("allowedHosts", []);
  if (!hosts.includes(host)) {
    await save("allowedHosts", [
      ...hosts.filter(
        (name) => !TUNNEL_DOMAINS.some((domain) => name.endsWith(domain)),
      ),
      host,
    ]);
  }
  await save("allowTokenInUrl", true);
  await copyToClipboard(`https://${host}/mcp/${info.token}`);

  const open = `Open ${app.label}`;
  const next = await vscode.window.showInformationMessage(
    `Link copied. In ${app.label}: ${app.steps}.`,
    open,
  );
  if (next === open) {
    await vscode.env.openExternal(vscode.Uri.parse(app.page));
  }
}

/**
 * Editing is off by default, which leaves the AI with read-only tools. Ask once
 * here so "edit/delete" works without hunting for a setting. Every change still
 * opens as a diff that the user approves.
 */
async function askAboutEditing(): Promise<void> {
  if (settings().get<boolean>("allowWrites", false)) {
    return;
  }
  const allow = "Allow editing (I approve each change)";
  const readOnly = "Read only";
  const choice = await vscode.window.showQuickPick([allow, readOnly], {
    placeHolder: "Should the AI be able to edit, create and delete files?",
  });
  if (choice === allow) {
    await save("allowWrites", true);
    // "I approve each change" must hold even if approval was switched off.
    await save("requireApproval", true);
  }
}

/** Asks which tool to connect and sets it up. */
export async function connectTool(
  info: ConnectionInfo,
  copyConfig: () => Promise<void>,
): Promise<void> {
  const tools: Record<string, () => Promise<void>> = {
    "Claude website (nothing to install)": () =>
      connectWebApp(CLAUDE_WEB, info),
    "ChatGPT website (nothing to install)": () =>
      connectWebApp(CHATGPT_WEB, info),
    "Claude Desktop app": () =>
      connectDesktopApp("claude-desktop", "Claude Desktop", info, copyConfig),
    // "Cursor app": () => connectDesktopApp("cursor", "Cursor", info, copyConfig),
    "Another tool (copy config)": copyConfig,
  };
  const picked = await vscode.window.showQuickPick(Object.keys(tools), {
    placeHolder: "Which AI tool do you want to connect?",
  });
  if (!picked) {
    return;
  }
  await askAboutEditing();
  await tools[picked]();
}
