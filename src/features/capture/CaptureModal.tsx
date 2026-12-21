import {
  ClipboardEvent as ReactClipboardEvent,
  DragEvent,
  FormEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { captureMemory, prepareChatAttachments } from "../../shared/api/memory";
import { notifyMemoryChanged } from "../../shared/api/memoryEvents";

import { useT } from "../../shared/i18n/useT";
import { IconDelete } from "../../shared/ui/IconDelete";
import { TagInput } from "../../shared/ui/TagInput";
import { IconPaperclip } from "../../shared/ui/icons";
import {
  collectFromClipboard,
  collectFromDataTransfer,
  collectFromFileList,
  pendingFromChat,
  PendingAttachment,
  revokeAll,
  revokeAttachment,
  toChatAttachments,
} from "../ask/attachments";
import { useCaptureModal } from "./CaptureModalContext";

export function CaptureModal() {
  const t = useT();
  const { open, closeCapture, bumpMemory } = useCaptureModal();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tags, setTags] = useState("");
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [saved, setSaved] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const titleRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const attachmentsRef = useRef(attachments);
  const busyRef = useRef(busy);
  attachmentsRef.current = attachments;
  busyRef.current = busy;

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) closeCapture();
    }
    window.addEventListener("keydown", onKeyDown);
    const id = window.requestAnimationFrame(() => titleRef.current?.focus());
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.cancelAnimationFrame(id);
    };
  }, [open, busy, closeCapture]);

  useEffect(() => {
    if (!open) return;

    let alive = true;
    let unlisten: (() => void) | undefined;
    if (!("__TAURI_INTERNALS__" in window)) return;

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
        setError(null);
        const room = 40 - attachmentsRef.current.length;
        if (room <= 0) {
          setError(t("ask.attachTooMany"));
          return;
        }
        void prepareChatAttachments(payload.paths, room)
          .then((prepared) => {
            if (!alive) return;
            const items = pendingFromChat(prepared);
            if (items.length === 0) return;
            setAttachments((prev) => [...prev, ...items].slice(0, 40));
          })
          .catch((err) => {
            if (!alive) return;
            setError(mapAttachError(err));
          });
      })
      .then((fn) => {
        if (!alive) {
          fn();
          return;
        }
        unlisten = fn;
      })
      .catch(() => undefined);

    return () => {
      alive = false;
      setDragOver(false);
      unlisten?.();
    };
  }, [open, t]);

  useEffect(() => {
    if (open) return;
    setTitle("");
    setBody("");
    setTags("");
    setError(null);
    setBusy(false);
    setSaved(false);
    setDragOver(false);
    dragDepth.current = 0;
    setAttachments((prev) => {
      revokeAll(prev);
      return [];
    });
  }, [open]);

  if (!open) return null;

  function mapAttachError(err: unknown) {
    const raw = err instanceof Error ? err.message : String(err);
    if (raw === "TOO_MANY") return t("ask.attachTooMany");
    if (raw.startsWith("IMAGE_TOO_LARGE:")) return t("ask.attachImageTooLarge");
    if (raw.startsWith("FILE_TOO_LARGE:")) return t("ask.attachFileTooLarge");
    return raw;
  }

  async function addPending(items: PendingAttachment[]) {
    if (items.length === 0) return;
    setAttachments((prev) => [...prev, ...items].slice(0, 40));
  }

  async function onPickFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    setError(null);
    try {
      const items = await collectFromFileList(list, attachments.length);
      await addPending(items);
    } catch (err) {
      setError(mapAttachError(err));
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function onPaste(event: ReactClipboardEvent<HTMLTextAreaElement>) {
    try {
      const items = await collectFromClipboard(event.nativeEvent, attachments.length);
      if (items.length === 0) return;
      event.preventDefault();
      setError(null);
      await addPending(items);
    } catch (err) {
      event.preventDefault();
      setError(mapAttachError(err));
    }
  }

  function onDragEnter(event: DragEvent<HTMLFormElement>) {
    if (![...event.dataTransfer.types].includes("Files")) return;
    event.preventDefault();
    dragDepth.current += 1;
    setDragOver(true);
  }

  function onDragOver(event: DragEvent<HTMLFormElement>) {
    if (![...event.dataTransfer.types].includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }

  function onDragLeave(event: DragEvent<HTMLFormElement>) {
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragOver(false);
  }

  async function onDrop(event: DragEvent<HTMLFormElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    if ((event.dataTransfer.files?.length ?? 0) === 0) return;
    setError(null);
    try {
      const items = await collectFromDataTransfer(event.dataTransfer, attachments.length);
      await addPending(items);
    } catch (err) {
      setError(mapAttachError(err));
    }
  }

  function removeAttachment(id: string) {
    setAttachments((prev) => {
      const next = prev.filter((item) => item.id !== id);
      const removed = prev.find((item) => item.id === id);
      if (removed) revokeAttachment(removed);
      return next;
    });
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!body.trim() && attachments.length === 0) {
      setError(t("capture.empty"));
      return;
    }
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const savedItem = await captureMemory({
        body: body.trim(),
        title: title.trim() || null,
        tags: tags.trim() || null,
        attachments: toChatAttachments(attachments),
      });
      bumpMemory(savedItem.id);
      notifyMemoryChanged();
      setSaved(true);
      setTitle("");
      setBody("");
      setTags("");
      setAttachments((prev) => {
        revokeAll(prev);
        return [];
      });
      window.setTimeout(() => closeCapture(), 500);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="capture-overlay" role="presentation" onMouseDown={() => !busy && closeCapture()}>
      <div
        className={`capture-modal${dragOver ? " is-dragover" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={t("capture.title")}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="capture-top">
          <h2>{t("capture.title")}</h2>
          <IconDelete
            className="is-neutral"
            aria-label={t("title.close")}
            title={t("title.close")}
            disabled={busy}
            onClick={closeCapture}
          />
        </div>

        <p className="capture-hint">{t("capture.hint")}</p>

        <form
          className="capture-form"
          onSubmit={onSubmit}
          onDragEnter={onDragEnter}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        >
          {attachments.length > 0 && (
            <ul className="capture-attach-list" aria-label={t("ask.attach")}>
              {attachments.map((item) => (
                <li key={item.id} className="capture-attach-chip">
                  {item.kind === "image" && item.previewUrl ? (
                    <img src={item.previewUrl} alt="" className="capture-attach-thumb" />
                  ) : null}
                  {item.kind === "video" && item.previewUrl ? (
                    <video src={item.previewUrl} className="capture-attach-thumb" muted />
                  ) : null}
                  <span className="capture-attach-name">{item.name}</span>
                  <IconDelete
                    aria-label={t("ask.removeAttach")}
                    title={t("ask.removeAttach")}
                    disabled={busy}
                    onClick={() => removeAttachment(item.id)}
                  />
                </li>
              ))}
            </ul>
          )}

          <input
            ref={titleRef}
            className="capture-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={t("capture.folderName")}
            aria-label={t("capture.folderName")}
            maxLength={96}
            disabled={busy}
          />

          <textarea
            ref={textareaRef}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            onPaste={onPaste}
            placeholder={dragOver ? t("ask.dropHint") : t("capture.placeholder")}
            rows={7}
            disabled={busy}
          />

          <TagInput
            className="capture-tags"
            value={tags}
            onChange={setTags}
            placeholder={t("capture.tagsPlaceholder")}
            aria-label={t("capture.tags")}
            disabled={busy}
          />

          <div className="capture-actions">
            <input
              ref={fileInputRef}
              type="file"
              className="sr-only"
              multiple
              onChange={(event) => onPickFiles(event.target.files)}
            />
            <button
              type="button"
              className="capture-attach-btn"
              aria-label={t("ask.attach")}
              title={t("ask.attach")}
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <IconPaperclip />
            </button>
            <button type="submit" className="capture-save" disabled={busy}>
              {busy ? t("capture.saving") : saved ? t("capture.saved") : t("capture.save")}
            </button>
          </div>

          {error && <p className="capture-error">{error}</p>}
        </form>
      </div>
    </div>
  );
}
