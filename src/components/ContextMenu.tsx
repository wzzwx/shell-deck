import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";

export interface ContextMenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export type ContextMenuRow = ContextMenuItem | "separator";

interface Props {
  x: number;
  y: number;
  rows: ContextMenuRow[];
  onClose: () => void;
}

/** 通用右键菜单：渲染到 document.body，外部点击 / 滚轮 / Esc 关闭。 */
export default function ContextMenu({ x, y, rows, onClose }: Props) {
  useEffect(() => {
    const closeOnPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(".context-menu")) return;
      onClose();
    };
    const closeOnKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("pointerdown", closeOnPointerDown, true);
    window.addEventListener("wheel", onClose, { passive: true });
    window.addEventListener("resize", onClose);
    window.addEventListener("keydown", closeOnKeyDown);
    return () => {
      window.removeEventListener("pointerdown", closeOnPointerDown, true);
      window.removeEventListener("wheel", onClose);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("keydown", closeOnKeyDown);
    };
  }, [onClose]);

  return createPortal(
    <div
      className="context-menu"
      role="menu"
      style={{
        left: Math.max(8, Math.min(x, window.innerWidth - 196)),
        top: Math.max(8, Math.min(y, window.innerHeight - rows.length * 32 - 24)),
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {rows.map((row, index) =>
        row === "separator" ? (
          <div key={`separator-${index}`} className="menu-separator" />
        ) : (
          <button
            key={row.key}
            type="button"
            role="menuitem"
            className={row.danger ? "danger-item" : ""}
            disabled={row.disabled}
            onClick={() => {
              onClose();
              row.onSelect();
            }}
          >
            {row.icon}
            <span>{row.label}</span>
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}
