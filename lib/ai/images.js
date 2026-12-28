// SPDX-License-Identifier: MPL-2.0
import { browserModels } from "../wllama/minicpm-model.js";
import { tr } from "./web-client.js";

export const modelKey = (base, model) => JSON.stringify([base.trim().replace(/\/+$/, ""), model.trim()]);
export function imageCapability(row) {
  const modes = row.architecture?.input_modalities ?? row.input_modalities ?? row.modalities?.input;
  if (Array.isArray(modes)) return modes.includes("image");
  const flag = row.capabilities?.vision ?? row.supports_vision ?? row.capabilities?.images;
  if (typeof flag === "boolean") return flag;
  if (Array.isArray(row.capabilities) && row.capabilities.includes("vision")) return true;
}
export function checkImages(cfg) {
  if (cfg.provider === "browser") {
    if (!browserModels[cfg.model]?.projector)
      throw Error(tr("This WebGPU model is text only.", "Эта модель WebGPU работает только с текстом."));
    if (!cfg.profile?.miniVision)
      throw Error(tr("Enable Vision in WebGPU settings.", "Включите Vision в настройках WebGPU."));
    return;
  }
  const mode = cfg.imageModes?.[modelKey(cfg.base, cfg.model)];
  if (mode === false)
    throw Error(
      tr("The server reports no image support.", "Сервер сообщает, что модель не принимает изображения."),
    );
  if (mode !== true)
    throw Error(
      tr(
        "Image support is unconfirmed. Load models or confirm Vision in model settings.",
        "Поддержка изображений не подтверждена. Загрузите модели или подтвердите Vision в настройках модели.",
      ),
    );
}
export function imageMessage(cfg, text, images) {
  if (!images?.length) return text;
  checkImages(cfg);
  return [{ type: "text", text }, ...images.map((url) => ({ type: "image_url", image_url: { url } }))];
}
