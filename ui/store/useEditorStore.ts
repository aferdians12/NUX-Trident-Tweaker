import { create } from "zustand";
import {
  applyValidatedParam,
  BLOCK_CATALOG,
  clonePreset,
  createBlankPreset,
  createDefaultBlockState,
  DlyRvbRouting,
  formatSlotLabel,
  NamingDisplayMode,
  parsePresetFromJson,
  parseTridentPatch,
  Preset,
  PresetSchema,
  serializePresetToJson,
  serializeTridentPatch,
  SIGNAL_CHAIN_BLOCKS,
  SignalBlockId,
} from "@core/index";
import {
  ActivePresetSnapshot,
  AndroidMidiAdapter,
  AndroidMidiTransport,
  CapabilityLockError,
  ClassifiedConnectionError,
  classifyConnectionError,
  DeviceAdapter,
  DeviceMode,
  EditBufferStatus,
  isAndroidNativeBridgeAvailable,
  isTridentPortName,
  OrientationLockMode,
  setAndroidOrientationLock,
  UnitIrSlot,
  MockDeviceAdapter,
  PresetBackupRecord,
  PresetSummary,
  primeWebMidiAccess,
  ProtocolLogEntry,
  SyncStatus,
  TridentMidiAdapter,
  WebMidiTransport,
  writeAndroidAutoBackupFile,
} from "@device/index";
import {
  clearDraftStorage,
  computePresetDiff,
  loadDraftFromStorage,
  ReconnectDiffItem,
  saveDraftToStorage,
} from "./draftStorage";
import { getPlatformFlags } from "@config/platform.android";

import {
  DEFAULT_LLM_CONFIG,
  LlmProviderConfig,
} from "@matching/llm-providers";

const MAX_HISTORY = 50;

export type PatchLoadOrigin =
  | "apply-generated"
  | "switch-patch"
  | "device-sync"
  | "post-save"
  | "undo"
  | "restore";

interface DraftMetaSnapshot {
  draftName: string | null;
  fullDraftTitle: string | null;
  manualNameEdited: boolean;
}

export function normalizeDevicePresetName(
  rawName: string,
  presetList: PresetSummary[],
  activeSlot: number,
  fallback = "Untitled"
): { deviceName: string; fullTitle: string | null } {
  const trimmed = rawName.trim();
  const ascii = trimmed.replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim();
  const base = (ascii || fallback).slice(0, 16).trim() || fallback.slice(0, 16);
  const taken = new Set(
    presetList
      .filter((p) => p.slot !== activeSlot)
      .map((p) => p.name.trim().toLowerCase())
  );
  let candidate = base;
  let suffix = 2;
  while (taken.has(candidate.toLowerCase()) && suffix < 100) {
    const suffixStr = ` ${suffix}`;
    candidate = `${base.slice(0, 16 - suffixStr.length).trimEnd()}${suffixStr}`;
    suffix += 1;
  }
  const fullTitle = trimmed.length > 16 || trimmed !== candidate ? trimmed : null;
  return { deviceName: candidate, fullTitle };
}

export interface EditorState {
  adapter: DeviceAdapter;
  connected: boolean;
  connecting: boolean;
  deviceMode: DeviceMode;
  deviceName: string;
  usbTridentDetected: boolean;
  usbDetectedPortName: string | null;
  readOnly: boolean;
  syncStatus: SyncStatus;
  reconnecting: boolean;
  reconnectAttempt: number;
  autoReconnectEnabled: boolean;
  connectionErrorInfo: ClassifiedConnectionError | null;
  pendingReconnectDiff: {
    slot: number;
    devicePreset: Preset;
    changes: ReconnectDiffItem[];
  } | null;
  midOperationAbort: {
    operation: "save" | "backup" | "restore";
    completedSteps: string[];
    error: string;
    rollbackSnapshot: {
      slot: number;
      preset: Preset;
      savedName: string;
      draftName: string | null;
    };
  } | null;
  experimentalWrites: boolean;
  pendingDeviceConflict: { slot: number; preset: Preset } | null;
  statusMessage: string;
  lastError: string | null;

  protocolLogs: ProtocolLogEntry[];
  protocolLogOpen: boolean;
  activeView: "editor" | "tone-match" | "closed-loop" | "chat" | "library" | "nam";
  namingMode: NamingDisplayMode;
  beginnerHints: boolean;
  simpleView: boolean;
  lowPowerMode: boolean;
  orientationLock: OrientationLockMode;
  language: "en" | "id";
  libraryTab: "saved" | "community";
  communityLoginNotice: string | null;
  pendingNotificationPresetId: string | null;
  pendingExternalPreset: {
    preset: Preset;
    sourceLabel: string;
    writeToDevice: boolean;
    fromTweaker?: boolean;
  } | null;
  stageMode: boolean;
  stageLocked: boolean;
  keepAwake: boolean;
  mobilePresetsOpen: boolean;
  sidebarCollapsed: boolean;
  connectModalOpen: boolean;
  blockEditorOpen: boolean;
  lightExtrasEnabled: {
    toneTweaker: boolean;
    guitarGate: boolean;
    matchTone: boolean;
    patchSharing: boolean;
  };
  llmConfig: LlmProviderConfig;
  trainingOptIn: boolean;

  presetList: PresetSummary[];
  activeSlot: number;
  activePreset: Preset;
  patchRevision: number;
  syncingDevice: boolean;
  slotKnown: boolean;
  editBufferStatus: EditBufferStatus;
  unknownParamKeys: string[];
  recoverableDraft: { preset: Preset; savedName: string; draftName: string | null } | null;
  savedName: string;
  draftName: string | null;
  fullDraftTitle: string | null;
  manualNameEdited: boolean;
  nameSavedInAppOnly: boolean;
  pendingSwitchSlot: number | null;
  pendingSwitchName: string | null;
  dirty: boolean;
  selectedBlock: SignalBlockId;

  // Undo / Redo stacks
  past: Preset[];
  future: Preset[];
  pastMeta: DraftMetaSnapshot[];
  futureMeta: DraftMetaSnapshot[];

  // A/B Compare
  abActive: "A" | "B";
  abBufferOther: Preset | null;

  // Pre-write backups & Unit IR Collection (0x6C)
  backups: PresetBackupRecord[];
  unitIrSlots: UnitIrSlot[];

  // Lifecycle
  refreshUnitIrSlots: () => Promise<void>;
  selectUserIr: (irIdx: number, irName: string) => Promise<void>;
  initDevice: (customAdapter?: DeviceAdapter) => Promise<void>;
  disconnectDevice: () => Promise<void>;
  switchToMockMode: () => Promise<void>;
  switchToHardwareReadOnly: () => Promise<void>;
  switchToHardwareLive: () => Promise<void>;
  probeUsbTrident: (allowPrompt?: boolean) => Promise<boolean>;
  setUsbTridentDetected: (detected: boolean, portName?: string | null) => void;
  setExperimentalWrites: (enabled: boolean) => void;
  resyncActivePreset: () => Promise<void>;
  attemptReconnect: () => Promise<void>;
  resolveReconnectDiff: (action: "keep_local" | "load_device") => void;
  rollbackAbortedOperation: () => void;
  dismissMidOperationAbort: () => void;
  resolveDeviceConflict: (action: "load_device" | "keep_local") => void;
  toggleProtocolLog: () => void;
  clearProtocolLogs: () => void;
  setActiveView: (view: "editor" | "tone-match" | "closed-loop" | "chat" | "library" | "nam") => void;
  setNamingMode: (mode: NamingDisplayMode) => void;
  toggleBeginnerHints: () => void;
  toggleSimpleView: () => void;
  toggleLowPowerMode: () => void;
  setOrientationLock: (mode: OrientationLockMode) => void;
  toggleOrientationLock: () => void;
  setLanguage: (lang: "en" | "id") => void;
  setLibraryTab: (tab: "saved" | "community") => void;
  setCommunityLoginNotice: (msg: string | null) => void;
  setPendingNotificationPresetId: (id: string | null) => void;
  requestExternalPresetApply: (req: {
    preset: Preset;
    sourceLabel: string;
    writeToDevice?: boolean;
    fromTweaker?: boolean;
  }) => void;
  confirmExternalPresetApply: () => Promise<void>;
  cancelExternalPresetApply: () => void;
  toggleStageMode: () => void;
  setStageLocked: (locked: boolean) => void;
  toggleKeepAwake: () => void;
  setMobilePresetsOpen: (open: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setConnectModalOpen: (open: boolean) => void;
  setBlockEditorOpen: (open: boolean) => void;
  toggleLightExtra: (key: "toneTweaker" | "guitarGate" | "matchTone" | "patchSharing") => void;
  setLlmConfig: (patch: Partial<LlmProviderConfig>) => void;
  toggleTrainingOptIn: () => void;
  reorderSignalBlock: (fromIdx: number, toIdx: number) => void;
  loadPatchIntoEditor: (
    patch: Preset,
    options: {
      origin: PatchLoadOrigin;
      slot?: number;
      slotKnown?: boolean;
      editBufferStatus?: EditBufferStatus;
      fullTitle?: string | null;
      stayInView?: boolean;
      statusMessage?: string;
    }
  ) => void;
  recheckActivePreset: () => Promise<void>;
  retryReadPresetSlot: (slot: number) => Promise<void>;
  restoreRecoverableDraft: () => void;
  dismissRecoverableDraft: () => void;
  resolveSwitchConflict: (action: "save" | "discard" | "cancel") => Promise<void>;
  applyGeneratedPreset: (preset: Preset, sendToDevice?: boolean, stayInView?: boolean) => Promise<void>;

  // Selection & Editing
  selectBlock: (blockId: SignalBlockId) => void;
  setParameter: (blockId: SignalBlockId, paramKey: string, rawValue: number) => Promise<void>;
  toggleBlockEnabled: (blockId: SignalBlockId) => Promise<void>;
  setBlockModel: (blockId: SignalBlockId, modelId: number) => Promise<void>;
  setPatchLevel: (level: number) => void;
  setDlyRvbRouting: (routing: DlyRvbRouting) => void;
  renamePreset: (newName: string) => void;

  // History
  undo: () => void;
  redo: () => void;

  // A/B Compare
  switchAB: () => void;
  copyActiveToOtherAB: () => void;

  // Preset CRUD & Import/Export
  selectPreset: (slot: number) => Promise<void>;
  savePreset: (targetSlot?: number) => Promise<PresetBackupRecord>;
  duplicatePreset: (targetSlot: number, newName?: string) => Promise<void>;
  exportJson: () => string;
  importJson: (jsonText: string) => void;
  exportNativePatch: () => Uint8Array;
  importNativePatch: (bytes: Uint8Array) => void;
  restoreBackup: (backupId: string) => void;
  clearError: () => void;
}

function pushHistory(past: Preset[], current: Preset): Preset[] {
  const next = [...past, clonePreset(current)];
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

function pushMetaHistory(pastMeta: DraftMetaSnapshot[], current: DraftMetaSnapshot): DraftMetaSnapshot[] {
  const next = [...pastMeta, { ...current }];
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

export function createEditorStore(initialAdapter?: DeviceAdapter) {
  const defaultAdapter = initialAdapter ?? new MockDeviceAdapter();
  let unsubs: Array<() => void> = [];
  let activeApplyRevision: number | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  const clearReconnectTimer = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const scheduleReconnectAttempt = (attemptFn: () => Promise<void>, attempt: number) => {
    clearReconnectTimer();
    const delayMs = Math.min(10000, 1500 * Math.pow(2, Math.min(attempt, 3)));
    reconnectTimer = setTimeout(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        // Pause background polling while screen is off; visibilitychange will trigger on resume
        return;
      }
      void attemptFn();
    }, delayMs);
  };

  return create<EditorState>((set, get) => ({
    adapter: defaultAdapter,
    connected: false,
    connecting: false,
    deviceMode: defaultAdapter.mode,
    deviceName: defaultAdapter.deviceName,
    usbTridentDetected: false,
    usbDetectedPortName: null,
    readOnly: defaultAdapter.readOnly,
    syncStatus: "disconnected",
    reconnecting: false,
    reconnectAttempt: 0,
    autoReconnectEnabled: true,
    connectionErrorInfo: null,
    pendingReconnectDiff: null,
    midOperationAbort: null,
    experimentalWrites: false,
    pendingDeviceConflict: null,
    statusMessage: "Disconnected",
    lastError: null,

    protocolLogs: [],
    protocolLogOpen: false,
    activeView: "editor",
    namingMode: "real",
    beginnerHints: false,
    simpleView: false,
    lowPowerMode: false,
    orientationLock: (() => {
      try {
        const saved = localStorage.getItem("trident.orientationLock.v1");
        if (saved === "landscape" || saved === "auto" || saved === "portrait") return saved;
      } catch {}
      return "portrait";
    })(),
    language: "en",
    libraryTab: "saved",
    communityLoginNotice: null,
    pendingNotificationPresetId: null,
    pendingExternalPreset: null,
    stageMode: false,
    stageLocked: false,
    keepAwake: false,
    mobilePresetsOpen: false,
    sidebarCollapsed: false,
    connectModalOpen: true,
    blockEditorOpen: false,
    lightExtrasEnabled: (() => {
      const f = getPlatformFlags();
      const defaults = {
        toneTweaker: false,
        guitarGate: f.light.guitarGateLite,
        matchTone: false,
        patchSharing: f.light.patchSharing,
      };
      try {
        const raw = localStorage.getItem("trident.lightExtras.v2");
        if (raw) {
          const saved = JSON.parse(raw) as Partial<typeof defaults>;
          return { ...defaults, ...saved };
        }
      } catch {}
      return defaults;
    })(),
      llmConfig: { ...DEFAULT_LLM_CONFIG },
    trainingOptIn: false,

    presetList: [],
    unitIrSlots: [],
    activeSlot: 0,
    activePreset: createBlankPreset(0, "Init Patch"),
    patchRevision: 0,
    syncingDevice: false,
    slotKnown: true,
    editBufferStatus: "clean",
    unknownParamKeys: [],
    recoverableDraft: null,
    savedName: "Init Patch",
    draftName: null,
    fullDraftTitle: null,
    manualNameEdited: false,
    nameSavedInAppOnly: false,
    pendingSwitchSlot: null,
    pendingSwitchName: null,
    dirty: false,
    selectedBlock: "AMP",

    past: [],
    future: [],
    pastMeta: [],
    futureMeta: [],

    abActive: "A",
    abBufferOther: null,

    backups: [],

    initDevice: async (customAdapter?: DeviceAdapter) => {
      const targetAdapter = customAdapter ?? get().adapter;
      if (targetAdapter.mode === "hardware") {
        void primeWebMidiAccess()?.catch(() => {});
      }
      // Unsubscribe previous adapter listeners
      clearReconnectTimer();
      for (const u of unsubs) u();
      unsubs = [];

      const adapter = customAdapter ?? get().adapter;
      // Preserve any unsaved local edits as a recoverable draft (never displayed as device patch)
      const prev = get();
      const storedDraft = loadDraftFromStorage();
      const preservedDraft =
        prev.dirty && prev.activePreset.name !== "Init Patch" && prev.activePreset.name !== "Loading..."
          ? {
              preset: clonePreset(prev.activePreset),
              savedName: prev.savedName,
              draftName: prev.draftName,
            }
          : prev.recoverableDraft ??
            (storedDraft
              ? {
                  preset: storedDraft.preset,
                  savedName: storedDraft.savedName,
                  draftName: storedDraft.draftName,
                }
              : null);

      set({
        adapter,
        connecting: true,
        syncingDevice: true,
        reconnecting: false,
        reconnectAttempt: 0,
        autoReconnectEnabled: true,
        connectionErrorInfo: null,
        recoverableDraft: preservedDraft,
        deviceMode: adapter.mode,
        deviceName: adapter.deviceName,
        readOnly: adapter.readOnly,
        lastError: null,
        statusMessage: "Syncing with device...",
      });

      // Subscribe to live protocol logs, backups, sync status & incoming device events BEFORE connect()
      unsubs.push(
        adapter.on("connectionChanged", ({ connected: isConn }) => {
          const cur = get();
          if (!isConn && cur.connected && cur.autoReconnectEnabled) {
            set({
              connected: false,
              reconnecting: true,
              syncStatus: "reconnecting",
              statusMessage: "Connection lost — reconnecting...",
            });
            scheduleReconnectAttempt(get().attemptReconnect, cur.reconnectAttempt);
          }
        }),
        adapter.on("protocolLog", (entry) => {
          set((s) => ({
            protocolLogs: [entry, ...s.protocolLogs].slice(0, 400),
          }));
        }),
        adapter.on("syncStatusChanged", ({ status }) => {
          set({ syncStatus: status });
        }),
        adapter.on("backupCreated", (backup) => {
          set((s) => ({
            backups: [backup, ...s.backups.filter((b) => b.id !== backup.id)],
          }));
        }),
        adapter.on("parameterChanged", ({ blockId, paramKey, value, source }) => {
          if (source !== "device" || activeApplyRevision !== null) return;
          set((s) => {
            const blk = s.activePreset.blocks[blockId];
            if (!blk) return s;
            try {
              const { nextBlock } = applyValidatedParam(blk, paramKey, value);
              return {
                activePreset: {
                  ...s.activePreset,
                  blocks: { ...s.activePreset.blocks, [blockId]: nextBlock },
                },
                statusMessage: `Device sync: ${blockId}.${paramKey} = ${value}`,
              };
            } catch {
              return s;
            }
          });
        }),
        adapter.on("blockBypassChanged", ({ blockId, enabled, source }) => {
          if (source !== "device" || activeApplyRevision !== null) return;
          set((s) => ({
            activePreset: {
              ...s.activePreset,
              blocks: {
                ...s.activePreset.blocks,
                [blockId]: { ...s.activePreset.blocks[blockId], enabled },
              },
            },
            statusMessage: `Device sync: ${blockId} ${enabled ? "Active" : "Bypassed"}`,
          }));
        }),
        adapter.on("blockModelChanged", ({ blockId, modelId, source }) => {
          if (source !== "device" || activeApplyRevision !== null) return;
          set((s) => {
            const prevEnabled = s.activePreset.blocks[blockId]?.enabled ?? true;
            return {
              patchRevision: s.patchRevision + 1,
              activePreset: {
                ...s.activePreset,
                blocks: {
                  ...s.activePreset.blocks,
                  [blockId]: createDefaultBlockState(blockId, modelId, prevEnabled),
                },
              },
              statusMessage: `Device sync: ${blockId} model #${modelId}`,
            };
          });
        }),
        adapter.on("presetChanged", ({ slot, preset, source }) => {
          if (source !== "device" || activeApplyRevision !== null) return;
          const s = get();
          if (s.dirty && s.activeSlot !== slot) {
            set({
              pendingDeviceConflict: { slot, preset: clonePreset(preset) },
              syncStatus: "out_of_sync",
              statusMessage: `Device switched to slot ${slot} while local edits are unsaved`,
            });
            return;
          }
          s.loadPatchIntoEditor(preset, {
            origin: "device-sync",
            slot,
            statusMessage: `Device sync: Loaded "${preset.name}"`,
          });
        })
      );

      try {
        await adapter.connect();

        const readSnapshot = async (): Promise<ActivePresetSnapshot> => {
          if (adapter.getActiveSnapshot) {
            return adapter.getActiveSnapshot();
          }
          const preset = adapter.resyncActivePreset
            ? await adapter.resyncActivePreset()
            : await adapter.readPreset(0);
          return { preset, slotKnown: true, editBufferStatus: "clean" };
        };

        let snapshot = await readSnapshot();

        set({
          connected: true,
          connecting: false,
          connectModalOpen: false,
          deviceName: adapter.deviceName,
          readOnly: adapter.readOnly,
          syncStatus: adapter.readOnly ? "read_only" : "synced",
          pendingDeviceConflict: null,
          backups: adapter.getBackups(),
          protocolLogs: adapter.getProtocolLogs(),
        });

        get().loadPatchIntoEditor(snapshot.preset, {
          origin: "switch-patch",
          slot: snapshot.preset.slot,
          slotKnown: snapshot.slotKnown,
          editBufferStatus: snapshot.editBufferStatus,
          statusMessage:
            adapter.mode === "mock"
              ? getPlatformFlags().target === "android"
                ? "Offline Editor Ready"
                : "Connected (Mock Mode)"
              : adapter.readOnly
                ? "Connected (Hardware — Read-Only)"
                : "Connected (NUX Trident)",
        });

        // Post-connect verification: second query to confirm active preset consistency
        const verifySnapshot = await readSnapshot().catch(() => snapshot);
        const mismatch =
          verifySnapshot.preset.name !== snapshot.preset.name ||
          verifySnapshot.preset.slot !== snapshot.preset.slot ||
          verifySnapshot.preset.blocks.AMP.modelId !== snapshot.preset.blocks.AMP.modelId ||
          verifySnapshot.preset.blocks.CAB.modelId !== snapshot.preset.blocks.CAB.modelId;

        if (mismatch) {
          set({ statusMessage: "Device state changed, resyncing" });
          snapshot = await readSnapshot();
          get().loadPatchIntoEditor(snapshot.preset, {
            origin: "device-sync",
            slot: snapshot.preset.slot,
            slotKnown: snapshot.slotKnown,
            editBufferStatus: snapshot.editBufferStatus,
            statusMessage: `Device state changed, resyncing ("${snapshot.preset.name}")`,
          });
        }

        // Read preset list & User IR collection (0x6C) in the background after active preset is loaded
        const presetList = await adapter.listPresets();
        set({ presetList });
        if (adapter.listUserIrSlots) {
          const unitIrSlots = await adapter.listUserIrSlots().catch(() => []);
          set({ unitIrSlots });
        }

        // If slot was unknown before listPresets() populated the cache, re-check once
        if (!get().slotKnown && adapter.getActiveSnapshot) {
          const resolved = await adapter.getActiveSnapshot().catch(() => null);
          if (resolved && resolved.slotKnown) {
            get().loadPatchIntoEditor(resolved.preset, {
              origin: "device-sync",
              slot: resolved.preset.slot,
              slotKnown: resolved.slotKnown,
              editBufferStatus: resolved.editBufferStatus,
              statusMessage: get().statusMessage,
            });
          }
        }

        set({ syncingDevice: false });
      } catch (err) {
        const classified = classifyConnectionError(err);
        set({
          connecting: false,
          syncingDevice: false,
          connected: false,
          syncStatus: "disconnected",
          connectionErrorInfo: classified,
          lastError: `${classified.title}: ${classified.message} (${classified.hint})`,
          statusMessage: classified.title,
        });
      }
    },

    disconnectDevice: async () => {
      clearReconnectTimer();
      const { adapter } = get();
      set({ autoReconnectEnabled: false, reconnecting: false });
      await adapter.disconnect();
      set({ connected: false, syncStatus: "disconnected", statusMessage: "Disconnected" });
    },

    switchToMockMode: async () => {
      const { adapter } = get();
      if (adapter.isConnected()) await adapter.disconnect().catch(() => {});
      await get().initDevice(new MockDeviceAdapter());
    },

    switchToHardwareReadOnly: async () => {
      if (!isAndroidNativeBridgeAvailable()) {
        void primeWebMidiAccess()?.catch(() => {});
      }
      const { adapter } = get();
      if (adapter.isConnected()) await adapter.disconnect().catch(() => {});
      const hwAdapter = isAndroidNativeBridgeAvailable()
        ? new AndroidMidiAdapter({ readOnly: true })
        : new TridentMidiAdapter({ readOnly: true });
      await get().initDevice(hwAdapter);
    },

    switchToHardwareLive: async () => {
      if (!isAndroidNativeBridgeAvailable()) {
        void primeWebMidiAccess()?.catch(() => {});
      }
      const { adapter, experimentalWrites } = get();
      if (adapter.isConnected()) await adapter.disconnect().catch(() => {});
      const hwAdapter = isAndroidNativeBridgeAvailable()
        ? new AndroidMidiAdapter({
            readOnly: false,
            experimentalWrites,
            pollIntervalMs: 2500,
          })
        : new TridentMidiAdapter({
            readOnly: false,
            experimentalWrites,
            pollIntervalMs: 2500,
          });
      await get().initDevice(hwAdapter);
    },

    probeUsbTrident: async (allowPrompt = false) => {
      try {
        if (isAndroidNativeBridgeAvailable()) {
          const transport = new AndroidMidiTransport();
          const ports = await transport.listPorts();
          const inPort = ports.inputs.find((p) => isTridentPortName(p.name));
          const outPort = ports.outputs.find((p) => isTridentPortName(p.name));
          const detected = Boolean(inPort && outPort);
          set({
            usbTridentDetected: detected,
            usbDetectedPortName: detected ? inPort!.name : null,
          });
          return detected;
        }

        const webTransport = new WebMidiTransport();
        if (!webTransport.isSupported()) return false;

        if (!allowPrompt && typeof navigator !== "undefined" && "permissions" in navigator) {
          try {
            const permQuery = (
              navigator.permissions as unknown as {
                query: (desc: { name: string; sysex?: boolean }) => Promise<{ state: string }>;
              }
            ).query({ name: "midi", sysex: true });
            const perm = await Promise.race([
              permQuery,
              new Promise<{ state: string }>((resolve) =>
                setTimeout(() => resolve({ state: "prompt" }), 600)
              ),
            ]);
            if (perm.state !== "granted") {
              return false;
            }
          } catch {
            return false;
          }
        } else if (!allowPrompt) {
          return false;
        }

        if (allowPrompt) {
          void primeWebMidiAccess()?.catch(() => {});
        }
        const ports = await webTransport.listPorts();
        const inPort = ports.inputs.find((p) => isTridentPortName(p.name));
        const outPort = ports.outputs.find((p) => isTridentPortName(p.name));
        const detected = Boolean(inPort && outPort);
        set({
          usbTridentDetected: detected,
          usbDetectedPortName: detected ? inPort!.name : null,
        });
        return detected;
      } catch {
        set({ usbTridentDetected: false, usbDetectedPortName: null });
        return false;
      }
    },

    setUsbTridentDetected: (detected, portName = null) =>
      set({
        usbTridentDetected: detected,
        usbDetectedPortName: detected ? portName : null,
      }),

    setExperimentalWrites: (enabled: boolean) => {
      const { adapter } = get();
      adapter.setExperimentalWrites?.(enabled);
      set({
        experimentalWrites: enabled,
        statusMessage: enabled
          ? "Experimental writes enabled (INFERRED/UNVERIFIED ops unlocked & logged)"
          : "Experimental writes disabled (CONFIRMED ops only)",
      });
    },

    refreshUnitIrSlots: async () => {
      const { adapter } = get();
      if (!adapter.isConnected() || !adapter.listUserIrSlots) return;
      const unitIrSlots = await adapter.listUserIrSlots().catch(() => []);
      set({ unitIrSlots });
    },

    selectUserIr: async (irIdx: number, irName: string) => {
      const { activePreset, activeSlot, adapter } = get();
      try {
        if (activePreset.blocks.CAB.modelId !== 29) {
          await get().setBlockModel("CAB", 29);
        }
        if (adapter.isConnected() && adapter.selectUserIrSlot) {
          await adapter.selectUserIrSlot(activeSlot, irIdx, irName);
        }
        const next = clonePreset(get().activePreset);
        next.blocks.CAB.modelId = 29;
        next.irName = irName;
        set((s) => ({
          activePreset: next,
          patchRevision: s.patchRevision + 1,
          dirty: true,
          lastError: null,
          statusMessage: `Selected User IR "${irName}" (IR ${String(irIdx + 1).padStart(2, "0")})`,
        }));
      } catch (err) {
        set({
          lastError: err instanceof Error ? err.message : String(err),
          statusMessage: "User IR selection blocked",
        });
      }
    },

    resyncActivePreset: async () => {
      const { adapter, activeSlot } = get();
      if (!adapter.isConnected()) return;
      try {
        const fresh = adapter.resyncActivePreset
          ? await adapter.resyncActivePreset()
          : await adapter.readPreset(activeSlot);
        get().loadPatchIntoEditor(fresh, {
          origin: "device-sync",
          slot: fresh.slot,
          statusMessage: `Resynced "${fresh.name}" from device`,
        });
      } catch (err) {
        set({
          syncStatus: "out_of_sync",
          lastError: err instanceof Error ? err.message : String(err),
        });
      }
    },

    resolveDeviceConflict: (action) => {
      const { pendingDeviceConflict } = get();
      if (!pendingDeviceConflict) return;
      if (action === "load_device") {
        get().loadPatchIntoEditor(pendingDeviceConflict.preset, {
          origin: "device-sync",
          slot: pendingDeviceConflict.slot,
          statusMessage: `Loaded device preset "${pendingDeviceConflict.preset.name}"`,
        });
      } else {
        set({
          pendingDeviceConflict: null,
          syncStatus: "out_of_sync",
          statusMessage: "Kept local unsaved edits (Out of sync with unit)",
        });
      }
    },

    toggleProtocolLog: () => set((s) => ({ protocolLogOpen: !s.protocolLogOpen })),

    clearProtocolLogs: () => {
      get().adapter.clearProtocolLogs();
      set({ protocolLogs: [] });
    },

    setActiveView: (view) => set({ activeView: view }),
    setNamingMode: (mode) => set({ namingMode: mode }),
    toggleBeginnerHints: () => set((s) => ({ beginnerHints: !s.beginnerHints })),
      setLlmConfig: (patch) => set((s) => ({ llmConfig: { ...s.llmConfig, ...patch } })),
    toggleTrainingOptIn: () => set((s) => ({ trainingOptIn: !s.trainingOptIn })),
    reorderSignalBlock: (fromIdx, toIdx) => {
      const state = get();
      if (fromIdx === toIdx) return;
      const order = [...state.activePreset.signalOrder];
      if (fromIdx < 0 || toIdx < 0 || fromIdx >= order.length || toIdx >= order.length) return;
      const [moved] = order.splice(fromIdx, 1);
      order.splice(toIdx, 0, moved);
      set({
        past: pushHistory(state.past, state.activePreset),
        pastMeta: pushMetaHistory(state.pastMeta, {
          draftName: state.draftName,
          fullDraftTitle: state.fullDraftTitle,
          manualNameEdited: state.manualNameEdited,
        }),
        future: [],
        futureMeta: [],
        activePreset: { ...state.activePreset, signalOrder: order },
        dirty: true,
      });
      if (state.connected && !state.reconnecting && !state.adapter.readOnly && state.adapter.setSignalOrder) {
        void state.adapter.setSignalOrder(order).catch((err) => {
          set({
            lastError: err instanceof Error ? err.message : String(err),
            statusMessage: "Signal order update skipped",
          });
        });
      }
    },

    loadPatchIntoEditor: (patch, options) => {
      const state = get();
      const targetSlot = options.slot ?? state.activeSlot;
      const cloned = clonePreset(patch);
      cloned.slot = targetSlot;
      const currentMeta: DraftMetaSnapshot = {
        draftName: state.draftName,
        fullDraftTitle: state.fullDraftTitle,
        manualNameEdited: state.manualNameEdited,
      };
      const nextRevision = state.patchRevision + 1;

      if (options.origin === "switch-patch" || options.origin === "post-save") {
        const unknownParamKeys = state.adapter.getUnknownParamKeys?.() ?? [];
        set({
          activeSlot: targetSlot,
          activePreset: cloned,
          patchRevision: nextRevision,
          slotKnown: options.slotKnown ?? true,
          editBufferStatus: options.editBufferStatus ?? "clean",
          unknownParamKeys,
          savedName: cloned.name,
          draftName: null,
          fullDraftTitle: null,
          manualNameEdited: false,
          nameSavedInAppOnly: false,
          pendingSwitchSlot: null,
          pendingSwitchName: null,
          pendingDeviceConflict: null,
          dirty: false,
          past: [],
          future: [],
          pastMeta: [],
          futureMeta: [],
          abActive: "A",
          abBufferOther: clonePreset(cloned),
          lastError: null,
          syncStatus: state.readOnly ? "read_only" : "synced",
          statusMessage: options.statusMessage ?? `Loaded "${cloned.name}"`,
        });
        clearDraftStorage();
        return;
      }

      if (options.origin === "device-sync") {
        const unknownParamKeys = state.adapter.getUnknownParamKeys?.() ?? [];
        set({
          activeSlot: targetSlot,
          activePreset: cloned,
          patchRevision: nextRevision,
          slotKnown: options.slotKnown ?? true,
          editBufferStatus: options.editBufferStatus ?? "clean",
          unknownParamKeys,
          savedName: cloned.name,
          draftName: null,
          fullDraftTitle: null,
          manualNameEdited: false,
          nameSavedInAppOnly: false,
          pendingSwitchSlot: null,
          pendingSwitchName: null,
          pendingDeviceConflict: null,
          dirty: false,
          syncStatus: state.readOnly ? "read_only" : "synced",
          lastError: null,
          statusMessage: options.statusMessage ?? `Loaded "${cloned.name}"`,
        });
        clearDraftStorage();
        return;
      }

      if (options.origin === "apply-generated") {
        let nextDraftName = state.draftName;
        let nextFullTitle = state.fullDraftTitle;
        if (!state.manualNameEdited) {
          const normalized = normalizeDevicePresetName(
            cloned.name,
            state.presetList,
            targetSlot,
            state.savedName
          );
          nextDraftName = normalized.deviceName;
          nextFullTitle = options.fullTitle ?? normalized.fullTitle;
          cloned.name = normalized.deviceName;
        } else {
          cloned.name = state.activePreset.name;
        }
        set({
          past: pushHistory(state.past, state.activePreset),
          pastMeta: pushMetaHistory(state.pastMeta, currentMeta),
          future: [],
          futureMeta: [],
          activePreset: cloned,
          patchRevision: nextRevision,
          draftName: nextDraftName,
          fullDraftTitle: nextFullTitle,
          dirty: true,
          pendingSwitchSlot: null,
          pendingSwitchName: null,
          activeView: options.stayInView ? state.activeView : "editor",
          lastError: null,
          statusMessage: options.statusMessage ?? `Applied "${cloned.name}" to editor (unsaved)`,
        });
        return;
      }

      // origin === "restore" (import JSON, import native, restore backup)
      const normalized = normalizeDevicePresetName(
        cloned.name,
        state.presetList,
        targetSlot,
        state.savedName
      );
      cloned.name = normalized.deviceName;
      set({
        past: pushHistory(state.past, state.activePreset),
        pastMeta: pushMetaHistory(state.pastMeta, currentMeta),
        future: [],
        futureMeta: [],
        activePreset: cloned,
        patchRevision: nextRevision,
        draftName: normalized.deviceName,
        fullDraftTitle: options.fullTitle ?? normalized.fullTitle,
        manualNameEdited: false,
        dirty: true,
        pendingSwitchSlot: null,
        pendingSwitchName: null,
        lastError: null,
        statusMessage: options.statusMessage ?? `Restored "${cloned.name}" into editor (unsaved)`,
      });
    },

    applyGeneratedPreset: async (generated, sendToDevice = false, stayInView = false) => {
      const state = get();
      const prevPreset = state.activePreset;
      const validated = PresetSchema.parse({
        ...clonePreset(generated),
        slot: state.activeSlot,
      });

      state.loadPatchIntoEditor(validated, {
        origin: "apply-generated",
        slot: state.activeSlot,
        fullTitle: generated.name.trim().length > 16 ? generated.name.trim() : null,
        stayInView,
        statusMessage: `Applied "${validated.name}" to editor (unsaved)`,
      });

      const appliedRevision = get().patchRevision;
      const appliedName = get().activePreset.name;

      if (sendToDevice && state.connected && !state.adapter.readOnly) {
        // Stream confirmed live MIDI CC edits (bypass + knob values) directly to hardware
        // so generated presets take effect immediately without requiring Experimental 0x0B SysEx writes.
        // Note: Live sync NEVER writes the preset name until the user clicks Save.
        activeApplyRevision = appliedRevision;
        const errors: string[] = [];
        try {
          for (const blkId of SIGNAL_CHAIN_BLOCKS) {
            if (get().patchRevision !== appliedRevision) break;
            const prevBlk = prevPreset.blocks[blkId];
            const nextBlk = validated.blocks[blkId];
            if (prevBlk.modelId !== nextBlk.modelId) {
              try {
                await state.adapter.setBlockModel(blkId, nextBlk.modelId);
              } catch (err) {
                errors.push(`${blkId} model: ${err instanceof Error ? err.message : String(err)}`);
              }
            }
            if (get().patchRevision !== appliedRevision) break;
            if (prevBlk.enabled !== nextBlk.enabled) {
              try {
                await state.adapter.setBlockEnabled(blkId, nextBlk.enabled);
              } catch (err) {
                errors.push(`${blkId} bypass: ${err instanceof Error ? err.message : String(err)}`);
              }
            }
            for (const [paramKey, val] of Object.entries(nextBlk.params)) {
              if (get().patchRevision !== appliedRevision) break;
              if (prevBlk.params[paramKey] !== val) {
                try {
                  await state.adapter.setParameter(blkId, paramKey, val);
                } catch {
                  // Skip unverified CC rows silently unless Experimental mode is enabled
                }
              }
            }
          }
        } finally {
          if (activeApplyRevision === appliedRevision) {
            activeApplyRevision = null;
          }
        }
        if (get().patchRevision === appliedRevision) {
          set({
            statusMessage:
              errors.length === 0
                ? `Synced "${appliedName}" live to ${state.deviceName} (draft name unsaved)`
                : `Applied "${appliedName}" (partial sync: ${errors[0]})`,
          });
        }
      }
    },

    selectBlock: (blockId) => set({ selectedBlock: blockId, blockEditorOpen: true }),

    setParameter: async (blockId, paramKey, rawValue) => {
      const state = get();
      const currentBlock = state.activePreset.blocks[blockId];
      // Strict Zod validation + clamp/round — throws on NaN/invalid type/unknown param
      const { nextBlock, normalizedValue } = applyValidatedParam(currentBlock, paramKey, rawValue);

      const nextPreset: Preset = {
        ...state.activePreset,
        blocks: {
          ...state.activePreset.blocks,
          [blockId]: nextBlock,
        },
      };

      const fullKey = `${blockId}.${paramKey}`;
      set({
        past: pushHistory(state.past, state.activePreset),
        pastMeta: pushMetaHistory(state.pastMeta, {
          draftName: state.draftName,
          fullDraftTitle: state.fullDraftTitle,
          manualNameEdited: state.manualNameEdited,
        }),
        future: [],
        futureMeta: [],
        activePreset: nextPreset,
        unknownParamKeys: state.unknownParamKeys.filter((k) => k !== fullKey),
        dirty: true,
        lastError: null,
      });

      saveDraftToStorage({
        slot: state.activeSlot,
        preset: nextPreset,
        savedName: state.savedName,
        draftName: state.draftName,
        fullDraftTitle: state.fullDraftTitle,
        manualNameEdited: state.manualNameEdited,
        updatedAt: new Date().toISOString(),
      });

      if (state.connected && !state.reconnecting && !state.adapter.readOnly) {
        try {
          await state.adapter.setParameter(blockId, paramKey, normalizedValue);
          if (blockId === "CAB" && state.adapter.getActiveSnapshot) {
            const snap = await state.adapter.getActiveSnapshot();
            const devVal = snap.preset.blocks.CAB.params[paramKey];
            if (typeof devVal === "number") {
              set((s) => ({
                activePreset: {
                  ...s.activePreset,
                  blocks: {
                    ...s.activePreset.blocks,
                    CAB: {
                      ...s.activePreset.blocks.CAB,
                      params: { ...s.activePreset.blocks.CAB.params, [paramKey]: devVal },
                    },
                  },
                },
                lastError:
                  devVal !== normalizedValue
                    ? `Cab ${paramKey} read-back (${devVal}) differed from sent (${normalizedValue})`
                    : null,
              }));
            }
          }
        } catch (err) {
          set({ lastError: err instanceof Error ? err.message : String(err) });
        }
      } else if (state.connected && state.adapter.readOnly) {
        set({ statusMessage: "Read-Only (Phase A): edit kept locally, not sent to hardware" });
      }
    },

    toggleBlockEnabled: async (blockId) => {
      const state = get();
      const currentBlock = state.activePreset.blocks[blockId];
      const nextEnabled = !currentBlock.enabled;
      const nextPreset: Preset = {
        ...state.activePreset,
        blocks: {
          ...state.activePreset.blocks,
          [blockId]: { ...currentBlock, enabled: nextEnabled },
        },
      };

      set({
        past: pushHistory(state.past, state.activePreset),
        pastMeta: pushMetaHistory(state.pastMeta, {
          draftName: state.draftName,
          fullDraftTitle: state.fullDraftTitle,
          manualNameEdited: state.manualNameEdited,
        }),
        future: [],
        futureMeta: [],
        activePreset: nextPreset,
        dirty: true,
        lastError: null,
      });

      saveDraftToStorage({
        slot: state.activeSlot,
        preset: nextPreset,
        savedName: state.savedName,
        draftName: state.draftName,
        fullDraftTitle: state.fullDraftTitle,
        manualNameEdited: state.manualNameEdited,
        updatedAt: new Date().toISOString(),
      });

      if (state.connected && !state.reconnecting && !state.adapter.readOnly) {
        try {
          await state.adapter.setBlockEnabled(blockId, nextEnabled);
          if (blockId === "CAB" && state.adapter.getActiveSnapshot) {
            const snap = await state.adapter.getActiveSnapshot();
            const devEnabled = snap.preset.blocks.CAB.enabled;
            set((s) => ({
              activePreset: {
                ...s.activePreset,
                blocks: {
                  ...s.activePreset.blocks,
                  CAB: { ...s.activePreset.blocks.CAB, enabled: devEnabled },
                },
              },
              lastError:
                devEnabled !== nextEnabled
                  ? `Cab bypass change was not reflected on device (device reports ${devEnabled ? "ON" : "BYPASSED"})`
                  : null,
            }));
          }
        } catch (err) {
          set({ lastError: err instanceof Error ? err.message : String(err) });
        }
      } else if (state.connected && state.adapter.readOnly) {
        set({ statusMessage: "Read-Only (Phase A): bypass kept locally, not sent to hardware" });
      }
    },

    setBlockModel: async (blockId, modelId) => {
      const state = get();
      const meta = BLOCK_CATALOG[blockId];
      if (!meta.models.some((m) => m.id === modelId)) {
        throw new Error(`Invalid modelId ${modelId} for block ${blockId}`);
      }
      const prevEnabled = state.activePreset.blocks[blockId].enabled;
      const nextBlock = createDefaultBlockState(blockId, modelId, prevEnabled);
      const nextPreset: Preset = {
        ...state.activePreset,
        blocks: {
          ...state.activePreset.blocks,
          [blockId]: nextBlock,
        },
      };

      set({
        past: pushHistory(state.past, state.activePreset),
        pastMeta: pushMetaHistory(state.pastMeta, {
          draftName: state.draftName,
          fullDraftTitle: state.fullDraftTitle,
          manualNameEdited: state.manualNameEdited,
        }),
        future: [],
        futureMeta: [],
        activePreset: nextPreset,
        patchRevision: state.patchRevision + 1,
        dirty: true,
        lastError: null,
      });

      saveDraftToStorage({
        slot: state.activeSlot,
        preset: nextPreset,
        savedName: state.savedName,
        draftName: state.draftName,
        fullDraftTitle: state.fullDraftTitle,
        manualNameEdited: state.manualNameEdited,
        updatedAt: new Date().toISOString(),
      });

      if (state.connected && !state.reconnecting && !state.adapter.readOnly) {
        try {
          await state.adapter.setBlockModel(blockId, modelId);
          if (blockId === "CAB" && state.adapter.getActiveSnapshot) {
            const snap = await state.adapter.getActiveSnapshot();
            const devCab = snap.preset.blocks.CAB;
            set((s) => ({
              activePreset: {
                ...s.activePreset,
                blocks: {
                  ...s.activePreset.blocks,
                  CAB: { ...devCab },
                },
              },
              lastError:
                devCab.modelId !== modelId
                  ? `Cab model change to #${modelId} was not reflected on device (device reports #${devCab.modelId})`
                  : null,
            }));
          }
        } catch (err) {
          set({ lastError: err instanceof Error ? err.message : String(err) });
        }
      } else if (state.connected && state.adapter.readOnly) {
        set({ statusMessage: "Read-Only (Phase A): model change kept locally, not sent to hardware" });
      }
    },

    setPatchLevel: (rawLevel) => {
      if (!Number.isFinite(rawLevel)) {
        throw new RangeError("Patch level must be a finite number");
      }
      const level = Math.min(100, Math.max(0, Math.round(rawLevel)));
      const state = get();
      set({
        past: pushHistory(state.past, state.activePreset),
        pastMeta: pushMetaHistory(state.pastMeta, {
          draftName: state.draftName,
          fullDraftTitle: state.fullDraftTitle,
          manualNameEdited: state.manualNameEdited,
        }),
        future: [],
        futureMeta: [],
        activePreset: { ...state.activePreset, patchLevel: level },
        dirty: true,
      });
      if (state.connected && !state.reconnecting && !state.adapter.readOnly && state.adapter.setPatchLevel) {
        void state.adapter.setPatchLevel(level).catch((err) => {
          set({
            lastError: err instanceof Error ? err.message : String(err),
            statusMessage: "Patch Level update failed",
          });
        });
      }
    },

    setDlyRvbRouting: (routing) => {
      const state = get();
      set({
        past: pushHistory(state.past, state.activePreset),
        pastMeta: pushMetaHistory(state.pastMeta, {
          draftName: state.draftName,
          fullDraftTitle: state.fullDraftTitle,
          manualNameEdited: state.manualNameEdited,
        }),
        future: [],
        futureMeta: [],
        activePreset: { ...state.activePreset, dlyRvbRouting: routing },
        dirty: true,
      });
      if (state.connected && !state.reconnecting && !state.adapter.readOnly && state.adapter.setDlyRvbRouting) {
        void state.adapter.setDlyRvbRouting(routing).catch((err) => {
          set({
            lastError: err instanceof Error ? err.message : String(err),
            statusMessage: "Dly/Rvb routing update skipped",
          });
        });
      }
    },

    renamePreset: (newName) => {
      const sanitized = newName.replace(/[^\x20-\x7E]/g, "").slice(0, 16);
      if (!sanitized.trim()) return;
      const state = get();
      const nextPreset = { ...state.activePreset, name: sanitized };
      set({
        past: pushHistory(state.past, state.activePreset),
        pastMeta: pushMetaHistory(state.pastMeta, {
          draftName: state.draftName,
          fullDraftTitle: state.fullDraftTitle,
          manualNameEdited: state.manualNameEdited,
        }),
        future: [],
        futureMeta: [],
        activePreset: nextPreset,
        draftName: sanitized,
        fullDraftTitle: null,
        manualNameEdited: true,
        dirty: true,
      });
      saveDraftToStorage({
        slot: state.activeSlot,
        preset: nextPreset,
        savedName: state.savedName,
        draftName: sanitized,
        fullDraftTitle: null,
        manualNameEdited: true,
        updatedAt: new Date().toISOString(),
      });
    },

    undo: () => {
      const state = get();
      if (state.past.length === 0) return;
      const previous = state.past[state.past.length - 1];
      const nextPast = state.past.slice(0, -1);
      const prevMeta = state.pastMeta[state.pastMeta.length - 1] ?? {
        draftName: previous.name === state.savedName ? null : previous.name,
        fullDraftTitle: null,
        manualNameEdited: false,
      };
      const nextPastMeta = state.pastMeta.slice(0, -1);
      const currentMeta: DraftMetaSnapshot = {
        draftName: state.draftName,
        fullDraftTitle: state.fullDraftTitle,
        manualNameEdited: state.manualNameEdited,
      };
      set({
        past: nextPast,
        pastMeta: nextPastMeta,
        future: [clonePreset(state.activePreset), ...state.future].slice(0, MAX_HISTORY),
        futureMeta: [currentMeta, ...state.futureMeta].slice(0, MAX_HISTORY),
        activePreset: clonePreset(previous),
        patchRevision: state.patchRevision + 1,
        draftName: prevMeta.draftName,
        fullDraftTitle: prevMeta.fullDraftTitle,
        manualNameEdited: prevMeta.manualNameEdited,
        dirty: nextPast.length > 0 || (prevMeta.draftName !== null && prevMeta.draftName !== state.savedName),
      });
    },

    redo: () => {
      const state = get();
      if (state.future.length === 0) return;
      const next = state.future[0];
      const nextFuture = state.future.slice(1);
      const nextMeta = state.futureMeta[0] ?? {
        draftName: next.name === state.savedName ? null : next.name,
        fullDraftTitle: null,
        manualNameEdited: false,
      };
      const nextFutureMeta = state.futureMeta.slice(1);
      const currentMeta: DraftMetaSnapshot = {
        draftName: state.draftName,
        fullDraftTitle: state.fullDraftTitle,
        manualNameEdited: state.manualNameEdited,
      };
      set({
        past: pushHistory(state.past, state.activePreset),
        pastMeta: pushMetaHistory(state.pastMeta, currentMeta),
        future: nextFuture,
        futureMeta: nextFutureMeta,
        activePreset: clonePreset(next),
        patchRevision: state.patchRevision + 1,
        draftName: nextMeta.draftName,
        fullDraftTitle: nextMeta.fullDraftTitle,
        manualNameEdited: nextMeta.manualNameEdited,
        dirty: true,
      });
    },

    switchAB: () => {
      const state = get();
      const other = state.abBufferOther ? clonePreset(state.abBufferOther) : clonePreset(state.activePreset);
      const nextActive = state.abActive === "A" ? "B" : "A";
      set({
        abActive: nextActive,
        abBufferOther: clonePreset(state.activePreset),
        activePreset: other,
        statusMessage: `Switched to Compare ${nextActive}`,
      });
    },

    copyActiveToOtherAB: () => {
      const state = get();
      const target = state.abActive === "A" ? "B" : "A";
      set({
        abBufferOther: clonePreset(state.activePreset),
        statusMessage: `Copied ${state.abActive} → ${target}`,
      });
    },

    selectPreset: async (slot) => {
      const state = get();
      if (state.dirty && slot !== state.activeSlot) {
        const target = state.presetList.find((p) => p.slot === slot);
        set({
          pendingSwitchSlot: slot,
          pendingSwitchName: target?.name ?? `Slot ${slot + 1}`,
        });
        return;
      }
      const preset = await state.adapter.selectPreset(slot);
      state.loadPatchIntoEditor(preset, {
        origin: "switch-patch",
        slot,
        statusMessage: `Loaded "${preset.name}"`,
      });
    },

    resolveSwitchConflict: async (action) => {
      const state = get();
      const targetSlot = state.pendingSwitchSlot;
      if (targetSlot === null) return;
      if (action === "cancel") {
        set({ pendingSwitchSlot: null, pendingSwitchName: null });
        return;
      }
      if (action === "save") {
        await state.savePreset(state.activeSlot);
      }
      set({ pendingSwitchSlot: null, pendingSwitchName: null });
      const preset = await state.adapter.selectPreset(targetSlot);
      get().loadPatchIntoEditor(preset, {
        origin: "switch-patch",
        slot: targetSlot,
        statusMessage:
          action === "discard"
            ? `Discarded unsaved edits; loaded "${preset.name}"`
            : `Loaded "${preset.name}"`,
      });
    },

    savePreset: async (targetSlot) => {
      const state = get();
      const slot = targetSlot ?? state.activeSlot;
      const finalName = state.draftName ?? state.activePreset.name;
      const toWrite = PresetSchema.parse({ ...state.activePreset, name: finalName, slot });
      const rollbackSnapshot = {
        slot: state.activeSlot,
        preset: clonePreset(state.activePreset),
        savedName: state.savedName,
        draftName: state.draftName,
      };
      const prevBackupCount = state.backups.length;
      const completedSteps: string[] = [];
      try {
        const backup = await state.adapter.writePreset(slot, toWrite);
        completedSteps.push(`Backed up slot ${formatSlotLabel(slot)} & wrote preset`);
        const readBack = await state.adapter.readPreset(slot);
        completedSteps.push(`Verified read-back from slot ${formatSlotLabel(slot)}`);
        const unknownKeys = new Set(state.adapter.getUnknownParamKeys?.() ?? []);

        // Compare read-back against what was sent and log any quantization/rounding diffs
        const diffs: string[] = [];
        for (const blkId of SIGNAL_CHAIN_BLOCKS) {
          const sentBlk = toWrite.blocks[blkId];
          const gotBlk = readBack.blocks[blkId];
          for (const [k, sentVal] of Object.entries(sentBlk.params)) {
            if (unknownKeys.has(`${blkId}.${k}`)) continue;
            const gotVal = gotBlk.params[k];
            if (gotVal !== sentVal) {
              diffs.push(`${blkId}.${k}: sent ${sentVal} -> device ${gotVal}`);
            }
          }
        }
        if (diffs.length > 0) {
          state.adapter.recordProtocolNote?.(
            `Post-save reconciliation adjusted ${diffs.length} parameter(s): ${diffs.slice(0, 4).join(", ")}`,
            "CONFIRMED",
            []
          );
        }

        const presetList = await state.adapter.listPresets();
        if (isAndroidNativeBridgeAvailable()) {
          const ts = new Date().toISOString().replace(/[:.]/g, "-");
          writeAndroidAutoBackupFile(
            `trident-backup-slot-${slot + 1}-${ts}.json`,
            serializePresetToJson(backup.preset)
          );
        }
        set({
          presetList,
          backups: state.adapter.getBackups(),
          protocolLogs: state.adapter.getProtocolLogs(),
        });
        get().loadPatchIntoEditor(readBack, {
          origin: "post-save",
          slot,
          slotKnown: true,
          editBufferStatus: "clean",
          statusMessage:
            diffs.length > 0
              ? `Saved "${readBack.name}" (reconciled ${diffs.length} device value(s))`
              : `Saved "${readBack.name}" (previous slot backed up)`,
        });
        return backup;
      } catch (err) {
        if (err instanceof CapabilityLockError) {
          try {
            const key = "trident_app_saved_names";
            const existing = typeof localStorage !== "undefined"
              ? JSON.parse(localStorage.getItem(key) ?? "{}")
              : {};
            existing[String(slot)] = toWrite.name;
            if (typeof localStorage !== "undefined") {
              localStorage.setItem(key, JSON.stringify(existing));
            }
          } catch {
            // ignore storage errors
          }
          const updatedList = state.presetList.map((p) =>
            p.slot === slot ? { ...p, name: toWrite.name } : p
          );
          const fallbackBackup: PresetBackupRecord = state.backups[0] ?? {
            id: `app-save-${Date.now()}`,
            timestamp: new Date().toISOString(),
            slot,
            reason: "pre-write",
            preset: clonePreset(state.activePreset),
          };
          set({
            activeSlot: slot,
            activePreset: clonePreset(toWrite),
            savedName: toWrite.name,
            draftName: null,
            fullDraftTitle: null,
            manualNameEdited: false,
            nameSavedInAppOnly: true,
            presetList: updatedList,
            dirty: false,
            lastError: null,
            statusMessage: "Name saved in app only",
          });
          return fallbackBackup;
        }
        const currentBackups = state.adapter.getBackups();
        if (currentBackups.length > prevBackupCount && completedSteps.length === 0) {
          completedSteps.push(`Pre-write backup created for slot ${formatSlotLabel(slot)}`);
        }
        const classified = classifyConnectionError(err);
        set({
          backups: currentBackups,
          midOperationAbort: {
            operation: "save",
            completedSteps,
            error: `${classified.title}: ${classified.message}`,
            rollbackSnapshot,
          },
          lastError: `${classified.title}: Save aborted cleanly.`,
          statusMessage: "Save aborted — rollback available",
        });
        throw err;
      }
    },

    duplicatePreset: async (targetSlot, newName) => {
      const state = get();
      const baseName = (newName ?? `${state.activePreset.name} Copy`).slice(0, 16);
      const copy = PresetSchema.parse({
        ...clonePreset(state.activePreset),
        slot: targetSlot,
        name: baseName,
      });
      await state.adapter.writePreset(targetSlot, copy);
      const presetList = await state.adapter.listPresets();
      set({
        presetList,
        backups: state.adapter.getBackups(),
      });
      get().loadPatchIntoEditor(copy, {
        origin: "switch-patch",
        slot: targetSlot,
        statusMessage: `Duplicated to slot ${targetSlot + 1}`,
      });
    },

    exportJson: () => serializePresetToJson(get().activePreset),

    importJson: (jsonText) => {
      const state = get();
      const parsed = parsePresetFromJson(jsonText);
      const merged: Preset = { ...parsed, slot: state.activeSlot };
      state.loadPatchIntoEditor(merged, {
        origin: "restore",
        slot: state.activeSlot,
        statusMessage: `Imported JSON "${merged.name}" (unsaved)`,
      });
    },

    exportNativePatch: () => serializeTridentPatch(get().activePreset),

    importNativePatch: (bytes) => {
      const state = get();
      const parsed = parseTridentPatch(bytes);
      const merged: Preset = { ...parsed, slot: state.activeSlot };
      state.loadPatchIntoEditor(merged, {
        origin: "restore",
        slot: state.activeSlot,
        statusMessage: `Imported .tridentpatch "${merged.name}" (unsaved)`,
      });
    },

    restoreBackup: (backupId) => {
      const state = get();
      const bkp = state.backups.find((b) => b.id === backupId);
      if (!bkp) return;
      state.loadPatchIntoEditor(bkp.preset, {
        origin: "restore",
        slot: state.activeSlot,
        statusMessage: `Restored backup "${bkp.preset.name}" into editor`,
      });
    },

    recheckActivePreset: async () => {
      const { adapter, activeSlot } = get();
      if (!adapter.isConnected()) return;
      set({ syncingDevice: true, statusMessage: "Syncing with device..." });
      try {
        if (adapter.getActiveSnapshot) {
          const snap = await adapter.getActiveSnapshot();
          get().loadPatchIntoEditor(snap.preset, {
            origin: "device-sync",
            slot: snap.preset.slot,
            slotKnown: snap.slotKnown,
            editBufferStatus: snap.editBufferStatus,
            statusMessage: snap.slotKnown
              ? `Synced "${snap.preset.name}"`
              : "Slot unknown (unit in edit mode)",
          });
        } else {
          const fresh = adapter.resyncActivePreset
            ? await adapter.resyncActivePreset()
            : await adapter.readPreset(activeSlot);
          get().loadPatchIntoEditor(fresh, {
            origin: "device-sync",
            slot: fresh.slot,
            slotKnown: true,
            editBufferStatus: "clean",
            statusMessage: `Synced "${fresh.name}"`,
          });
        }
      } finally {
        set({ syncingDevice: false });
      }
    },

    restoreRecoverableDraft: () => {
      const { recoverableDraft } = get();
      if (!recoverableDraft) return;
      get().loadPatchIntoEditor(recoverableDraft.preset, {
        origin: "restore",
        statusMessage: `Restored previous unsaved draft "${recoverableDraft.draftName ?? recoverableDraft.preset.name}"`,
      });
      set({ recoverableDraft: null });
    },

    dismissRecoverableDraft: () => {
      clearDraftStorage();
      set({ recoverableDraft: null });
    },

    attemptReconnect: async () => {
      const state = get();
      if (!state.autoReconnectEnabled || state.connected) return;
      const { adapter } = state;
      set({
        reconnecting: true,
        syncStatus: "reconnecting",
        reconnectAttempt: state.reconnectAttempt + 1,
        statusMessage: `Reconnecting (attempt ${state.reconnectAttempt + 1})...`,
      });
      try {
        await adapter.connect();
        const snap: ActivePresetSnapshot = adapter.getActiveSnapshot
          ? await adapter.getActiveSnapshot()
          : {
              preset: adapter.resyncActivePreset
                ? await adapter.resyncActivePreset()
                : await adapter.readPreset(state.activeSlot),
              slotKnown: true,
              editBufferStatus: "clean",
            };
        const presetList = await adapter.listPresets().catch(() => state.presetList);
        const cur = get();
        const changes = computePresetDiff(cur.activePreset, snap.preset);
        set({
          connected: true,
          reconnecting: false,
          reconnectAttempt: 0,
          connectionErrorInfo: null,
          syncStatus: adapter.readOnly ? "read_only" : changes.length > 0 ? "out_of_sync" : "synced",
          presetList,
          backups: adapter.getBackups(),
          protocolLogs: adapter.getProtocolLogs(),
          pendingReconnectDiff:
            changes.length > 0
              ? {
                  slot: snap.preset.slot,
                  devicePreset: clonePreset(snap.preset),
                  changes,
                }
              : null,
          statusMessage:
            changes.length > 0
              ? `Reconnected — device changed in ${changes.length} block(s)`
              : "Reconnected & synced",
        });
      } catch (err) {
        const classified = classifyConnectionError(err);
        const nextAttempt = get().reconnectAttempt;
        set({
          connected: false,
          reconnecting: true,
          syncStatus: "reconnecting",
          connectionErrorInfo: classified,
          statusMessage: `${classified.title} — retrying...`,
        });
        scheduleReconnectAttempt(get().attemptReconnect, nextAttempt);
      }
    },

    resolveReconnectDiff: (action) => {
      const { pendingReconnectDiff, readOnly } = get();
      if (!pendingReconnectDiff) return;
      if (action === "load_device") {
        get().loadPatchIntoEditor(pendingReconnectDiff.devicePreset, {
          origin: "device-sync",
          slot: pendingReconnectDiff.slot,
          statusMessage: "Loaded device state after reconnect",
        });
      }
      set({
        pendingReconnectDiff: null,
        syncStatus: readOnly ? "read_only" : action === "load_device" ? "synced" : "out_of_sync",
      });
    },

    rollbackAbortedOperation: () => {
      const { midOperationAbort } = get();
      if (!midOperationAbort) return;
      const snap = midOperationAbort.rollbackSnapshot;
      get().loadPatchIntoEditor(snap.preset, {
        origin: "restore",
        slot: snap.slot,
        statusMessage: `Rolled back aborted ${midOperationAbort.operation} to pre-operation state`,
      });
      set({ midOperationAbort: null, lastError: null });
    },

    dismissMidOperationAbort: () => set({ midOperationAbort: null }),

    toggleSimpleView: () => set((s) => ({ simpleView: !s.simpleView })),
    toggleLowPowerMode: () =>
      set((s) => {
        const next = !s.lowPowerMode;
        if (next) {
          return {
            lowPowerMode: true,
            simpleView: true,
            lightExtrasEnabled: {
              toneTweaker: false,
              guitarGate: false,
              matchTone: false,
              patchSharing: false,
            },
          };
        }
        const f = getPlatformFlags();
        return {
          lowPowerMode: false,
          simpleView: false,
          lightExtrasEnabled: {
            toneTweaker: false,
            guitarGate: f.light.guitarGateLite,
            matchTone: false,
            patchSharing: f.light.patchSharing,
          },
        };
      }),
    setOrientationLock: (mode) => {
      try {
        localStorage.setItem("trident.orientationLock.v1", mode);
      } catch {}
      setAndroidOrientationLock(mode);
      set({ orientationLock: mode });
    },
    toggleOrientationLock: () =>
      set((s) => {
        const next: OrientationLockMode = s.orientationLock === "landscape" ? "portrait" : "landscape";
        try {
          localStorage.setItem("trident.orientationLock.v1", next);
        } catch {}
        setAndroidOrientationLock(next);
        return { orientationLock: next };
      }),
    setLanguage: (lang) => {
      try {
        localStorage.setItem("trident.language.v1", lang);
      } catch {}
      set({ language: lang });
    },
    setLibraryTab: (tab) => set({ libraryTab: tab }),
    setCommunityLoginNotice: (msg) => set({ communityLoginNotice: msg }),
    setPendingNotificationPresetId: (id) => set({ pendingNotificationPresetId: id }),
    requestExternalPresetApply: (req) =>
      set({
        pendingExternalPreset: {
          preset: req.preset,
          sourceLabel: req.sourceLabel,
          writeToDevice: req.writeToDevice ?? false,
          fromTweaker: req.fromTweaker,
        },
      }),
    confirmExternalPresetApply: async () => {
      const pending = get().pendingExternalPreset;
      if (!pending) return;
      set({ pendingExternalPreset: null });
      await get().applyGeneratedPreset(
        pending.preset,
        pending.writeToDevice,
        pending.fromTweaker,
      );
      set({ activeView: "editor" });
    },
    cancelExternalPresetApply: () => set({ pendingExternalPreset: null }),
    toggleStageMode: () =>
      set((s) => ({
        stageMode: !s.stageMode,
        stageLocked: !s.stageMode ? s.stageLocked : false,
      })),
    setStageLocked: (locked: boolean) => set({ stageLocked: locked }),
    toggleKeepAwake: () => set((s) => ({ keepAwake: !s.keepAwake })),
    setMobilePresetsOpen: (open: boolean) => set({ mobilePresetsOpen: open }),
    toggleSidebarCollapsed: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
    setConnectModalOpen: (open: boolean) => set({ connectModalOpen: open }),
    setBlockEditorOpen: (open: boolean) => set({ blockEditorOpen: open }),
    toggleLightExtra: (key) =>
      set((s) => {
        const next = {
          ...s.lightExtrasEnabled,
          [key]: !s.lightExtrasEnabled[key],
        };
        try {
          localStorage.setItem("trident.lightExtras.v2", JSON.stringify(next));
        } catch {}
        return { lightExtrasEnabled: next };
      }),

    retryReadPresetSlot: async (slot) => {
      const { adapter, presetList } = get();
      if (!adapter.isConnected()) return;
      const fresh = await adapter.readPreset(slot);
      const updatedList = presetList
        .map((p) =>
          p.slot === slot
            ? {
                ...p,
                name: fresh.name,
                ampModelId: fresh.blocks.AMP.modelId,
                cabModelId: fresh.blocks.CAB.modelId,
                unreadableName: false,
              }
            : p
        )
        .sort((a, b) => a.slot - b.slot);
      set({
        presetList: updatedList,
        protocolLogs: adapter.getProtocolLogs(),
        statusMessage: `Re-read slot ${formatSlotLabel(slot)}: "${fresh.name}"`,
      });
    },

    clearError: () => set({ lastError: null }),
  }));
}

export const useEditorStore = createEditorStore();
