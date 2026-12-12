import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  attachMemoryFiles,
  deleteMemory,
  deleteMemoryFile,
  listMemory,
  listMemoryFiles,
  moveMemoryFile,
  renameMemory,
  updateMemoryBody,
  type StoredFileDto,
} from "../../shared/api/memory";
import { notifyMemoryChanged } from "../../shared/api/memoryEvents";
import type { MemoryItem } from "../../shared/api/types";
import type { MessageKey } from "../../shared/i18n/messages";
import { useT } from "../../shared/i18n/useT";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { IconFolder, IconTrash } from "../../shared/ui/icons";
import { ALL_KINDS } from "../ask/graphSettings";
import {
  collectFromFileList,
  type PendingAttachment,
  revokeAll,
  toChatAttachments,
} from "../ask/attachments";
import { useCaptureModal } from "../capture/CaptureModalContext";
import { prefetchMedia } from "./mediaCache";
import { NoteCanvas, type DropPoint } from "./NoteCanvas";
import {
  insertFilesIntoBody,
  normalizeNoteBody,
  removeFileFromBody,
  removeNodesFromBody,
  sanitizeNoteBody,
} from "./noteBlocks";
import { PhotoLightbox } from "./PhotoLightbox";

function fileKind(file: StoredFileDto) {
  if (file.kind === "image" || file.mime.startsWith("image/")) return "image";
  if (file.kind === "video" || file.mime.startsWith("video/")) return "video";
  if (file.kind === "audio" || file.mime.startsWith("audio/")) return "audio";
  return "file";
}

export function MemoryPage() {
  const t = useT();
  const { memoryEpoch, lastCapturedId, bumpMemory } = useCaptureModal();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<MemoryItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(params.get("id"));
  const [files, setFiles] = useState<StoredFileDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [titleDraft, setTitleDraft] = useState("");
  const [bodyDraft, setBodyDraft] = useState("");
  const bodyDraftRef = useRef("");
  const filesRef = useRef<StoredFileDto[]>([]);
  const attachingRef = useRef(false);
  const [bodySourceId, setBodySourceId] = useState<string | null>(null);
  const [filesReady, setFilesReady] = useState(false);
  const [canvasRev, setCanvasRev] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const addFilesRef = useRef<(list: FileList | File[] | null) => Promise<void>>(async () => {});
  const dropPointRef = useRef<DropPoint | null>(null);
  const quietSaveTimerRef = useRef<number | null>(null);
  const quietSavingRef = useRef(false);
  const quietDirtyRef = useRef(false);

  function writeBodyDraft(value: string) {
    bodyDraftRef.current = value;
    setBodyDraft(value);
  }

  function writeFiles(next: StoredFileDto[]) {
    filesRef.current = next;
    setFiles(next);
  }
  const [confirm, setConfirm] = useState<
    | { kind: "folder"; id: string }
    | { kind: "file"; id: string }
    | { kind: "files"; ids: string[] }
    | null
  >(null);

  const filters = useMemo(
    () =>
      [
        { id: "all", label: t("memory.all") },
        ...ALL_KINDS.map((kind) => ({
          id: kind,
          label: t(`kind.${kind}` as MessageKey),
        })),
      ] as const,
    [t],
  );

  async function reload(preferId?: string | null) {
    try {
      const list = await listMemory(filter === "all" ? undefined : filter);
      setItems(list);
      setError(null);
      setSelectedId((cur) => {
        if (preferId && list.some((item) => item.id === preferId)) return preferId;
        const fromUrl = params.get("id");
        if (fromUrl && list.some((item) => item.id === fromUrl)) return fromUrl;
        if (cur && list.some((item) => item.id === cur)) return cur;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  useEffect(() => {
    void reload();
  }, [filter]);

  useEffect(() => {
    if (memoryEpoch === 0) return;
    void reload(lastCapturedId);
  }, [memoryEpoch]);

  useEffect(() => {
    const id = params.get("id");
    if (id) setSelectedId(id);
  }, [params]);

  useEffect(() => {
    if (!selectedId) {
      writeFiles([]);
      setFilesReady(false);
      setLightboxIndex(null);
      setTitleDraft("");
      writeBodyDraft("");
      return;
    }
    if (params.get("id") !== selectedId) {
      setParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set("id", selectedId);
        return next;
      }, { replace: true });
    }
    setFilesReady(false);
    let cancelled = false;
    listMemoryFiles(selectedId)
      .then((list) => {
        if (cancelled) return;
        writeFiles(list);
        setFilesReady(true);
        prefetchMedia(list.map((file) => file.id));
        writeBodyDraft(
          normalizeNoteBody(
            sanitizeNoteBody(bodyDraftRef.current),
            list.map((file) => file.id),
          ),
        );
      })
      .catch(() => {
        if (cancelled) return;
        writeFiles([]);
        setFilesReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.body.toLowerCase().includes(q) ||
        item.kind.toLowerCase().includes(q),
    );
  }, [items, query]);

  const selected = items.find((item) => item.id === selectedId) ?? null;
  const selectedBodyId = selected?.id ?? null;

  if (selectedBodyId !== bodySourceId) {
    setBodySourceId(selectedBodyId);
    dropPointRef.current = null;
    filesRef.current = [];
    setFiles([]);
    setFilesReady(false);
    setTitleDraft(selected?.title ?? "");
    const nextBody = selected ? sanitizeNoteBody(selected.body) : "";
    bodyDraftRef.current = nextBody;
    setBodyDraft(nextBody);
  }

  const mediaFiles = useMemo(
    () =>
      files.filter((file) => {
        const kind = fileKind(file);
        return kind === "image" || kind === "video";
      }),
    [files],
  );

  useEffect(() => {
    prefetchMedia(mediaFiles.map((file) => file.id));
  }, [mediaFiles]);

  useEffect(() => {
    if (!selected) return;
    setTitleDraft(selected.title);
  }, [selected?.id, selected?.title]);

  useEffect(() => {
    if (!selected) return;
    const next = sanitizeNoteBody(selected.body);
    if (next === bodyDraftRef.current) return;
    writeBodyDraft(next);
  }, [selected?.body]);

  async function onDelete(id: string) {
    if (busyId) return;
    setBusyId(id);
    setError(null);
    try {
      await deleteMemory(id);
      setConfirm(null);
      bumpMemory();
      notifyMemoryChanged();
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function commitTitle() {
    if (!selected || busyId) return;
    const next = titleDraft.trim();
    if (!next) {
      setTitleDraft(selected.title);
      setError(t("memory.titleEmpty"));
      return;
    }
    if (next === selected.title) return;
    setBusyId(selected.id);
    setError(null);
    try {
      const updated = await renameMemory(selected.id, next);
      setItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setTitleDraft(updated.title);
      bumpMemory(updated.id);
      notifyMemoryChanged();
    } catch (err) {
      setTitleDraft(selected.title);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function commitBody(options?: { quiet?: boolean }) {
    if (!selected) return;
    const quiet = Boolean(options?.quiet);
    if (!quiet && busyId) return;
    if (quiet && quietSavingRef.current) {
      quietDirtyRef.current = true;
      return;
    }
    const fileIds = filesRef.current.map((file) => file.id);
    const next = normalizeNoteBody(sanitizeNoteBody(bodyDraftRef.current), fileIds);
    const current = normalizeNoteBody(sanitizeNoteBody(selected.body), fileIds);
    if (next === current) {
      quietDirtyRef.current = false;
      return;
    }
    if (quiet) quietSavingRef.current = true;
    else {
      setBusyId(selected.id);
      setError(null);
    }
    try {
      const updated = await updateMemoryBody(selected.id, next);
      setItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      writeBodyDraft(normalizeNoteBody(sanitizeNoteBody(updated.body), fileIds));
      if (!quiet) {
        bumpMemory(updated.id);
        notifyMemoryChanged();
      }
    } catch (err) {
      if (!quiet) {
        writeBodyDraft(current);
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (quiet) {
        quietSavingRef.current = false;
        if (quietDirtyRef.current) {
          quietDirtyRef.current = false;
          scheduleQuietCommit();
        }
      } else setBusyId(null);
    }
  }

  function scheduleQuietCommit() {
    if (quietSaveTimerRef.current != null) window.clearTimeout(quietSaveTimerRef.current);
    quietSaveTimerRef.current = window.setTimeout(() => {
      quietSaveTimerRef.current = null;
      void commitBody({ quiet: true });
    }, 320);
  }

  useEffect(() => {
    return () => {
      if (quietSaveTimerRef.current != null) window.clearTimeout(quietSaveTimerRef.current);
    };
  }, []);

  async function onAddFiles(list: FileList | File[] | null) {
    if (!selected || attachingRef.current || !list || list.length === 0) return;
    attachingRef.current = true;
    setBusyId(selected.id);
    setError(null);
    let pending: PendingAttachment[] = [];
    try {
      const currentFiles = filesRef.current;
      pending = await collectFromFileList(list, currentFiles.length);
      if (pending.length === 0) return;
      const attached = await attachMemoryFiles(selected.id, toChatAttachments(pending));
      const nextFiles = await listMemoryFiles(selected.id);
      const addedIds =
        attached.length > 0
          ? attached.map((file) => file.id)
          : nextFiles
              .filter((file) => !currentFiles.some((old) => old.id === file.id))
              .map((file) => file.id);
      const nextBody = normalizeNoteBody(
        insertFilesIntoBody(
          sanitizeNoteBody(bodyDraftRef.current),
          addedIds,
          dropPointRef.current,
        ),
        nextFiles.map((file) => file.id),
      );
      dropPointRef.current = null;
      writeFiles(nextFiles);
      setFilesReady(true);
      writeBodyDraft(nextBody);
      await updateMemoryBody(selected.id, nextBody);
      setItems((prev) =>
        prev.map((item) => (item.id === selected.id ? { ...item, body: nextBody } : item)),
      );
      bumpMemory(selected.id);
      notifyMemoryChanged();
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (raw === "TOO_MANY") setError(t("ask.attachTooMany"));
      else if (raw.startsWith("IMAGE_TOO_LARGE:")) setError(t("ask.attachImageTooLarge"));
      else if (raw.startsWith("FILE_TOO_LARGE:")) setError(t("ask.attachFileTooLarge"));
      else setError(raw);
    } finally {
      revokeAll(pending);
      attachingRef.current = false;
      setBusyId(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  addFilesRef.current = onAddFiles;

  useEffect(() => {
    if (!selectedId) return;
    function onWindowPaste(event: ClipboardEvent) {
      const fromFiles = Array.from(event.clipboardData?.files ?? []);
      const fromItems: File[] = [];
      for (const item of Array.from(event.clipboardData?.items ?? [])) {
        if (item.kind !== "file") continue;
        const file = item.getAsFile();
        if (file) fromItems.push(file);
      }
      const list = fromFiles.length > 0 ? fromFiles : fromItems;
      if (list.length === 0) return;
      event.preventDefault();
      void addFilesRef.current(list);
    }
    window.addEventListener("paste", onWindowPaste);
    return () => window.removeEventListener("paste", onWindowPaste);
  }, [selectedId]);

  async function onRemoveFile(fileId: string) {
    if (!selected || busyId) return;
    setBusyId(selected.id);
    setError(null);
    try {
      await deleteMemoryFile(fileId);
      const nextFiles = await listMemoryFiles(selected.id);
      const nextBody = normalizeNoteBody(
        removeFileFromBody(sanitizeNoteBody(bodyDraftRef.current), fileId),
        nextFiles.map((file) => file.id),
      );
      writeFiles(nextFiles);
      setFilesReady(true);
      writeBodyDraft(nextBody);
      await updateMemoryBody(selected.id, nextBody);
      setItems((prev) =>
        prev.map((item) => (item.id === selected.id ? { ...item, body: nextBody } : item)),
      );
      setLightboxIndex(null);
      setConfirm(null);
      bumpMemory(selected.id);
      notifyMemoryChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onRemoveFiles(nodeIds: string[]) {
    if (!selected || busyId || nodeIds.length === 0) return;
    setBusyId(selected.id);
    setError(null);
    try {
      const fileIds = nodeIds.filter((id) =>
        filesRef.current.some((file) => file.id === id),
      );
      for (const fileId of fileIds) {
        await deleteMemoryFile(fileId);
      }
      const nextFiles = await listMemoryFiles(selected.id);
      const nextBody = normalizeNoteBody(
        removeNodesFromBody(sanitizeNoteBody(bodyDraftRef.current), nodeIds),
        nextFiles.map((file) => file.id),
      );
      writeFiles(nextFiles);
      setFilesReady(true);
      writeBodyDraft(nextBody);
      await updateMemoryBody(selected.id, nextBody);
      setItems((prev) =>
        prev.map((item) => (item.id === selected.id ? { ...item, body: nextBody } : item)),
      );
      setLightboxIndex(null);
      setConfirm(null);
      setCanvasRev((value) => value + 1);
      bumpMemory(selected.id);
      notifyMemoryChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function onMoveFile(fileId: string, memoryId: string) {
    if (!selected || busyId || memoryId === selected.id) return;
    setBusyId(selected.id);
    setError(null);
    try {
      await moveMemoryFile(fileId, memoryId);
      const nextFiles = await listMemoryFiles(selected.id);
      const nextBody = normalizeNoteBody(
        removeFileFromBody(sanitizeNoteBody(bodyDraftRef.current), fileId),
        nextFiles.map((file) => file.id),
      );
      writeFiles(nextFiles);
      setFilesReady(true);
      writeBodyDraft(nextBody);
      await updateMemoryBody(selected.id, nextBody);
      setItems((prev) =>
        prev.map((item) => (item.id === selected.id ? { ...item, body: nextBody } : item)),
      );
      setLightboxIndex(null);
      bumpMemory(selected.id);
      bumpMemory(memoryId);
      notifyMemoryChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="memory-page">
      <header className="memory-top">
        <div>
          <h1>{t("memory.title")}</h1>
          <p>{t("memory.subtitle")}</p>
        </div>
        <div className="filters" role="group" aria-label={t("memory.filters")}>
          {filters.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <div className="memory-library">
        <aside className="memory-side">
          <input
            className="memory-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("memory.search")}
          />

          {error && <p className="ask-error memory-side-error">{error}</p>}

          <nav className="memory-nav" aria-label={t("memory.title")}>
            {visible.map((item) => (
              <button
                type="button"
                className={`memory-nav-btn${item.id === selectedId ? " is-active" : ""}`}
                key={item.id}
                onClick={() => setSelectedId(item.id)}
              >
                <IconFolder />
                <span>{item.title}</span>
              </button>
            ))}
            {!error && visible.length === 0 && <p className="empty">{t("memory.empty")}</p>}
          </nav>
        </aside>

        <div className="memory-main" aria-label={t("memory.detail")}>
          {selected ? (
            <>
              <div className="memory-main-top">
                <input
                  className="memory-title-input"
                  value={titleDraft}
                  aria-label={t("memory.rename")}
                  disabled={busyId === selected.id}
                  onChange={(event) => setTitleDraft(event.target.value)}
                  onBlur={() => {
                    void commitTitle();
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      (event.target as HTMLInputElement).blur();
                    }
                    if (event.key === "Escape") {
                      setTitleDraft(selected.title);
                      (event.target as HTMLInputElement).blur();
                    }
                  }}
                />
                <div className="memory-main-actions">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    hidden
                    onChange={(event) => onAddFiles(event.target.files)}
                  />
                  <button
                    type="button"
                    className="memory-trash-btn"
                    aria-label={t("memory.delete")}
                    title={t("memory.delete")}
                    disabled={busyId === selected.id}
                    onClick={() => setConfirm({ kind: "folder", id: selected.id })}
                  >
                    <IconTrash />
                  </button>
                </div>
              </div>
              <div className="memory-main-body">
                <NoteCanvas
                  key={`${selected.id}:${canvasRev}`}
                  entryId={selected.id}
                  text={bodyDraft}
                  files={files}
                  filesReady={filesReady}
                  folders={items.map((item) => ({ id: item.id, title: item.title }))}
                  disabled={busyId === selected.id}
                  onTextChange={writeBodyDraft}
                  onTextCommit={() => {
                    void commitBody();
                  }}
                  onLayoutCommit={scheduleQuietCommit}
                  onAttachAt={(point) => {
                    dropPointRef.current = point;
                    fileInputRef.current?.click();
                  }}
                  onOpenFile={(fileId) => {
                    const mediaIndex = mediaFiles.findIndex((item) => item.id === fileId);
                    if (mediaIndex >= 0) setLightboxIndex(mediaIndex);
                  }}
                  onRemoveFile={(fileId) => {
                    setConfirm({ kind: "file", id: fileId });
                  }}
                  onRemoveFiles={(ids) => {
                    setConfirm({ kind: "files", ids });
                  }}
                  onMoveFile={(fileId, memoryId) => {
                    void onMoveFile(fileId, memoryId);
                  }}
                />
              </div>
            </>
          ) : (
            <div className="memory-main-body">
              <p className="empty">{t("memory.pick")}</p>
            </div>
          )}
        </div>
      </div>

      {lightboxIndex != null && mediaFiles.length > 0 && (
        <PhotoLightbox
          files={mediaFiles}
          index={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onIndexChange={setLightboxIndex}
        />
      )}

      <ConfirmDialog
        open={confirm != null}
        title={
          confirm?.kind === "folder"
            ? t("memory.confirmDeleteTitle")
            : confirm?.kind === "files"
              ? t("memory.confirmRemoveSelectedTitle")
              : t("memory.confirmRemoveFileTitle")
        }
        message={
          confirm?.kind === "folder"
            ? t("memory.confirmDelete")
            : confirm?.kind === "files"
              ? t("memory.confirmRemoveSelected")
              : t("memory.confirmRemoveFile")
        }
        confirmLabel={t("memory.confirmAction")}
        cancelLabel={t("memory.cancel")}
        danger
        busy={busyId != null}
        onCancel={() => {
          if (busyId) return;
          setConfirm(null);
        }}
        onConfirm={() => {
          if (!confirm) return;
          if (confirm.kind === "folder") void onDelete(confirm.id);
          else if (confirm.kind === "files") void onRemoveFiles(confirm.ids);
          else void onRemoveFile(confirm.id);
        }}
      />
    </section>
  );
}
