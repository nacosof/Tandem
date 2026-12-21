import { useEffect, useState, type MouseEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useT } from "../i18n/useT";
import { isMacOS } from "../platform";
import { IconPanel } from "../ui/icons";

type TitleBarProps = {
  navCollapsed: boolean;
  onToggleNav: () => void;
};

function appWindow() {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return null;
  return getCurrentWindow();
}

export function TitleBar({ navCollapsed, onToggleNav }: TitleBarProps) {
  const t = useT();
  const [maximized, setMaximized] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const current = appWindow();
    if (!current) return;
    let unlisten: (() => void) | undefined;

    const syncWindowState = () => {
      if (!isMacOS) {
        current
          .isMaximized()
          .then(setMaximized)
          .catch(() => undefined);
      }

      current
        .isFullscreen()
        .then(setFullscreen)
        .catch(() => undefined);
    };

    syncWindowState();

    current
      .onResized(() => {
        syncWindowState();
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => undefined);

    return () => {
      unlisten?.();
    };
  }, []);

  async function minimize() {
    await appWindow()?.minimize();
  }

  async function toggleMaximize() {
    await appWindow()?.toggleMaximize();
  }

  async function close() {
    await appWindow()?.close();
  }

  function onDragMouseDown(event: MouseEvent<HTMLElement>) {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest(".title-bar-action, .title-bar-traffic-spacer")) return;
    void appWindow()?.startDragging();
  }

  const panelButton = (
    <button
      type="button"
      className={`title-bar-action is-panel${navCollapsed ? "" : " is-open"}`}
      title={navCollapsed ? t("title.showPanel") : t("title.hidePanel")}
      aria-label={navCollapsed ? t("title.showPanel") : t("title.hidePanel")}
      onClick={onToggleNav}
    >
      <IconPanel />
    </button>
  );

  return (
    <header
      className={`title-bar${isMacOS ? " is-macos" : ""}${fullscreen ? " is-fullscreen" : ""}`}
      data-tauri-drag-region
      onMouseDown={onDragMouseDown}
    >
      {isMacOS && (
        <div className="title-bar-mac-leading">
          <div className="title-bar-traffic-spacer" aria-hidden="true" />
          {panelButton}
        </div>
      )}
      <div className="title-bar-left" data-tauri-drag-region>
        <span className="title-bar-logo-wrap" data-tauri-drag-region>
          <img className="title-bar-logo" src="/logo-mark.png" alt="" width={20} height={20} draggable={false} />
        </span>
        <span className="title-bar-name" data-tauri-drag-region>
          Tandem
        </span>
      </div>
      <div className="title-bar-spacer" data-tauri-drag-region />
      <div className="title-bar-actions">
        {!isMacOS && panelButton}
        {!isMacOS && (
          <>
            <button
              type="button"
              className="title-bar-action"
              title={t("title.minimize")}
              aria-label={t("title.minimize")}
              onClick={minimize}
            >
              <svg viewBox="0 0 12 12" aria-hidden="true">
                <path d="M2 6h8" />
              </svg>
            </button>
            <button
              type="button"
              className="title-bar-action"
              title={maximized ? t("title.restore") : t("title.maximize")}
              aria-label={maximized ? t("title.restore") : t("title.maximize")}
              onClick={toggleMaximize}
            >
              {maximized ? (
                <svg viewBox="0 0 12 12" aria-hidden="true">
                  <path d="M3.5 4.5h5v5h-5zM3.5 4.5V3h5.5v5.5H8" />
                </svg>
              ) : (
                <svg viewBox="0 0 12 12" aria-hidden="true">
                  <rect x="2.5" y="2.5" width="7" height="7" rx="0.5" />
                </svg>
              )}
            </button>
            <button
              type="button"
              className="title-bar-action is-close"
              title={t("title.close")}
              aria-label={t("title.close")}
              onClick={close}
            >
              <svg viewBox="0 0 12 12" aria-hidden="true">
                <path d="M3 3l6 6M9 3L3 9" />
              </svg>
            </button>
          </>
        )}
      </div>
    </header>
  );
}
