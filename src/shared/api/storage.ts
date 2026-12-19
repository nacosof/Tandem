import { invoke } from "@tauri-apps/api/core";

export type S3Settings = {
  enabled: boolean;
  bucketUrl: string;
  endpoint: string;
  region: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
  prefix: string;
};

export type StorageMoveResult = {
  moved: number;
  missing: number;
};

export type ParsedBucketUrl = {
  bucket: string;
};

export type StorageLocation = {
  path: string;
  defaultPath: string;
  custom: boolean;
  available: boolean;
};

const emptySettings: S3Settings = {
  enabled: false,
  bucketUrl: "",
  endpoint: "",
  region: "",
  bucket: "",
  accessKey: "",
  secretKey: "",
  prefix: "tandem",
};

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function parseBucketUrl(raw: string): ParsedBucketUrl | null {
  const value = raw.trim().replace(/\/+$/, "");
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  const segments = url.pathname.split("/").filter(Boolean);
  if (segments.length > 1) return null;

  if (host === "s3.amazonaws.com" || (host.startsWith("s3.") && host.endsWith(".amazonaws.com"))) {
    return { bucket: segments[0] ?? "" };
  }

  const virtual = host.split(".s3.");
  if (virtual.length === 2 && (virtual[1] === "amazonaws.com" || virtual[1].endsWith(".amazonaws.com"))) {
    if (segments.length > 0) return null;
    return { bucket: virtual[0] };
  }

  if (host === "storage.yandexcloud.net" || host === "s3.twcstorage.ru") {
    return { bucket: segments[0] ?? "" };
  }
  if (host.endsWith(".storage.yandexcloud.net")) {
    const bucket = host.slice(0, -".storage.yandexcloud.net".length);
    if (!bucket || bucket.includes(".")) return null;
    return { bucket };
  }
  if (host.endsWith(".s3.twcstorage.ru")) {
    const bucket = host.slice(0, -".s3.twcstorage.ru".length);
    if (!bucket || bucket.includes(".") || segments.length > 0) return null;
    return { bucket };
  }

  if (segments[0]) return { bucket: segments[0] };
  const bucket = virtualHostBucket(host);
  return { bucket };
}

function virtualHostBucket(host: string) {
  const suffixes = [
    ".digitaloceanspaces.com",
    ".backblazeb2.com",
    ".storage.selcloud.ru",
    ".wasabisys.com",
    ".r2.cloudflarestorage.com",
    ".vkcs.cloud",
    ".vkcloud-storage.ru",
    ".cloud.ru",
    ".storage.beget.cloud",
    ".regru.cloud",
  ];
  const serviceLabels = new Set(["s3", "hb", "storage", "global"]);
  if (host.endsWith(".r2.cloudflarestorage.com")) {
    return r2Bucket(host);
  }
  for (const suffix of suffixes) {
    if (!host.endsWith(suffix)) continue;
    const head = host.slice(0, -suffix.length);
    const labels = head.split(".").filter(Boolean);
    const bucket = labels[0] ?? "";
    if (!bucket || serviceLabels.has(bucket)) return "";
    if (suffix === ".digitaloceanspaces.com" && labels.length < 2) {
      return "";
    }
    return bucket;
  }
  return "";
}

function r2Bucket(host: string) {
  const head = host.slice(0, -".r2.cloudflarestorage.com".length);
  const labels = head.split(".").filter(Boolean);
  const jurisdictions = new Set(["eu", "us", "fedramp"]);
  if (labels.length === 2 && !jurisdictions.has(labels[1] ?? "")) return labels[0] ?? "";
  if (labels.length === 3 && jurisdictions.has(labels[2] ?? "")) return labels[0] ?? "";
  return "";
}

export function getStorageSettings() {
  if (!isTauri()) return Promise.resolve(emptySettings);
  return invoke<S3Settings>("get_storage_settings");
}

export function saveStorageSettings(settings: S3Settings) {
  if (!isTauri()) return Promise.resolve(settings);
  return invoke<S3Settings>("save_storage_settings", { settings });
}

export function testStorageSettings(settings: S3Settings) {
  if (!isTauri()) return Promise.resolve("S3 отвечает: запись, чтение и удаление прошли.");
  return invoke<string>("test_storage_settings", { settings });
}

export function clearStorageSettings() {
  if (!isTauri()) return Promise.resolve(emptySettings);
  return invoke<S3Settings>("clear_storage_settings");
}

export function moveFilesToS3() {
  if (!isTauri()) return Promise.resolve<StorageMoveResult>({ moved: 0, missing: 0 });
  return invoke<StorageMoveResult>("move_files_to_s3");
}

const previewLocation: StorageLocation = {
  path: "",
  defaultPath: "",
  custom: false,
  available: true,
};

export function getStorageLocation() {
  if (!isTauri()) return Promise.resolve(previewLocation);
  return invoke<StorageLocation>("get_storage_location");
}

export function pickStorageFolder() {
  if (!isTauri()) return Promise.resolve<string | null>(null);
  return invoke<string | null>("pick_storage_folder");
}

export function setStorageLocation(path: string) {
  if (!isTauri()) {
    return Promise.resolve<StorageLocation>({
      path,
      defaultPath: "",
      custom: true,
      available: true,
    });
  }
  return invoke<StorageLocation>("set_storage_location", { path });
}

export function resetStorageLocation() {
  if (!isTauri()) return Promise.resolve(previewLocation);
  return invoke<StorageLocation>("reset_storage_location");
}
