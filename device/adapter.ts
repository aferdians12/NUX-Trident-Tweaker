import { Preset, SignalBlockId } from "@core/schema";
import { ProtocolLogEntry } from "./protocol-codec";

export type DeviceMode = "mock" | "hardware";
export type SyncStatus =
  | "synced"
  | "sending"
  | "reconnecting"
  | "out_of_sync"
  | "disconnected"
  | "read_only";
export type EventSource = "app" | "device";
export type EditBufferStatus = "clean" | "modified" | "unknown_slot";

export interface ActivePresetSnapshot {
  preset: Preset;
  slotKnown: boolean;
  editBufferStatus: EditBufferStatus;
}

export interface PresetSummary {
  slot: number;
  name: string;
  ampModelId: number;
  cabModelId: number;
  unreadableName?: boolean;
}

export interface PresetBackupRecord {
  id: string;
  slot: number;
  timestamp: string;
  reason: string;
  preset: Preset;
}

export interface DeviceEventMap {
  connectionChanged: { connected: boolean; mode: DeviceMode; deviceName: string; readOnly: boolean };
  syncStatusChanged: { status: SyncStatus; reason?: string };
  presetChanged: { slot: number; preset: Preset; source?: EventSource };
  parameterChanged: { blockId: SignalBlockId; paramKey: string; value: number; source?: EventSource };
  blockBypassChanged: { blockId: SignalBlockId; enabled: boolean; source?: EventSource };
  blockModelChanged: { blockId: SignalBlockId; modelId: number; source?: EventSource };
  backupCreated: PresetBackupRecord;
  protocolLog: ProtocolLogEntry;
}

export type DeviceEventType = keyof DeviceEventMap;
export type DeviceEventListener<K extends DeviceEventType> = (payload: DeviceEventMap[K]) => void;

export interface UnitIrSlot {
  irIdx: number;
  irActiveFlag: number;
  irName: string;
}

export interface DeviceAdapter {
  readonly mode: DeviceMode;
  readonly deviceName: string;
  readonly readOnly: boolean;
  isConnected(): boolean;

  connect(): Promise<void>;
  disconnect(): Promise<void>;

  listPresets(): Promise<PresetSummary[]>;
  listUserIrSlots?: () => Promise<UnitIrSlot[]>;
  selectUserIrSlot?: (slot: number, irIdx: number, irName: string) => Promise<void>;
  readPreset(slot: number): Promise<Preset>;
  selectPreset(slot: number): Promise<Preset>;
  getActiveSnapshot?: () => Promise<ActivePresetSnapshot>;
  getUnknownParamKeys?: () => string[];
  recordProtocolNote?: (summary: string, confidence?: "CONFIRMED" | "INFERRED" | "UNVERIFIED", flags?: string[]) => void;
  /**
   * Writes a validated preset to a slot.
   * GLOBAL RULE: Implementations MUST back up the current preset in that slot before writing.
   */
  writePreset(slot: number, preset: Preset): Promise<PresetBackupRecord>;
  renamePreset?(slot: number, name: string): Promise<PresetBackupRecord>;
  resyncActivePreset?(): Promise<Preset>;

  setParameter(blockId: SignalBlockId, paramKey: string, value: number): Promise<number>;
  setBlockEnabled(blockId: SignalBlockId, enabled: boolean): Promise<boolean>;
  setBlockModel(blockId: SignalBlockId, modelId: number): Promise<Preset>;
  setPatchLevel?(level: number): Promise<number>;
  setDlyRvbRouting?(routing: "serial" | "parallel"): Promise<"serial" | "parallel">;
  setExpVolume?(level: number): Promise<number>;
  setBankMode?(mode: "factory" | "user"): Promise<"factory" | "user">;
  pingDevice?(): Promise<boolean>;
  setSignalOrder?(order: SignalBlockId[]): Promise<SignalBlockId[]>;

  setExperimentalWrites?(enabled: boolean): void;
  getExperimentalWrites?(): boolean;

  getBackups(): PresetBackupRecord[];
  getProtocolLogs(): ProtocolLogEntry[];
  clearProtocolLogs(): void;

  on<K extends DeviceEventType>(event: K, listener: DeviceEventListener<K>): () => void;
  off<K extends DeviceEventType>(event: K, listener: DeviceEventListener<K>): void;
}
