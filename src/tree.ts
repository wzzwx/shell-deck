import type { GroupNode, TreeNode } from "./types";

export function createId(prefix: string): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${random}`;
}

export function findNode(nodes: TreeNode[], id: string): TreeNode | null {
  for (const node of nodes) {
    if (node.id === id) return node;
    if (node.type === "group") {
      const found = findNode(node.children, id);
      if (found) return found;
    }
  }
  return null;
}

export function findFirstTerminal(nodes: TreeNode[]): TreeNode | null {
  for (const node of nodes) {
    if (node.type === "terminal") return node;
    const found = findFirstTerminal(node.children);
    if (found) return found;
  }
  return null;
}

export function containsNode(node: TreeNode, id: string): boolean {
  if (node.id === id) return true;
  return node.type === "group" && node.children.some((child) => containsNode(child, id));
}

export function removeNode(nodes: TreeNode[], id: string): TreeNode[] {
  return nodes
    .filter((node) => node.id !== id)
    .map((node) =>
      node.type === "group"
        ? { ...node, children: removeNode(node.children, id) }
        : node,
    );
}

export function updateNode(nodes: TreeNode[], next: TreeNode): TreeNode[] {
  return nodes.map((node) => {
    if (node.id === next.id) return next;
    if (node.type === "group") {
      return { ...node, children: updateNode(node.children, next) };
    }
    return node;
  });
}

export function insertChild(nodes: TreeNode[], parentId: string, child: TreeNode): TreeNode[] {
  return nodes.map((node) => {
    if (node.id === parentId && node.type === "group") {
      return { ...node, children: [...node.children, child] };
    }
    if (node.type === "group") {
      return { ...node, children: insertChild(node.children, parentId, child) };
    }
    return node;
  });
}

export type DropPosition = "before" | "inside" | "after";

export function moveNode(
  nodes: TreeNode[],
  dragId: string,
  targetId: string,
  position: DropPosition,
): TreeNode[] | null {
  if (dragId === targetId) return null;

  const dragged = findNode(nodes, dragId);
  const target = findNode(nodes, targetId);
  if (!dragged || !target) return null;
  if (containsNode(dragged, targetId)) return null;
  if (position === "inside" && target.type !== "group") return null;

  const withoutDragged = removeNode(nodes, dragId);
  const movedTarget = findNode(withoutDragged, targetId);
  if (!movedTarget) return null;

  if (position === "inside") {
    return insertChild(withoutDragged, movedTarget.id, dragged);
  }

  return insertSibling(withoutDragged, movedTarget.id, dragged, position);
}

function insertSibling(
  nodes: TreeNode[],
  targetId: string,
  node: TreeNode,
  position: Exclude<DropPosition, "inside">,
): TreeNode[] {
  const result: TreeNode[] = [];
  let inserted = false;

  for (const current of nodes) {
    if (current.id === targetId && position === "before") {
      result.push(node);
      inserted = true;
    }
    result.push(current);
    if (current.id === targetId && position === "after") {
      result.push(node);
      inserted = true;
    }
  }

  return inserted
    ? result
    : nodes.map((child) =>
        child.type === "group"
          ? {
              ...child,
              children: insertSibling(child.children, targetId, node, position),
            }
          : child,
      );
}

export function countTerminals(nodes: TreeNode[]): number {
  return nodes.reduce(
    (count, node) => count + (node.type === "terminal" ? 1 : countTerminals(node.children)),
    0,
  );
}
