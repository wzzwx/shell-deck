import { describe, expect, test } from "bun:test";
import { needsNativeSizeOverride, SIZE_TOLERANCE_PX } from "./windowSizing";

describe("needsNativeSizeOverride", () => {
  test("returns false when layout matches the native size", () => {
    expect(needsNativeSizeOverride(952, 600, 952, 600)).toBe(false);
  });

  test("ignores sub-pixel jitter within tolerance", () => {
    expect(needsNativeSizeOverride(953.5, 601.5, 952, 600)).toBe(false);
  });

  test("detects a stale layout stuck at the maximized size after restore", () => {
    // WebView 排版卡在最大化尺寸，原生窗口已还原
    expect(needsNativeSizeOverride(1920, 1030, 952, 600)).toBe(true);
    expect(needsNativeSizeOverride(952, 1030, 952, 600)).toBe(true);
    expect(needsNativeSizeOverride(1930, 600, 952, 600)).toBe(true);
  });

  test("tolerance boundary", () => {
    expect(needsNativeSizeOverride(952 + SIZE_TOLERANCE_PX, 600, 952, 600)).toBe(false);
    expect(needsNativeSizeOverride(952 + SIZE_TOLERANCE_PX + 1, 600, 952, 600)).toBe(true);
  });
});
