import { useEffect, useRef, useState } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import { Channel, invoke } from "@tauri-apps/api/core";
import { CircleX, ClipboardPaste, Copy, Eraser, SquarePlus } from "lucide-react";
import { buildTheme } from "../terminalTheme";
import ContextMenu, { type ContextMenuRow } from "./ContextMenu";
import type { AppSettings, TerminalTab } from "../types";

interface Props {
  tab: TerminalTab;
  active: boolean;
  settings: AppSettings;
  onNewTab: () => void;
  onCloseTab: () => void;
}

function copySelection(terminal: Terminal | null) {
  const selection = terminal?.getSelection();
  if (!selection) return;
  void navigator.clipboard.writeText(selection).catch(() => undefined);
}

function pasteClipboard(terminal: Terminal | null) {
  if (!terminal) return;
  void navigator.clipboard
    .readText()
    .then((text) => {
      if (!text) return;
      terminal.paste(text);
      terminal.focus();
    })
    .catch(() => undefined);
}

export default function TerminalPane({ tab, active, settings, onNewTab, onCloseTab }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; selection: string } | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const terminal = new Terminal({
      cols: 80,
      rows: 24,
      cursorBlink: true,
      scrollback: settings.scrollback,
      fontFamily: "'Cascadia Mono', Consolas, 'Courier New', monospace",
      fontSize: settings.fontSize,
      lineHeight: 1.15,
      allowTransparency: true,
      windowsPty: {
        backend: "conpty",
      },
      minimumContrastRatio: 1,
      theme: buildTheme(settings.terminalBrightness),
    });
    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    terminal.open(container);
    try {
      const webglAddon = new WebglAddon();
      webglAddon.onContextLoss(() => webglAddon.dispose());
      terminal.loadAddon(webglAddon);
    } catch {
      // WebGL 不可用时回退到默认 canvas 渲染
    }
    terminalRef.current = terminal;
    fitAddonRef.current = fitAddon;
    terminal.focus();

    terminal.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown" || !event.ctrlKey || !event.shiftKey) return true;
      if (event.code === "KeyC") {
        copySelection(terminal);
        return false;
      }
      if (event.code === "KeyV") {
        pasteClipboard(terminal);
        return false;
      }
      return true;
    });

    const dataDisposable = terminal.onData((data) => {
      void invoke("write_session", {
        sessionId: tab.sessionId,
        data,
      }).catch(() => undefined);
    });

    let disposed = false;
    const outputChannel = new Channel<ArrayBuffer>();
    outputChannel.onmessage = (chunk) => {
      if (!disposed) terminal.write(new Uint8Array(chunk));
    };

    /* 延后一拍启动，避免 React StrictMode 的首次挂载/清理把输出通道绑定到已卸载实例 */
    const startTimer = window.setTimeout(() => {
      if (disposed) return;
      void invoke("start_session", {
        sessionId: tab.sessionId,
        onOutput: outputChannel,
      }).catch((err) => {
        if (!disposed) terminal.write(`无法启动终端输出: ${String(err)}\r\n`);
      });
    }, 0);

    const resizeDisposable = terminal.onResize(({ cols, rows }) => {
      void invoke("resize_session", {
        sessionId: tab.sessionId,
        cols,
        rows,
      }).catch(() => undefined);
    });

    let resizeTimer: number | undefined;
    let settleTimer: number | undefined;
    const doFit = () => {
      if (container.clientWidth === 0 || container.clientHeight === 0) return;
      fitAddon.fit();
      /* 最大化/还原后 WebGL 可能保留旧尺寸的画面，强制整屏重绘 */
      terminal.refresh(0, terminal.rows - 1);
    };
    const resize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(doFit, 80);
      /* 最大化/还原时 WebView2 可能延迟才稳定到最终尺寸，补一次延迟 fit，
         否则提示符/输入行会停在旧高度、超出可视区底部 */
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(doFit, 400);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    return () => {
      disposed = true;
      terminalRef.current = null;
      fitAddonRef.current = null;
      observer.disconnect();
      window.clearTimeout(resizeTimer);
      window.clearTimeout(settleTimer);
      window.clearTimeout(startTimer);
      dataDisposable.dispose();
      resizeDisposable.dispose();
      terminal.dispose();
    };
  }, [tab.sessionId]);

  useEffect(() => {
    const terminal = terminalRef.current;
    if (!terminal) return;

    terminal.options.fontSize = settings.fontSize;
    terminal.options.scrollback = settings.scrollback;
    terminal.options.theme = buildTheme(settings.terminalBrightness);
    if (active) {
      const frame = requestAnimationFrame(() => fitAddonRef.current?.fit());
      return () => cancelAnimationFrame(frame);
    }
  }, [
    settings.fontSize,
    settings.scrollback,
    settings.terminalBrightness,
    active,
  ]);

  useEffect(() => {
    if (active) {
      const frame = requestAnimationFrame(() => {
        terminalRef.current?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [active]);

  const menuRows: ContextMenuRow[] = menu
    ? [
        {
          key: "copy",
          label: "复制",
          icon: <Copy size={14} />,
          disabled: menu.selection.length === 0,
          onSelect: () => copySelection(terminalRef.current),
        },
        {
          key: "paste",
          label: "粘贴",
          icon: <ClipboardPaste size={14} />,
          onSelect: () => pasteClipboard(terminalRef.current),
        },
        {
          key: "clear",
          label: "清空",
          icon: <Eraser size={14} />,
          onSelect: () => terminalRef.current?.clear(),
        },
        "separator",
        {
          key: "new-tab",
          label: "新建终端",
          icon: <SquarePlus size={14} />,
          onSelect: onNewTab,
        },
        {
          key: "close-tab",
          label: "关闭当前终端",
          icon: <CircleX size={14} />,
          danger: true,
          onSelect: onCloseTab,
        },
      ]
    : [];

  return (
    <>
      <div
        ref={containerRef}
        className="terminal-pane"
        tabIndex={0}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setMenu({
            x: event.clientX,
            y: event.clientY,
            selection: terminalRef.current?.getSelection() ?? "",
          });
        }}
      />
      {menu ? (
        <ContextMenu x={menu.x} y={menu.y} rows={menuRows} onClose={() => setMenu(null)} />
      ) : null}
    </>
  );
}
