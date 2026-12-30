import { describe, expect, test } from "bun:test";
import { buildTheme, scaleColor } from "./terminalTheme";

describe("scaleColor", () => {
  test("factor 1 keeps the color unchanged", () => {
    expect(scaleColor("#cccccc", 1)).toBe("#cccccc");
    expect(scaleColor("#0c0c0c", 1)).toBe("#0c0c0c");
  });

  test("scales every channel proportionally", () => {
    expect(scaleColor("#808080", 0.5)).toBe("#404040");
    expect(scaleColor("#666666", 2)).toBe("#cccccc");
  });

  test("clamps channels at 255", () => {
    expect(scaleColor("#f2f2f2", 2)).toBe("#ffffff");
    expect(scaleColor("#c50f1f", 1.6)).toBe("#ff1832");
  });
});

describe("buildTheme", () => {
  test("brightness 100 keeps the original palette", () => {
    const theme = buildTheme(100);
    expect(theme.foreground).toBe("#cccccc");
    expect(theme.black).toBe("#0c0c0c");
    expect(theme.brightWhite).toBe("#f2f2f2");
  });

  test("scales text colors with the brightness factor", () => {
    expect(buildTheme(50).foreground).toBe("#666666");
    expect(buildTheme(150).black).toBe("#121212");
  });

  test("clamps the palette when brightness exceeds 100%", () => {
    const theme = buildTheme(200);
    expect(theme.foreground).toBe("#ffffff");
    expect(theme.brightWhite).toBe("#ffffff");
  });

  test("never scales background, cursor and selection colors", () => {
    const theme = buildTheme(60);
    expect(theme.background).toBe("rgba(12, 12, 12, 0)");
    expect(theme.cursor).toBe("#ffffff");
    expect(theme.cursorAccent).toBe("#0c0c0c");
    expect(theme.selectionBackground).toBe("#264f78");
  });
});
