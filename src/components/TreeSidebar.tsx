import {
  useEffect,
  useState,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  ChevronRight,
  FolderPlus,
  FolderOpen,
  Pencil,
  SquarePlus,
  Terminal,
  Trash2,
} from "lucide-react";
import type { GroupNode, TerminalNode, TreeNode } from "../types";
import {
  createId,
  findNode,
  insertChild,
  moveNode,
  removeNode,
  updateNode,
  type DropPosition,
} from "../tree";

interface Props {
  nodes: TreeNode[];
  expanded: string[];
  selectedNodeId: string | null;
  onToggleGroup: (id: string) => void;
  onOpenTerminal: (node: TerminalNode) => void;
  onOpenNewTerminal: (node: TerminalNode) => void;
  onTreeChange: (nodes: TreeNode[], expandedIds?: string[]) => void;
  onDeleteNode: (nodeId: string) => void;
  onAddTerminal: (parentId: string | null) => void;
  onEditTerminal: (node: TerminalNode) => void;
  onAddGroup: (parentId: string | null) => void;
}

interface DropTarget {
  id: string;
  position: DropPosition;
}

export default function TreeSidebar({
  nodes,
  expanded,
  selectedNodeId,
  onToggleGroup,
  onOpenTerminal,
  onOpenNewTerminal,
  onTreeChange,
  onDeleteNode,
  onAddTerminal,
  onEditTerminal,
  onAddGroup,
}: Props) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    nodeId: string;
    x: number;
    y: number;
  } | null>(null);
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);

  const expandedIds = new Set(expanded);
  const contextNode = contextMenu ? findNode(nodes, contextMenu.nodeId) : null;

  useEffect(() => {
    if (!contextMenu) return;

    const closeMenu = () => setContextMenu(null);
    const closeOnPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(".tree-context-menu")) return;
      setContextMenu(null);
    };
    const closeOnKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setContextMenu(null);
    };

    window.addEventListener("pointerdown", closeOnPointerDown, true);
    window.addEventListener("wheel", closeMenu, { passive: true });
    window.addEventListener("resize", closeMenu);
    window.addEventListener("keydown", closeOnKeyDown);
    return () => {
      window.removeEventListener("pointerdown", closeOnPointerDown, true);
      window.removeEventListener("wheel", closeMenu);
      window.removeEventListener("resize", closeMenu);
      window.removeEventListener("keydown", closeOnKeyDown);
    };
  }, [contextMenu]);

  const addGroup = (parentId: string | null) => {
    const group: GroupNode = {
      type: "group",
      id: createId("group"),
      name: "新分组",
      children: [],
    };
    const nextNodes = parentId ? insertChild(nodes, parentId, group) : [...nodes, group];
    onTreeChange(nextNodes, [...expanded, group.id]);
  };

  const deleteNode = (node: TreeNode) => {
    const message =
      node.type === "group"
        ? `删除分组“${node.name}”及其内容？`
        : `删除项目“${node.name}”？`;
    if (!window.confirm(message)) return;
    onDeleteNode(node.id);
  };

  const renameGroup = (id: string, name: string) => {
    setRenamingGroupId(null);
    const node = findNode(nodes, id);
    if (node?.type !== "group") return;
    onTreeChange(
      updateNode(nodes, { ...node, name: name.trim() || node.name }),
      expanded,
    );
  };

  const handleDrop = (targetId: string, position: DropPosition) => {
    if (!draggingId) return;
    const nextNodes = moveNode(nodes, draggingId, targetId, position);
    if (nextNodes) {
      const nextExpanded =
        position === "inside" && !expanded.includes(targetId)
          ? [...expanded, targetId]
          : expanded;
      onTreeChange(nextNodes, nextExpanded);
    }
    setDraggingId(null);
    setDropTarget(null);
  };

  const dropToRoot = () => {
    if (!draggingId) return;
    const dragged = findNode(nodes, draggingId);
    if (dragged) {
      const nextNodes = removeNode(nodes, draggingId);
      onTreeChange([...nextNodes, dragged], expanded);
    }
    setDraggingId(null);
    setDropTarget(null);
  };

  const clearDrop = (event: DragEvent, id: string, position: DropPosition) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    event.stopPropagation();
    setDropTarget({ id, position });
  };

  return (
    <aside
      className="sidebar"
      onContextMenu={(event) => {
        event.preventDefault();
        setContextMenu(null);
      }}
    >
      <header className="sidebar-header" data-tauri-drag-region="deep">
        <span>项目</span>
        <div className="header-actions">
          <button
            type="button"
            className="icon-button"
            onClick={() => onAddTerminal(null)}
            title="新建项目"
          >
            <SquarePlus size={16} />
          </button>
          <button
            type="button"
            className="icon-button"
            onClick={() => addGroup(null)}
            title="新建分组"
          >
            <FolderPlus size={16} />
          </button>
        </div>
      </header>

      <div
        className={`tree-scroll ${dropTarget?.id === "__root__" ? "drop-root" : ""}`}
        onDragOver={(event) => {
          if (event.target instanceof Element && event.target.closest(".tree-row")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setDropTarget({ id: "__root__", position: "inside" });
        }}
        onDrop={(event) => {
          if (event.target instanceof Element && event.target.closest(".tree-row")) return;
          event.preventDefault();
          dropToRoot();
        }}
      >
        {nodes.length === 0 ? (
          <div className="tree-empty">
            <button type="button" className="secondary-button" onClick={() => onAddTerminal(null)}>
              <SquarePlus size={15} />
              新建项目
            </button>
            <button type="button" className="secondary-button" onClick={() => addGroup(null)}>
              <FolderPlus size={15} />
              新建分组
            </button>
          </div>
        ) : (
          <div className="tree">
            {nodes.map((node) => (
              <TreeRow
                key={node.id}
                node={node}
                depth={0}
                expandedIds={expandedIds}
                selectedNodeId={selectedNodeId}
                dropTarget={dropTarget}
                dragging={draggingId === node.id}
                draggingId={draggingId}
                renamingGroupId={renamingGroupId}
                onToggleGroup={onToggleGroup}
                onOpenTerminal={onOpenTerminal}
                onContextMenu={(node, event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setContextMenu({ nodeId: node.id, x: event.clientX, y: event.clientY });
                }}
                onAddTerminal={onAddTerminal}
                onRenameGroup={renameGroup}
                onRenameCancel={() => setRenamingGroupId(null)}
                onDragStart={setDraggingId}
                onDragEnd={() => {
                  setDraggingId(null);
                  setDropTarget(null);
                }}
                onDrop={handleDrop}
                onDragOver={clearDrop}
              />
            ))}
          </div>
        )}
      </div>

      {contextNode && contextMenu
        ? createPortal(
            <div
              className="tree-context-menu"
              role="menu"
              style={{
                left: Math.max(8, Math.min(contextMenu.x, window.innerWidth - 184)),
                top: Math.max(8, Math.min(contextMenu.y, window.innerHeight - 154)),
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
              }}
            >
          {contextNode.type === "terminal" ? (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setContextMenu(null);
                  onOpenTerminal(contextNode);
                }}
              >
                <Terminal size={14} />
                <span>打开项目</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setContextMenu(null);
                  onOpenNewTerminal(contextNode);
                }}
              >
                <SquarePlus size={14} />
                <span>新开终端</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setContextMenu(null);
                  onEditTerminal(contextNode);
                }}
              >
                <Pencil size={14} />
                <span>编辑</span>
              </button>
              <div className="menu-separator" />
              <button
                type="button"
                role="menuitem"
                className="danger-item"
                onClick={() => {
                  setContextMenu(null);
                  deleteNode(contextNode);
                }}
              >
                <Trash2 size={14} />
                <span>删除</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setContextMenu(null);
                  onAddTerminal(contextNode.id);
                }}
              >
                <SquarePlus size={14} />
                <span>新建项目</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setContextMenu(null);
                  onAddGroup(contextNode.id);
                }}
              >
                <FolderPlus size={14} />
                <span>新建子分组</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setContextMenu(null);
                  setRenamingGroupId(contextNode.id);
                }}
              >
                <Pencil size={14} />
                <span>重命名</span>
              </button>
              <div className="menu-separator" />
              <button
                type="button"
                role="menuitem"
                className="danger-item"
                onClick={() => {
                  setContextMenu(null);
                  deleteNode(contextNode);
                }}
              >
                <Trash2 size={14} />
                <span>删除</span>
              </button>
            </>
          )}
            </div>,
            document.body,
          )
        : null}
    </aside>
  );
}

interface RowProps {
  node: TreeNode;
  depth: number;
  expandedIds: Set<string>;
  selectedNodeId: string | null;
  dropTarget: DropTarget | null;
  dragging: boolean;
  draggingId: string | null;
  renamingGroupId: string | null;
  onToggleGroup: (id: string) => void;
  onOpenTerminal: (node: TerminalNode) => void;
  onContextMenu: (node: TreeNode, event: ReactMouseEvent<HTMLElement>) => void;
  onAddTerminal: (parentId: string | null) => void;
  onRenameGroup: (id: string, name: string) => void;
  onRenameCancel: () => void;
  onDragStart: (id: string | null) => void;
  onDragEnd: () => void;
  onDrop: (targetId: string, position: DropPosition) => void;
  onDragOver: (event: DragEvent, id: string, position: DropPosition) => void;
}

function TreeRow({
  node,
  depth,
  expandedIds,
  selectedNodeId,
  dropTarget,
  dragging,
  draggingId,
  renamingGroupId,
  onToggleGroup,
  onOpenTerminal,
  onContextMenu,
  onAddTerminal,
  onRenameGroup,
  onRenameCancel,
  onDragStart,
  onDragEnd,
  onDrop,
  onDragOver,
}: RowProps) {
  const isGroup = node.type === "group";
  const renaming = isGroup && renamingGroupId === node.id;
  const expanded = isGroup && expandedIds.has(node.id);
  const dropClass =
    dropTarget?.id === node.id
      ? dropTarget.position === "before"
        ? "drop-before"
        : dropTarget.position === "after"
          ? "drop-after"
          : "drop-inside"
      : "";

  const calculatePosition = (event: DragEvent): DropPosition => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const offset = event.clientY - bounds.top;
    if (isGroup && offset > bounds.height * 0.25 && offset < bounds.height * 0.75) {
      return "inside";
    }
    return offset < bounds.height / 2 ? "before" : "after";
  };

  return (
    <div className={`tree-branch ${dragging ? "dragging" : ""}`}>
      <div
        className={`tree-row ${node.type} ${dropClass} ${
          node.type === "terminal" && selectedNodeId === node.id ? "selected" : ""
        }`}
        style={{ paddingLeft: 8 + depth * 14 }}
        draggable={!renaming}
        onDragStart={(event) => {
          event.dataTransfer.setData("application/x-shell-deck-node", node.id);
          event.dataTransfer.setData("text/plain", node.id);
          event.dataTransfer.effectAllowed = "move";
          onDragStart(node.id);
        }}
        onDragEnd={onDragEnd}
        onDragOver={(event) => onDragOver(event, node.id, calculatePosition(event))}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = "move";
          onDrop(node.id, calculatePosition(event));
        }}
        onClick={() => {
          if (isGroup) onToggleGroup(node.id);
          else onOpenTerminal(node);
        }}
        onContextMenu={(event) => onContextMenu(node, event)}
      >
        {isGroup ? (
          <>
            <button
              type="button"
              className="chevron"
              onClick={(event) => {
                event.stopPropagation();
                onToggleGroup(node.id);
              }}
            >
              {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
            <FolderOpen size={15} />
          </>
        ) : null}

        {renaming && isGroup ? (
          <input
            className="rename-input"
            defaultValue={node.name}
            autoFocus
            onClick={(event) => event.stopPropagation()}
            onBlur={(event) => onRenameGroup(node.id, event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                onRenameGroup(node.id, event.currentTarget.value);
              }
              if (event.key === "Escape") onRenameCancel();
            }}
          />
        ) : (
          <span className="tree-name">{node.name}</span>
        )}
      </div>

      {isGroup && expanded ? (
        <div className="tree-children">
          {node.children.length === 0 ? (
            <div
              className={`empty-group ${
                dropTarget?.id === node.id && dropTarget.position === "inside"
                  ? "drop-inside"
                  : ""
              }`}
              style={{ paddingLeft: 22 + depth * 14 }}
              onDragOver={(event) => {
                event.preventDefault();
                event.stopPropagation();
                event.dataTransfer.dropEffect = "move";
                onDragOver(event, node.id, "inside");
              }}
              onDrop={(event) => {
                event.preventDefault();
                event.stopPropagation();
                event.dataTransfer.dropEffect = "move";
                onDrop(node.id, "inside");
              }}
            >
              <span>空分组</span>
              <button
                type="button"
                className="icon-button"
                title="新建项目"
                onClick={() => onAddTerminal(node.id)}
              >
                <SquarePlus size={14} />
              </button>
            </div>
          ) : (
            node.children.map((child) => (
              <TreeRow
                key={child.id}
                node={child}
                depth={depth + 1}
                expandedIds={expandedIds}
                selectedNodeId={selectedNodeId}
                dropTarget={dropTarget}
                dragging={draggingId === child.id}
                draggingId={draggingId}
                renamingGroupId={renamingGroupId}
                onToggleGroup={onToggleGroup}
                onOpenTerminal={onOpenTerminal}
                onContextMenu={onContextMenu}
                onAddTerminal={onAddTerminal}
                onRenameGroup={onRenameGroup}
                onRenameCancel={onRenameCancel}
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                onDrop={onDrop}
                onDragOver={onDragOver}
              />
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
