import { useState } from "react";
import { useT } from "../../shared/i18n/useT";
import type { MessageKey } from "../../shared/i18n/messages";
import { ConvertModal } from "./ConvertModal";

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
  const [open, setOpen] = useState(false);

  return (
    <section className="tools-page">
      <div className="tools-grid">
        <button type="button" className="tools-card" onClick={() => setOpen(true)}>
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
      </div>
      {open && <ConvertModal onClose={() => setOpen(false)} />}
    </section>
  );
}
