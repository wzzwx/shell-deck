import type { ITheme } from "@xterm/xterm";

/* 仅文字相关颜色参与亮度缩放；背景/光标/选中保持原值。
   抽成独立模块是为了能被 bun test 直接单测。 */
const textColors = {
  foreground: "#cccccc",
  black: "#0c0c0c",
  red: "#c50f1f",
  green: "#13a10e",
  yellow: "#c19c00",
  blue: "#0037da",
  magenta: "#881798",
  cyan: "#3a96dd",
  white: "#cccccc",
  brightBlack: "#767676",
  brightRed: "#e74856",
  brightGreen: "#16c60c",
  brightYellow: "#f9f1a5",
  brightBlue: "#3b78ff",
  brightMagenta: "#b4009e",
  brightCyan: "#61d6d6",
  brightWhite: "#f2f2f2",
} as const;

export function scaleColor(hex: string, factor: number): string {
  const value = parseInt(hex.slice(1), 16);
  const channel = (shift: number) =>
    Math.min(255, Math.round(((value >> shift) & 0xff) * factor));
  const r = channel(16);
  const g = channel(8);
  const b = channel(0);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

export function buildTheme(brightness: number): ITheme {
  const factor = brightness / 100;
  const scaled = Object.fromEntries(
    Object.entries(textColors).map(([key, value]) => [key, scaleColor(value, factor)]),
  );
  return {
    background: "rgba(12, 12, 12, 0)",
    cursor: "#ffffff",
    cursorAccent: "#0c0c0c",
    selectionBackground: "#264f78",
    ...(scaled as Record<keyof typeof textColors, string>),
  };
}
