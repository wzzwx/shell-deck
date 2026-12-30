import { getCurrentWindow } from "@tauri-apps/api/window";

/** 视口排版尺寸与原生窗口尺寸允许的最大偏差（CSS px）。 */
export const SIZE_TOLERANCE_PX = 2;

export function needsNativeSizeOverride(
  viewWidth: number,
  viewHeight: number,
  nativeWidth: number,
  nativeHeight: number,
): boolean {
  return (
    Math.abs(viewWidth - nativeWidth) > SIZE_TOLERANCE_PX ||
    Math.abs(viewHeight - nativeHeight) > SIZE_TOLERANCE_PX
  );
}

/**
 * WebView2 透明窗口在最大化/还原后，可能把整个 WebView 的排版尺寸卡在旧值——
 * 页面布局、ResizeObserver、xterm 的行列与滚动区域全部按旧尺寸计算，
 * 底部内容被物理窗口裁掉，拉高窗口才能看到（Tauri #13906）。
 *
 * ResizeObserver 在这种情况下不会触发（排版尺寸没变），所以必须靠 Tauri
 * 原生 resize 事件驱动：拿到真实窗口尺寸（物理像素 / scaleFactor = CSS px），
 * 与排版尺寸对比，不一致就把 .app-shell 强制定死成原生尺寸触发重排；
 * WebView 恢复一致后解除，回到 100vh 自适应。
 */
export function installWindowSizeSync(): void {
  let appWindow: ReturnType<typeof getCurrentWindow>;
  try {
    appWindow = getCurrentWindow();
  } catch {
    // 浏览器调试模式等非 Tauri 环境下跳过
    return;
  }
  let timer: number | undefined;
  let settleTimer: number | undefined;

  const sync = async (nativeWidth?: number, nativeHeight?: number) => {
    try {
      if (nativeWidth === undefined || nativeHeight === undefined) {
        const size = await appWindow.innerSize();
        nativeWidth = size.width;
        nativeHeight = size.height;
      }
      const factor = await appWindow.scaleFactor();
      const logicalWidth = nativeWidth / factor;
      const logicalHeight = nativeHeight / factor;
      const shell = document.querySelector<HTMLElement>(".app-shell");
      if (!shell) return;
      if (
        needsNativeSizeOverride(
          window.innerWidth,
          window.innerHeight,
          logicalWidth,
          logicalHeight,
        )
      ) {
        shell.style.width = `${Math.round(logicalWidth)}px`;
        shell.style.height = `${Math.round(logicalHeight)}px`;
      } else {
        shell.style.width = "";
        shell.style.height = "";
      }
    } catch {
      // 浏览器调试模式等非 Tauri 环境下跳过
    }
  };

  const schedule = (nativeWidth: number, nativeHeight: number) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void sync(nativeWidth, nativeHeight), 120);
    /* WebView 恢复可能滞后，补一次延迟同步 */
    window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => void sync(), 500);
  };

  void appWindow
    .onResized(({ payload }) => schedule(payload.width, payload.height))
    .catch(() => undefined);
}
