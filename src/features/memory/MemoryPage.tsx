import { DragEvent, MouseEvent as ReactMouseEvent, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useSearchParams } from "react-router-dom";
import {
  attachMemoryFiles,
  deleteMemory,
  deleteMemoryFile,
  listMemory,
  listMemoryFiles,
  syncMemory,
  moveMemoryFile,
  prepareChatAttachments,
  renameMemory,
  updateMemoryBody,
  updateMemoryTags,
  type StoredFileDto,
} from "../../shared/api/memory";
import { notifyMemoryChanged } from "../../shared/api/memoryEvents";
import type { ChatAttachment, MemoryItem } from "../../shared/api/types";
import { useT } from "../../shared/i18n/useT";
import { formatTagsInput, itemTags, tagLabel, tagsText } from "../../shared/memoryTags";
import { ConfirmDialog } from "../../shared/ui/ConfirmDialog";
import { TagInput } from "../../shared/ui/TagInput";
import { IconFolder } from "../../shared/ui/icons";
import {
  collectFromDataTransfer,
  collectFromFileList,
  type PendingAttachment,
  revokeAll,
  toChatAttachments,
} from "../ask/attachments";
import { useCaptureModal } from "../capture/CaptureModalContext";
import { prefetchMedia } from "./mediaCache";
import { NoteCanvas, type DropPoint } from "./NoteCanvas";
import {
  canvasPlainText,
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
  const { open: captureOpen, memoryEpoch, lastCapturedId, bumpMemory } = useCaptureModal();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<MemoryItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(params.get("id"));
  const [files, setFiles] = useState<StoredFileDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [bodyDraft, setBodyDraft] = useState("");
  const bodyDraftRef = useRef("");
  const filesRef = useRef<StoredFileDto[]>([]);
  const attachingRef = useRef(false);
  const [bodySourceId, setBodySourceId] = useState<string | null>(null);
  const [filesReady, setFilesReady] = useState(false);
  const [canvasRev, setCanvasRev] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const addFilesRef = useRef<(list: FileList | File[] | null) => Promise<void>>(async () => {});
  const attachDroppedRef = useRef<(attachments: ChatAttachment[]) => Promise<void>>(async () => {});
  const selectedIdRef = useRef(selectedId);
  const filesReadyRef = useRef(false);
  const captureOpenRef = useRef(captureOpen);
  const dragDepth = useRef(0);
  const pendingDropRef = useRef<ChatAttachment[] | null>(null);
  const dropPointRef = useRef<DropPoint | null>(null);
  selectedIdRef.current = selectedId;
  filesReadyRef.current = filesReady;
  captureOpenRef.current = captureOpen;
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
  const [folderMenu, setFolderMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [folderEdit, setFolderEdit] = useState<{
    kind: "rename" | "tags";
    id: string;
    value: string;
  } | null>(null);
  const folderMenuRef = useRef<HTMLDivElement>(null);

  async function reload(preferId?: string | null) {
    try {
      await syncMemory().catch(() => undefined);
      const list = await listMemory();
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
  }, []);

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
    if (q.startsWith("#")) {
      const tagQueries = q
        .replace(/^#+/, "")
        .split(/[,;#\s]+/)
        .map((part) => part.trim())
        .filter(Boolean);
      if (tagQueries.length === 0) return items;
      return items.filter((item) =>
        tagQueries.every((tagQuery) =>
          itemTags(item).some(
            (tag) => tag.includes(tagQuery) || tagLabel(tag, t).toLowerCase().includes(tagQuery),
          ),
        ),
      );
    }
    return items.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        canvasPlainText(item.body).toLowerCase().includes(q),
    );
  }, [items, query, t]);

  const selected = items.find((item) => item.id === selectedId) ?? null;
  const selectedBodyId = selected?.id ?? null;

  if (selectedBodyId !== bodySourceId) {
    setBodySourceId(selectedBodyId);
    dropPointRef.current = null;
    filesRef.current = [];
    setFiles([]);
    setFilesReady(false);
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

  async function saveFolderEdit() {
    if (!folderEdit || busyId) return;
    const item = items.find((entry) => entry.id === folderEdit.id);
    if (!item) {
      setFolderEdit(null);
      return;
    }
    if (folderEdit.kind === "rename") {
      const next = folderEdit.value.trim();
      if (!next) {
        setError(t("memory.titleEmpty"));
        return;
      }
      if (next === item.title) {
        setFolderEdit(null);
        return;
      }
      setBusyId(item.id);
      setError(null);
      try {
        const updated = await renameMemory(item.id, next);
        setItems((prev) => prev.map((entry) => (entry.id === updated.id ? updated : entry)));
        setFolderEdit(null);
        bumpMemory(updated.id);
        notifyMemoryChanged();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusyId(null);
      }
      return;
    }
    const next = folderEdit.value.trim();
    if (next === tagsText(item)) {
      setFolderEdit(null);
      return;
    }
    setBusyId(item.id);
    setError(null);
    try {
      const updated = await updateMemoryTags(item.id, next);
      setItems((prev) => prev.map((entry) => (entry.id === updated.id ? updated : entry)));
      setFolderEdit(null);
      bumpMemory(updated.id);
      notifyMemoryChanged();
    } catch (err) {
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

  useEffect(() => {
    if (!folderMenu) return;
    function onPointerDown(event: PointerEvent) {
      if (folderMenuRef.current?.contains(event.target as Node)) return;
      setFolderMenu(null);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setFolderMenu(null);
    }
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [folderMenu]);

  useEffect(() => {
    if (!folderEdit) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busyId) setFolderEdit(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [folderEdit, busyId]);

  function onFolderContextMenu(id: string, event: ReactMouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const pad = 8;
    const width = 200;
    const height = 120;
    const x = Math.min(event.clientX, window.innerWidth - width - pad);
    const y = Math.min(event.clientY, window.innerHeight - height - pad);
    setFolderMenu({ id, x: Math.max(pad, x), y: Math.max(pad, y) });
  }

  async function attachToSelected(attachments: ChatAttachment[]) {
    const memoryId = selectedIdRef.current;
    if (!memoryId || attachingRef.current || attachments.length === 0) return;
    attachingRef.current = true;
    setBusyId(memoryId);
    setError(null);
    try {
      const currentFiles = filesRef.current;
      if (currentFiles.length + attachments.length > 40) {
        setError(t("ask.attachTooMany"));
        return;
      }
      const attached = await attachMemoryFiles(memoryId, attachments);
      const nextFiles = await listMemoryFiles(memoryId);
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
      await updateMemoryBody(memoryId, nextBody);
      setItems((prev) =>
        prev.map((item) => (item.id === memoryId ? { ...item, body: nextBody } : item)),
      );
      bumpMemory(memoryId);
      notifyMemoryChanged();
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (raw === "TOO_MANY") setError(t("ask.attachTooMany"));
      else if (raw.startsWith("IMAGE_TOO_LARGE:")) setError(t("ask.attachImageTooLarge"));
      else if (raw.startsWith("FILE_TOO_LARGE:")) setError(t("ask.attachFileTooLarge"));
      else setError(raw);
    } finally {
      attachingRef.current = false;
      setBusyId(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function receiveDropped(attachments: ChatAttachment[]) {
    if (captureOpenRef.current || attachments.length === 0) return;
    if (!selectedIdRef.current) {
      setError(t("memory.dropNeedFolder"));
      return;
    }
    if (!filesReadyRef.current) {
      pendingDropRef.current = attachments;
      return;
    }
    await attachToSelected(attachments);
  }

  async function onAddFiles(list: FileList | File[] | null) {
    if (!selectedIdRef.current || attachingRef.current || !list || list.length === 0) return;
    let pending: PendingAttachment[] = [];
    try {
      pending = await collectFromFileList(list, filesRef.current.length);
      await attachToSelected(toChatAttachments(pending));
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (raw === "TOO_MANY") setError(t("ask.attachTooMany"));
      else if (raw.startsWith("IMAGE_TOO_LARGE:")) setError(t("ask.attachImageTooLarge"));
      else if (raw.startsWith("FILE_TOO_LARGE:")) setError(t("ask.attachFileTooLarge"));
      else setError(raw);
    } finally {
      revokeAll(pending);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  addFilesRef.current = onAddFiles;
  attachDroppedRef.current = receiveDropped;

  useEffect(() => {
    if (!filesReady || !pendingDropRef.current) return;
    const pending = pendingDropRef.current;
    pendingDropRef.current = null;
    void attachDroppedRef.current(pending);
  }, [filesReady, selectedId]);

  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | undefined;
    if (!("__TAURI_INTERNALS__" in window)) return;

    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (!alive || captureOpenRef.current) return;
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
        const room = 40 - filesRef.current.length;
        if (room <= 0) {
          setError(t("ask.attachTooMany"));
          return;
        }
        void prepareChatAttachments(payload.paths, room)
          .then((prepared) => {
            if (!alive) return;
            void attachDroppedRef.current(prepared);
          })
          .catch((err) => {
            if (!alive) return;
            const raw = err instanceof Error ? err.message : String(err);
            if (raw === "TOO_MANY") setError(t("ask.attachTooMany"));
            else if (raw.startsWith("IMAGE_TOO_LARGE:")) setError(t("ask.attachImageTooLarge"));
            else if (raw.startsWith("FILE_TOO_LARGE:")) setError(t("ask.attachFileTooLarge"));
            else setError(raw);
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
  }, [t]);

  function onHtmlDragEnter(event: DragEvent<HTMLElement>) {
    if (![...event.dataTransfer.types].includes("Files")) return;
    event.preventDefault();
    dragDepth.current += 1;
    setDragOver(true);
  }

  function onHtmlDragOver(event: DragEvent<HTMLElement>) {
    if (![...event.dataTransfer.types].includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }

  function onHtmlDragLeave(event: DragEvent<HTMLElement>) {
    if (![...event.dataTransfer.types].includes("Files")) return;
    event.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragOver(false);
  }

  async function onHtmlDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    if (captureOpenRef.current) return;
    if ((event.dataTransfer.files?.length ?? 0) === 0) return;
    try {
      const pending = await collectFromDataTransfer(event.dataTransfer, filesRef.current.length);
      await receiveDropped(toChatAttachments(pending));
      revokeAll(pending);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (raw === "TOO_MANY") setError(t("ask.attachTooMany"));
      else if (raw.startsWith("IMAGE_TOO_LARGE:")) setError(t("ask.attachImageTooLarge"));
      else if (raw.startsWith("FILE_TOO_LARGE:")) setError(t("ask.attachFileTooLarge"));
      else setError(raw);
    }
  }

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
    <section
      className="memory-page"
      onDragEnter={onHtmlDragEnter}
      onDragOver={onHtmlDragOver}
      onDragLeave={onHtmlDragLeave}
      onDrop={(event) => {
        void onHtmlDrop(event);
      }}
    >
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
                onContextMenu={(event) => onFolderContextMenu(item.id, event)}
              >
                <IconFolder />
                <span>{item.title}</span>
              </button>
            ))}
            {!error && visible.length === 0 && (
              <p className="empty">{query.trim() ? t("memory.searchEmpty") : t("memory.empty")}</p>
            )}
          </nav>
        </aside>

        <div
          className={`memory-main${dragOver ? " is-dragover" : ""}`}
          aria-label={t("memory.detail")}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            onChange={(event) => onAddFiles(event.target.files)}
          />
          {selected ? (
            <>
              <div className="memory-main-body">
                {dragOver && <p className="memory-drop-hint">{t("memory.dropHint")}</p>}
                <NoteCanvas
                  key={`${selected.id}:${canvasRev}`}
                  entryId={selected.id}
                  text={
                    selectedBodyId === bodySourceId
                      ? bodyDraft
                      : sanitizeNoteBody(selected.body)
                  }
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
              <p className="empty">{dragOver ? t("memory.dropNeedFolder") : t("memory.pick")}</p>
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

      {folderMenu && (
        <div
          ref={folderMenuRef}
          className="memory-file-menu"
          style={{ left: folderMenu.x, top: folderMenu.y }}
          role="menu"
        >
          <button
            type="button"
            className="memory-file-menu-item"
            role="menuitem"
            onClick={() => {
              const item = items.find((entry) => entry.id === folderMenu.id);
              setFolderMenu(null);
              if (!item) return;
              setFolderEdit({ kind: "rename", id: item.id, value: item.title });
            }}
          >
            {t("memory.renameFolder")}
          </button>
          <button
            type="button"
            className="memory-file-menu-item"
            role="menuitem"
            onClick={() => {
              const item = items.find((entry) => entry.id === folderMenu.id);
              setFolderMenu(null);
              if (!item) return;
              setFolderEdit({ kind: "tags", id: item.id, value: formatTagsInput(tagsText(item)) });
            }}
          >
            {t("memory.tags")}
          </button>
          <button
            type="button"
            className="memory-file-menu-item is-danger"
            role="menuitem"
            onClick={() => {
              const id = folderMenu.id;
              setFolderMenu(null);
              setConfirm({ kind: "folder", id });
            }}
          >
            {t("memory.deleteFolder")}
          </button>
        </div>
      )}

      {folderEdit && (
        <div className="confirm-overlay" role="presentation">
          <button
            type="button"
            className="confirm-backdrop"
            aria-label={t("memory.cancel")}
            disabled={busyId != null}
            onClick={() => {
              if (busyId) return;
              setFolderEdit(null);
            }}
          />
          <form
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="folder-edit-title"
            onSubmit={(event) => {
              event.preventDefault();
              void saveFolderEdit();
            }}
          >
            <h2 id="folder-edit-title">
              {folderEdit.kind === "rename" ? t("memory.renameFolder") : t("memory.tags")}
            </h2>
            {folderEdit.kind === "tags" ? (
              <TagInput
                className="memory-edit-input"
                value={folderEdit.value}
                autoFocus
                aria-label={t("memory.tags")}
                placeholder={t("memory.tagsPlaceholder")}
                disabled={busyId != null}
                onChange={(value) => setFolderEdit((cur) => (cur ? { ...cur, value } : cur))}
              />
            ) : (
              <input
                className="memory-edit-input"
                value={folderEdit.value}
                autoFocus
                aria-label={t("memory.rename")}
                disabled={busyId != null}
                onChange={(event) =>
                  setFolderEdit((cur) => (cur ? { ...cur, value: event.target.value } : cur))
                }
              />
            )}
            <div className="confirm-actions">
              <button
                type="button"
                className="confirm-btn"
                disabled={busyId != null}
                onClick={() => setFolderEdit(null)}
              >
                {t("memory.cancel")}
              </button>
              <button type="submit" className="confirm-btn is-primary" disabled={busyId != null}>
                {t("memory.save")}
              </button>
            </div>
          </form>
        </div>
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
