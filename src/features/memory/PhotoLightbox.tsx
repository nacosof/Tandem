import { useEffect, useState } from "react";
import { useT } from "../../shared/i18n/useT";
import { IconDelete } from "../../shared/ui/IconDelete";
import { IconChevron } from "../../shared/ui/icons";
import type { StoredFileDto } from "../../shared/api/memory";
import { ensureMedia, peekMedia, type CachedMedia } from "./mediaCache";
import { VideoPlayer } from "./VideoPlayer";

type Props = {
  files: StoredFileDto[];
  index: number;
  onClose: () => void;
  onIndexChange: (index: number) => void;
};

function isImage(file: StoredFileDto) {
  return file.kind === "image" || file.mime.startsWith("image/");
}

function isVideo(file: StoredFileDto) {
  return file.kind === "video" || file.mime.startsWith("video/");
}

function isAudio(file: StoredFileDto) {
  return file.kind === "audio" || file.mime.startsWith("audio/");
}

export function PhotoLightbox({ files, index, onClose, onIndexChange }: Props) {
  const t = useT();
  const current = files[index] ?? null;
  const [media, setMedia] = useState<CachedMedia | null>(() =>
    current ? peekMedia(current.id) : null,
  );
  const display =
    current && peekMedia(current.id)
      ? peekMedia(current.id)
      : media && current && media.id === current.id
        ? media
        : null;

  useEffect(() => {
    if (!current) {
      setMedia(null);
      return;
    }
    const cached = peekMedia(current.id);
    if (cached) setMedia(cached);

    let alive = true;
    const targets = [current.id];
    if (index > 0) targets.push(files[index - 1].id);
    if (index < files.length - 1) targets.push(files[index + 1].id);

    void Promise.all(targets.map((id) => ensureMedia(id)))
      .then(() => {
        if (!alive) return;
        const next = peekMedia(current.id);
        if (next) setMedia(next);
      })
      .catch(() => {
        if (alive && !peekMedia(current.id)) setMedia(null);
      });

    return () => {
      alive = false;
    };
  }, [current?.id, index, files]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight" && index < files.length - 1) onIndexChange(index + 1);
      if (event.key === "ArrowLeft" && index > 0) onIndexChange(index - 1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, files.length, onClose, onIndexChange]);

  if (!current) return null;

  function stop(event: { stopPropagation: () => void }) {
    event.stopPropagation();
  }

  return (
    <div
      className="photo-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={t("memory.closePhoto")}
      onClick={onClose}
    >
      <div className="photo-lightbox-backdrop" aria-hidden="true" />
      <div className="photo-lightbox-stage">
        {!display ? (
          <div className="photo-lightbox-pending" />
        ) : isImage(current) ? (
          <img src={display.src} alt="" onClick={stop} />
        ) : isVideo(current) ? (
          <VideoPlayer key={display.id} src={display.src} onInteract={stop} />
        ) : isAudio(current) ? (
          <audio key={display.id} src={display.src} controls autoPlay onClick={stop} />
        ) : (
          <a
            className="photo-lightbox-download"
            href={display.src}
            download={current.name}
            onClick={stop}
          >
            {current.name}
          </a>
        )}
        {files.length > 1 && (
          <div className="photo-lightbox-meta" onClick={stop}>
            <span>
              {index + 1} / {files.length}
            </span>
          </div>
        )}
      </div>
      {index > 0 && (
        <button
          type="button"
          className="photo-lightbox-nav is-prev"
          aria-label={t("memory.prevPhoto")}
          onClick={(event) => {
            stop(event);
            onIndexChange(index - 1);
          }}
        >
          <IconChevron />
        </button>
      )}
      {index < files.length - 1 && (
        <button
          type="button"
          className="photo-lightbox-nav is-next"
          aria-label={t("memory.nextPhoto")}
          onClick={(event) => {
            stop(event);
            onIndexChange(index + 1);
          }}
        >
          <IconChevron />
        </button>
      )}
      <IconDelete
        className="is-neutral photo-lightbox-close"
        aria-label={t("memory.closePhoto")}
        title={t("memory.closePhoto")}
        onClick={onClose}
      />
    </div>
  );
}
