import { BLOCK_CATALOG, Preset, PresetSchema, SignalBlockId, SIGNAL_CHAIN_BLOCKS } from "@core/index";

const DRAFT_STORAGE_KEY = "trident.draft.v1";

export interface PersistedDraft {
  slot: number;
  preset: Preset;
  savedName: string;
  draftName: string | null;
  fullDraftTitle: string | null;
  manualNameEdited: boolean;
  updatedAt: string;
}

export interface ReconnectDiffItem {
  blockId: SignalBlockId;
  label: string;
  localSummary: string;
  deviceSummary: string;
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== "undefined" && (globalThis as { localStorage?: Storage }).localStorage) {
      return (globalThis as { localStorage: Storage }).localStorage;
    }
  } catch {
    // Ignore storage access errors (private mode / Node)
  }
  return null;
}

export function saveDraftToStorage(draft: PersistedDraft): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Ignore quota errors
  }
}

export function loadDraftFromStorage(): PersistedDraft | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedDraft>;
    const preset = PresetSchema.parse(parsed.preset);
    if (typeof parsed.slot !== "number" || typeof parsed.savedName !== "string") {
      return null;
    }
    return {
      slot: parsed.slot,
      preset,
      savedName: parsed.savedName,
      draftName: typeof parsed.draftName === "string" ? parsed.draftName : null,
      fullDraftTitle: typeof parsed.fullDraftTitle === "string" ? parsed.fullDraftTitle : null,
      manualNameEdited: Boolean(parsed.manualNameEdited),
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function clearDraftStorage(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function computePresetDiff(local: Preset, device: Preset): ReconnectDiffItem[] {
  const diffs: ReconnectDiffItem[] = [];

  for (const blockId of SIGNAL_CHAIN_BLOCKS) {
    const lBlk = local.blocks[blockId];
    const dBlk = device.blocks[blockId];
    if (!lBlk || !dBlk) continue;

    const changedParts: string[] = [];
    const deviceParts: string[] = [];

    if (lBlk.enabled !== dBlk.enabled) {
      changedParts.push(lBlk.enabled ? "ON" : "BYP");
      deviceParts.push(dBlk.enabled ? "ON" : "BYP");
    }
    if (lBlk.modelId !== dBlk.modelId) {
      changedParts.push(`Model #${lBlk.modelId}`);
      deviceParts.push(`Model #${dBlk.modelId}`);
    }

    const keys = new Set([...Object.keys(lBlk.params), ...Object.keys(dBlk.params)]);
    let paramDiffCount = 0;
    for (const k of keys) {
      if (lBlk.params[k] !== dBlk.params[k]) paramDiffCount += 1;
    }
    if (paramDiffCount > 0) {
      changedParts.push(`${paramDiffCount} param(s)`);
      deviceParts.push(`${paramDiffCount} param(s)`);
    }

    if (changedParts.length > 0) {
      diffs.push({
        blockId,
        label: BLOCK_CATALOG[blockId].shortName,
        localSummary: changedParts.join(", "),
        deviceSummary: deviceParts.join(", "),
      });
    }
  }

  return diffs;
}
