import { readStoredFile } from "../../shared/api/memory";

export type CachedMedia = {
  id: string;
  src: string;
  mime: string;
};

const cache = new Map<string, CachedMedia>();
const inflight = new Map<string, Promise<CachedMedia>>();

export function peekMedia(id: string) {
  return cache.get(id) ?? null;
}

export function ensureMedia(id: string) {
  const hit = cache.get(id);
  if (hit) return Promise.resolve(hit);
  const pending = inflight.get(id);
  if (pending) return pending;
  const task = readStoredFile(id)
    .then((content) => {
      const existing = cache.get(id);
      if (existing) return existing;
      const binary = atob(content.data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const loaded: CachedMedia = {
        id,
        src: URL.createObjectURL(new Blob([bytes], { type: content.mime })),
        mime: content.mime,
      };
      cache.set(id, loaded);
      return loaded;
    })
    .finally(() => {
      inflight.delete(id);
    });
  inflight.set(id, task);
  return task;
}

export function prefetchMedia(ids: string[]) {
  for (const id of ids) void ensureMedia(id);
}
