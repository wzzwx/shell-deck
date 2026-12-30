import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, type Window } from "@tauri-apps/api/window";
import { ChevronDown, CircleX, Copy, Minus, Pencil, Plus, Settings, Square, Terminal, X } from "lucide-react";
import type { PointerEvent as ReactPointerEvent } from "react";

/** 浏览器调试环境没有 __TAURI_INTERNALS__，getCurrentWindow 会抛错，兜底为 null。 */
const appWindow: Window | null = (() => {
  try {
    return getCurrentWindow();
  } catch {
    return null;
  }
})();

/** @tauri-apps/api 未导出 ResizeDirection，这里本地声明（与 startResizeDragging 参数一致）。 */
type ResizeDirection =
  | "East"
  | "North"
  | "NorthEast"
  | "NorthWest"
  | "South"
  | "SouthEast"
  | "SouthWest"
  | "West";

/** 无边框窗口没有原生缩放手柄，用 4px 边缘热区驱动原生缩放。 */
const windowResizeGrips: Array<{ direction: ResizeDirection; className: string }> = [
  { direction: "North", className: "grip-n" },
  { direction: "East", className: "grip-e" },
  { direction: "South", className: "grip-s" },
  { direction: "West", className: "grip-w" },
  { direction: "NorthEast", className: "grip-ne" },
  { direction: "NorthWest", className: "grip-nw" },
  { direction: "SouthEast", className: "grip-se" },
  { direction: "SouthWest", className: "grip-sw" },
];
import TerminalEditorModal from "./components/TerminalEditorModal";
import TerminalPane from "./components/TerminalPane";
import TreeSidebar from "./components/TreeSidebar";
import SettingsModal from "./components/SettingsModal";
import ContextMenu, { type ContextMenuRow } from "./components/ContextMenu";
import type {
  AppConfig,
  AppSettings,
  SessionCreated,
  SessionExitPayload,
  ShellType,
  TerminalNode,
  TerminalTab,
  TreeNode,
} from "./types";
import { createId, findFirstTerminal, findNode, insertChild, removeNode, updateNode } from "./tree";

interface EditorState {
  node: TerminalNode | null;
  parentId: string | null;
}

interface TabDropTarget {
  id: string;
  position: "before" | "after";
}

const shellBadges: Record<ShellType, string> = {
  powershell: "PS",
  cmd: "CMD",
  gitbash: "BASH",
};

const shellOptions: Array<{ value: ShellType; label: string; badge: string }> = [
  { value: "powershell", label: "PowerShell", badge: shellBadges.powershell },
  { value: "cmd", label: "CMD", badge: shellBadges.cmd },
  { value: "gitbash", label: "Git Bash", badge: shellBadges.gitbash },
];

const defaultSidebarWidth = 280;
const rootTabScope = "__root__";

function normalizeSidebarWidth(width: number): number {
  const maxWidth = Math.max(180, Math.min(560, window.innerWidth - 520));
  return Math.min(Math.max(Math.round(width), 180), maxWidth);
}

export default function App() {
  const [nodes, setNodes] = useState<TreeNode[]>([]);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [tabGroups, setTabGroups] = useState<Record<string, TerminalTab[]>>({});
  const [activeTabIds, setActiveTabIds] = useState<Record<string, string | null>>({});
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState(defaultSidebarWidth);
  const [savedSidebarWidth, setSavedSidebarWidth] = useState(defaultSidebarWidth);
  const [preferredShell, setPreferredShell] = useState<ShellType>("powershell");
  const [shellMenuOpen, setShellMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [backgroundDataUrl, setBackgroundDataUrl] = useState<string | null>(null);
  const [draggingTabId, setDraggingTabId] = useState<string | null>(null);
  const [tabDropTarget, setTabDropTarget] = useState<TabDropTarget | null>(null);
  const [tabMenu, setTabMenu] = useState<{ tabId: string; x: number; y: number } | null>(null);
  const [barMenu, setBarMenu] = useState<{ x: number; y: number } | null>(null);
  const [stageMenu, setStageMenu] = useState<{ x: number; y: number } | null>(null);
  const [settings, setSettings] = useState<AppSettings>({
    defaultShell: "powershell",
    autoOpenFirstTerminal: true,
    scrollback: 10000,
    fontSize: 13,
    backgroundImage: null,
    backgroundOpacity: 35,
    windowOpacity: 85,
    terminalBrightness: 100,
    shellPaths: {
      powershell: null,
      cmd: null,
      gitbash: null,
    },
  });

  const autoStartedRef = useRef(false);
  const sidebarWidthRef = useRef(defaultSidebarWidth);
  const settingsRef = useRef(settings);
  const tabGroupsRef = useRef<Record<string, TerminalTab[]>>({});
  const activeTabIdsRef = useRef<Record<string, string | null>>({});
  const selectedNodeIdRef = useRef<string | null>(null);

  const activeScopeId = selectedNodeId ?? rootTabScope;
  const tabs = tabGroups[activeScopeId] ?? [];
  const activeTabId = activeTabIds[activeScopeId] ?? null;
  const allTabs = useMemo(
    () => Object.values(tabGroups).flat(),
    [tabGroups],
  );
  const shellStyle = {
    gridTemplateColumns: `${sidebarWidth}px 4px minmax(0, 1fr)`,
    ...(settings.backgroundImage && backgroundDataUrl
      ? {
          "--background-image": `url("${backgroundDataUrl}")`,
          "--background-opacity": settings.backgroundOpacity / 100,
        }
      : {}),
    "--window-opacity": settings.windowOpacity / 100,
  } as CSSProperties;

  useEffect(() => {
    if (!settings.backgroundImage) {
      setBackgroundDataUrl(null);
      return;
    }

    let cancelled = false;
    void invoke<string>("read_background_image", {
      path: settings.backgroundImage,
    })
      .then((dataUrl) => {
        if (!cancelled) setBackgroundDataUrl(dataUrl);
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      });

    return () => {
      cancelled = true;
    };
  }, [settings.backgroundImage]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const config = await invoke<AppConfig>("load_config");
        if (cancelled) return;
        setNodes(config.nodes);
        setExpanded(config.expanded);
        const nextSidebarWidth = normalizeSidebarWidth(config.sidebarWidth);
        sidebarWidthRef.current = nextSidebarWidth;
        setSidebarWidth(nextSidebarWidth);
        setSavedSidebarWidth(nextSidebarWidth);
        settingsRef.current = config.settings;
        setSettings(config.settings);
        setPreferredShell(config.settings.defaultShell);
        setConfigLoaded(true);

        if (autoStartedRef.current) return;
        autoStartedRef.current = true;
        const first = findFirstTerminal(config.nodes);
        if (config.settings.autoOpenFirstTerminal && first?.type === "terminal") {
          await openTerminal(first, config.settings.defaultShell, true);
        }
      } catch (err) {
        if (!cancelled) setError(String(err));
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!configLoaded) return;
    const timer = window.setTimeout(() => {
      const config: AppConfig = {
        version: 1,
        nodes,
        expanded,
        sidebarWidth: savedSidebarWidth,
        settings,
      };
      void invoke("save_config", { config }).catch((err) => setError(String(err)));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [nodes, expanded, savedSidebarWidth, settings, configLoaded]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;

    const setup = async () => {
      const stop = await listen<SessionExitPayload>("session-exit", (event) => {
        removeTabBySession(event.payload.sessionId);
      });
      if (disposed) stop();
      else unlisten = stop;
    };
    void setup();

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(null), 5000);
    return () => window.clearTimeout(timer);
  }, [error]);

  /* 同步窗口最大化状态：驱动最大化/还原图标切换，最大化时关闭边缘缩放热区 */
  const [windowMaximized, setWindowMaximized] = useState(false);

  useEffect(() => {
    if (!appWindow) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;

    const sync = async () => {
      try {
        const maximized = await appWindow.isMaximized();
        if (!disposed) setWindowMaximized(maximized);
      } catch {
        // 非 Tauri 环境忽略
      }
    };

    const setup = async () => {
      await sync();
      const stop = await appWindow.onResized(() => void sync());
      if (disposed) stop();
      else unlisten = stop;
    };
    void setup();

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const selectTerminalNode = (node: TerminalNode) => {
    selectedNodeIdRef.current = node.id;
    setSelectedNodeId(node.id);
    setEditingTabId(null);
  };

  const setTabGroupsState = (nextGroups: Record<string, TerminalTab[]>) => {
    tabGroupsRef.current = nextGroups;
    setTabGroups(nextGroups);
  };

  const setActiveTabForScope = (scopeId: string, tabId: string | null) => {
    const nextActiveTabIds = { ...activeTabIdsRef.current, [scopeId]: tabId };
    activeTabIdsRef.current = nextActiveTabIds;
    setActiveTabIds(nextActiveTabIds);
  };

  const openTerminal = async (
    node: TerminalNode,
    shell: ShellType = preferredShell,
    forceNew = false,
  ) => {
    selectTerminalNode(node);
    const scopeTabs = tabGroupsRef.current[node.id] ?? [];
    if (!forceNew && scopeTabs.length > 0) {
      setActiveTabForScope(node.id, scopeTabs[scopeTabs.length - 1].id);
      return;
    }
    await createTab(shell, node.cwd, node.name, node.id, node.id);
  };

  const createTab = async (
    shell: ShellType,
    cwd: string,
    title: string,
    sourceNodeId: string | null,
    scopeId = sourceNodeId ?? rootTabScope,
  ) => {
    try {
      const session = await invoke<SessionCreated>("create_session", {
        shell,
        cwd,
        cols: 80,
        rows: 24,
        settings: settingsRef.current,
      });
      const scopeTabs = tabGroupsRef.current[scopeId] ?? [];
      const tab: TerminalTab = {
        id: createId("tab"),
        sessionId: session.sessionId,
        title: uniqueTitle(scopeTabs, title),
        shell,
        cwd,
        sourceNodeId,
      };
      setTabGroupsState({
        ...tabGroupsRef.current,
        [scopeId]: [...scopeTabs, tab],
      });
      setActiveTabForScope(scopeId, tab.id);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const removeTabBySession = (sessionId: string) => {
    let scopeId: string | null = null;
    let index = -1;
    let removed: TerminalTab | undefined;

    for (const [scope, currentTabs] of Object.entries(tabGroupsRef.current)) {
      const currentIndex = currentTabs.findIndex((tab) => tab.sessionId === sessionId);
      if (currentIndex >= 0) {
        scopeId = scope;
        index = currentIndex;
        removed = currentTabs[currentIndex];
        break;
      }
    }
    if (!scopeId || !removed) return;

    const currentTabs = tabGroupsRef.current[scopeId] ?? [];
    const nextTabs = currentTabs.filter((tab) => tab.sessionId !== sessionId);
    const nextGroups = { ...tabGroupsRef.current, [scopeId]: nextTabs };
    if (nextTabs.length === 0) delete nextGroups[scopeId];
    setTabGroupsState(nextGroups);

    if (activeTabIdsRef.current[scopeId] === removed.id) {
      const nextActive = nextTabs[index]?.id ?? nextTabs[index - 1]?.id ?? null;
      setActiveTabForScope(scopeId, nextActive);
    }
  };

  const moveTab = (
    scopeId: string,
    draggedTabId: string,
    targetTabId: string,
    position: TabDropTarget["position"],
  ) => {
    const scopeTabs = tabGroupsRef.current[scopeId] ?? [];
    const fromIndex = scopeTabs.findIndex((tab) => tab.id === draggedTabId);
    const targetIndex = scopeTabs.findIndex((tab) => tab.id === targetTabId);
    if (fromIndex < 0 || targetIndex < 0 || fromIndex === targetIndex) return;

    const nextTabs = [...scopeTabs];
    const [movedTab] = nextTabs.splice(fromIndex, 1);
    const adjustedTargetIndex = nextTabs.findIndex((tab) => tab.id === targetTabId);
    const insertIndex = position === "before" ? adjustedTargetIndex : adjustedTargetIndex + 1;
    nextTabs.splice(insertIndex, 0, movedTab);
    setTabGroupsState({ ...tabGroupsRef.current, [scopeId]: nextTabs });
  };

  const closeTab = async (tab: TerminalTab) => {
    try {
      await invoke("close_session", { sessionId: tab.sessionId });
    } catch {
      // The shell may already have exited before the user clicked close.
    }
    removeTabBySession(tab.sessionId);
  };

  /** 右键菜单批量关闭：先杀会话再统一更新 tab 组；
      已移除的 tab 即使再收到 session-exit 事件也会被 removeTabBySession 忽略。 */
  const closeOtherTabs = async (tab: TerminalTab) => {
    const scopeId = tab.sourceNodeId ?? rootTabScope;
    const scopeTabs = tabGroupsRef.current[scopeId] ?? [];
    await Promise.all(
      scopeTabs
        .filter((current) => current.id !== tab.id)
        .map((current) =>
          invoke("close_session", { sessionId: current.sessionId }).catch(() => undefined),
        ),
    );
    setTabGroupsState({
      ...tabGroupsRef.current,
      [scopeId]: scopeTabs.filter((current) => current.id === tab.id),
    });
    setActiveTabForScope(scopeId, tab.id);
  };

  const closeAllTabs = async (scopeId: string) => {
    const scopeTabs = tabGroupsRef.current[scopeId] ?? [];
    await Promise.all(
      scopeTabs.map((current) =>
        invoke("close_session", { sessionId: current.sessionId }).catch(() => undefined),
      ),
    );
    const nextGroups = { ...tabGroupsRef.current };
    delete nextGroups[scopeId];
    setTabGroupsState(nextGroups);
    setActiveTabForScope(scopeId, null);
  };

  const addTab = async (shell?: ShellType) => {
    const nextShell = shell ?? preferredShell;
    const selectedNode = selectedNodeIdRef.current
      ? findNode(nodes, selectedNodeIdRef.current)
      : null;
    const node =
      selectedNode?.type === "terminal"
        ? selectedNode
        : ((findFirstTerminal(nodes) as TerminalNode | null) ?? null);

    if (node) {
      selectTerminalNode(node);
      await createTab(nextShell, node.cwd, node.name, node.id, node.id);
      return;
    }

    try {
      const cwd = await invoke<string>("default_cwd");
      await createTab(nextShell, cwd, "终端", null, rootTabScope);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const openNewShellTab = async (shell: ShellType) => {
    setShellMenuOpen(false);
    setPreferredShell(shell);
    await addTab(shell);
  };

  const startSidebarResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const resizeSidebar = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.buttons === 0 || !event.currentTarget.hasPointerCapture(event.pointerId)) {
      return;
    }

    const nextWidth = normalizeSidebarWidth(event.clientX);
    sidebarWidthRef.current = nextWidth;
    setSidebarWidth(nextWidth);
  };

  const endSidebarResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setSavedSidebarWidth(sidebarWidthRef.current);
  };

  const saveSettings = (nextSettings: AppSettings) => {
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    setPreferredShell(nextSettings.defaultShell);
    setSettingsOpen(false);
  };

  const handleTreeChange = (nextNodes: TreeNode[], expandedIds?: string[]) => {
    setNodes(nextNodes);
    if (expandedIds) setExpanded(expandedIds);
  };

  const deleteNode = (nodeId: string) => {
    const nextNodes = removeNode(nodes, nodeId);
    setNodes(nextNodes);
    setExpanded((current) =>
      current.filter((id) => findNode(nextNodes, id)?.type === "group"),
    );

    const selected = selectedNodeIdRef.current;
    if (selected && !findNode(nextNodes, selected)) {
      selectedNodeIdRef.current = null;
      setSelectedNodeId(null);
      setEditingTabId(null);
    }

    const staleScopes = Object.keys(tabGroupsRef.current).filter(
      (scopeId) => scopeId !== rootTabScope && !findNode(nextNodes, scopeId),
    );
    if (staleScopes.length === 0) return;

    const sessionsToClose = staleScopes.flatMap((scopeId) =>
      (tabGroupsRef.current[scopeId] ?? []).map((tab) => tab.sessionId),
    );
    void Promise.all(
      sessionsToClose.map((sessionId) =>
        invoke("close_session", { sessionId }).catch(() => undefined),
      ),
    );

    const nextGroups = { ...tabGroupsRef.current };
    const nextActiveTabIds = { ...activeTabIdsRef.current };
    for (const scopeId of staleScopes) {
      delete nextGroups[scopeId];
      delete nextActiveTabIds[scopeId];
    }
    setTabGroupsState(nextGroups);
    activeTabIdsRef.current = nextActiveTabIds;
    setActiveTabIds(nextActiveTabIds);
  };

  const toggleGroup = (id: string) => {
    setExpanded((current) =>
      current.includes(id) ? current.filter((groupId) => groupId !== id) : [...current, id],
    );
  };

  const parentLabel = useMemo(() => {
    if (!editor?.parentId) return "根层级";
    const parent = findNode(nodes, editor.parentId);
    return parent?.type === "group" ? parent.name : "根层级";
  }, [editor?.parentId, nodes]);

  const saveTerminal = (node: TerminalNode, parentId: string | null) => {
    if (editor?.node) {
      setNodes((current) => updateNode(current, node));
    } else {
      setNodes((current) =>
        parentId ? insertChild(current, parentId, node) : [...current, node],
      );
    }
    setEditor(null);
  };

  const addGroup = (parentId: string | null) => {
    const group: TreeNode = {
      type: "group",
      id: createId("group"),
      name: "新分组",
      children: [],
    };
    setNodes((current) => (parentId ? insertChild(current, parentId, group) : [...current, group]));
    setExpanded((current) => [...current, group.id]);
  };

  const menuTab = tabMenu ? (tabs.find((tab) => tab.id === tabMenu.tabId) ?? null) : null;
  const tabMenuRows: ContextMenuRow[] = menuTab
    ? [
        {
          key: "rename",
          label: "重命名",
          icon: <Pencil size={14} />,
          onSelect: () => setEditingTabId(menuTab.id),
        },
        {
          key: "close",
          label: "关闭",
          icon: <X size={14} />,
          onSelect: () => void closeTab(menuTab),
        },
        "separator",
        {
          key: "close-others",
          label: "关闭其他标签页",
          icon: <CircleX size={14} />,
          disabled: tabs.length <= 1,
          onSelect: () => void closeOtherTabs(menuTab),
        },
        {
          key: "close-all",
          label: "关闭全部标签页",
          icon: <CircleX size={14} />,
          danger: true,
          onSelect: () => void closeAllTabs(activeScopeId),
        },
      ]
    : [];
  const utilityMenuRows: ContextMenuRow[] = [
    {
      key: "new-tab",
      label: "新增终端",
      icon: <Plus size={14} />,
      onSelect: () => void addTab(),
    },
    {
      key: "settings",
      label: "设置",
      icon: <Settings size={14} />,
      onSelect: () => setSettingsOpen(true),
    },
  ];

  return (
    <div
      className="app-shell"
      style={shellStyle}
    >
      <TreeSidebar
        nodes={nodes}
        expanded={expanded}
        selectedNodeId={selectedNodeId}
        onToggleGroup={toggleGroup}
        onOpenTerminal={(node) => void openTerminal(node)}
        onOpenNewTerminal={(node) => void openTerminal(node, preferredShell, true)}
        onTreeChange={handleTreeChange}
        onDeleteNode={deleteNode}
        onAddTerminal={(parentId) => setEditor({ node: null, parentId })}
        onEditTerminal={(node) => setEditor({ node, parentId: null })}
        onAddGroup={addGroup}
      />

      <div
        className="sidebar-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-valuenow={sidebarWidth}
        title="调整菜单宽度"
        onPointerDown={startSidebarResize}
        onPointerMove={resizeSidebar}
        onPointerUp={endSidebarResize}
        onPointerCancel={endSidebarResize}
        onLostPointerCapture={() => setSavedSidebarWidth(sidebarWidthRef.current)}
        onDoubleClick={() => {
          sidebarWidthRef.current = defaultSidebarWidth;
          setSidebarWidth(defaultSidebarWidth);
          setSavedSidebarWidth(defaultSidebarWidth);
        }}
      />

      <main className="main-area">
        <header
          className="tab-bar"
          data-tauri-drag-region="deep"
          onContextMenu={(event) => {
            event.preventDefault();
            if (
              event.target instanceof Element &&
              event.target.closest(".terminal-tab, .new-tab-group, .window-controls, input")
            ) {
              return;
            }
            setBarMenu({ x: event.clientX, y: event.clientY });
          }}
        >
          <div className="tab-list" data-tauri-drag-region="false">
            {tabs.map((tab) => {
              const active = tab.id === activeTabId;
              const dropClass =
                tabDropTarget?.id === tab.id
                  ? tabDropTarget.position === "before"
                    ? "drop-before"
                    : "drop-after"
                  : "";
              return (
                <div
                  key={tab.id}
                  className={`terminal-tab ${active ? "active" : ""} ${
                    draggingTabId === tab.id ? "dragging" : ""
                  } ${dropClass}`}
                  onClick={() => setActiveTabForScope(activeScopeId, tab.id)}
                  onDoubleClick={() => setEditingTabId(tab.id)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setActiveTabForScope(activeScopeId, tab.id);
                    setTabMenu({ tabId: tab.id, x: event.clientX, y: event.clientY });
                  }}
                  draggable={editingTabId !== tab.id}
                  onDragStart={(event) => {
                    if (editingTabId === tab.id) return;
                    event.dataTransfer.setData("application/x-shell-deck-tab", tab.id);
                    event.dataTransfer.setData("text/plain", tab.id);
                    event.dataTransfer.effectAllowed = "move";
                    setDraggingTabId(tab.id);
                  }}
                  onDragOver={(event) => {
                    if (!draggingTabId || draggingTabId === tab.id) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    const bounds = event.currentTarget.getBoundingClientRect();
                    const position = event.clientX < bounds.left + bounds.width / 2
                      ? "before"
                      : "after";
                    setTabDropTarget({ id: tab.id, position });
                  }}
                  onDrop={(event) => {
                    if (!draggingTabId || draggingTabId === tab.id) return;
                    event.preventDefault();
                    event.stopPropagation();
                    const bounds = event.currentTarget.getBoundingClientRect();
                    const position = event.clientX < bounds.left + bounds.width / 2
                      ? "before"
                      : "after";
                    moveTab(activeScopeId, draggingTabId, tab.id, position);
                    setDraggingTabId(null);
                    setTabDropTarget(null);
                  }}
                  onDragEnd={() => {
                    setDraggingTabId(null);
                    setTabDropTarget(null);
                  }}
                  title={tab.title}
                >
                  {editingTabId === tab.id ? (
                    <input
                      className="tab-title-input"
                      defaultValue={tab.title}
                      autoFocus
                      onClick={(event) => event.stopPropagation()}
                      onBlur={(event) => renameTab(tab.id, event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          renameTab(tab.id, event.currentTarget.value);
                        }
                        if (event.key === "Escape") setEditingTabId(null);
                      }}
                    />
                  ) : (
                    <>
                      <span className="tab-title">{tab.title}</span>
                      <span className="tab-shell">{shellBadges[tab.shell]}</span>
                    </>
                  )}
                  <button
                    type="button"
                    className="tab-close"
                    title="关闭"
                    onClick={(event) => {
                      event.stopPropagation();
                      void closeTab(tab);
                    }}
                  >
                    <X size={12} />
                  </button>
                </div>
              );
            })}
          </div>
          <div
            className={`new-tab-group ${shellMenuOpen ? "open" : ""}`}
            data-tauri-drag-region="false"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setShellMenuOpen(false);
              }
            }}
          >
            <button
              type="button"
              className="new-tab-button"
              title="新增终端"
              onClick={() => void addTab()}
            >
              <Plus size={16} />
            </button>
            <button
              type="button"
              className="new-tab-button dropdown-toggle"
              title="选择命令行类型"
              aria-haspopup="menu"
              aria-expanded={shellMenuOpen}
              onClick={() => setShellMenuOpen((open) => !open)}
            >
              <ChevronDown size={14} />
            </button>
            {shellMenuOpen ? (
              <div className="new-tab-menu" role="menu">
                {shellOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="menuitem"
                    onClick={() => void openNewShellTab(option.value)}
                  >
                    <span className="menu-shell">{option.badge}</span>
                    <span>{option.label}</span>
                  </button>
                ))}
                <div className="menu-separator" />
                <button
                  type="button"
                  className="menu-item settings-item"
                  role="menuitem"
                  onClick={() => {
                    setShellMenuOpen(false);
                    setSettingsOpen(true);
                  }}
                >
                  <Settings size={15} />
                  <span>设置</span>
                </button>
              </div>
            ) : null}
          </div>
          <div className="tab-bar-spacer" />
          <div className="window-controls" data-tauri-drag-region="false">
            <button
              type="button"
              className="window-control"
              title="最小化"
              onClick={() => {
                if (appWindow) void appWindow.minimize().catch(() => undefined);
              }}
            >
              <Minus size={15} />
            </button>
            <button
              type="button"
              className="window-control"
              title={windowMaximized ? "还原" : "最大化"}
              onClick={() => {
                if (appWindow) void appWindow.toggleMaximize().catch(() => undefined);
              }}
            >
              {windowMaximized ? <Copy size={12} /> : <Square size={12} />}
            </button>
            <button
              type="button"
              className="window-control close"
              title="关闭"
              onClick={() => {
                if (appWindow) void appWindow.close().catch(() => undefined);
              }}
            >
              <X size={16} />
            </button>
          </div>
        </header>

        <section
          className="terminal-stage"
          onContextMenu={(event) => {
            event.preventDefault();
            setStageMenu({ x: event.clientX, y: event.clientY });
          }}
        >
          {allTabs.map((tab) => {
            const tabScopeId = tab.sourceNodeId ?? rootTabScope;
            const tabActive = tabScopeId === activeScopeId && tab.id === activeTabId;
            return (
              <div key={tab.id} className={tabActive ? "pane visible" : "pane hidden"}>
                <TerminalPane
                  tab={tab}
                  active={tabActive}
                  settings={settings}
                  onNewTab={() => void addTab()}
                  onCloseTab={() => void closeTab(tab)}
                />
              </div>
            );
          })}

          {tabs.length === 0 ? (
            <div className="empty-terminal">
              <Terminal size={34} />
              <h1>没有打开的终端</h1>
              <button type="button" className="primary-button" onClick={() => void addTab()}>
                <Plus size={15} />
                新增终端
              </button>
            </div>
          ) : null}
        </section>
      </main>

      {editor ? (
        <TerminalEditorModal
          parentLabel={parentLabel}
          node={editor.node}
          parentId={editor.parentId}
          onCancel={() => setEditor(null)}
          onSave={saveTerminal}
        />
      ) : null}

      {settingsOpen ? (
        <SettingsModal
          settings={settings}
          backgroundDataUrl={backgroundDataUrl}
          onCancel={() => setSettingsOpen(false)}
          onSave={saveSettings}
        />
      ) : null}

      {error ? <div className="toast">{error}</div> : null}

      {menuTab && tabMenu ? (
        <ContextMenu
          x={tabMenu.x}
          y={tabMenu.y}
          rows={tabMenuRows}
          onClose={() => setTabMenu(null)}
        />
      ) : null}
      {barMenu ? (
        <ContextMenu
          x={barMenu.x}
          y={barMenu.y}
          rows={utilityMenuRows}
          onClose={() => setBarMenu(null)}
        />
      ) : null}
      {stageMenu ? (
        <ContextMenu
          x={stageMenu.x}
          y={stageMenu.y}
          rows={utilityMenuRows}
          onClose={() => setStageMenu(null)}
        />
      ) : null}

      {/* 无边框窗口没有原生缩放手柄：4px 边缘热区走原生缩放；最大化时不需要 */}
      {!windowMaximized && appWindow
        ? createPortal(
            <>
              {windowResizeGrips.map(({ direction, className }) => (
                <div
                  key={direction}
                  className={`resize-grip ${className}`}
                  onPointerDown={(event) => {
                    event.preventDefault();
                    void appWindow.startResizeDragging(direction).catch(() => undefined);
                  }}
                />
              ))}
            </>,
            document.body,
          )
        : null}
    </div>
  );

  function renameTab(tabId: string, value: string) {
    const title = value.trim();
    if (!title) {
      setEditingTabId(null);
      return;
    }
    const nextGroups = Object.fromEntries(
      Object.entries(tabGroupsRef.current).map(([scope, scopeTabs]) => [
        scope,
        scopeTabs.map((tab) => (tab.id === tabId ? { ...tab, title } : tab)),
      ]),
    );
    setTabGroupsState(nextGroups);
    setEditingTabId(null);
  }
}

function uniqueTitle(tabs: TerminalTab[], title: string): string {
  const titles = new Set(tabs.map((tab) => tab.title));
  if (!titles.has(title)) return title;

  let counter = 2;
  while (titles.has(`${title} (${counter})`)) counter += 1;
  return `${title} (${counter})`;
}

function extractErrorMessage(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  return String(err);
}
