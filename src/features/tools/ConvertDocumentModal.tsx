import { useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  convertDocumentPath,
  pickDocumentFile,
  previewDocumentPath,
  saveConvertedDocument,
  type PickedDocument,
} from "../../shared/api/tools";
import { useT } from "../../shared/i18n/useT";
import { IconDelete } from "../../shared/ui/IconDelete";
import type { MessageKey } from "../../shared/i18n/messages";

export type DocumentFormat = "docx" | "jpg" | "png" | "txt" | "pdf";

type Direction = {
  id: DocumentFormat;
  source: PickedDocument["kind"];
  name: MessageKey;
};

const DIRECTIONS: Direction[] = [
  { id: "docx", source: "pdf", name: "tools.pdfToDocx" },
  { id: "jpg", source: "pdf", name: "tools.pdfToJpg" },
  { id: "png", source: "pdf", name: "tools.pdfToPng" },
  { id: "txt", source: "pdf", name: "tools.pdfToTxt" },
  { id: "pdf", source: "docx", name: "tools.docxToPdf" },
];

type Props = {
  onClose: () => void;
};

function directionsFor(kind: PickedDocument["kind"] | null) {
  if (!kind) return DIRECTIONS;
  return DIRECTIONS.filter((item) => item.source === kind);
}

function sourceFor(format: DocumentFormat): PickedDocument["kind"] {
  return format === "pdf" ? "docx" : "pdf";
}

export function ConvertDocumentModal({ onClose }: Props) {
  const t = useT();
  const [picked, setPicked] = useState<PickedDocument | null>(null);
  const [format, setFormat] = useState<DocumentFormat>("docx");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const busyRef = useRef(false);
  busyRef.current = busy;
  const directions = directionsFor(picked?.kind ?? null);
  const source = picked?.kind ?? sourceFor(format);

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
        previewDocumentPath(path)
          .then((document) => {
            if (!alive) return;
            applyPicked(document);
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

  function applyPicked(document: PickedDocument) {
    setPicked(document);
    setFormat((current) => {
      const allowed = directionsFor(document.kind);
      return allowed.some((item) => item.id === current) ? current : allowed[0].id;
    });
  }

  async function chooseFile() {
    if (busy) return;
    setError(null);
    setSaved(false);
    setBusy(true);
    try {
      const document = await pickDocumentFile(source);
      if (document) applyPicked(document);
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
      const converted = await convertDocumentPath(picked.path, format);
      const path = await saveConvertedDocument(converted.path, converted.name);
      if (path) setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const title = t("tools.convertDocs");
  const dropLabel = source === "docx" ? t("tools.dropDocx") : t("tools.dropPdf");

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
          {directions.map((item) => (
            <button
              key={`${item.source}-${item.id}`}
              type="button"
              className={`tools-format${format === item.id ? " is-active" : ""}`}
              aria-pressed={format === item.id}
              disabled={busy}
              onClick={() => {
                setFormat(item.id);
                if (picked && picked.kind !== item.source) setPicked(null);
                setSaved(false);
                setError(null);
              }}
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
          <span>{picked ? picked.name : dropLabel}</span>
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
