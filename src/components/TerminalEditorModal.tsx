import { useState, type FormEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { Check, FolderOpen, X } from "lucide-react";
import type { TerminalNode } from "../types";
import { createId } from "../tree";

interface Props {
  parentLabel: string;
  node: TerminalNode | null;
  parentId: string | null;
  onCancel: () => void;
  onSave: (node: TerminalNode, parentId: string | null) => void;
}

export default function TerminalEditorModal({
  parentLabel,
  node,
  parentId,
  onCancel,
  onSave,
}: Props) {
  const [name, setName] = useState(node?.name ?? "");
  const [cwd, setCwd] = useState(node?.cwd ?? "");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const selectDirectory = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: "选择工作目录",
    });
    if (typeof selected === "string") {
      setCwd(selected);
      setError(null);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError("请输入项目名称");
      return;
    }
    if (!cwd.trim()) {
      setError("请选择或输入工作目录");
      return;
    }

    setChecking(true);
    setError(null);
    try {
      const exists = await invoke<boolean>("path_exists", { path: cwd });
      if (!exists) {
        setError("目录不存在");
        return;
      }

      onSave(
        {
          type: "terminal",
          id: node?.id ?? createId("terminal"),
          name: name.trim(),
          cwd: cwd.trim(),
        },
        parentId,
      );
    } catch (err) {
      setError(String(err));
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <form className="modal" onSubmit={submit} onMouseDown={(event) => event.stopPropagation()}>
        <header className="modal-header">
          <h2>{node ? "编辑项目" : "新建项目"}</h2>
          <button type="button" className="icon-button" onClick={onCancel} title="取消">
            <X size={16} />
          </button>
        </header>

        <label className="field">
          <span>所属分组</span>
          <input value={parentLabel} readOnly />
        </label>

        <label className="field">
          <span>名称</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="例如：我的项目"
            autoFocus
          />
        </label>

        <label className="field">
          <span>工作目录</span>
          <div className="path-row">
            <input
              value={cwd}
              onChange={(event) => setCwd(event.target.value)}
              placeholder="F:\projects\demo"
            />
            <button type="button" className="icon-button" onClick={selectDirectory} title="选择目录">
              <FolderOpen size={16} />
            </button>
          </div>
        </label>

        {error ? <p className="form-error">{error}</p> : null}

        <footer className="modal-footer">
          <button type="button" className="secondary-button" onClick={onCancel}>
            取消
          </button>
          <button type="submit" className="primary-button" disabled={checking}>
            <Check size={15} />
            {checking ? "检查中" : "保存"}
          </button>
        </footer>
      </form>
    </div>
  );
}
