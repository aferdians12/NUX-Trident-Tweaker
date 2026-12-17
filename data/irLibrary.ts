import { sanitizeIrName } from "../core/ir/irProcessor";

export interface LocalIrEntry {
  id: string;
  name: string;
  fileHash: string;
  originalFormat: {
    sampleRate: number;
    bitDepth: number;
    channels: number;
    samples: number;
    durationMs: number;
    peakDb: number;
  };
  preparedFormat: {
    sampleRate: number;
    bitDepth: number;
    channels: number;
    samples: number;
    durationMs: number;
    peakDb: number;
    spectrumBins: number[];
    hash: string;
  };
  preparedWavBase64: string;
  tags: string[];
  notes: string;
  createdAt: string;
}

const STORAGE_KEY = "trident_ai_local_ir_library_v1";
const NOTICE_KEY = "trident_ai_ir_rights_notice_v1";

let memoryLibrary: LocalIrEntry[] = [];
let memoryNoticeAccepted = false;

function hasLocalStorage(): boolean {
  try {
    return typeof globalThis.localStorage !== "undefined";
  } catch {
    return false;
  }
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return typeof btoa === "function" ? btoa(bin) : Buffer.from(bytes).toString("base64");
}

export function base64ToUint8(b64: string): Uint8Array {
  if (typeof atob === "function") {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, "base64"));
}

export function getIrRightsNoticeAccepted(): boolean {
  if (hasLocalStorage()) {
    return globalThis.localStorage.getItem(NOTICE_KEY) === "1";
  }
  return memoryNoticeAccepted;
}

export function setIrRightsNoticeAccepted(accepted: boolean): void {
  memoryNoticeAccepted = accepted;
  if (hasLocalStorage()) {
    globalThis.localStorage.setItem(NOTICE_KEY, accepted ? "1" : "0");
  }
}

export function loadLocalIrLibrary(): LocalIrEntry[] {
  if (hasLocalStorage()) {
    try {
      const raw = globalThis.localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [...memoryLibrary];
}

export function saveLocalIrLibrary(entries: LocalIrEntry[]): void {
  memoryLibrary = [...entries];
  if (hasLocalStorage()) {
    globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  }
}

export function addLocalIrEntry(entry: LocalIrEntry): LocalIrEntry[] {
  const existing = loadLocalIrLibrary().filter((e) => e.id !== entry.id);
  const next = [entry, ...existing];
  saveLocalIrLibrary(next);
  return next;
}

export function renameLocalIrEntry(id: string, nextName: string): LocalIrEntry[] {
  const clean = sanitizeIrName(nextName);
  const next = loadLocalIrLibrary().map((e) => (e.id === id ? { ...e, name: clean } : e));
  saveLocalIrLibrary(next);
  return next;
}

export function deleteLocalIrEntry(id: string): LocalIrEntry[] {
  const next = loadLocalIrLibrary().filter((e) => e.id !== id);
  saveLocalIrLibrary(next);
  return next;
}
