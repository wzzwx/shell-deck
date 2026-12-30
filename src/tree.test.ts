import { describe, expect, test } from "bun:test";
import { findNode, moveNode, removeNode } from "./tree";
import type { TreeNode } from "./types";

function sampleTree(): TreeNode[] {
  return [
    {
      type: "group",
      id: "g1",
      name: "Group 1",
      children: [
        { type: "terminal", id: "t1", name: "A", cwd: "C:/a" },
        {
          type: "group",
          id: "g2",
          name: "Nested",
          children: [{ type: "terminal", id: "t2", name: "B", cwd: "C:/b" }],
        },
      ],
    },
    { type: "terminal", id: "t3", name: "C", cwd: "C:/c" },
  ];
}

describe("tree operations", () => {
  test("moves a terminal inside a group", () => {
    const result = moveNode(sampleTree(), "t3", "g1", "inside");
    expect(result).not.toBeNull();
    expect(findNode(result!, "g1")).toMatchObject({
      children: expect.arrayContaining([
        expect.objectContaining({ id: "t3" }),
      ]),
    });
  });

  test("moves a node before a top-level sibling", () => {
    const before = moveNode(sampleTree(), "t3", "g1", "before");
    expect(before?.map((node) => node.id)).toEqual(["t3", "g1"]);
  });

  test("prevents moving a group into its own descendant", () => {
    expect(moveNode(sampleTree(), "g1", "g2", "inside")).toBeNull();
  });

  test("removes nodes recursively", () => {
    const result = removeNode(sampleTree(), "g2");
    expect(findNode(result, "g2")).toBeNull();
    expect(findNode(result, "t2")).toBeNull();
    expect(findNode(result, "t1")).not.toBeNull();
  });
});
