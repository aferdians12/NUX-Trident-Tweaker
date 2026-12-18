import {
  MidiPortInfo,
  MidiPortStateEvent,
  MidiTransport,
  RawMidiMessageHandler,
} from "./midi-transport";

interface AndroidNativeBridge {
  isSupported(): boolean;
  listPorts(): string;
  open(deviceIdStr: string, callbackId: string): void;
  sendHex(hex: String): boolean;
  close(): void;
  exportBackupSaf?(filename: string, jsonContent: string): void;
  chooseAutoBackupFolder?(): void;
  getAutoBackupFolderUri?(): string;
  writeAutoBackupFile?(filename: string, jsonContent: string): boolean;
  saveSecretKey?(vendor: string, apiKey: string): boolean;
  hasSecretKey?(vendor: string): boolean;
  setOrientationLock?(mode: string): void;
  getOrientationLock?(): string;
}

function getBridge(): AndroidNativeBridge | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { __TRIDENT_ANDROID__?: AndroidNativeBridge };
  return w.__TRIDENT_ANDROID__ ?? null;
}

export function isAndroidNativeBridgeAvailable(): boolean {
  const b = getBridge();
  return Boolean(b && b.isSupported());
}

const globalMidiStateListeners = new Set<(event: MidiPortStateEvent) => void>();
let globalBridgeInstalled = false;

export function ensureAndroidMidiGlobalListener(): void {
  if (globalBridgeInstalled || typeof window === "undefined") return;
  globalBridgeInstalled = true;
  const w = window as unknown as {
    __tridentOnAndroidMidiState?: (jsonStr: string) => void;
  };
  w.__tridentOnAndroidMidiState = (jsonStr: string) => {
    try {
      const parsed = JSON.parse(jsonStr) as { portName?: string; state?: string };
      const evt: MidiPortStateEvent = {
        portName: parsed.portName ?? "Android MIDI",
        direction: "input",
        state: parsed.state ?? "unknown",
        connection: parsed.state === "connected" ? "open" : "closed",
      };
      for (const listener of globalMidiStateListeners) listener(evt);
    } catch {
      // Ignore malformed event
    }
  };
}

export function onAndroidMidiStateChange(handler: (event: MidiPortStateEvent) => void): () => void {
  ensureAndroidMidiGlobalListener();
  globalMidiStateListeners.add(handler);
  return () => globalMidiStateListeners.delete(handler);
}

export function exportBackupViaAndroidSaf(filename: string, jsonContent: string): boolean {
  const b = getBridge();
  if (!b?.exportBackupSaf) return false;
  b.exportBackupSaf(filename, jsonContent);
  return true;
}

export function chooseAndroidAutoBackupFolder(): boolean {
  const b = getBridge();
  if (!b?.chooseAutoBackupFolder) return false;
  b.chooseAutoBackupFolder();
  return true;
}

export type OrientationLockMode = "portrait" | "landscape" | "auto";

export function setAndroidOrientationLock(mode: OrientationLockMode): boolean {
  const b = getBridge();
  if (b?.setOrientationLock) {
    b.setOrientationLock(mode);
    return true;
  }
  return false;
}

export function getAndroidAutoBackupFolderUri(): string {
  const b = getBridge();
  return b?.getAutoBackupFolderUri?.() ?? "";
}

export function writeAndroidAutoBackupFile(filename: string, jsonContent: string): boolean {
  const b = getBridge();
  return b?.writeAutoBackupFile?.(filename, jsonContent) ?? false;
}

export function saveAndroidKeystoreSecret(vendor: string, apiKey: string): boolean {
  const b = getBridge();
  return b?.saveSecretKey?.(vendor, apiKey) ?? false;
}

export function hasAndroidKeystoreSecret(vendor: string): boolean {
  const b = getBridge();
  return b?.hasSecretKey?.(vendor) ?? false;
}

function hexToBytes(hex: string): Uint8Array {
  const len = Math.floor(hex.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 1) {
    s += bytes[i].toString(16).padStart(2, "0").toUpperCase();
  }
  return s;
}

export class AndroidMidiTransport implements MidiTransport {
  readonly kind = "tauri-midi" as const;

  private handlers = new Set<RawMidiMessageHandler>();
  private stateHandlers = new Set<(event: MidiPortStateEvent) => void>();
  private installedCallbacks = false;
  private sysexBuffer: number[] = [];

  private handleChunk(bytes: Uint8Array): void {
    for (let i = 0; i < bytes.length; i += 1) {
      const b = bytes[i];
      if (this.sysexBuffer.length > 0) {
        this.sysexBuffer.push(b);
        if (b === 0xf7) {
          const frame = new Uint8Array(this.sysexBuffer);
          this.sysexBuffer = [];
          for (const h of this.handlers) h(frame);
        } else if (this.sysexBuffer.length > 4096) {
          // Guard against runaway malformed SysEx
          this.sysexBuffer = [];
        }
        continue;
      }
      if (b === 0xf0) {
        this.sysexBuffer = [0xf0];
        continue;
      }
      // Non-SysEx channel message (e.g., CC 0xB0 <cc> <val>, PC 0xC0 <slot>)
      if (b >= 0x80 && b < 0xf0) {
        const msgLen = (b & 0xf0) === 0xc0 || (b & 0xf0) === 0xd0 ? 2 : 3;
        if (i + msgLen <= bytes.length) {
          const frame = bytes.slice(i, i + msgLen);
          for (const h of this.handlers) h(frame);
          i += msgLen - 1;
        }
      }
    }
  }

  private ensureCallbacks(): void {
    if (this.installedCallbacks || typeof window === "undefined") return;
    this.installedCallbacks = true;
    ensureAndroidMidiGlobalListener();
    const w = window as unknown as {
      __tridentOnAndroidMidiRx?: (hex: string) => void;
    };
    w.__tridentOnAndroidMidiRx = (hex: string) => {
      const bytes = hexToBytes(hex);
      this.handleChunk(bytes);
    };
    globalMidiStateListeners.add((evt) => {
      for (const h of this.stateHandlers) h(evt);
    });
  }

  isSupported(): boolean {
    return isAndroidNativeBridgeAvailable();
  }

  async listPorts(): Promise<{ inputs: MidiPortInfo[]; outputs: MidiPortInfo[] }> {
    const b = getBridge();
    if (!b) return { inputs: [], outputs: [] };
    try {
      const raw = JSON.parse(b.listPorts()) as {
        inputs?: MidiPortInfo[];
        outputs?: MidiPortInfo[];
      };
      return {
        inputs: raw.inputs ?? [],
        outputs: raw.outputs ?? [],
      };
    } catch {
      return { inputs: [], outputs: [] };
    }
  }

  async open(inputId: string, _outputId: string): Promise<void> {
    const b = getBridge();
    if (!b) throw new Error("Android native MIDI bridge is unavailable.");
    this.ensureCallbacks();

    const cbId = `midi-open-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await new Promise<void>((resolve, reject) => {
      const w = window as unknown as {
        __tridentPendingOps?: Map<string, { resolve: () => void; reject: (e: Error) => void }>;
        __tridentOnAndroidOpResult?: (id: string, ok: boolean, err: string) => void;
      };
      if (!w.__tridentPendingOps) w.__tridentPendingOps = new Map();
      w.__tridentOnAndroidOpResult = (id: string, ok: boolean, err: string) => {
        const pending = w.__tridentPendingOps?.get(id);
        if (!pending) return;
        w.__tridentPendingOps?.delete(id);
        if (ok) pending.resolve();
        else pending.reject(new Error(err || "Failed to open Android MIDI device"));
      };

      const timer = setTimeout(() => {
        w.__tridentPendingOps?.delete(cbId);
        reject(new Error("Timed out opening Android MIDI device."));
      }, 5000);

      w.__tridentPendingOps.set(cbId, {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (e: Error) => {
          clearTimeout(timer);
          reject(e);
        },
      });

      b.open(inputId, cbId);
    });
  }

  async close(): Promise<void> {
    getBridge()?.close();
  }

  async send(bytes: Uint8Array): Promise<void> {
    const b = getBridge();
    if (!b) throw new Error("Android native MIDI bridge is unavailable.");
    const ok = b.sendHex(bytesToHex(bytes));
    if (!ok) {
      throw new Error("Android MIDI send failed (app may be backgrounded or port closed).");
    }
  }

  onMessage(handler: RawMidiMessageHandler): () => void {
    this.ensureCallbacks();
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  onStateChange(handler: (event: MidiPortStateEvent) => void): () => void {
    this.ensureCallbacks();
    this.stateHandlers.add(handler);
    return () => this.stateHandlers.delete(handler);
  }
}
