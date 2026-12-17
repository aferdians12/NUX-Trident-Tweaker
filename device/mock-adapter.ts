import {
  applyValidatedParam,
  BLOCK_CATALOG,
  clonePreset,
  createDefaultBlockState,
  createMockPresetBank,
  Preset,
  PresetSchema,
  SignalBlockId,
} from "@core/index";
import {
  ActivePresetSnapshot,
  DeviceAdapter,
  DeviceEventListener,
  DeviceEventMap,
  DeviceEventType,
  EditBufferStatus,
  PresetBackupRecord,
  PresetSummary,
} from "./adapter";
import {
  buildSysEx,
  decodeMidiFrame,
  ProtocolLogEntry,
  SYSEX_CMD,
  SYSEX_OP,
  TridentReadRequests,
} from "./protocol-codec";

export interface MockDeviceOptions {
  /** Base simulated round-trip latency in ms (default 18ms; set 0 in unit tests if desired) */
  latencyMs?: number;
  /** Optional initial bank override */
  initialPresets?: Preset[];
  /** Optional initial active slot on the simulated device (default 0) */
  initialSlot?: number;
  /** Simulate unit having unsaved edits in its edit buffer */
  editBufferModified?: boolean;
  /** Simulate unit being in effect-edit mode where slot number cannot be determined */
  slotUnknownInEditMode?: boolean;
  /** Optional simulated hardware quantization step (e.g. 5) for testing rounding/read-back */
  quantizeStep?: number;
}

function delay(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * In-memory MockDeviceAdapter simulating a connected NUX Trident (NME-5) over USB MIDI.
 * Enforces Zod validation on every write and automatically snapshots the previous preset
 * into an in-memory backup log before any writePreset() call.
 */
export class MockDeviceAdapter implements DeviceAdapter {
  readonly mode = "mock" as const;
  readonly readOnly = false;
  readonly deviceName = "NUX Trident (Mock NME-5)";

  private connected = false;
  private latencyMs: number;
  private bank: Preset[];
  private activeSlot = 0;
  private liveBuffer: Preset;
  private editBufferModified = false;
  private slotKnown = true;
  private quantizeStep: number | null = null;
  private backups: PresetBackupRecord[] = [];
  private backedUpSlotsThisSession = new Set<number>();
  private experimentalWrites = false;
  private failNextWriteMsg: string | null = null;
  private duplicateEchoCount = 0;
  private logs: ProtocolLogEntry[] = [];
  private listeners = new Map<DeviceEventType, Set<DeviceEventListener<never>>>();

  constructor(options: MockDeviceOptions = {}) {
    this.latencyMs = options.latencyMs ?? 18;
    this.bank = (options.initialPresets ?? createMockPresetBank()).map((p) =>
      PresetSchema.parse(clonePreset(p))
    );
    const initSlot = Math.max(0, Math.min(this.bank.length - 1, options.initialSlot ?? 0));
    this.activeSlot = initSlot;
    this.liveBuffer = clonePreset(this.bank[initSlot]);
    this.editBufferModified = Boolean(options.editBufferModified);
    this.slotKnown = !options.slotUnknownInEditMode;
    this.quantizeStep = options.quantizeStep && options.quantizeStep > 1 ? options.quantizeStep : null;
  }

  setMockEditModeState(opts: { slotKnown?: boolean; modified?: boolean }): void {
    if (opts.slotKnown !== undefined) this.slotKnown = opts.slotKnown;
    if (opts.modified !== undefined) this.editBufferModified = opts.modified;
  }

  async getActiveSnapshot(): Promise<ActivePresetSnapshot> {
    this.assertConnected();
    await delay(this.latencyMs);
    const editBufferStatus: EditBufferStatus = !this.slotKnown
      ? "unknown_slot"
      : this.editBufferModified
        ? "modified"
        : "clean";
    return {
      preset: clonePreset(this.liveBuffer),
      slotKnown: this.slotKnown,
      editBufferStatus,
    };
  }

  isConnected(): boolean {
    return this.connected;
  }

  private assertConnected(): void {
    if (!this.connected) {
      throw new Error("MockDeviceAdapter is not connected. Call connect() first.");
    }
  }

  private assertSlot(slot: number): void {
    if (!Number.isInteger(slot) || slot < 0 || slot >= this.bank.length) {
      throw new RangeError(`Preset slot ${slot} out of bounds (0..${this.bank.length - 1})`);
    }
  }

  private emit<K extends DeviceEventType>(event: K, payload: DeviceEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      (fn as DeviceEventListener<K>)(payload);
    }
  }

  on<K extends DeviceEventType>(event: K, listener: DeviceEventListener<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as DeviceEventListener<never>);
    return () => this.off(event, listener);
  }

  off<K extends DeviceEventType>(event: K, listener: DeviceEventListener<K>): void {
    this.listeners.get(event)?.delete(listener as DeviceEventListener<never>);
  }

  private recordMockFrame(bytes: Uint8Array, direction: "TX" | "RX"): void {
    const entry = decodeMidiFrame(bytes, direction, null);
    this.logs.unshift(entry);
    if (this.logs.length > 200) this.logs.length = 200;
    this.emit("protocolLog", entry);
  }

  getProtocolLogs(): ProtocolLogEntry[] {
    return [...this.logs];
  }

  clearProtocolLogs(): void {
    this.logs = [];
  }

  setExperimentalWrites(enabled: boolean): void {
    this.experimentalWrites = enabled;
  }

  getExperimentalWrites(): boolean {
    return this.experimentalWrites;
  }

  private ensureSessionBackup(slot: number, reason: string, force = false): PresetBackupRecord | null {
    if (!force && this.backedUpSlotsThisSession.has(slot)) return null;
    const previous = clonePreset(this.bank[slot]);
    const backup: PresetBackupRecord = {
      id: `bkp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      slot,
      timestamp: new Date().toISOString(),
      reason,
      preset: previous,
    };
    this.backups.unshift(backup);
    this.backedUpSlotsThisSession.add(slot);
    this.emit("backupCreated", backup);
    return backup;
  }

  async connect(): Promise<void> {
    await delay(this.latencyMs * 2);
    this.connected = true;
    this.recordMockFrame(TridentReadRequests.handshakeVersion(2, 0, 1, 0), "TX");
    this.recordMockFrame(buildSysEx(SYSEX_CMD.HANDSHAKE_VERSION, SYSEX_OP.REPLY, [2, 0, 1]), "RX");
    this.recordMockFrame(TridentReadRequests.getCustomMidiTable(), "TX");
    this.emit("syncStatusChanged", { status: "synced" });
    this.emit("connectionChanged", {
      connected: true,
      mode: this.mode,
      deviceName: this.deviceName,
      readOnly: false,
    });
  }

  async disconnect(): Promise<void> {
    await delay(Math.min(this.latencyMs, 10));
    this.connected = false;
    this.emit("syncStatusChanged", { status: "disconnected" });
    this.emit("connectionChanged", {
      connected: false,
      mode: this.mode,
      deviceName: this.deviceName,
      readOnly: false,
    });
  }

  async listPresets(): Promise<PresetSummary[]> {
    this.assertConnected();
    await delay(this.latencyMs);
    return this.bank.map((p) => ({
      slot: p.slot,
      name: p.name,
      ampModelId: p.blocks.AMP.modelId,
      cabModelId: p.blocks.CAB.modelId,
    }));
  }

  async listUserIrSlots(): Promise<Array<{ irIdx: number; irActiveFlag: number; irName: string }>> {
    this.assertConnected();
    await delay(this.latencyMs);
    return [
      { irIdx: 0, irActiveFlag: 1, irName: "Mock_V30_4x12" },
      { irIdx: 1, irActiveFlag: 1, irName: "Mock_Greenback" },
      { irIdx: 2, irActiveFlag: 0, irName: "" },
      { irIdx: 3, irActiveFlag: 0, irName: "" },
      { irIdx: 4, irActiveFlag: 0, irName: "" },
      { irIdx: 5, irActiveFlag: 0, irName: "" },
      { irIdx: 6, irActiveFlag: 0, irName: "" },
      { irIdx: 7, irActiveFlag: 0, irName: "" },
    ];
  }

  async selectUserIrSlot(slot: number, _irIdx: number, irName: string): Promise<void> {
    this.assertConnected();
    this.assertSlot(slot);
    await delay(this.latencyMs);
    this.bank[slot].blocks.CAB.modelId = 29;
    this.bank[slot].irName = irName;
  }

  async readPreset(slot: number): Promise<Preset> {
    this.assertConnected();
    this.assertSlot(slot);
    await delay(this.latencyMs);
    return clonePreset(this.bank[slot]);
  }

  async selectPreset(slot: number): Promise<Preset> {
    this.assertConnected();
    this.assertSlot(slot);
    await delay(this.latencyMs);
    this.activeSlot = slot;
    this.liveBuffer = clonePreset(this.bank[slot]);
    const snapshot = clonePreset(this.liveBuffer);
    this.recordMockFrame(new Uint8Array([0xc0, slot & 0x7f]), "TX");
    this.emit("presetChanged", { slot, preset: snapshot });
    return snapshot;
  }

  async writePreset(slot: number, preset: Preset): Promise<PresetBackupRecord> {
    this.assertConnected();
    this.assertSlot(slot);

    // Strictly validate incoming preset with Zod before touching memory
    const validated = PresetSchema.parse({ ...clonePreset(preset), slot });

    await delay(this.latencyMs * 2);

    // GLOBAL RULE: Always back up the current preset before any write to the device
    const previous = clonePreset(this.bank[slot]);
    const backup: PresetBackupRecord = {
      id: `bkp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      slot,
      timestamp: new Date().toISOString(),
      reason: `Auto-backup before writing "${validated.name}" to slot ${slot}`,
      preset: previous,
    };
    this.backups.unshift(backup);
    this.emit("backupCreated", backup);

    if (this.failNextWriteMsg) {
      const msg = this.failNextWriteMsg;
      this.failNextWriteMsg = null;
      this.simulateDisconnect();
      throw new Error(msg);
    }
    this.assertConnected();

    const stored = clonePreset(validated);
    if (this.quantizeStep) {
      for (const blk of Object.values(stored.blocks)) {
        for (const [k, v] of Object.entries(blk.params)) {
          if (typeof v === "number" && v > 1) {
            blk.params[k] = Math.min(100, Math.max(0, Math.round(v / this.quantizeStep) * this.quantizeStep));
          }
        }
      }
    }
    this.bank[slot] = stored;
    if (this.activeSlot === slot) {
      this.liveBuffer = clonePreset(stored);
      this.editBufferModified = false;
      this.slotKnown = true;
    }
    this.emit("presetChanged", { slot, preset: clonePreset(stored) });
    return backup;
  }

  async setParameter(blockId: SignalBlockId, paramKey: string, value: number): Promise<number> {
    this.assertConnected();
    this.ensureSessionBackup(this.activeSlot, `Auto-backup before first edit in session (slot ${this.activeSlot})`);
    const block = this.liveBuffer.blocks[blockId];
    const { nextBlock, normalizedValue } = applyValidatedParam(block, paramKey, value);
    this.emit("syncStatusChanged", { status: "sending" });
    await delay(Math.round(this.latencyMs * 0.5));
    this.assertConnected();
    this.liveBuffer.blocks[blockId] = nextBlock;
    this.emit("syncStatusChanged", { status: "synced" });
    this.emit("parameterChanged", { blockId, paramKey, value: normalizedValue, source: "app" });
    for (let i = 0; i < this.duplicateEchoCount; i += 1) {
      this.emit("parameterChanged", { blockId, paramKey, value: normalizedValue, source: "device" });
    }
    return normalizedValue;
  }

  async setBlockEnabled(blockId: SignalBlockId, enabled: boolean): Promise<boolean> {
    this.assertConnected();
    if (typeof enabled !== "boolean") {
      throw new TypeError("enabled must be a boolean");
    }
    this.ensureSessionBackup(this.activeSlot, `Auto-backup before first edit in session (slot ${this.activeSlot})`);
    this.emit("syncStatusChanged", { status: "sending" });
    await delay(Math.round(this.latencyMs * 0.5));
    this.liveBuffer.blocks[blockId] = {
      ...this.liveBuffer.blocks[blockId],
      enabled,
    };
    this.emit("syncStatusChanged", { status: "synced" });
    this.emit("blockBypassChanged", { blockId, enabled, source: "app" });
    return enabled;
  }

  async setBlockModel(blockId: SignalBlockId, modelId: number): Promise<Preset> {
    this.assertConnected();
    const meta = BLOCK_CATALOG[blockId];
    if (!meta.models.some((m) => m.id === modelId)) {
      throw new Error(`Invalid modelId ${modelId} for block ${blockId}`);
    }
    this.ensureSessionBackup(this.activeSlot, `Auto-backup before model swap on ${blockId}`);
    this.emit("syncStatusChanged", { status: "sending" });
    await delay(this.latencyMs);
    const prevEnabled = this.liveBuffer.blocks[blockId].enabled;
    this.liveBuffer.blocks[blockId] = createDefaultBlockState(blockId, modelId, prevEnabled);
    this.emit("syncStatusChanged", { status: "synced" });
    this.emit("blockModelChanged", { blockId, modelId, source: "app" });
    return clonePreset(this.liveBuffer);
  }

  async renamePreset(slot: number, name: string): Promise<PresetBackupRecord> {
    this.assertConnected();
    this.assertSlot(slot);
    const updated = clonePreset(this.bank[slot]);
    updated.name = name.trim().slice(0, 16) || updated.name;
    return this.writePreset(slot, updated);
  }

  async resyncActivePreset(): Promise<Preset> {
    this.assertConnected();
    await delay(this.latencyMs);
    this.liveBuffer = clonePreset(this.bank[this.activeSlot]);
    const snap = clonePreset(this.liveBuffer);
    this.emit("syncStatusChanged", { status: "synced" });
    this.emit("presetChanged", { slot: this.activeSlot, preset: snap, source: "device" });
    return snap;
  }

  // ===== Hardware-Initiated Event Simulation (for offline testing of Device -> App Sync) =====

  simulateDeviceKnobMove(blockId: SignalBlockId, paramKey: string, value: number): number {
    this.assertConnected();
    const { nextBlock, normalizedValue } = applyValidatedParam(this.liveBuffer.blocks[blockId], paramKey, value);
    this.liveBuffer.blocks[blockId] = nextBlock;
    this.emit("parameterChanged", { blockId, paramKey, value: normalizedValue, source: "device" });
    return normalizedValue;
  }

  simulateDeviceBypassToggle(blockId: SignalBlockId, enabled: boolean): void {
    this.assertConnected();
    this.liveBuffer.blocks[blockId] = { ...this.liveBuffer.blocks[blockId], enabled };
    this.emit("blockBypassChanged", { blockId, enabled, source: "device" });
  }

  simulateDeviceModelChange(blockId: SignalBlockId, modelId: number): Preset {
    this.assertConnected();
    const prevEnabled = this.liveBuffer.blocks[blockId].enabled;
    this.liveBuffer.blocks[blockId] = createDefaultBlockState(blockId, modelId, prevEnabled);
    this.emit("blockModelChanged", { blockId, modelId, source: "device" });
    return clonePreset(this.liveBuffer);
  }

  simulateDevicePresetSwitch(slot: number): Preset {
    this.assertConnected();
    this.assertSlot(slot);
    this.activeSlot = slot;
    this.liveBuffer = clonePreset(this.bank[slot]);
    const snap = clonePreset(this.liveBuffer);
    this.emit("presetChanged", { slot, preset: snap, source: "device" });
    return snap;
  }

  simulateDisconnect(): void {
    this.connected = false;
    this.emit("syncStatusChanged", { status: "disconnected", reason: "Simulated cable disconnect" });
    this.emit("connectionChanged", {
      connected: false,
      mode: this.mode,
      deviceName: this.deviceName,
      readOnly: this.readOnly,
    });
  }

  simulateReconnect(): void {
    this.connected = true;
    this.emit("syncStatusChanged", { status: "synced" });
    this.emit("connectionChanged", {
      connected: true,
      mode: this.mode,
      deviceName: this.deviceName,
      readOnly: this.readOnly,
    });
  }

  setLatencyMs(ms: number): void {
    this.latencyMs = Math.max(0, ms);
  }

  setFailNextWrite(errMsg: string | null): void {
    this.failNextWriteMsg = errMsg;
  }

  setDuplicateEchoCount(count: number): void {
    this.duplicateEchoCount = Math.max(0, count);
  }

  getBackups(): PresetBackupRecord[] {
    return this.backups.map((b) => ({ ...b, preset: clonePreset(b.preset) }));
  }
}
