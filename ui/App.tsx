import React, { Suspense, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { useEditorStore } from "@ui/store/useEditorStore";
import { getPlatformFlags } from "@config/platform.android";
import { bootstrapOfflineToneDb } from "@data/index";
import {
  isAndroidNativeBridgeAvailable,
  isTridentPortName,
  onAndroidMidiStateChange,
  setAndroidOrientationLock,
} from "@device/index";
import { TopBar } from "./components/TopBar";
import { MobileBottomNav } from "./components/MobileBottomNav";
import { SignalChain } from "./components/SignalChain";
import { BlockEditor } from "./components/BlockEditor";
import { PresetManager } from "./components/PresetManager";
import { GlobalBar } from "./components/GlobalBar";
import { ProtocolLogPanel } from "./components/ProtocolLogPanel";
import { ConnectTridentModal } from "./components/ConnectTridentModal";
import { AppUpdateModal } from "./components/AppUpdateModal";
import { initAuthDeepLinkListener } from "../src/lib/communityApi";
import { checkForAppUpdate, type AppUpdateInfo } from "../src/lib/appUpdater";
import { ensureToneKbStarted } from "../src/lib/smartToneEngine";
import {
  consumePendingSignatureBackdrop,
  findArtistBackdrop,
  saveSlotSignatureBackdrop,
} from "../src/data/artistBackdrops";
import { useViewportMode } from "./hooks/useViewportMode";

declare const __PLATFORM_TARGET__: "desktop" | "android";
declare const __CORE_ONLY__: boolean;
declare const __EXTRA_TONE_TWEAKER__: boolean;
declare const __EXTRA_MATCH_TONE__: boolean;

const flags = getPlatformFlags();

const LazyToneMatchPanel =
  __PLATFORM_TARGET__ !== "android"
    ? React.lazy(() => import("./components/ToneMatchPanel").then((m) => ({ default: m.ToneMatchPanel })))
    : null;
const LazyClosedLoopPanel =
  __PLATFORM_TARGET__ !== "android"
    ? React.lazy(() => import("./components/ClosedLoopPanel").then((m) => ({ default: m.ClosedLoopPanel })))
    : null;
const LazySmartTonePanel = React.lazy(() =>
  import("./components/SmartTonePanel").then((m) => ({ default: m.SmartTonePanel }))
);
const LazyLibraryPanel = React.lazy(() =>
  import("./components/LibraryPanel").then((m) => ({ default: m.LibraryPanel }))
);
const LazyNamPanel =
  __PLATFORM_TARGET__ !== "android"
    ? React.lazy(() => import("./components/NamPanel").then((m) => ({ default: m.NamPanel })))
    : null;

const LazyLightMatchTonePanel =
  !__CORE_ONLY__ && __EXTRA_MATCH_TONE__
    ? React.lazy(() =>
        import("./components/light/LightMatchTonePanel").then((m) => ({
          default: m.LightMatchTonePanel,
        }))
      )
    : null;

export const App: React.FC = () => {
  const {
    switchToHardwareLive,
    probeUsbTrident,
    setUsbTridentDetected,
    usbTridentDetected,
    usbDetectedPortName,
    connectModalOpen,
    setConnectModalOpen,
    connected,
    connecting,
    reconnecting,
    autoReconnectEnabled,
    syncingDevice,
    deviceMode,
    dirty,
    recheckActivePreset,
    attemptReconnect,
    pendingReconnectDiff,
    resolveReconnectDiff,
    midOperationAbort,
    rollbackAbortedOperation,
    dismissMidOperationAbort,
    connectionErrorInfo,
    undo,
    redo,
    savePreset,
    lastError,
    clearError,
    pendingDeviceConflict,
    resolveDeviceConflict,
    pendingSwitchSlot,
    pendingSwitchName,
    resolveSwitchConflict,
    communityLoginNotice,
    setCommunityLoginNotice,
    pendingExternalPreset,
    confirmExternalPresetApply,
    cancelExternalPresetApply,
    activePreset,
    activeSlot,
    recoverableDraft,
    restoreRecoverableDraft,
    dismissRecoverableDraft,
    activeView,
    setActiveView,
    lightExtrasEnabled,
    lowPowerMode,
    language,
  } = useEditorStore();

  const [cableUnpluggedAlert, setCableUnpluggedAlert] = useState(false);
  const { mode: viewportMode } = useViewportMode();
  const isPhoneLandscape = viewportMode === "phone-landscape";
  const [backExitToast, setBackExitToast] = useState(false);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const exitConfirmOpenRef = useRef(false);
  exitConfirmOpenRef.current = exitConfirmOpen;
  const lastBackPressRef = useRef<number>(0);
  const backExitTimerRef = useRef<number | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<AppUpdateInfo | null>(null);
  const wasHardwareConnectedRef = useRef(false);
  const viewHistoryRef = useRef<Array<typeof activeView>>([]);
  const prevViewRef = useRef<typeof activeView>(activeView);
  const poppingBackRef = useRef(false);

  useEffect(() => {
    if (prevViewRef.current !== activeView) {
      if (!poppingBackRef.current) {
        viewHistoryRef.current.push(prevViewRef.current);
        if (viewHistoryRef.current.length > 20) {
          viewHistoryRef.current.shift();
        }
      }
      poppingBackRef.current = false;
      prevViewRef.current = activeView;
    }
  }, [activeView]);

  useEffect(() => {
    const win = window as unknown as {
      __handleAndroidBack?: () => void;
      __TRIDENT_ANDROID__?: { exitApp?: () => void };
    };
    win.__handleAndroidBack = () => {
      if (exitConfirmOpenRef.current) {
        setExitConfirmOpen(false);
        return;
      }
      const ev = new CustomEvent("trident-android-back", { cancelable: true });
      window.dispatchEvent(ev);
      if (ev.defaultPrevented) {
        lastBackPressRef.current = 0;
        setBackExitToast(false);
        return;
      }

      const s = useEditorStore.getState();
      if (s.pendingExternalPreset) {
        s.cancelExternalPresetApply();
        lastBackPressRef.current = 0;
        setBackExitToast(false);
        return;
      }
      if (s.communityLoginNotice) {
        s.setCommunityLoginNotice(null);
        lastBackPressRef.current = 0;
        setBackExitToast(false);
        return;
      }
      if (s.connectModalOpen) {
        s.setConnectModalOpen(false);
        lastBackPressRef.current = 0;
        setBackExitToast(false);
        return;
      }
      if (s.mobilePresetsOpen) {
        s.setMobilePresetsOpen(false);
        lastBackPressRef.current = 0;
        setBackExitToast(false);
        return;
      }
      if (s.blockEditorOpen) {
        s.setBlockEditorOpen(false);
        lastBackPressRef.current = 0;
        setBackExitToast(false);
        return;
      }
      const prev = viewHistoryRef.current.pop();
      if (prev && prev !== s.activeView) {
        poppingBackRef.current = true;
        setActiveView(prev);
        lastBackPressRef.current = 0;
        setBackExitToast(false);
        return;
      }
      if (s.activeView !== "editor") {
        poppingBackRef.current = true;
        setActiveView("editor");
        lastBackPressRef.current = 0;
        setBackExitToast(false);
        return;
      }

      // Double-press Back within 2 seconds to show exit confirmation dialog
      const now = Date.now();
      if (now - lastBackPressRef.current < 2000) {
        if (backExitTimerRef.current !== null) {
          window.clearTimeout(backExitTimerRef.current);
          backExitTimerRef.current = null;
        }
        setBackExitToast(false);
        lastBackPressRef.current = 0;
        setExitConfirmOpen(true);
        return;
      }

      lastBackPressRef.current = now;
      setBackExitToast(true);
      if (backExitTimerRef.current !== null) window.clearTimeout(backExitTimerRef.current);
      backExitTimerRef.current = window.setTimeout(() => {
        setBackExitToast(false);
        backExitTimerRef.current = null;
      }, 2000);
    };
    return () => {
      delete win.__handleAndroidBack;
      if (backExitTimerRef.current !== null) {
        window.clearTimeout(backExitTimerRef.current);
        backExitTimerRef.current = null;
      }
    };
  }, [setActiveView]);

  useEffect(() => {
    if (connected && deviceMode === "hardware") {
      wasHardwareConnectedRef.current = true;
      setCableUnpluggedAlert(false);
      if (connectModalOpen) setConnectModalOpen(false);
    } else if (wasHardwareConnectedRef.current && !connected) {
      wasHardwareConnectedRef.current = false;
      setCableUnpluggedAlert(true);
      if (isAndroidNativeBridgeAvailable() || flags.target === "android") {
        setConnectModalOpen(true);
      }
    }
  }, [connected, deviceMode, connectModalOpen, setConnectModalOpen]);

  useEffect(() => {
    setAndroidOrientationLock(useEditorStore.getState().orientationLock);
    const boot = async () => {
      const detected = await probeUsbTrident(false);
      if (detected) {
        await switchToHardwareLive();
        setConnectModalOpen(false);
        return;
      }
    };
    void boot();
    ensureToneKbStarted();
    if (flags.off.fullDatabase) {
      bootstrapOfflineToneDb().catch(() => {
        // Non-blocking: falls back to bundled local KB if offline SQLite seed is unavailable
      });
    }
  }, [probeUsbTrident, switchToHardwareLive, setConnectModalOpen]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void checkForAppUpdate().then((info) => {
        if (info) setAvailableUpdate(info);
      });
    }, 3000);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void initAuthDeepLinkListener(
      (session) => {
        if (!session) return;
        const name =
          (session.user?.user_metadata?.full_name as string | undefined) ||
          session.user?.email ||
          "Guitarist";
        const store = useEditorStore.getState();
        store.setLibraryTab("community");
        store.setActiveView("library");
        store.setCommunityLoginNotice(`Signed in as ${name}`);
      },
      (err) => {
        useEditorStore.getState().setCommunityLoginNotice(`Sign-in error: ${err.message}`);
      },
    ).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (!isAndroidNativeBridgeAvailable()) return;
    return onAndroidMidiStateChange((ev) => {
      if (!isTridentPortName(ev.portName)) return;
      if (ev.state === "connected") {
        setUsbTridentDetected(true, ev.portName);
        const st = useEditorStore.getState();
        if ((!st.connected || st.deviceMode !== "hardware") && !st.dirty && !st.connecting) {
          void st.switchToHardwareLive();
        }
      } else if (ev.state === "disconnected") {
        setUsbTridentDetected(false, null);
        setCableUnpluggedAlert(true);
        setConnectModalOpen(true);
      }
    });
  }, [setUsbTridentDetected, setConnectModalOpen]);

  useEffect(() => {
    const onResume = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (connected && deviceMode === "hardware" && !dirty) {
        void recheckActivePreset();
      } else if (!connected && reconnecting && autoReconnectEnabled) {
        void attemptReconnect();
      }
    };
    window.addEventListener("focus", onResume);
    window.addEventListener("online", onResume);
    document.addEventListener("visibilitychange", onResume);
    return () => {
      window.removeEventListener("focus", onResume);
      window.removeEventListener("online", onResume);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, [connected, reconnecting, autoReconnectEnabled, deviceMode, dirty, recheckActivePreset, attemptReconnect]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextInput =
        target?.tagName === "INPUT" && (target as HTMLInputElement).type === "text";
      if (isTextInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        savePreset();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo, savePreset]);

  return (
    <div
      data-low-power={lowPowerMode ? "true" : undefined}
      className="studio-app-bg h-full w-full flex flex-col text-[#E8ECF2] overflow-hidden"
    >
      {activeView !== "library" && <TopBar />}

      {!connectModalOpen && (connecting || syncingDevice || reconnecting) && (
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          data-testid="usb-connecting-banner"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0D11]/75 backdrop-blur-[2px] select-none"
        >
          <div className="w-[90%] max-w-sm rounded-xl border border-white/15 bg-[#161A23] px-6 py-5 shadow-2xl flex flex-col items-center text-center gap-3">
            <div className="w-11 h-11 rounded-full bg-sky-500/15 border border-sky-400/30 flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-sky-300" />
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold text-slate-100">
                {reconnecting
                  ? "Reconnecting to NUX Trident..."
                  : connecting
                    ? "Connecting USB MIDI..."
                    : "Syncing with NUX Trident..."}
              </div>
              <div className="text-xs text-slate-400 leading-relaxed">
                {reconnecting
                  ? "Live sync paused while waiting for USB connection — your local edits are preserved."
                  : connecting
                    ? "Establishing live two-way MIDI connection with your NUX Trident..."
                    : "Syncing active preset, slots, and User IRs from NUX Trident..."}
              </div>
            </div>
          </div>
        </div>
      )}

      {!connected && !connecting && !reconnecting && !connectModalOpen && (
        <div
          role="status"
          data-testid="disconnected-banner"
          className="px-3 sm:px-4 py-1.5 sm:py-2 bg-amber-500/12 border-b border-amber-500/25 text-xs text-amber-200 flex items-center justify-between gap-2"
        >
          <div className="min-w-0 flex-1">
            <div className="font-medium truncate">
              {connectionErrorInfo?.title ??
                (usbTridentDetected
                  ? `NUX Trident detected (${usbDetectedPortName ?? "USB MIDI"})`
                  : "NUX Trident not connected")}
            </div>
            {connectionErrorInfo?.hint && (
              <div className="text-[11px] text-amber-200/80 truncate">{connectionErrorInfo.hint}</div>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                usbTridentDetected ? void switchToHardwareLive() : setConnectModalOpen(true)
              }
              className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/35 text-amber-100 font-medium whitespace-nowrap"
            >
              {usbTridentDetected ? "Connect Now" : "Connect Device"}
            </button>
          </div>
        </div>
      )}

      {flags.target === "android" && connected && deviceMode !== "hardware" && !connecting && (
        <div
          role="status"
          data-testid="android-usb-prompt-banner"
          className="px-4 py-1.5 bg-[#19202C] border-b border-sky-500/25 text-xs text-sky-100 flex flex-wrap items-center justify-between gap-2"
        >
          <span>
            {usbTridentDetected
              ? `NUX Trident detected on USB (${usbDetectedPortName ?? "NUX NME-5"}) — ready to sync.`
              : "No NUX Trident detected on USB. Plug in USB OTG cable to auto-connect."}
          </span>
          {usbTridentDetected && (
            <button
              type="button"
              onClick={() => void switchToHardwareLive()}
              className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-semibold"
            >
              Connect Trident
            </button>
          )}
        </div>
      )}

      {pendingReconnectDiff && (
        <div
          role="alertdialog"
          aria-label="Device changed after reconnect"
          data-testid="reconnect-diff-banner"
          className="px-4 py-2.5 bg-sky-500/18 border-b border-sky-500/40 text-xs text-sky-100 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="space-y-0.5 min-w-0">
            <div className="font-semibold">
              Device state differs after reconnect ({pendingReconnectDiff.changes.length} block(s)):
            </div>
            <div className="text-[11px] text-sky-200/90 font-mono truncate">
              {pendingReconnectDiff.changes
                .map((c) => `${c.label}: local(${c.localSummary}) vs device(${c.deviceSummary})`)
                .join(" · ")}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => resolveReconnectDiff("load_device")}
              className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium"
            >
              Load device state
            </button>
            <button
              type="button"
              onClick={() => resolveReconnectDiff("keep_local")}
              className="px-2.5 py-1 rounded bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.15] text-[#E2E8F0]"
            >
              Keep local draft
            </button>
          </div>
        </div>
      )}

      {midOperationAbort && (
        <div
          role="alert"
          data-testid="mid-op-abort-banner"
          className="px-4 py-2.5 bg-rose-500/18 border-b border-rose-500/40 text-xs text-rose-100 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="space-y-0.5 min-w-0">
            <div className="font-semibold">
              {midOperationAbort.operation.toUpperCase()} aborted mid-operation: {midOperationAbort.error}
            </div>
            {midOperationAbort.completedSteps.length > 0 && (
              <div className="text-[11px] text-rose-200/85">
                Completed before disconnect: {midOperationAbort.completedSteps.join(" → ")}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={rollbackAbortedOperation}
              className="px-2.5 py-1 rounded bg-amber-500/30 hover:bg-amber-500/40 border border-amber-400/50 text-white font-medium"
            >
              Rollback
            </button>
            <button
              type="button"
              onClick={dismissMidOperationAbort}
              className="px-2.5 py-1 rounded bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.15] text-[#E2E8F0]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {recoverableDraft && (
        <div
          role="status"
          data-testid="recoverable-draft-banner"
          className="px-4 py-2 bg-sky-500/15 border-b border-sky-500/35 text-xs text-sky-100 flex flex-wrap items-center justify-between gap-2"
        >
          <span>
            Unsaved draft from previous session (&ldquo;
            {recoverableDraft.draftName ?? recoverableDraft.preset.name}&rdquo;) was preserved without overwriting the device.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={restoreRecoverableDraft}
              className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium"
            >
              Restore Draft
            </button>
            <button
              type="button"
              onClick={dismissRecoverableDraft}
              className="px-2.5 py-1 rounded bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.15] text-[#E2E8F0]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {pendingSwitchSlot !== null && (
        <div
          role="alertdialog"
          aria-label="Unsaved preset changes"
          data-testid="unsaved-switch-dialog"
          className="px-4 py-2.5 bg-amber-500/20 border-b border-amber-500/45 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2"
        >
          <span>
            You have unsaved changes. Save before switching to &ldquo;
            {pendingSwitchName ?? `Slot ${pendingSwitchSlot + 1}`}&rdquo;?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void resolveSwitchConflict("save")}
              className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => void resolveSwitchConflict("discard")}
              className="px-3 py-1 rounded bg-amber-500/30 hover:bg-amber-500/40 border border-amber-400/50 text-white font-medium"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={() => void resolveSwitchConflict("cancel")}
              className="px-3 py-1 rounded bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.15] text-[#E2E8F0]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {pendingDeviceConflict && (
        <div
          role="alert"
          data-testid="device-conflict-banner"
          className="px-4 py-2 bg-amber-500/20 border-b border-amber-500/40 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2"
        >
          <span>
            Hardware switched to slot {pendingDeviceConflict.slot + 1} (&ldquo;
            {pendingDeviceConflict.preset.name}&rdquo;) while you have unsaved edits.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => resolveDeviceConflict("load_device")}
              className="px-2.5 py-1 rounded bg-amber-500/30 hover:bg-amber-500/40 border border-amber-400/50 text-white font-medium"
            >
              Discard local &amp; load from device
            </button>
            <button
              type="button"
              onClick={() => resolveDeviceConflict("keep_local")}
              className="px-2.5 py-1 rounded bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.15] text-[#E2E8F0]"
            >
              Keep local edits
            </button>
          </div>
        </div>
      )}

      {lastError && (
        <div
          role="alert"
          className="px-4 py-2 bg-rose-500/15 border-b border-rose-500/30 text-xs text-rose-200 flex items-center justify-between gap-3"
        >
          <span>{lastError}</span>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={clearError}
              className="text-rose-300 hover:text-white underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {activeView === "editor" ? (
        /* Official NUX Trident Editor Layout: Left Preset Browser + Right Signal Chain & Hardware Stage */
        <div className="flex-1 flex min-h-0 overflow-hidden">
          <PresetManager />
          <div className={`flex-1 min-w-0 flex overflow-hidden ${isPhoneLandscape ? "flex-row" : "flex-col"}`}>
            <SignalChain />
            <BlockEditor />
          </div>
        </div>
      ) : (
        <Suspense
          fallback={
            <div className="flex-1 flex items-center justify-center text-xs text-[#94A3B8]">
              Loading module...
            </div>
          }
        >
          {(() => {
            const isOff =
              flags.target === "android" &&
              ((activeView === "closed-loop" && !flags.off.closedLoop) ||
                (activeView === "nam" && !flags.off.namRuntime));
            if (isOff) {
              return (
                <div
                  data-testid="available-on-desktop"
                  className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3"
                >
                  <div className="text-sm font-semibold text-[#F8FAFC]">Available on desktop</div>
                  <p className="text-xs text-[#94A3B8] max-w-xs">
                    This feature is disabled on Android to keep the editor fast and reliable.
                  </p>
                </div>
              );
            }
            if (activeView === "tone-match") {
              if (!lightExtrasEnabled.matchTone) return null;
              if (flags.target === "android" && LazyLightMatchTonePanel) {
                return <LazyLightMatchTonePanel guitarGateEnabled={lightExtrasEnabled.guitarGate} />;
              }
              return LazyToneMatchPanel ? <LazyToneMatchPanel /> : null;
            }
            if (activeView === "closed-loop") return LazyClosedLoopPanel ? <LazyClosedLoopPanel /> : null;
            if (activeView === "chat") {
              return <LazySmartTonePanel />;
            }
            if (activeView === "library") return <LazyLibraryPanel />;
            return LazyNamPanel ? <LazyNamPanel /> : null;
          })()}
        </Suspense>
      )}

      <ProtocolLogPanel />
      {activeView !== "library" && <GlobalBar />}
      <MobileBottomNav />
      {communityLoginNotice && (() => {
        const isErr = communityLoginNotice.startsWith("Sign-in error:");
        return (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4"
            onClick={() => setCommunityLoginNotice(null)}
          >
            <div
              className="w-full max-w-sm rounded-xl bg-[#161B23] border border-[#2B3342] p-5 text-center space-y-3 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className={`mx-auto w-10 h-10 rounded-full flex items-center justify-center text-lg font-bold ${
                  isErr
                    ? "bg-red-500/20 text-red-300 border border-red-500/40"
                    : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                }`}
              >
                {isErr ? "!" : "✓"}
              </div>
              <h3 className="text-sm font-semibold text-[#F1F5F9]">
                {isErr ? "Sign-In Failed" : "Login Successful"}
              </h3>
              <p className="text-xs text-[#94A3B8]">{communityLoginNotice}</p>
              <button
                type="button"
                onClick={() => setCommunityLoginNotice(null)}
                className="w-full py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-white text-xs font-semibold"
              >
                Continue to Community
              </button>
            </div>
          </div>
        );
      })()}
      {pendingExternalPreset && (() => {
        const slotCode = `${String(Math.floor(activeSlot / 3) + 1).padStart(2, "0")}${["A", "B", "C"][activeSlot % 3]}`;
        return (
          <div
            className="fixed inset-0 z-[75] flex items-center justify-center bg-black/75 p-4"
            onClick={() => {
              consumePendingSignatureBackdrop();
              cancelExternalPresetApply();
            }}
          >
            <div
              className="w-full max-w-sm rounded-xl bg-[#161B23] border border-[#2B3342] p-5 space-y-3.5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-sm font-semibold text-[#F1F5F9]">
                {language === "id"
                  ? `Ganti Patch di Slot ${slotCode}?`
                  : `Replace Patch in Slot ${slotCode}?`}
              </h3>
              <div className="rounded-lg bg-[#0F131A] border border-white/[0.08] p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="text-[10.5px] uppercase tracking-wider text-rose-300/90 font-semibold shrink-0">
                    {language === "id" ? "Preset Saat Ini" : "Current Preset"}
                  </span>
                  <span className="font-mono text-[11px] text-amber-300/90 shrink-0">{slotCode}</span>
                </div>
                <div className="text-sm font-bold text-rose-200 truncate">
                  {activePreset.name || "(Untitled)"}
                </div>
                <div className="border-t border-white/[0.08] pt-2 flex items-center justify-between gap-2">
                  <span className="text-[10.5px] uppercase tracking-wider text-sky-300/90 font-semibold">
                    {language === "id" ? "Diganti Dengan" : "New Preset"}
                  </span>
                  <span className="text-[10.5px] text-[#94A3B8] truncate">
                    {pendingExternalPreset.sourceLabel}
                  </span>
                </div>
                <div className="text-sm font-bold text-sky-100 truncate">
                  {pendingExternalPreset.preset.name || "(Untitled)"}
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    consumePendingSignatureBackdrop();
                    cancelExternalPresetApply();
                  }}
                  className="flex-1 py-2 rounded-lg bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-xs font-medium text-[#E2E8F0]"
                >
                  {language === "id" ? "Batal" : "Cancel"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const sigBg =
                      consumePendingSignatureBackdrop() ??
                      findArtistBackdrop(pendingExternalPreset.preset.name);
                    saveSlotSignatureBackdrop(activeSlot, sigBg);
                    void confirmExternalPresetApply();
                  }}
                  className="flex-1 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-semibold text-white"
                >
                  {language === "id" ? "Ganti & Buka Editor" : "Replace & Open Editor"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {backExitToast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="back-exit-toast"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[90] px-4 py-2 rounded-full bg-[#161B23]/95 border border-white/[0.15] text-xs font-medium text-[#F1F5F9] shadow-xl pointer-events-none whitespace-nowrap"
        >
          Press back again to exit
        </div>
      )}
      {exitConfirmOpen && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 p-4"
          onClick={() => setExitConfirmOpen(false)}
        >
          <div
            className="w-full max-w-xs rounded-xl bg-[#161B23] border border-[#2B3342] p-5 text-center space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold text-[#F1F5F9]">
              Exit App?
            </h3>
            <p className="text-xs text-[#94A3B8]">
              Are you sure you want to close TRIDENT TWEAKER?
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setExitConfirmOpen(false)}
                className="flex-1 py-2 rounded-lg bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-xs font-medium text-[#E2E8F0]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const win = window as unknown as {
                    __TRIDENT_ANDROID__?: { exitApp?: () => void };
                  };
                  win.__TRIDENT_ANDROID__?.exitApp?.();
                  setExitConfirmOpen(false);
                }}
                className="flex-1 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white"
              >
                Exit
              </button>
            </div>
          </div>
        </div>
      )}
      <AppUpdateModal updateInfo={availableUpdate} onClose={() => setAvailableUpdate(null)} />
      <ConnectTridentModal
        open={connectModalOpen}
        usbDetected={usbTridentDetected}
        detectedPortName={usbDetectedPortName}
        connecting={connecting}
        syncing={syncingDevice}
        reconnecting={reconnecting}
        wasDisconnected={cableUnpluggedAlert}
        connectedToHardware={connected && deviceMode === "hardware"}
        errorInfo={connectionErrorInfo}
        onConnect={() => void switchToHardwareLive()}
        onRescan={() => {
          void probeUsbTrident(true).then((found) => {
            if (found) void switchToHardwareLive();
          });
        }}
        onDismiss={() => setConnectModalOpen(false)}
      />
    </div>
  );
};

export default App;
