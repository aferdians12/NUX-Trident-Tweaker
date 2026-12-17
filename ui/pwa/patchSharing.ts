import { parsePresetFromJson, Preset } from "@core/index";

export interface SharePatchResult {
  method: "web-share-file" | "web-share-text" | "download" | "cancelled";
}

export async function sharePresetJson(
  presetName: string,
  jsonText: string
): Promise<SharePatchResult> {
  const safeName = presetName.replace(/[^a-zA-Z0-9_\- ]/g, "_").trim() || "trident-patch";
  const filename = `${safeName}.json`;

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      const file = new File([jsonText], filename, { type: "application/json" });
      const canShareFiles =
        typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
      if (canShareFiles) {
        await navigator.share({
          title: `Trident Patch: ${presetName}`,
          files: [file],
        });
        return { method: "web-share-file" };
      }
      await navigator.share({
        title: `Trident Patch: ${presetName}`,
        text: jsonText,
      });
      return { method: "web-share-text" };
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return { method: "cancelled" };
      }
      // Fall through to download fallback
    }
  }

  const blob = new Blob([jsonText], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return { method: "download" };
}

export function validateImportedPatchJson(jsonText: string): Preset {
  return parsePresetFromJson(jsonText);
}
