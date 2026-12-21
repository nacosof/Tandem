import { invoke } from "@tauri-apps/api/core";
import type { AskResult, ChatAttachment, ChatResult, MemoryItem } from "./types";

export type StoredFileDto = {
  id: string;
  kind: string;
  name: string;
  mime: string;
  sizeBytes: number;
  sha256: string;
  relPath: string;
  createdAt: string;
  chatId?: string | null;
  messageId?: string | null;
};

export function syncMemory() {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
    return Promise.resolve();
  }
  return invoke<void>("sync_memory");
}

export function listMemory(kind?: string) {
  return invoke<MemoryItem[]>("list_memory", { kind: kind ?? null });
}

export function getMemory(id: string) {
  return invoke<MemoryItem>("get_memory", { id });
}

export function deleteMemory(id: string) {
  return invoke<void>("delete_memory", { id });
}

export function renameMemory(id: string, title: string) {
  return invoke<MemoryItem>("rename_memory", { id, title });
}

export function updateMemoryBody(id: string, body: string) {
  return invoke<MemoryItem>("update_memory_body", { id, body });
}

export function updateMemoryTags(id: string, tags: string) {
  return invoke<MemoryItem>("update_memory_tags", { id, tags });
}

export function attachMemoryFiles(memoryId: string, attachments: ChatAttachment[]) {
  return invoke<StoredFileDto[]>("attach_memory_files", {
    memoryId,
    attachments,
  });
}

export function deleteMemoryFile(fileId: string) {
  return invoke<void>("delete_memory_file", { fileId });
}

export function moveMemoryFile(fileId: string, memoryId: string) {
  return invoke<void>("move_memory_file", { fileId, memoryId });
}

export function listMemoryFiles(memoryId: string) {
  return invoke<StoredFileDto[]>("list_memory_files", { memoryId });
}

export function readStoredFile(fileId: string) {
  return invoke<{ mime: string; data: string }>("read_stored_file", { fileId });
}

export function askMemory(query: string) {
  return invoke<AskResult>("ask_memory", { query });
}

export function chatMemory(
  chatId: string,
  message: string,
  attachments?: ChatAttachment[],
) {
  return invoke<ChatResult>("chat_memory", {
    chatId,
    message,
    attachments: attachments ?? null,
  });
}

export function prepareChatAttachments(paths: string[], limit?: number) {
  return invoke<ChatAttachment[]>("prepare_chat_attachments", {
    paths,
    limit: limit ?? null,
  });
}

export function addMemory(item: {
  kind: string;
  title: string;
  body: string;
  related?: string;
}) {
  return invoke<MemoryItem>("add_memory", { item });
}

export function captureMemory(input: {
  body: string;
  title?: string | null;
  kind?: string | null;
  tags?: string | null;
  attachments?: ChatAttachment[];
}) {
  return invoke<MemoryItem>("capture_memory", {
    input: {
      body: input.body,
      title: input.title ?? null,
      kind: input.kind ?? null,
      tags: input.tags ?? null,
      attachments: input.attachments ?? [],
    },
  });
}
