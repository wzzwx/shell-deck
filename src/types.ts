export type ShellType = "powershell" | "cmd" | "gitbash";

export interface GroupNode {
  type: "group";
  id: string;
  name: string;
  children: TreeNode[];
}

export interface TerminalNode {
  type: "terminal";
  id: string;
  name: string;
  cwd: string;
}

export interface ShellPaths {
  powershell: string | null;
  cmd: string | null;
  gitbash: string | null;
}

export interface AppSettings {
  defaultShell: ShellType;
  autoOpenFirstTerminal: boolean;
  scrollback: number;
  fontSize: number;
  backgroundImage: string | null;
  backgroundOpacity: number;
  windowOpacity: number;
  terminalBrightness: number;
  shellPaths: ShellPaths;
}

export type TreeNode = GroupNode | TerminalNode;

export interface AppConfig {
  version: number;
  nodes: TreeNode[];
  expanded: string[];
  sidebarWidth: number;
  settings: AppSettings;
}

export interface SessionCreated {
  sessionId: string;
  shell: ShellType;
  cwd: string;
  pid: number | null;
}

export interface SessionExitPayload {
  sessionId: string;
  exitCode: number;
}

export interface TerminalTab {
  id: string;
  sessionId: string;
  title: string;
  shell: ShellType;
  cwd: string;
  sourceNodeId: string | null;
}
