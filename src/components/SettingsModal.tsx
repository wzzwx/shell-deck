import { useState, type FormEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { Check, File, Image, Settings, Trash2, X } from "lucide-react";
import type { AppSettings, ShellType } from "../types";

interface Props {
  settings: AppSettings;
  backgroundDataUrl: string | null;
  onCancel: () => void;
  onSave: (settings: AppSettings) => void;
}

const shellOptions: Array<{ value: ShellType; label: string }> = [
  { value: "powershell", label: "PowerShell" },
  { value: "cmd", label: "CMD" },
  { value: "gitbash", label: "Git Bash" },
];

export default function SettingsModal({
  settings,
  backgroundDataUrl,
  onCancel,
  onSave,
}: Props) {
  const [defaultShell, setDefaultShell] = useState<ShellType>(settings.defaultShell);
  const [autoOpen, setAutoOpen] = useState(settings.autoOpenFirstTerminal);
  const [scrollback, setScrollback] = useState(String(settings.scrollback));
  const [fontSize, setFontSize] = useState(String(settings.fontSize));
  const [backgroundImage, setBackgroundImage] = useState(settings.backgroundImage ?? "");
  const [backgroundPreview, setBackgroundPreview] = useState<string | null>(backgroundDataUrl);
  const [backgroundOpacity, setBackgroundOpacity] = useState(settings.backgroundOpacity);
  const [windowOpacity, setWindowOpacity] = useState(settings.windowOpacity);
  const [terminalBrightness, setTerminalBrightness] = useState(settings.terminalBrightness);
  const [paths, setPaths] = useState({
    powershell: settings.shellPaths.powershell ?? "",
    cmd: settings.shellPaths.cmd ?? "",
    gitbash: settings.shellPaths.gitbash ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const selectPath = async (shell: ShellType) => {
    const label = shellOptions.find((option) => option.value === shell)?.label ?? "";
    const selected = await open({
      multiple: false,
      title: `选择${label}可执行文件`,
      filters: [{ name: "可执行文件", extensions: ["exe"] }],
    });
    if (typeof selected === "string") {
      setPaths((current) => ({ ...current, [shell]: selected }));
      setError(null);
    }
  };

  const selectBackgroundImage = async () => {
    try {
      const selected = await open({
        multiple: false,
        title: "选择背景图",
        filters: [{ name: "图片", extensions: ["png", "jpg", "jpeg", "webp", "bmp"] }],
      });
      if (typeof selected !== "string") return;
      const importedPath = await invoke<string>("import_background_image", {
        path: selected,
      });
      const importedPreview = await invoke<string>("read_background_image", {
        path: importedPath,
      });
      setBackgroundImage(importedPath);
      setBackgroundPreview(importedPreview);
      setError(null);
    } catch (err) {
      setError(String(err));
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();

    const scrollbackValue = Number(scrollback);
    const fontSizeValue = Number(fontSize);
    if (!Number.isInteger(scrollbackValue) || scrollbackValue < 100 || scrollbackValue > 100000) {
      setError("回滚行数必须在 100 到 100000 之间");
      return;
    }
    if (!Number.isInteger(fontSizeValue) || fontSizeValue < 10 || fontSizeValue > 24) {
      setError("字体大小必须在 10 到 24 之间");
      return;
    }
    if (backgroundOpacity < 0 || backgroundOpacity > 100) {
      setError("背景图不透明度必须在 0% 到 100% 之间");
      return;
    }
    if (
      !Number.isInteger(windowOpacity) ||
      windowOpacity < 40 ||
      windowOpacity > 100
    ) {
      setError("窗口不透明度必须在 40% 到 100% 之间");
      return;
    }
    if (
      !Number.isInteger(terminalBrightness) ||
      terminalBrightness < 60 ||
      terminalBrightness > 160
    ) {
      setError("终端文字亮度必须在 60% 到 160% 之间");
      return;
    }

    setChecking(true);
    setError(null);
    try {
      for (const option of shellOptions) {
        const path = paths[option.value]?.trim() ?? "";
        if (!path) continue;
        const exists = await invoke<boolean>("path_is_file", { path });
        if (!exists) {
          setError(`${option.label}路径不存在或不是文件`);
          return;
        }
      }

      onSave({
        defaultShell,
        autoOpenFirstTerminal: autoOpen,
        scrollback: scrollbackValue,
        fontSize: fontSizeValue,
        backgroundImage: backgroundImage.trim() || null,
        backgroundOpacity,
        windowOpacity,
        terminalBrightness,
        shellPaths: {
          powershell: paths.powershell.trim() || null,
          cmd: paths.cmd.trim() || null,
          gitbash: paths.gitbash.trim() || null,
        },
      });
    } catch (err) {
      setError(String(err));
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <form className="modal settings-modal" onSubmit={submit} onMouseDown={(event) => event.stopPropagation()}>
        <header className="modal-header">
          <h2>
            <Settings size={17} />
            设置
          </h2>
          <button type="button" className="icon-button" onClick={onCancel} title="取消">
            <X size={16} />
          </button>
        </header>

        <div className="settings-form">
          <section className="settings-section">
            <h3>终端</h3>
            <div className="field">
              <span>默认命令行</span>
              <div className="segmented">
                {shellOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={defaultShell === option.value ? "selected" : ""}
                    onClick={() => setDefaultShell(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={autoOpen}
                onChange={(event) => setAutoOpen(event.target.checked)}
              />
              <span>启动时打开第一个终端</span>
            </label>

            <div className="settings-number-grid">
              <label className="field">
                <span>回滚行数</span>
                <input
                  type="number"
                  min={100}
                  max={100000}
                  step={100}
                  value={scrollback}
                  onChange={(event) => setScrollback(event.target.value)}
                />
              </label>
              <label className="field">
                <span>字体大小</span>
                <input
                  type="number"
                  min={10}
                  max={24}
                  step={1}
                  value={fontSize}
                  onChange={(event) => setFontSize(event.target.value)}
                />
              </label>
            </div>
          </section>

          <section className="settings-section">
            <h3>外观</h3>
            <div className="field">
              <span>背景图</span>
              <div className="background-row">
                <input value={backgroundImage} readOnly placeholder="未设置" />
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => void selectBackgroundImage()}
                  title="选择背景图"
                >
                  <Image size={16} />
                </button>
                <button
                  type="button"
                  className="icon-button danger"
                  onClick={() => {
                    setBackgroundImage("");
                    setBackgroundPreview(null);
                  }}
                  disabled={!backgroundImage}
                  title="清除背景图"
                >
                  <Trash2 size={16} />
                </button>
              </div>
              {backgroundImage ? (
                <div
                  className="background-preview"
                  style={{
                    backgroundImage: backgroundPreview ? `url("${backgroundPreview}")` : "none",
                    opacity: backgroundOpacity / 100,
                  }}
                />
              ) : null}
            </div>

            <label className="slider-row">
              <span>背景图不透明度</span>
              <input
                type="range"
                min={0}
                max={100}
                value={backgroundOpacity}
                onChange={(event) => setBackgroundOpacity(Number(event.target.value))}
              />
              <span className="slider-value">{backgroundOpacity}%</span>
            </label>

            <label className="slider-row">
              <span>窗口不透明度</span>
              <input
                type="range"
                min={40}
                max={100}
                value={windowOpacity}
                onChange={(event) =>
                  setWindowOpacity(Number(event.target.value))
                }
              />
              <span className="slider-value">{windowOpacity}%</span>
            </label>

            <label className="slider-row">
              <span>终端文字亮度</span>
              <input
                type="range"
                min={60}
                max={160}
                value={terminalBrightness}
                onChange={(event) =>
                  setTerminalBrightness(Number(event.target.value))
                }
              />
              <span className="slider-value">{terminalBrightness}%</span>
            </label>
          </section>

          <section className="settings-section">
            <h3>命令路径</h3>
            <div className="shell-path-list">
              {shellOptions.map((option) => (
                <label key={option.value} className="field">
                  <span>{option.label}</span>
                  <div className="path-row">
                    <input
                      value={paths[option.value] ?? ""}
                      onChange={(event) =>
                        setPaths((current) => ({
                          ...current,
                          [option.value]: event.target.value,
                        }))
                      }
                      placeholder="自动查找"
                    />
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => void selectPath(option.value)}
                      title={`选择${option.label}文件`}
                    >
                      <File size={16} />
                    </button>
                  </div>
                </label>
              ))}
            </div>
          </section>
        </div>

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
