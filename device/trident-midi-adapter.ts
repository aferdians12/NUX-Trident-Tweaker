import rawParameters from "../docs/protocol/parameters.json";
import {
  applyValidatedParam,
  BLOCK_CATALOG,
  clonePreset,
  ConfidenceLevel,
  createBlankPreset,
  createDefaultBlockState,
  displayToRaw,
  formatSlotLabel,
  getModelParameters,
  Preset,
  PresetSchema,
  rawToDisplay,
  SIGNAL_CHAIN_BLOCKS,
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
  SyncStatus,
} from "./adapter";
import { isTridentPortName, MidiTransport, WebMidiTransport } from "./midi-transport";
import {
  decodeMidiFrame,
  decodePresetIrNameReply,
  decodeCollectionIrNameReply,
  decodeWirePresetBlobDetailed,
  encode14BitEqWord,
  encodeWirePresetBlob,
  FORBIDDEN_WRITE_CMDS,
  isTridentSysEx,
  PROTOCOL_WRITE_CAPABILITIES,
  ProtocolLogEntry,
  SYSEX_CMD,
  SYSEX_OP,
  SYSEX_TIMEOUT_MS,
  TridentReadRequests,
  TridentWriteRequests,
} from "./protocol-codec";

export class ReadOnlyPhaseError extends Error {
  constructor(operation: string) {
    super(
      `TridentMidiAdapter is in Phase A (Read-Only). "${operation}" is blocked until write mode is enabled.`
    );
    this.name = "ReadOnlyPhaseError";
  }
}

export class CapabilityLockError extends Error {
  readonly operation: string;
  readonly confidence: ConfidenceLevel | "FORBIDDEN";

  constructor(operation: string, confidence: ConfidenceLevel | "FORBIDDEN", reason: string) {
    super(`Locked operation "${operation}" (${confidence}): ${reason}`);
    this.name = "CapabilityLockError";
    this.operation = operation;
    this.confidence = confidence;
  }
}

export interface TridentMidiAdapterOptions {
  transport?: MidiTransport;
  timeoutMs?: number;
  /** How many preset slots to scan in listPresets() (default 96 per UserData+0x50=0x60) */
  slotCount?: number;
  /** Default true (Phase A Read-Only); set false to enable Phase B live write & two-way sync */
  readOnly?: boolean;
  /** Allow INFERRED/UNVERIFIED writes (default false). Factory/global/firmware writes are ALWAYS blocked. */
  experimentalWrites?: boolean;
  /** Knob streaming rate-limit window in ms (default 22ms ≈ 45 Hz; set 0 for immediate in tests) */
  rateLimitMs?: number;
  /** Echo suppression window in ms (default 250ms) */
  echoSuppressionMs?: number;
  /** Optional light fallback polling interval in ms (default 0 = disabled; e.g. 2500ms on hardware) */
  pollIntervalMs?: number;
}

const MAX_LOGS = 400;

interface PendingRequest {
  match: (msg: Uint8Array) => boolean;
  resolve: (msg: Uint8Array) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  silentLog?: boolean;
}

interface PendingParamWrite {
  blockId: SignalBlockId;
  paramKey: string;
  value: number;
  resolvers: Array<(v: number) => void>;
  rejecters: Array<(err: Error) => void>;
}

/**
 * Real NUX Trident (NME-5) USB MIDI adapter — Phase A (Read-Only) & Phase B (Write + Two-Way Sync).
 * Strictly derived from docs/protocol/PROTOCOL.md and docs/protocol/parameters.json.
 */
export class TridentMidiAdapter implements DeviceAdapter {
  readonly mode = "hardware" as const;
  readonly readOnly: boolean;
  deviceName: string;

  private transport: MidiTransport;
  private timeoutMs: number;
  private slotCount: number;
  private experimentalWrites: boolean;
  private rateLimitMs: number;
  private echoSuppressionMs: number;
  private pollIntervalMs: number;

  private connected = false;
  private syncStatus: SyncStatus = "disconnected";
  private unsubTransport: (() => void) | null = null;
  private unsubStateChange: (() => void) | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  private ccTable: Uint8Array | null = null;
  private signalOrder: SignalBlockId[] = [...SIGNAL_CHAIN_BLOCKS];
  private presetCache = new Map<number, Preset>();
  private rawPresetBlobs = new Map<number, Uint8Array>();
  private activeSlot = 0;

  private backups: PresetBackupRecord[] = [];
  private backedUpSlotsThisSession = new Set<number>();
  private recentOutbound = new Map<string, { val?: number; ts: number }>();
  private lastUnknownParamKeys: string[] = [];
  private unreadableNameSlots = new Set<number>();
  private eqHiCache = new Map<number, number>();

  private paramQueue = new Map<string, PendingParamWrite>();
  private paramFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private lastParamSendAt = 0;

  private pending: PendingRequest[] = [];
  private logs: ProtocolLogEntry[] = [];
  private listeners = new Map<DeviceEventType, Set<DeviceEventListener<never>>>();

  constructor(options: TridentMidiAdapterOptions = {}) {
    this.transport = options.transport ?? new WebMidiTransport();
    this.timeoutMs = options.timeoutMs ?? SYSEX_TIMEOUT_MS;
    this.slotCount = options.slotCount ?? 96;
    this.readOnly = options.readOnly ?? true;
    this.experimentalWrites = options.experimentalWrites ?? false;
    this.rateLimitMs = options.rateLimitMs ?? 22;
    this.echoSuppressionMs = options.echoSuppressionMs ?? 250;
    this.pollIntervalMs = options.pollIntervalMs ?? 0;
    this.deviceName = this.readOnly
      ? "NUX Trident (Hardware Read-Only)"
      : "NUX Trident (Hardware Live Sync)";
  }

  isConnected(): boolean {
    return this.connected;
  }

  getSyncStatus(): SyncStatus {
    return this.syncStatus;
  }

  getCcTable(): Uint8Array | null {
    return this.ccTable ? new Uint8Array(this.ccTable) : null;
  }

  setExperimentalWrites(enabled: boolean): void {
    this.experimentalWrites = enabled;
  }

  getExperimentalWrites(): boolean {
    return this.experimentalWrites;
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

  private emit<K extends DeviceEventType>(event: K, payload: DeviceEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) (fn as DeviceEventListener<K>)(payload);
  }

  private setSyncStatus(status: SyncStatus, reason?: string): void {
    if (this.syncStatus === status && !reason) return;
    this.syncStatus = status;
    this.emit("syncStatusChanged", { status, reason });
  }

  private recordFrame(
    bytes: Uint8Array,
    direction: "TX" | "RX",
    extraFlags: string[] = []
  ): ProtocolLogEntry {
    const entry = decodeMidiFrame(bytes, direction, this.ccTable);
    if (extraFlags.length > 0) {
      entry.unverifiedFlags = [...entry.unverifiedFlags, ...extraFlags];
    }
    this.logs.unshift(entry);
    if (this.logs.length > MAX_LOGS) this.logs.length = MAX_LOGS;
    this.emit("protocolLog", entry);
    return entry;
  }

  getProtocolLogs(): ProtocolLogEntry[] {
    return [...this.logs];
  }

  clearProtocolLogs(): void {
    this.logs = [];
  }

  getBackups(): PresetBackupRecord[] {
    return this.backups.map((b) => ({ ...b, preset: clonePreset(b.preset) }));
  }

  private assertConnected(): void {
    if (!this.connected) {
      throw new Error("TridentMidiAdapter is not connected.");
    }
  }

  private assertWriteAllowed(
    operation: keyof typeof PROTOCOL_WRITE_CAPABILITIES,
    overrideConfidence?: ConfidenceLevel
  ): boolean {
    this.assertConnected();
    if (this.readOnly) {
      throw new ReadOnlyPhaseError(operation);
    }
    const cap = PROTOCOL_WRITE_CAPABILITIES[operation];
    const conf = overrideConfidence ?? cap.confidence;
    if (conf !== "CONFIRMED") {
      if (!this.experimentalWrites) {
        throw new CapabilityLockError(
          operation,
          conf,
          `${cap.note} Enable Experimental writes to override.`
        );
      }
      return true; // experimental write active
    }
    return false;
  }

  /** Hard guard: never write to factory/global/firmware commands even in Experimental mode. */
  async sendRawSysExWriteGuard(cmd: number): Promise<never> {
    if (FORBIDDEN_WRITE_CMDS.has(cmd)) {
      throw new CapabilityLockError(
        `SysEx 0x${cmd.toString(16).toUpperCase()}`,
        "FORBIDDEN",
        "Factory, global, and firmware write commands are permanently forbidden."
      );
    }
    throw new CapabilityLockError(
      `SysEx 0x${cmd.toString(16).toUpperCase()}`,
      "UNVERIFIED",
      "Raw SysEx writes are not permitted; use typed adapter methods."
    );
  }

  getUnknownParamKeys(): string[] {
    return [...this.lastUnknownParamKeys];
  }

  recordProtocolNote(
    summary: string,
    confidence: ConfidenceLevel = "INFERRED",
    flags: string[] = []
  ): void {
    const entry: ProtocolLogEntry = {
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      direction: "RX",
      kind: "SysEx",
      rawHex: "--",
      byteLength: 0,
      summary,
      confidence,
      unverifiedFlags: flags,
    };
    this.logs = [entry, ...this.logs].slice(0, 400);
    this.emit("protocolLog", entry);
  }

  private markOutboundEcho(key: string, val?: number): void {
    const now = Date.now();
    this.recentOutbound.set(key, { val, ts: now });
    if (this.recentOutbound.size > 64) {
      for (const [k, rec] of this.recentOutbound) {
        if (now - rec.ts > this.echoSuppressionMs * 2) this.recentOutbound.delete(k);
      }
    }
  }

  private isSuppressedEcho(key: string, incomingVal?: number): boolean {
    const rec = this.recentOutbound.get(key);
    if (!rec) return false;
    // Never suppress if the incoming value differs from the app's last sent value
    if (incomingVal !== undefined && rec.val !== undefined && incomingVal !== rec.val) {
      return false;
    }
    if (Date.now() - rec.ts <= this.echoSuppressionMs) {
      this.recentOutbound.delete(key);
      return true;
    }
    this.recentOutbound.delete(key);
    return false;
  }

  private async ensureSessionBackup(
    slot: number,
    reason: string,
    force = false
  ): Promise<PresetBackupRecord | null> {
    if (!force && this.backedUpSlotsThisSession.has(slot)) {
      return null;
    }
    let current = this.presetCache.get(slot);
    if (!current) {
      try {
        current = await this.readPreset(slot);
      } catch {
        current = createBlankPreset(slot);
      }
    }
    const backup: PresetBackupRecord = {
      id: `bkp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      slot,
      timestamp: new Date().toISOString(),
      reason,
      preset: clonePreset(current),
    };
    this.backups.unshift(backup);
    this.backedUpSlotsThisSession.add(slot);
    this.emit("backupCreated", backup);
    return backup;
  }

  private async sendFrame(frame: Uint8Array, experimental = false): Promise<void> {
    const flags = experimental ? ["[EXPERIMENTAL] Write enabled via user toggle"] : [];
    this.recordFrame(frame, "TX", flags);
    await this.transport.send(frame);
  }

  private async sendAndWait(
    frame: Uint8Array,
    match: (reply: Uint8Array) => boolean,
    label: string,
    experimental = false,
    silentLog = false
  ): Promise<Uint8Array> {
    const flags = experimental ? ["[EXPERIMENTAL] Write enabled via user toggle"] : [];
    if (!silentLog) {
      this.recordFrame(frame, "TX", flags);
    }

    return new Promise<Uint8Array>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending = this.pending.filter((p) => p !== req);
        reject(new Error(`SysEx timeout (${this.timeoutMs}ms) waiting for ${label}`));
      }, this.timeoutMs);

      const req: PendingRequest = { match, resolve, reject, timer, silentLog } as PendingRequest & {
        silentLog?: boolean;
      };
      this.pending.push(req);

      this.transport.send(frame).catch((err) => {
        clearTimeout(timer);
        this.pending = this.pending.filter((p) => p !== req);
        reject(err instanceof Error ? err : new Error(String(err)));
      });
    });
  }

  private handleIncomingRaw(bytes: Uint8Array): void {
    // 1. Satisfy any matching pending SysEx request first (skip logging if silent poll)
    for (let i = 0; i < this.pending.length; i++) {
      const req = this.pending[i];
      if (req.match(bytes)) {
        if (!req.silentLog) {
          this.recordFrame(bytes, "RX");
        }
        clearTimeout(req.timer);
        this.pending.splice(i, 1);
        req.resolve(bytes);
        return;
      }
    }

    this.recordFrame(bytes, "RX");

    // 2. Live Program Change from unit (C0 <slot>)
    if (bytes.length === 2 && (bytes[0] & 0xf0) === 0xc0) {
      const slot = bytes[1];
      if (this.isSuppressedEcho(`pc:${slot}`)) return;
      this.activeSlot = slot;
      this.readPreset(slot)
        .then((preset) => this.emit("presetChanged", { slot, preset, source: "device" }))
        .catch(() => {});
      return;
    }

    // 3. Live Control Change from unit (Bn <cc> <val>) mapped via 0x0F CC table
    if (bytes.length === 3 && (bytes[0] & 0xf0) === 0xb0) {
      const cc = bytes[1];
      const val = bytes[2];
      if (this.isSuppressedEcho(`cc:${cc}:${val}`, val)) return;
      this.handleIncomingCC(cc, val);
      return;
    }

    // 4. Unsolicited 15-byte Device Notifications (F0 43 58 70 7E 02 <event> <subcmd> ...)
    if (isTridentSysEx(bytes) && bytes[4] === SYSEX_CMD.DEVICE_NOTIFY && bytes[5] === SYSEX_OP.REPLY) {
      const eventCmd = bytes[6];
      const sub = bytes[7];
      if ((eventCmd === SYSEX_CMD.PRESET_DATA || eventCmd === SYSEX_CMD.CURRENT_PRESET) && sub === 0) {
        const rawSlot = bytes[8] ?? this.activeSlot;
        const slot = rawSlot > 0 ? rawSlot : this.activeSlot;
        if (this.isSuppressedEcho(`sysex:${SYSEX_CMD.PRESET_DATA}:${slot}`)) return;
        const prevPreset = this.presetCache.get(slot);
        this.fetchCurrentPreset()
          .then((preset) => {
            this.activeSlot = preset.slot;
            // Detect model changes on unit if staying on same slot
            if (prevPreset && prevPreset.slot === preset.slot) {
              for (const blk of SIGNAL_CHAIN_BLOCKS) {
                if (prevPreset.blocks[blk].modelId !== preset.blocks[blk].modelId) {
                  this.emit("blockModelChanged", {
                    blockId: blk,
                    modelId: preset.blocks[blk].modelId,
                    source: "device",
                  });
                }
              }
            }
            this.emit("presetChanged", { slot: preset.slot, preset, source: "device" });
          })
          .catch(() => {});
      } else if (eventCmd === SYSEX_CMD.SIGNAL_ORDER && sub === 0) {
        if (this.isSuppressedEcho(`sysex:${SYSEX_CMD.SIGNAL_ORDER}:0`)) return;
        this.fetchSignalOrder()
          .then((order) => {
            const cached = this.presetCache.get(this.activeSlot);
            if (cached) {
              cached.signalOrder = [...order];
              this.emit("presetChanged", {
                slot: cached.slot,
                preset: clonePreset(cached),
                source: "device",
              });
            }
          })
          .catch(() => {});
      } else {
        this.recordProtocolNote(
          `Unmapped device notification 0x7E event=0x${eventCmd.toString(16)} sub=0x${sub.toString(16)}`,
          "UNVERIFIED",
          ["Unmapped incoming 0x7E notification"]
        );
      }
    }
  }

  private handleIncomingCC(cc: number, val: number): void {
    if (!this.ccTable) return;
    const rowIdx = this.ccTable.indexOf(cc);
    if (rowIdx < 0) {
      this.recordProtocolNote(
        `Unmapped incoming MIDI CC ${cc} (val=${val}) — not in 0x0F table`,
        "UNVERIFIED",
        ["Unmapped incoming CC"]
      );
      return;
    }

    const cached = this.presetCache.get(this.activeSlot);

    // Rows 0..9 are the 10 block enable/bypass toggles (0 = bypassed, >0 = enabled)
    if (rowIdx <= 9) {
      const blockId = SIGNAL_CHAIN_BLOCKS[rowIdx];
      const enabled = val > 0;
      if (cached) cached.blocks[blockId].enabled = enabled;
      this.emit("blockBypassChanged", { blockId, enabled, source: "device" });
      return;
    }

    const paramMeta = rawParameters.parameters[rowIdx];
    if (!paramMeta) {
      this.recordProtocolNote(
        `Unmapped 0x0F table row ${rowIdx} for CC ${cc} (val=${val})`,
        "UNVERIFIED",
        ["Unmapped 0x0F row"]
      );
      return;
    }
    const blockId = paramMeta.block as SignalBlockId;
    if (!SIGNAL_CHAIN_BLOCKS.includes(blockId)) return;

    // 14-bit EQ Hi/Low pairs
    const eqHiMatch = paramMeta.parameter.match(/EQ Knob\s+(\d+)\s+Hi/i);
    if (eqHiMatch) {
      this.eqHiCache.set(Number(eqHiMatch[1]), val & 0x7f);
      return;
    }
    const eqLoMatch = paramMeta.parameter.match(/EQ Knob\s+(\d+)\s+Low/i);
    if (eqLoMatch) {
      const k = Number(eqLoMatch[1]);
      const hi = this.eqHiCache.get(k) ?? 0;
      const combined = Math.min(100, Math.max(0, (hi << 7) | (val & 0x7f)));
      const paramKey = `knob${k}`;
      if (cached) cached.blocks.EQ.params[paramKey] = combined;
      this.emit("parameterChanged", { blockId: "EQ", paramKey, value: combined, source: "device" });
      return;
    }

    // Handle Patch Level CC (row 99, CONFIRMED)
    if (rowIdx === 99) {
      const level = Math.max(0, Math.min(100, Math.round(val)));
      if (cached) {
        cached.patchLevel = level;
        this.emit("presetChanged", { slot: this.activeSlot, preset: clonePreset(cached), source: "device" });
      }
      return;
    }

    // Handle Dly/Rvb Routing CC (row 98, INFERRED: 0 = serial, 1 = parallel)
    if (rowIdx === 98) {
      const routing = val > 0 ? "parallel" : "serial";
      if (cached) {
        cached.dlyRvbRouting = routing;
        this.emit("presetChanged", { slot: this.activeSlot, preset: clonePreset(cached), source: "device" });
      }
      return;
    }

    // Handle Exp Volume CC (row 100, INFERRED: 0..100)
    if (rowIdx === 100) {
      const exp = Math.max(0, Math.min(100, Math.round(val)));
      this.recordProtocolNote(`Expression Pedal Volume = ${exp}%`, "INFERRED", []);
      return;
    }

    // Handle User / Factory selector CC (row 103, INFERRED: 0 = Factory, 1 = User)
    if (rowIdx === 103) {
      const mode = val > 0 ? "user" : "factory";
      this.recordProtocolNote(`Bank mode changed to ${mode.toUpperCase()}`, "INFERRED", []);
      return;
    }

    // Handle Cab Type CC (row 48): rawModel >= 29 represents User / Custom IR slot
    if (rowIdx === 48 && blockId === "CAB") {
      const nextModelId = val >= 29 ? 29 : BLOCK_CATALOG.CAB.models.find((m) => m.id === val)?.id ?? 1;
      if (cached) cached.blocks.CAB.modelId = nextModelId;
      this.emit("blockModelChanged", { blockId: "CAB", modelId: nextModelId, source: "device" });
      return;
    }

    const knobMatch = paramMeta.parameter.match(/Knob\s+(\d+)/i);
    if (knobMatch) {
      const paramKey = `knob${knobMatch[1]}`;
      let displayVal = val;
      if (cached) {
        const specs = getModelParameters(blockId, cached.blocks[blockId].modelId);
        const spec = specs.find((s) => s.key === paramKey);
        if (!spec) {
          // Current model does not have this knobIndex (e.g. JAZZ CLEAN has no knob8..11); do not pollute params
          return;
        }
        displayVal = rawToDisplay(spec, val);
        cached.blocks[blockId].params[paramKey] = displayVal;
      }
      this.emit("parameterChanged", { blockId, paramKey, value: displayVal, source: "device" });
    }
  }

  private findCcRow(
    blockId: SignalBlockId,
    paramKey: string
  ): { rowIdx: number; cc: number; confidence: ConfidenceLevel; eqLoRowIdx?: number; eqLoCc?: number } | null {
    if (!this.ccTable) return null;
    const knobNum = Number(paramKey.replace(/^knob/i, ""));
    if (!Number.isInteger(knobNum) || knobNum < 1) return null;

    if (blockId === "EQ") {
      const hiIdx = rawParameters.parameters.findIndex(
        (p) => p.block === "EQ" && new RegExp(`EQ Knob\\s+${knobNum}\\s+Hi`, "i").test(p.parameter)
      );
      const loIdx = rawParameters.parameters.findIndex(
        (p) => p.block === "EQ" && new RegExp(`EQ Knob\\s+${knobNum}\\s+Low`, "i").test(p.parameter)
      );
      if (hiIdx < 0 || loIdx < 0) return null;
      return {
        rowIdx: hiIdx,
        cc: this.ccTable[hiIdx],
        confidence: rawParameters.parameters[hiIdx].confidence as ConfidenceLevel,
        eqLoRowIdx: loIdx,
        eqLoCc: this.ccTable[loIdx],
      };
    }

    const rowIdx = rawParameters.parameters.findIndex(
      (p) => p.block === blockId && new RegExp(`Knob\\s+${knobNum}\\b`, "i").test(p.parameter)
    );
    if (rowIdx < 0 || rowIdx >= this.ccTable.length) return null;
    return {
      rowIdx,
      cc: this.ccTable[rowIdx],
      confidence: rawParameters.parameters[rowIdx].confidence as ConfidenceLevel,
    };
  }

  async connect(): Promise<void> {
    const { inputs, outputs } = await this.transport.listPorts();
    const input = inputs.find((p) => isTridentPortName(p.name));
    const output = outputs.find((p) => isTridentPortName(p.name));

    if (!input || !output) {
      const foundNames = [...inputs, ...outputs].map((p) => p.name).join(", ") || "none";
      throw new Error(
        `NUX Trident MIDI port not found (expected name containing "Trident" or "NUX NME-5"). Detected ports: ${foundNames}`
      );
    }

    this.deviceName = this.readOnly ? `${input.name} (Read-Only)` : `${input.name} (Live Sync)`;
    await this.transport.open(input.id, output.id);
    this.unsubTransport = this.transport.onMessage((bytes) => this.handleIncomingRaw(bytes));
    this.unsubStateChange =
      this.transport.onStateChange?.((ev) => {
        if (this.connected && isTridentPortName(ev.portName) && ev.state === "disconnected") {
          void this.disconnect();
        }
      }) ?? null;
    this.connected = true;

    try {
      await this.sendAndWait(
        TridentReadRequests.handshakeVersion(2, 0, 1, 0),
        (m) => isTridentSysEx(m) && m[4] === SYSEX_CMD.HANDSHAKE_VERSION && m[5] === SYSEX_OP.REPLY,
        "Handshake 0x62"
      ).catch(() => {});

      const ccReply = await this.sendAndWait(
        TridentReadRequests.getCustomMidiTable(),
        (m) => isTridentSysEx(m) && m[4] === SYSEX_CMD.CUSTOM_MIDI_CC && m[5] === SYSEX_OP.REPLY,
        "Custom MIDI CC Table 0x0F"
      ).catch(() => null);
      if (ccReply && ccReply.length >= 7 + 104) {
        this.ccTable = ccReply.slice(6, ccReply.length - 1);
      }

      await this.fetchSignalOrder().catch(() => {});

      const current = await this.fetchCurrentPreset().catch(() => createBlankPreset(0, "Hardware 01A"));
      this.activeSlot = current.slot;

      this.setSyncStatus(this.readOnly ? "read_only" : "synced");

      if (this.pollIntervalMs > 0) {
        this.pollTimer = setInterval(() => {
          if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
          if (!this.connected || this.paramQueue.size > 0) return;
          void this.fetchCurrentPreset(true).catch(() => {});
        }, this.pollIntervalMs);
      }

      this.emit("connectionChanged", {
        connected: true,
        mode: this.mode,
        deviceName: this.deviceName,
        readOnly: this.readOnly,
      });
    } catch (err) {
      await this.disconnect();
      throw err;
    }
  }

  private async fetchSignalOrder(): Promise<SignalBlockId[]> {
    const reply = await this.sendAndWait(
      TridentReadRequests.getSignalOrder(),
      (m) => isTridentSysEx(m) && m[4] === SYSEX_CMD.SIGNAL_ORDER && m[5] === SYSEX_OP.REPLY,
      "Signal Order 0x0D"
    );
    if (reply.length >= 17) {
      const indices = Array.from(reply.slice(6, 16));
      if (indices.every((i) => i >= 0 && i < 10) && new Set(indices).size === 10) {
        this.signalOrder = indices.map((i) => SIGNAL_CHAIN_BLOCKS[i]);
      }
    }
    return [...this.signalOrder];
  }

  private resolveSlotFromCache(preset: Preset, rawSlot: number): number {
    if (rawSlot > 0) return rawSlot;
    if (this.activeSlot > 0) {
      const activeCached = this.presetCache.get(this.activeSlot);
      if (activeCached && activeCached.name === preset.name) {
        return this.activeSlot;
      }
    }
    const slot0 = this.presetCache.get(0);
    if (slot0 && slot0.name === preset.name) {
      return 0;
    }
    for (const [cachedSlot, cachedPreset] of this.presetCache.entries()) {
      if (
        cachedPreset.name === preset.name &&
        cachedPreset.blocks.AMP.modelId === preset.blocks.AMP.modelId
      ) {
        return cachedSlot;
      }
    }
    for (const [cachedSlot, cachedPreset] of this.presetCache.entries()) {
      if (cachedPreset.name === preset.name) {
        return cachedSlot;
      }
    }
    return rawSlot;
  }

  private async fetchCurrentPreset(silentLog = false): Promise<Preset> {
    const reply = await this.sendAndWait(
      TridentReadRequests.getCurrentPreset(),
      (m) => isTridentSysEx(m) && m[4] === SYSEX_CMD.CURRENT_PRESET && m[5] === SYSEX_OP.REPLY,
      "Current Preset 0x0C",
      false,
      silentLog
    );
    const rawSlot = reply[6];
    const blob = reply.slice(7, reply.length - 1);
    const { preset: decoded, unknownParamKeys, nameUnreadable, rawNameHex } = decodeWirePresetBlobDetailed(
      rawSlot,
      blob,
      { signalOrder: this.signalOrder }
    );
    this.lastUnknownParamKeys = unknownParamKeys;
    const resolvedSlot = this.resolveSlotFromCache(decoded, rawSlot);
    decoded.slot = resolvedSlot;
    if (nameUnreadable) {
      this.recordProtocolNote(
        `Unreadable active preset name bytes: [${rawNameHex}]`,
        "UNVERIFIED",
        ["Unreadable preset name"]
      );
    }
    return clonePreset(decoded);
  }

  async getActiveSnapshot(): Promise<ActivePresetSnapshot> {
    this.assertConnected();
    const reply = await this.sendAndWait(
      TridentReadRequests.getCurrentPreset(),
      (m) => isTridentSysEx(m) && m[4] === SYSEX_CMD.CURRENT_PRESET && m[5] === SYSEX_OP.REPLY,
      "Current Preset 0x0C"
    );
    const rawSlot = reply[6];
    const blob = reply.slice(7, reply.length - 1);
    const { preset: decoded, unknownParamKeys } = decodeWirePresetBlobDetailed(rawSlot, blob, {
      signalOrder: this.signalOrder,
    });
    this.lastUnknownParamKeys = unknownParamKeys;

    let slotKnown = rawSlot > 0;
    let resolvedSlot = rawSlot;
    if (rawSlot === 0) {
      if (this.activeSlot > 0 && this.presetCache.get(this.activeSlot)?.name === decoded.name) {
        resolvedSlot = this.activeSlot;
        slotKnown = true;
      } else if (this.presetCache.size > 0) {
        const matches = Array.from(this.presetCache.entries()).filter(
          ([, p]) => p.name === decoded.name && p.blocks.AMP.modelId === decoded.blocks.AMP.modelId
        );
        if (matches.length === 1) {
          resolvedSlot = matches[0][0];
          slotKnown = true;
        } else if (this.presetCache.get(0)?.name === decoded.name) {
          resolvedSlot = 0;
          slotKnown = true;
        } else {
          slotKnown = false;
        }
      } else {
        // Before listPresets() populates cache, 0x0C rawSlot=0 is unconfirmed
        slotKnown = false;
      }
    }

    decoded.slot = resolvedSlot;
    if (slotKnown) {
      this.activeSlot = resolvedSlot;
    }

    let editBufferStatus: EditBufferStatus = slotKnown ? "clean" : "unknown_slot";
    if (slotKnown && blob.length >= 182) {
      const stored = this.rawPresetBlobs.get(resolvedSlot);
      if (stored && stored.length >= 182) {
        const differs = blob.slice(0, 182).some((b, idx) => b !== stored[idx]);
        if (differs) editBufferStatus = "modified";
      }
    }
    if (blob.length >= 182 && slotKnown) {
      this.rawPresetBlobs.set(resolvedSlot, new Uint8Array(blob.slice(0, 182)));
    }
    return {
      preset: clonePreset(decoded),
      slotKnown,
      editBufferStatus,
    };
  }

  async resyncActivePreset(): Promise<Preset> {
    this.assertConnected();
    await this.fetchSignalOrder().catch(() => {});
    const preset = await this.fetchCurrentPreset();
    this.activeSlot = preset.slot;
    this.setSyncStatus(this.readOnly ? "read_only" : "synced");
    this.emit("presetChanged", { slot: preset.slot, preset: clonePreset(preset), source: "device" });
    return preset;
  }

  async disconnect(): Promise<void> {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.paramFlushTimer) {
      clearTimeout(this.paramFlushTimer);
      this.paramFlushTimer = null;
    }
    this.paramQueue.clear();
    for (const req of this.pending) {
      clearTimeout(req.timer);
      req.reject(new Error("Disconnected"));
    }
    this.pending = [];
    if (this.unsubTransport) {
      this.unsubTransport();
      this.unsubTransport = null;
    }
    if (this.unsubStateChange) {
      this.unsubStateChange();
      this.unsubStateChange = null;
    }
    await this.transport.close();
    this.connected = false;
    this.setSyncStatus("disconnected");
    this.emit("connectionChanged", {
      connected: false,
      mode: this.mode,
      deviceName: this.deviceName,
      readOnly: this.readOnly,
    });
  }

  async readPreset(slot: number): Promise<Preset> {
    this.assertConnected();
    const reply = await this.sendAndWait(
      TridentReadRequests.getPresetBySlot(slot),
      (m) =>
        isTridentSysEx(m) &&
        m[4] === SYSEX_CMD.PRESET_DATA &&
        m[5] === SYSEX_OP.REPLY &&
        m[6] === (slot & 0x7f),
      `Preset Slot ${slot} (0x0B)`
    );

    let irName = "";
    const irReply = await this.sendAndWait(
      TridentReadRequests.getPresetIrName(slot),
      (m) =>
        isTridentSysEx(m) &&
        m[4] === SYSEX_CMD.PRESET_IR_NAME &&
        m[5] === SYSEX_OP.REPLY &&
        m[6] === (slot & 0x7f),
      `Preset IR Name ${slot} (0x09)`
    ).catch(() => null);
    if (irReply) {
      try {
        irName = decodePresetIrNameReply(irReply).irName;
      } catch {
        // Ignore malformed optional IR name
      }
    }

    const blob = reply.slice(7, reply.length - 1);
    if (blob.length >= 182) this.rawPresetBlobs.set(slot, new Uint8Array(blob.slice(0, 182)));
    const { preset, unknownParamKeys, nameUnreadable, rawNameHex } = decodeWirePresetBlobDetailed(
      slot,
      blob,
      {
        signalOrder: this.signalOrder,
        irName,
      }
    );
    this.lastUnknownParamKeys = unknownParamKeys;
    if (nameUnreadable) {
      this.unreadableNameSlots.add(slot);
      this.recordProtocolNote(
        `Slot ${slot} unreadable name bytes: [${rawNameHex}]`,
        "UNVERIFIED",
        ["Unreadable preset name"]
      );
    } else {
      this.unreadableNameSlots.delete(slot);
    }
    this.presetCache.set(slot, preset);
    return clonePreset(preset);
  }

  async listPresets(): Promise<PresetSummary[]> {
    this.assertConnected();
    const summaries: PresetSummary[] = [];
    for (let slot = 0; slot < this.slotCount; slot++) {
      let preset = this.presetCache.get(slot);
      if (!preset) {
        try {
          preset = await this.readPreset(slot);
        } catch {
          preset = createBlankPreset(slot);
        }
      }
      summaries.push({
        slot,
        name: this.unreadableNameSlots.has(slot)
          ? `Slot ${formatSlotLabel(slot)} (unreadable name)`
          : preset.name,
        ampModelId: preset.blocks.AMP.modelId,
        cabModelId: preset.blocks.CAB.modelId,
        unreadableName: this.unreadableNameSlots.has(slot),
      });
    }
    return summaries.sort((a, b) => a.slot - b.slot);
  }

  async listUserIrSlots(maxSlots = 24): Promise<Array<{ irIdx: number; irActiveFlag: number; irName: string }>> {
    this.assertConnected();
    const slots: Array<{ irIdx: number; irActiveFlag: number; irName: string }> = [];
    let consecutiveMisses = 0;
    for (let idx = 0; idx < maxSlots; idx++) {
      const reply = await this.sendAndWait(
        TridentReadRequests.getCollectionIrName(idx),
        (m) =>
          isTridentSysEx(m) &&
          m[4] === SYSEX_CMD.COLLECTION_IR_NAME &&
          m[5] === SYSEX_OP.REPLY &&
          m[6] === (idx & 0x7f),
        `Collection IR Slot ${idx} (0x6C)`,
      ).catch(() => null);

      if (!reply) {
        consecutiveMisses++;
        if (consecutiveMisses >= 2) break;
        continue;
      }
      consecutiveMisses = 0;
      try {
        slots.push(decodeCollectionIrNameReply(reply));
      } catch {
        // Ignore malformed IR slot reply
      }
    }
    return slots;
  }

  async selectUserIrSlot(slot: number, irIdx: number, irName: string): Promise<void> {
    this.assertConnected();
    const typeRowIdx = rawParameters.parameters.findIndex(
      (p) => p.block === "CAB" && /\bType\b/i.test(p.parameter) && !/Mic Type/i.test(p.parameter),
    );
    const typeRowConf =
      typeRowIdx >= 0
        ? ((rawParameters.parameters[typeRowIdx].confidence as ConfidenceLevel) ?? "UNVERIFIED")
        : "UNVERIFIED";
    const experimental = this.assertWriteAllowed("setBlockModel", typeRowConf);

    await this.ensureSessionBackup(
      slot,
      `Auto-backup before User IR selection (slot ${slot})`,
    );

    this.setSyncStatus("sending");
    // 1. Send Cab Type CC (29 + irIdx) if CC table is synced
    if (this.ccTable && typeRowIdx >= 0 && typeRowIdx < this.ccTable.length) {
      const typeCc = this.ccTable[typeRowIdx];
      const wireModel = Math.min(63, 29 + Math.max(0, irIdx));
      this.markOutboundEcho(`cc:${typeCc}:${wireModel}`, wireModel);
      await this.sendFrame(TridentWriteRequests.controlChange(typeCc, wireModel), experimental);
    }

    // 2. Send CONFIRMED 0x09 0x01 Preset IR Name & Active Flag
    this.markOutboundEcho(`sysex:${SYSEX_CMD.PRESET_IR_NAME}:${slot}`);
    await this.sendFrame(TridentWriteRequests.setPresetIrName(slot, 1, irName), false);

    // 3. Reconcile from cache/device
    const cached = this.presetCache.get(slot);
    if (cached) {
      cached.blocks.CAB.modelId = 29;
      cached.irName = irName;
    }
    this.setSyncStatus("synced");
  }

  async selectPreset(slot: number): Promise<Preset> {
    this.assertConnected();
    const clamped = Math.max(0, Math.min(127, Math.round(slot)));
    if (!this.readOnly) {
      this.assertWriteAllowed("selectPreset");
      this.setSyncStatus("sending");
      this.markOutboundEcho(`pc:${clamped}`);
      await this.sendFrame(TridentWriteRequests.selectPreset(clamped));
    }
    const preset = await this.readPreset(clamped);
    this.activeSlot = clamped;
    this.setSyncStatus(this.readOnly ? "read_only" : "synced");
    this.emit("presetChanged", { slot: clamped, preset: clonePreset(preset), source: "app" });
    return preset;
  }

  // ===== Phase B Write Operations (Capability-Gated, Auto-Backed-Up, Rate-Limited) =====

  async setParameter(blockId: SignalBlockId, paramKey: string, value: number): Promise<number> {
    const ccInfo = this.findCcRow(blockId, paramKey);
    // Allow SR Mode (row 35: Serial / Parallel / Branch) directly without experimental banner
    const isSrMode = blockId === "SR" && paramKey === "knob3";
    const experimental = this.assertWriteAllowed(
      "setParameter",
      isSrMode ? "CONFIRMED" : ccInfo ? ccInfo.confidence : "UNVERIFIED"
    );

    if (!ccInfo) {
      throw new CapabilityLockError(
        `setParameter(${blockId}.${paramKey})`,
        "UNVERIFIED",
        "No matching CC row in 0x0F Custom MIDI table."
      );
    }

    const active = this.presetCache.get(this.activeSlot) ?? createBlankPreset(this.activeSlot);
    const { nextBlock, normalizedValue, spec } = applyValidatedParam(active.blocks[blockId], paramKey, value);
    if (spec.readOnly) {
      // Decorative / non-MIDI hardware indicator (e.g. elementType 10 Input jack, min=0, max=0):
      // never transmit CC 37 to hardware so the amp DSP is never muted.
      return normalizedValue;
    }
    active.blocks[blockId] = nextBlock;
    this.presetCache.set(this.activeSlot, active);

    await this.ensureSessionBackup(
      this.activeSlot,
      `Auto-backup before first edit in session (slot ${this.activeSlot})`
    );

    // Rate-limit & coalesce rapid knob drags (~45 Hz)
    if (this.rateLimitMs <= 0) {
      await this.dispatchParameterCc(blockId, paramKey, normalizedValue, ccInfo, experimental);
      return normalizedValue;
    }

    const queueKey = `${blockId}:${paramKey}`;
    return new Promise<number>((resolve, reject) => {
      const existing = this.paramQueue.get(queueKey);
      if (existing) {
        existing.value = normalizedValue;
        existing.resolvers.push(resolve);
        existing.rejecters.push(reject);
      } else {
        this.paramQueue.set(queueKey, {
          blockId,
          paramKey,
          value: normalizedValue,
          resolvers: [resolve],
          rejecters: [reject],
        });
      }
      this.scheduleParamFlush(experimental);
    });
  }

  private scheduleParamFlush(experimental: boolean): void {
    if (this.paramFlushTimer) return;
    const elapsed = Date.now() - this.lastParamSendAt;
    const wait = Math.max(0, this.rateLimitMs - elapsed);
    this.paramFlushTimer = setTimeout(() => {
      this.paramFlushTimer = null;
      void this.flushPendingParameters(experimental);
    }, wait);
  }

  async flushPendingParameters(experimental = false): Promise<void> {
    if (this.paramFlushTimer) {
      clearTimeout(this.paramFlushTimer);
      this.paramFlushTimer = null;
    }
    if (this.paramQueue.size === 0) return;

    const batch = Array.from(this.paramQueue.values());
    this.paramQueue.clear();
    this.lastParamSendAt = Date.now();

    for (const item of batch) {
      const ccInfo = this.findCcRow(item.blockId, item.paramKey);
      if (!ccInfo) {
        const err = new CapabilityLockError(
          `setParameter(${item.blockId}.${item.paramKey})`,
          "UNVERIFIED",
          "Missing CC row."
        );
        for (const rj of item.rejecters) rj(err);
        continue;
      }
      try {
        await this.dispatchParameterCc(
          item.blockId,
          item.paramKey,
          item.value,
          ccInfo,
          experimental || ccInfo.confidence !== "CONFIRMED"
        );
        for (const rs of item.resolvers) rs(item.value);
      } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err));
        for (const rj of item.rejecters) rj(e);
      }
    }
  }

  private async dispatchParameterCc(
    blockId: SignalBlockId,
    paramKey: string,
    normalizedValue: number,
    ccInfo: NonNullable<ReturnType<TridentMidiAdapter["findCcRow"]>>,
    experimental: boolean
  ): Promise<void> {
    this.setSyncStatus("sending");
    if (blockId === "EQ" && ccInfo.eqLoCc !== undefined) {
      const [hi, lo] = encode14BitEqWord(normalizedValue);
      this.markOutboundEcho(`cc:${ccInfo.cc}:${hi}`, hi);
      this.markOutboundEcho(`cc:${ccInfo.eqLoCc}:${lo}`, lo);
      await this.sendFrame(TridentWriteRequests.controlChange(ccInfo.cc, hi), experimental);
      await this.sendFrame(TridentWriteRequests.controlChange(ccInfo.eqLoCc, lo), experimental);
    } else {
      const active = this.presetCache.get(this.activeSlot);
      const spec = active
        ? getModelParameters(blockId, active.blocks[blockId].modelId).find((s) => s.key === paramKey)
        : undefined;
      const midiVal = spec
        ? displayToRaw(spec, normalizedValue)
        : Math.max(0, Math.min(127, Math.round(normalizedValue)));
      this.markOutboundEcho(`cc:${ccInfo.cc}:${midiVal}`, midiVal);
      await this.sendFrame(TridentWriteRequests.controlChange(ccInfo.cc, midiVal), experimental);
    }
    this.setSyncStatus("synced");
    this.emit("parameterChanged", { blockId, paramKey, value: normalizedValue, source: "app" });
  }

  async setBlockEnabled(blockId: SignalBlockId, enabled: boolean): Promise<boolean> {
    const rowIdx = SIGNAL_CHAIN_BLOCKS.indexOf(blockId);
    const rowMeta = rawParameters.parameters[rowIdx];
    const rowConf = (rowMeta?.confidence as ConfidenceLevel | undefined) ?? "UNVERIFIED";
    const experimental = this.assertWriteAllowed("toggleBlock", rowConf);

    if (!this.ccTable || rowIdx < 0 || rowIdx >= this.ccTable.length) {
      throw new CapabilityLockError(
        `toggleBlock(${blockId})`,
        "UNVERIFIED",
        "0x0F Custom MIDI table not synced."
      );
    }

    await this.ensureSessionBackup(
      this.activeSlot,
      `Auto-backup before first edit in session (slot ${this.activeSlot})`
    );

    const cc = this.ccTable[rowIdx];
    const val = enabled ? 127 : 0;
    this.setSyncStatus("sending");
    this.markOutboundEcho(`cc:${cc}:${val}`);
    await this.sendFrame(TridentWriteRequests.controlChange(cc, val), experimental);

    const active = this.presetCache.get(this.activeSlot);
    if (active) active.blocks[blockId].enabled = enabled;

    this.setSyncStatus("synced");
    this.emit("blockBypassChanged", { blockId, enabled, source: "app" });
    return enabled;
  }

  /**
   * Changing a model live sends the block's Type MIDI CC (from the 0x0F Custom MIDI table:
   * NG=16, BST=19, FX=24, SR=31, AMP=36, CAB=48, EQ=55, MOD=80, DLY=87, RVB=93) first,
   * then re-sends that block's schema-default parameters via CC — never overwriting the
   * full 182-byte SysEx slot blob during live edits (which can mute audio on hardware).
   */
  async setBlockModel(blockId: SignalBlockId, modelId: number): Promise<Preset> {
    const typeRowIdx = rawParameters.parameters.findIndex(
      (p) => p.block === blockId && /\bType\b/i.test(p.parameter) && !/Mic Type/i.test(p.parameter)
    );
    const typeRowConf =
      typeRowIdx >= 0
        ? ((rawParameters.parameters[typeRowIdx].confidence as ConfidenceLevel) ?? "UNVERIFIED")
        : "UNVERIFIED";
    const experimental = this.assertWriteAllowed("setBlockModel", typeRowConf);

    const meta = BLOCK_CATALOG[blockId];
    if (!meta.models.some((m) => m.id === modelId)) {
      throw new Error(`Invalid modelId ${modelId} for block ${blockId}`);
    }
    if (!this.ccTable || typeRowIdx < 0 || typeRowIdx >= this.ccTable.length) {
      throw new CapabilityLockError(
        `setBlockModel(${blockId})`,
        "UNVERIFIED",
        "0x0F Custom MIDI table not synced or missing Type CC row."
      );
    }

    await this.flushPendingParameters(experimental);
    await this.ensureSessionBackup(
      this.activeSlot,
      `Auto-backup before model swap on ${blockId} (slot ${this.activeSlot})`
    );

    const active = clonePreset(
      this.presetCache.get(this.activeSlot) ?? createBlankPreset(this.activeSlot)
    );
    const prevEnabled = active.blocks[blockId].enabled;
    active.blocks[blockId] = createDefaultBlockState(blockId, modelId, prevEnabled);
    this.presetCache.set(this.activeSlot, active);

    // 1. Send live Type CC (B0 <typeCC> <modelId>) FIRST
    this.setSyncStatus("sending");
    const typeCc = this.ccTable[typeRowIdx];
    this.markOutboundEcho(`cc:${typeCc}:${modelId & 0x7f}`);
    await this.sendFrame(TridentWriteRequests.controlChange(typeCc, modelId), experimental);

    // 2. Re-send that block's schema-default parameters via CC
    const specs = getModelParameters(blockId, modelId);
    for (const spec of specs) {
      const ccInfo = this.findCcRow(blockId, spec.key);
      if (!ccInfo) continue;
      if (ccInfo.confidence !== "CONFIRMED" && !this.experimentalWrites) continue;
      const val = active.blocks[blockId].params[spec.key] ?? spec.defaultValue;
      await this.dispatchParameterCc(
        blockId,
        spec.key,
        val,
        ccInfo,
        ccInfo.confidence !== "CONFIRMED"
      );
    }

    this.setSyncStatus("synced");
    this.emit("blockModelChanged", { blockId, modelId, source: "app" });
    return clonePreset(active);
  }

  async setPatchLevel(level: number): Promise<number> {
    const rowIdx = 99; // PATCH: Patch Level (CONFIRMED in parameters.json)
    const rowMeta = rawParameters.parameters[rowIdx];
    const rowConf = (rowMeta?.confidence as ConfidenceLevel | undefined) ?? "CONFIRMED";
    const experimental = this.assertWriteAllowed("setParameter", rowConf);

    if (!this.ccTable || rowIdx >= this.ccTable.length) {
      throw new CapabilityLockError(
        "setPatchLevel",
        "UNVERIFIED",
        "0x0F Custom MIDI table not synced."
      );
    }

    const clamped = Math.max(0, Math.min(100, Math.round(level)));
    await this.ensureSessionBackup(
      this.activeSlot,
      `Auto-backup before Patch Level change (slot ${this.activeSlot})`
    );

    const cc = this.ccTable[rowIdx];
    this.setSyncStatus("sending");
    this.markOutboundEcho(`cc:${cc}:${clamped}`, clamped);
    await this.sendFrame(TridentWriteRequests.controlChange(cc, clamped), experimental);

    const active = this.presetCache.get(this.activeSlot);
    if (active) active.patchLevel = clamped;

    this.setSyncStatus("synced");
    return clamped;
  }

  async setDlyRvbRouting(routing: "serial" | "parallel"): Promise<"serial" | "parallel"> {
    this.assertConnected();
    if (this.readOnly) {
      throw new ReadOnlyPhaseError("setDlyRvbRouting");
    }
    const rowIdx = 98; // ROUTING: Dly / Rvb Routing (dynamic 0x0F CC table)
    const experimental = false;

    if (!this.ccTable || rowIdx >= this.ccTable.length) {
      throw new Error("Custom MIDI routing table is not synced yet. Reconnect or resync your NUX Trident.");
    }

    const val = routing === "parallel" ? 1 : 0;
    await this.ensureSessionBackup(
      this.activeSlot,
      `Auto-backup before Dly/Rvb routing change (slot ${this.activeSlot})`
    );

    const cc = this.ccTable[rowIdx];
    this.setSyncStatus("sending");
    this.markOutboundEcho(`cc:${cc}:${val}`, val);
    await this.sendFrame(TridentWriteRequests.controlChange(cc, val), experimental);

    const active = this.presetCache.get(this.activeSlot);
    if (active) active.dlyRvbRouting = routing;

    this.setSyncStatus("synced");
    return routing;
  }

  async setExpVolume(level: number): Promise<number> {
    const rowIdx = 100; // EXP: Exp Volume (INFERRED in parameters.json)
    const rowMeta = rawParameters.parameters[rowIdx];
    const rowConf = (rowMeta?.confidence as ConfidenceLevel | undefined) ?? "INFERRED";
    const experimental = this.assertWriteAllowed("setParameter", rowConf);

    if (!this.ccTable || rowIdx >= this.ccTable.length) {
      throw new CapabilityLockError("setExpVolume", "UNVERIFIED", "0x0F Custom MIDI table not synced.");
    }

    const clamped = Math.max(0, Math.min(100, Math.round(level)));
    const cc = this.ccTable[rowIdx];
    this.markOutboundEcho(`cc:${cc}:${clamped}`, clamped);
    await this.sendFrame(TridentWriteRequests.controlChange(cc, clamped), experimental);
    return clamped;
  }

  async setBankMode(mode: "factory" | "user"): Promise<"factory" | "user"> {
    const rowIdx = 103; // SYSTEM: User / Factory (INFERRED in parameters.json)
    const rowMeta = rawParameters.parameters[rowIdx];
    const rowConf = (rowMeta?.confidence as ConfidenceLevel | undefined) ?? "INFERRED";
    const experimental = this.assertWriteAllowed("setParameter", rowConf);

    if (!this.ccTable || rowIdx >= this.ccTable.length) {
      throw new CapabilityLockError("setBankMode", "UNVERIFIED", "0x0F Custom MIDI table not synced.");
    }

    const val = mode === "user" ? 1 : 0;
    const cc = this.ccTable[rowIdx];
    this.markOutboundEcho(`cc:${cc}:${val}`, val);
    await this.sendFrame(TridentWriteRequests.controlChange(cc, val), experimental);
    return mode;
  }

  async pingDevice(): Promise<boolean> {
    if (!this.isConnected()) return false;
    try {
      const reply = await this.sendAndWait(
        TridentReadRequests.ping(),
        (m) => m[4] === SYSEX_CMD.PING && m[5] === SYSEX_OP.REPLY,
        "Ping / Keepalive (0x7C)",
        true,
      );
      return Boolean(reply);
    } catch {
      return false;
    }
  }

  async setSignalOrder(order: SignalBlockId[]): Promise<SignalBlockId[]> {
    const experimental = this.assertWriteAllowed("setSignalOrder");
    await this.ensureSessionBackup(
      this.activeSlot,
      `Auto-backup before signal order change (slot ${this.activeSlot})`
    );
    this.setSyncStatus("sending");
    this.markOutboundEcho(`sysex:${SYSEX_CMD.SIGNAL_ORDER}:0`);
    await this.sendFrame(TridentWriteRequests.setSignalOrder(order), experimental);
    this.signalOrder = [...order];
    const active = this.presetCache.get(this.activeSlot);
    if (active) active.signalOrder = [...order];
    this.setSyncStatus("synced");
    return [...order];
  }

  async writePreset(slot: number, preset: Preset): Promise<PresetBackupRecord> {
    const experimental = this.assertWriteAllowed("writePreset");
    const clampedSlot = Math.max(0, Math.min(95, Math.round(slot)));
    const validated = PresetSchema.parse({ ...clonePreset(preset), slot: clampedSlot });

    await this.flushPendingParameters(experimental);
    const backup = (await this.ensureSessionBackup(
      clampedSlot,
      `Auto-backup before saving "${validated.name}" to slot ${clampedSlot}`,
      true
    ))!;

    const baseBlob = this.rawPresetBlobs.get(clampedSlot);
    if (!baseBlob || baseBlob.length < 182) {
      throw new Error(
        `Blocked full-preset SysEx write on slot ${clampedSlot}: no verified 182-byte baseline blob from hardware yet (prevents muting audio). Click Resync first.`
      );
    }
    this.setSyncStatus("sending");
    const wireBlob = encodeWirePresetBlob(validated, baseBlob);
    this.rawPresetBlobs.set(clampedSlot, wireBlob);
    this.presetCache.set(clampedSlot, clonePreset(validated));

    this.markOutboundEcho(`sysex:${SYSEX_CMD.PRESET_DATA}:${clampedSlot}`);
    await this.sendFrame(TridentWriteRequests.setPresetData(clampedSlot, wireBlob), experimental);

    this.setSyncStatus("synced");
    this.emit("presetChanged", { slot: clampedSlot, preset: clonePreset(validated), source: "app" });
    return backup;
  }

  async renamePreset(slot: number, name: string): Promise<PresetBackupRecord> {
    const experimental = this.assertWriteAllowed("renamePreset");
    const clampedSlot = Math.max(0, Math.min(95, Math.round(slot)));
    const cleanName = name.trim().slice(0, 16) || `Preset ${clampedSlot + 1}`;
    const existing = clonePreset(
      this.presetCache.get(clampedSlot) ?? (await this.readPreset(clampedSlot))
    );

    const backup = (await this.ensureSessionBackup(
      clampedSlot,
      `Auto-backup before renaming slot ${clampedSlot} to "${cleanName}"`,
      true
    ))!;

    existing.name = cleanName;
    const baseBlob = this.rawPresetBlobs.get(clampedSlot);
    const wireBlob = encodeWirePresetBlob(existing, baseBlob);
    this.rawPresetBlobs.set(clampedSlot, wireBlob);
    this.presetCache.set(clampedSlot, clonePreset(existing));

    this.setSyncStatus("sending");
    this.markOutboundEcho(`sysex:${SYSEX_CMD.PRESET_DATA}:${clampedSlot}`);
    await this.sendFrame(TridentWriteRequests.setPresetData(clampedSlot, wireBlob), experimental);
    this.setSyncStatus("synced");
    this.emit("presetChanged", { slot: clampedSlot, preset: clonePreset(existing), source: "app" });
    return backup;
  }
}
