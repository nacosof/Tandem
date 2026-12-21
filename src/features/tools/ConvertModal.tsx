import { useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  convertImageBytes,
  convertImagePath,
  pickImageFile,
  previewImageBytes,
  previewImagePath,
  saveConvertedImage,
  type PickedImage,
} from "../../shared/api/tools";
import { useT } from "../../shared/i18n/useT";
import { IconDelete } from "../../shared/ui/IconDelete";
import { CONVERT_FORMATS, type ConvertFormat } from "./ToolsPage";

type Props = {
  onClose: () => void;
};

function readFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(file);
  });
}

export function ConvertModal({ onClose }: Props) {
  const t = useT();
  const [format, setFormat] = useState<ConvertFormat>("png");
  const [picked, setPicked] = useState<PickedImage | null>(null);
  const [bytes, setBytes] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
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
        previewImagePath(path)
          .then((image) => {
            if (!alive) return;
            setPicked(image);
            setBytes(null);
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
    if ("__TAURI_INTERNALS__" in window) {
      setBusy(true);
      try {
        const image = await pickImageFile();
        if (image) {
          setPicked(image);
          setBytes(null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
      return;
    }
    fileRef.current?.click();
  }

  async function onBrowserFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const data = await readFile(file);
      const image = await previewImageBytes(file.name, data);
      setPicked(image);
      setBytes(data);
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
      const converted = picked.path
        ? await convertImagePath(picked.path, format)
        : await convertImageBytes(picked.name, bytes ?? "", format);
      const path = await saveConvertedImage(converted.name, converted.data);
      if (path) setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const title = t("tools.convert");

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

        <div className="tools-formats" role="group" aria-label={t("tools.convert")}>
          {CONVERT_FORMATS.map((item) => (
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
            <span>{t("tools.drop")}</span>
          )}
        </button>

        <input
          ref={fileRef}
          type="file"
          accept="image/*,.heic,.heif,.tif,.tiff,.avif,.ico"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void onBrowserFile(file);
          }}
        />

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
