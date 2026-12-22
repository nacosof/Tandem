import { useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  convertVideoPath,
  pickVideoFile,
  previewVideoPath,
  saveConvertedVideo,
  type PickedVideo,
} from "../../shared/api/tools";
import { useT } from "../../shared/i18n/useT";
import { IconDelete } from "../../shared/ui/IconDelete";
import type { MessageKey } from "../../shared/i18n/messages";

export type VideoFormat = "mp4" | "mov" | "webm" | "mkv" | "avi" | "m4v" | "wmv" | "mpg" | "3gp";

const VIDEO_FORMATS: { id: VideoFormat; name: MessageKey }[] = [
  { id: "mp4", name: "tools.mp4" },
  { id: "mov", name: "tools.mov" },
  { id: "webm", name: "tools.webm" },
  { id: "mkv", name: "tools.mkv" },
  { id: "avi", name: "tools.avi" },
  { id: "m4v", name: "tools.m4v" },
  { id: "wmv", name: "tools.wmv" },
  { id: "mpg", name: "tools.mpg" },
  { id: "3gp", name: "tools.3gp" },
];

type Props = {
  onClose: () => void;
};

export function ConvertVideoModal({ onClose }: Props) {
  const t = useT();
  const [format, setFormat] = useState<VideoFormat>("mp4");
  const [picked, setPicked] = useState<PickedVideo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const busyRef = useRef(false);
  busyRef.current = busy;

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let alive = true;
    let unlisten: (() => void) | undefined;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (!alive || busyRef.current) return;
        const payload = event.payload;
        if (payload.type === "enter" || payload.type === "over") {
          setDragOver(true);
          return;
        }
        if (payload.type === "leave") {
          setDragOver(false);
          return;
        }
        if (payload.type !== "drop") return;
        setDragOver(false);
        const path = payload.paths[0];
        if (!path) return;
        setBusy(true);
        setError(null);
        setSaved(false);
        previewVideoPath(path)
          .then((video) => {
            if (!alive) return;
            setPicked(video);
          })
          .catch((err) => {
            if (!alive) return;
            setError(err instanceof Error ? err.message : String(err));
          })
          .finally(() => {
            if (alive) setBusy(false);
          });
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);

  async function chooseFile() {
    if (busy) return;
    setError(null);
    setSaved(false);
    setBusy(true);
    try {
      const video = await pickVideoFile();
      if (video) setPicked(video);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function convertAndSave() {
    if (!picked || busy) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const converted = await convertVideoPath(picked.path, format);
      const path = await saveConvertedVideo(converted.path, converted.name);
      if (path) setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const title = t("tools.convertVideo");

  return (
    <div className="capture-overlay" role="presentation" onMouseDown={() => !busy && onClose()}>
      <div
        className={`capture-modal tools-modal${dragOver ? " is-dragover" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="capture-top">
          <h2>{title}</h2>
          <IconDelete
            className="is-neutral"
            aria-label={t("title.close")}
            title={t("title.close")}
            disabled={busy}
            onClick={onClose}
          />
        </div>

        <div className="tools-formats" role="group" aria-label={title}>
          {VIDEO_FORMATS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`tools-format${format === item.id ? " is-active" : ""}`}
              aria-pressed={format === item.id}
              disabled={busy}
              onClick={() => setFormat(item.id)}
            >
              {t(item.name)}
            </button>
          ))}
        </div>

        <button
          type="button"
          className={`tools-drop${picked ? " has-preview" : ""}`}
          onClick={() => void chooseFile()}
          disabled={busy}
        >
          {picked ? (
            <>
              <img src={picked.preview} alt="" />
              <span>{picked.name}</span>
            </>
          ) : (
            <span>{t("tools.dropVideo")}</span>
          )}
        </button>

        {error && <p className="tools-error">{error}</p>}
        {saved && <p className="tools-saved">{t("tools.saved")}</p>}

        <div className="tools-actions">
          <button
            type="button"
            className="capture-save"
            disabled={!picked || busy}
            onClick={() => void convertAndSave()}
          >
            {busy ? t("tools.converting") : t("tools.convertSave")}
          </button>
        </div>
      </div>
    </div>
  );
}
