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
