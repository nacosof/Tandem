import { useEffect, type ReactNode } from "react";
import { useT } from "../../shared/i18n/useT";
import { IconDelete } from "../../shared/ui/IconDelete";

type Props = {
  title: string;
  onClose: () => void;
  children: ReactNode;
};

export function ToolModal({ title, onClose, children }: Props) {
  const t = useT();

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="capture-overlay" role="presentation" onMouseDown={onClose}>
      <div
        className="capture-modal tools-modal"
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
            onClick={onClose}
          />
        </div>
        {children}
      </div>
    </div>
  );
}

export async function copyText(value: string) {
  await navigator.clipboard.writeText(value);
}

export function downloadUrl(url: string, name: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
}

export function randomInt(max: number) {
  const limit = Math.floor(0x100000000 / max) * max;
  const buffer = new Uint32Array(1);
  do {
    crypto.getRandomValues(buffer);
  } while (buffer[0] >= limit);
  return buffer[0] % max;
}
