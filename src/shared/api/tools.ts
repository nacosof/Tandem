import { invoke } from "@tauri-apps/api/core";

export type PickedImage = {
  path: string;
  name: string;
  preview: string;
};

export type ConvertedImage = {
  name: string;
  mime: string;
  data: string;
};

export function pickImageFile() {
  return invoke<PickedImage | null>("pick_image_file");
}

export function previewImagePath(path: string) {
  return invoke<PickedImage>("preview_image_path", { path });
}

export function previewImageBytes(name: string, data: string) {
  return invoke<PickedImage>("preview_image_bytes", { name, data });
}

export function convertImagePath(path: string, format: string) {
  return invoke<ConvertedImage>("convert_image_path", { path, format });
}

export function convertImageBytes(name: string, data: string, format: string) {
  return invoke<ConvertedImage>("convert_image_bytes", { name, data, format });
}

export function saveConvertedImage(name: string, data: string) {
  return invoke<string | null>("save_converted_image", { name, data });
}

export type PickedVideo = {
  path: string;
  name: string;
  preview: string;
};

export type ConvertedVideo = {
  name: string;
  path: string;
};

export function pickVideoFile() {
  return invoke<PickedVideo | null>("pick_video_file");
}

export function previewVideoPath(path: string) {
  return invoke<PickedVideo>("preview_video_path", { path });
}

export function convertVideoPath(path: string, format: string) {
  return invoke<ConvertedVideo>("convert_video_path", { path, format });
}

export function saveConvertedVideo(path: string, name: string) {
  return invoke<string | null>("save_converted_video", { path, name });
}

export type PickedAudio = {
  path: string;
  name: string;
};

export type ConvertedAudio = {
  name: string;
  path: string;
};

export function pickAudioFile() {
  return invoke<PickedAudio | null>("pick_audio_file");
}

export function previewAudioPath(path: string) {
  return invoke<PickedAudio>("preview_audio_path", { path });
}

export function convertAudioPath(path: string, format: string) {
  return invoke<ConvertedAudio>("convert_audio_path", { path, format });
}

export function saveConvertedAudio(path: string, name: string) {
  return invoke<string | null>("save_converted_audio", { path, name });
}

export type PickedDocument = {
  path: string;
  name: string;
  kind: "pdf" | "docx";
};

export type ConvertedDocument = {
  name: string;
  path: string;
};

export function pickDocumentFile(kind?: "pdf" | "docx") {
  return invoke<PickedDocument | null>("pick_document_file", { kind: kind ?? null });
}

export function previewDocumentPath(path: string) {
  return invoke<PickedDocument>("preview_document_path", { path });
}

export function convertDocumentPath(path: string, format: string) {
  return invoke<ConvertedDocument>("convert_document_path", { path, format });
}

export function saveConvertedDocument(path: string, name: string) {
  return invoke<string | null>("save_converted_document", { path, name });
}
