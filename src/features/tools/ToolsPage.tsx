import { useState } from "react";
import { useT } from "../../shared/i18n/useT";
import type { MessageKey } from "../../shared/i18n/messages";
import { ConvertModal } from "./ConvertModal";
import { ConvertAudioModal } from "./ConvertAudioModal";
import { ConvertDocumentModal } from "./ConvertDocumentModal";
import { ConvertVideoModal } from "./ConvertVideoModal";
import { PasswordModal, QrModal, UuidModal } from "./GeneratorModals";

type ToolId = "photo" | "video" | "audio" | "document" | "qr" | "password" | "uuid";

const GENERATORS: { id: ToolId; mark: string; name: MessageKey; hint: MessageKey }[] = [
  { id: "qr", mark: "is-qr", name: "tools.qr", hint: "tools.qrHint" },
  { id: "password", mark: "is-password", name: "tools.password", hint: "tools.passwordHint" },
  { id: "uuid", mark: "is-uuid", name: "tools.uuid", hint: "tools.uuidHint" },
];

export type ConvertFormat = "png" | "jpg" | "webp" | "avif" | "gif" | "svg" | "bmp" | "tiff" | "ico";

const FORMATS: {
  id: ConvertFormat;
  name: MessageKey;
  hint: MessageKey;
}[] = [
  { id: "png", name: "tools.png", hint: "tools.pngHint" },
  { id: "jpg", name: "tools.jpg", hint: "tools.jpgHint" },
  { id: "webp", name: "tools.webp", hint: "tools.webpHint" },
  { id: "avif", name: "tools.avif", hint: "tools.avifHint" },
  { id: "gif", name: "tools.gif", hint: "tools.gifHint" },
  { id: "svg", name: "tools.svg", hint: "tools.svgHint" },
  { id: "bmp", name: "tools.bmp", hint: "tools.bmpHint" },
  { id: "tiff", name: "tools.tiff", hint: "tools.tiffHint" },
  { id: "ico", name: "tools.ico", hint: "tools.icoHint" },
];

export const CONVERT_FORMATS = FORMATS;

export function ToolsPage() {
  const t = useT();
  const [open, setOpen] = useState<ToolId | null>(null);

  return (
    <section className="tools-page">
      <div className="tools-grid">
        <button type="button" className="tools-card" onClick={() => setOpen("photo")}>
          <span className="tools-swatch" aria-hidden="true">
            <span className="tools-swatch-top">
              <span className="tools-swatch-title" />
              <span className="tools-swatch-close" />
            </span>
            <span className="tools-swatch-formats">
              <span className="is-on" />
              <span />
              <span />
              <span />
              <span />
              <span />
            </span>
            <span className="tools-swatch-drop" />
            <span className="tools-swatch-actions">
              <span />
            </span>
          </span>
          <span className="tools-card-meta">
            <strong>{t("tools.convert")}</strong>
            <span>{t("tools.convertHint")}</span>
          </span>
        </button>
        <button type="button" className="tools-card" onClick={() => setOpen("video")}>
          <span className="tools-swatch is-video" aria-hidden="true">
            <span className="tools-swatch-top">
              <span className="tools-swatch-title" />
              <span className="tools-swatch-close" />
            </span>
            <span className="tools-swatch-formats">
              <span className="is-on" />
              <span />
              <span />
              <span />
              <span />
              <span />
            </span>
            <span className="tools-swatch-drop" />
            <span className="tools-swatch-actions">
              <span />
            </span>
          </span>
          <span className="tools-card-meta">
            <strong>{t("tools.convertVideo")}</strong>
            <span>{t("tools.convertVideoHint")}</span>
          </span>
        </button>
        <button type="button" className="tools-card" onClick={() => setOpen("audio")}>
          <span className="tools-swatch is-audio" aria-hidden="true">
            <span className="tools-swatch-top">
              <span className="tools-swatch-title" />
              <span className="tools-swatch-close" />
            </span>
            <span className="tools-swatch-formats">
              <span className="is-on" />
              <span />
              <span />
              <span />
              <span />
              <span />
            </span>
            <span className="tools-swatch-drop" />
            <span className="tools-swatch-actions">
              <span />
            </span>
          </span>
          <span className="tools-card-meta">
            <strong>{t("tools.convertAudio")}</strong>
            <span>{t("tools.convertAudioHint")}</span>
          </span>
        </button>
        <button type="button" className="tools-card" onClick={() => setOpen("document")}>
          <span className="tools-swatch is-document" aria-hidden="true">
            <span className="tools-swatch-top">
              <span className="tools-swatch-title" />
              <span className="tools-swatch-close" />
            </span>
            <span className="tools-swatch-formats">
              <span className="is-on" />
              <span />
              <span />
              <span />
            </span>
            <span className="tools-swatch-drop" />
            <span className="tools-swatch-actions">
              <span />
            </span>
          </span>
          <span className="tools-card-meta">
            <strong>{t("tools.convertDocs")}</strong>
            <span>{t("tools.convertDocsHint")}</span>
          </span>
        </button>
        {GENERATORS.map((item) => (
          <button key={item.id} type="button" className="tools-card" onClick={() => setOpen(item.id)}>
            <span className={`tools-swatch ${item.mark}`} aria-hidden="true">
              <span className="tools-swatch-top">
                <span className="tools-swatch-title" />
                <span className="tools-swatch-close" />
              </span>
              <span className="tools-swatch-formats">
                <span className="is-on" />
                <span />
                <span />
              </span>
              <span className="tools-swatch-drop" />
              <span className="tools-swatch-actions">
                <span />
              </span>
            </span>
            <span className="tools-card-meta">
              <strong>{t(item.name)}</strong>
              <span>{t(item.hint)}</span>
            </span>
          </button>
        ))}
      </div>
      {open === "photo" && <ConvertModal onClose={() => setOpen(null)} />}
      {open === "video" && <ConvertVideoModal onClose={() => setOpen(null)} />}
      {open === "audio" && <ConvertAudioModal onClose={() => setOpen(null)} />}
      {open === "document" && <ConvertDocumentModal onClose={() => setOpen(null)} />}
      {open === "qr" && <QrModal onClose={() => setOpen(null)} />}
      {open === "password" && <PasswordModal onClose={() => setOpen(null)} />}
      {open === "uuid" && <UuidModal onClose={() => setOpen(null)} />}
    </section>
  );
}
