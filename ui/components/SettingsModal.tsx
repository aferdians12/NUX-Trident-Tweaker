import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Download, ExternalLink, HelpCircle, RefreshCw, RotateCcw, Usb, X, XCircle } from "lucide-react";
import { NamingDisplayMode } from "@core/index";
import {
  chooseAndroidAutoBackupFolder,
  formatConnectionReportJson,
  getAndroidAutoBackupFolderUri,
  isAndroidNativeBridgeAvailable,
  runWebMidiConnectionCheck,
  saveAndroidKeystoreSecret,
  WebMidiDiagnosticReport,
} from "@device/index";
import {
  CloudVendor,
  LlmProviderMode,
  RECOMMENDED_LOCAL_MODELS,
} from "@matching/index";
import { useEditorStore } from "@ui/store/useEditorStore";
import { getPlatformFlags } from "@config/platform.android";
import { getExtraCostReports } from "@ui/store/perfMetrics";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

type UsbRoutingMode = "normal" | "reamp" | "dry-out";
type KnobControlMode = "straight" | "round";

/**
 * Settings dialog mirroring the official NUX Trident Editor Settings screen
 * (USB Recording/Playback Level, Routing Mode Normal/Reamp/Dry Out, Knob Control,
 * Language, Version/Firmware) plus TridentAI's Naming Display Mode & Beginner Hints.
 */
export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose }) => {
  const isAndroidTarget = getPlatformFlags().target === "android";
  const {
    namingMode,
    setNamingMode,
    beginnerHints,
    toggleBeginnerHints,
    simpleView,
    toggleSimpleView,
    lowPowerMode,
    toggleLowPowerMode,
    orientationLock,
    setOrientationLock,
    lightExtrasEnabled,
    toggleLightExtra,
    toggleProtocolLog,
    llmConfig,
    setLlmConfig,
    trainingOptIn,
    toggleTrainingOptIn,
    connected,
    deviceMode,
    readOnly,
    lastError,
    protocolLogs,
    switchToHardwareReadOnly,
    switchToHardwareLive,
    language,
    setLanguage,
  } = useEditorStore();

  const [recLevelDb, setRecLevelDb] = useState(0);
  const [playLevelDb, setPlayLevelDb] = useState(0);
  const [routingMode, setRoutingMode] = useState<UsbRoutingMode>("normal");
  const [knobMode, setKnobMode] = useState<KnobControlMode>("straight");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [keyStatus, setKeyStatus] = useState<string | null>(null);
  const [connReport, setConnReport] = useState<WebMidiDiagnosticReport | null>(null);
  const [checkingConn, setCheckingConn] = useState(false);

  const runConnectionCheck = useCallback(async () => {
    setCheckingConn(true);
    try {
      const report = await runWebMidiConnectionCheck({
        skipIdentityProbe: connected && deviceMode === "hardware",
      });
      setConnReport(report);
    } finally {
      setCheckingConn(false);
    }
  }, [connected, deviceMode]);

  useEffect(() => {
    if (open) {
      void runConnectionCheck();
    }
  }, [open, runConnectionCheck]);

  useEffect(() => {
    if (!open) return;
    const onBack = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    window.addEventListener("trident-android-back", onBack);
    return () => window.removeEventListener("trident-android-back", onBack);
  }, [open, onClose]);

  const handleExportConnectionReport = () => {
    if (!connReport) return;
    const recentProtocolErrors = protocolLogs
      .filter((l) => l.unverifiedFlags.length > 0 || /err|fail|timeout/i.test(l.summary))
      .slice(0, 15)
      .map((l) => `${l.timestamp} ${l.direction} ${l.summary}`);

    const json = formatConnectionReportJson(connReport, {
      adapterConnected: connected,
      adapterMode: deviceMode,
      readOnly,
      lastError,
      recentProtocolErrors,
    });
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `trident-connection-report-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveCloudKey = async () => {
    setKeyStatus(null);
    if (isAndroidNativeBridgeAvailable()) {
      const ok = saveAndroidKeystoreSecret(llmConfig.cloudVendor, apiKeyInput.trim());
      if (ok) {
        setLlmConfig({ hasCloudApiKey: Boolean(apiKeyInput.trim()) });
        setApiKeyInput("");
        setKeyStatus(`Saved ${llmConfig.cloudVendor.toUpperCase()} key in AndroidKeyStore.`);
      } else {
        setKeyStatus("Failed to store API key in AndroidKeyStore.");
      }
      return;
    }
    try {
      const res = await fetch(`${llmConfig.proxyBaseUrl}/api/secrets`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendor: llmConfig.cloudVendor, apiKey: apiKeyInput.trim() }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setLlmConfig({ hasCloudApiKey: Boolean(apiKeyInput.trim()) });
      setApiKeyInput("");
      setKeyStatus(`Encrypted & saved ${llmConfig.cloudVendor.toUpperCase()} key locally in ./data.`);
    } catch {
      setKeyStatus("Proxy not running. Start 'npm run proxy' to store encrypted keys locally.");
    }
  };

  if (!open) return null;

  const handleReset = () => {
    setRecLevelDb(0);
    setPlayLevelDb(0);
    setRoutingMode("normal");
    setKnobMode("straight");
    setNamingMode("real");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      data-testid="settings-popover"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div className="w-full max-w-[600px] max-h-[88dvh] flex flex-col rounded-xl bg-[#1A1E26] border border-white/[0.12] shadow-[0_28px_70px_rgba(0,0,0,0.75)] overflow-hidden text-xs text-[#E2E8F0]">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-white/[0.08] flex items-center justify-between bg-[#212630] shrink-0">
          <h2 className="text-sm font-semibold text-[#F8FAFC]">Settings</h2>
          <button
            type="button"
            aria-label="Close Settings"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] rounded flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/[0.08]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-5 flex-1 min-h-0 overflow-y-auto">
          {/* 0. Web MIDI Connection Check (Phase 1 PWA Diagnostics) */}
          <section
            data-testid="connection-check-section"
            className="space-y-2.5 p-3.5 rounded-lg bg-[#13161C] border border-white/[0.08]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Usb className="w-4 h-4 text-sky-300" />
                <h3 className="text-xs font-semibold text-[#F8FAFC]">Connection check</h3>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="connection-recheck-btn"
                  onClick={() => void runConnectionCheck()}
                  disabled={checkingConn}
                  className="px-2.5 py-1 rounded border border-white/[0.12] bg-[#1F242E] hover:bg-[#2A303D] text-[11px] font-medium text-[#E2E8F0] flex items-center gap-1 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${checkingConn ? "animate-spin" : ""}`} />
                  <span>{checkingConn ? "Checking..." : "Re-check"}</span>
                </button>
                <button
                  type="button"
                  data-testid="export-connection-report-btn"
                  onClick={handleExportConnectionReport}
                  disabled={!connReport}
                  className="px-2.5 py-1 rounded border border-sky-500/35 bg-sky-500/15 hover:bg-sky-500/25 text-[11px] font-medium text-sky-200 flex items-center gap-1 disabled:opacity-50"
                >
                  <Download className="w-3 h-3" />
                  <span>Export connection report</span>
                </button>
              </div>
            </div>

            {connReport && (
              <div className="space-y-2 text-[11px]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#0D1015] border border-white/[0.06]">
                    <span className="text-[#94A3B8]">Web MIDI available</span>
                    <span
                      data-testid="webmidi-status"
                      className={`font-semibold flex items-center gap-1 ${
                        connReport.webMidiSupported ? "text-emerald-300" : "text-rose-300"
                      }`}
                    >
                      {connReport.webMidiSupported ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5" />
                      )}
                      {connReport.webMidiSupported ? "Yes" : "No"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#0D1015] border border-white/[0.06]">
                    <span className="text-[#94A3B8]">SysEx permission</span>
                    <span
                      data-testid="sysex-status"
                      className={`font-semibold capitalize ${
                        connReport.sysexPermission === "granted"
                          ? "text-emerald-300"
                          : connReport.sysexPermission === "prompt"
                            ? "text-amber-300"
                            : "text-rose-300"
                      }`}
                    >
                      {connReport.sysexPermission}
                    </span>
                  </div>
                </div>

                <div className="px-2.5 py-2 rounded bg-[#0D1015] border border-white/[0.06] space-y-1">
                  <div className="flex items-center justify-between text-[#94A3B8]">
                    <span>Devices found</span>
                    <span className="font-mono text-[10px]">
                      {connReport.inputs.length} in / {connReport.outputs.length} out
                    </span>
                  </div>
                  {connReport.inputs.length === 0 && connReport.outputs.length === 0 ? (
                    <div className="text-[#64748B]">No MIDI devices detected.</div>
                  ) : (
                    <ul className="space-y-1">
                      {[...connReport.inputs, ...connReport.outputs].map((port) => (
                        <li
                          key={`${port.direction}-${port.id}`}
                          className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono"
                        >
                          <span className="text-[#E2E8F0]">
                            [{port.direction.toUpperCase()}] {port.name}
                            {port.manufacturer && port.manufacturer !== "Unknown"
                              ? ` · ${port.manufacturer}`
                              : ""}
                          </span>
                          {port.matchesTrident && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              Trident
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {connReport.identityReplyHex && (
                    <div className="text-[10px] font-mono text-emerald-300 pt-1 border-t border-white/[0.05]">
                      Identity reply: {connReport.identityReplyHex}
                    </div>
                  )}
                </div>

                {connReport.errors.length > 0 && (
                  <div className="px-2.5 py-1.5 rounded bg-rose-500/10 border border-rose-500/25 text-rose-200 space-y-0.5">
                    {connReport.errors.map((err, i) => (
                      <div key={i}>{err}</div>
                    ))}
                  </div>
                )}

                {connReport.fixHints.length > 0 && (
                  <div className="px-2.5 py-1.5 rounded bg-amber-500/10 border border-amber-500/25 text-amber-200/90">
                    <div className="font-semibold mb-0.5">Fix hints</div>
                    <ul className="list-disc pl-4 space-y-0.5 text-[10px]">
                      {connReport.fixHints.map((hint, i) => (
                        <li key={i}>{hint}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {!isAndroidTarget && (
                    <button
                      type="button"
                      onClick={() => {
                        void switchToHardwareReadOnly();
                        onClose();
                      }}
                      className="px-2.5 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 font-medium"
                    >
                      Connect Read-Only (Step 1)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void switchToHardwareLive();
                      onClose();
                    }}
                    className="px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 font-medium"
                  >
                    {isAndroidTarget ? "Connect USB Trident" : "Connect Live Sync (Write)"}
                  </button>
                  {isAndroidNativeBridgeAvailable() && (
                    <button
                      type="button"
                      onClick={() => {
                        chooseAndroidAutoBackupFolder();
                      }}
                      className="px-2.5 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 font-medium"
                      title={getAndroidAutoBackupFolderUri() || "Choose auto-backup folder (SAF)"}
                    >
                      {getAndroidAutoBackupFolderUri()
                        ? "Change Auto-Backup Folder"
                        : "Auto-Backup Folder (SAF)"}
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* 1. USB Settings (Mirrors official NUX Settings) */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold text-[#F8FAFC]">USB Settings</h3>
            <div className="grid grid-cols-[120px_1fr_54px] items-center gap-3">
              <label htmlFor="usb-rec-level" className="text-[#94A3B8]">
                Recording Level
              </label>
              <input
                id="usb-rec-level"
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={recLevelDb}
                onChange={(e) => setRecLevelDb(Number(e.target.value))}
                className="w-full accent-amber-400 cursor-pointer"
              />
              <span className="font-mono text-right tabular-nums text-[#CBD5E1]">
                {recLevelDb.toFixed(1)}dB
              </span>

              <label htmlFor="usb-play-level" className="text-[#94A3B8]">
                Playback Level
              </label>
              <input
                id="usb-play-level"
                type="range"
                min={-12}
                max={12}
                step={0.5}
                value={playLevelDb}
                onChange={(e) => setPlayLevelDb(Number(e.target.value))}
                className="w-full accent-amber-400 cursor-pointer"
              />
              <span className="font-mono text-right tabular-nums text-[#CBD5E1]">
                {playLevelDb.toFixed(1)}dB
              </span>
            </div>
          </section>

          {/* 2. Routing Mode (Normal / Reamp / Dry Out) */}
          <section className="space-y-2 border-t border-white/[0.07] pt-4">
            <h3 className="text-xs font-semibold text-[#F8FAFC]">Routing Mode</h3>
            <div className="space-y-2">
              {(
                [
                  ["normal", "Normal", "Guitar → Effect Chain → Output (+ USB Stereo Out)"],
                  ["reamp", "Reamp", "USB Dry Track → Effect Chain → Output / DAW Return"],
                  ["dry-out", "Dry Out", "Guitar → Split (Dry to USB + Wet to Output)"],
                ] as Array<[UsbRoutingMode, string, string]>
              ).map(([id, label, flow]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setRoutingMode(id)}
                  className={`w-full px-3 py-2 rounded-lg border text-left flex items-center justify-between gap-3 transition-colors ${
                    routingMode === id
                      ? "bg-amber-500/12 border-amber-500/45 text-[#F8FAFC]"
                      : "bg-[#13161C] border-white/[0.07] text-[#94A3B8] hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-2 font-medium shrink-0">
                    <span
                      className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center text-[10px] ${
                        routingMode === id
                          ? "bg-amber-400 border-amber-400 text-[#111317] font-bold"
                          : "border-[#475569]"
                      }`}
                    >
                      {routingMode === id ? "✓" : ""}
                    </span>
                    {label}
                  </span>
                  <span className="font-mono text-[10px] text-[#8A94A6] truncate">{flow}</span>
                </button>
              ))}
            </div>
          </section>

          {/* 3. Knob Control & Model Naming Display + Beginner Hints */}
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-white/[0.07] pt-4">
            <div className="space-y-2">
              <div className="font-semibold text-[#F8FAFC]">Knob Control</div>
              <div className="flex items-center gap-2">
                {(
                  [
                    ["straight", "Straight"],
                    ["round", "Round"],
                  ] as Array<[KnobControlMode, string]>
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setKnobMode(mode)}
                    className={`px-3 py-1.5 rounded border transition-colors ${
                      knobMode === mode
                        ? "bg-amber-500/20 border-amber-500/45 text-amber-200 font-semibold"
                        : "bg-[#13161C] border-white/[0.08] text-[#94A3B8]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-semibold text-[#F8FAFC]">Model Naming Display</div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["real", "Real names"],
                    ["nux", "NUX names"],
                    ["both", "Both"],
                  ] as Array<[NamingDisplayMode, string]>
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setNamingMode(mode)}
                    className={`px-2.5 py-1.5 rounded border transition-colors ${
                      namingMode === mode
                        ? "bg-amber-500/20 border-amber-500/45 text-amber-200 font-semibold"
                        : "bg-[#13161C] border-white/[0.08] text-[#94A3B8] hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Optional Beginner Hints & Simple View Toggles */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#13161C] border border-white/[0.07]">
              <div>
                <div className="font-semibold text-[#F8FAFC]">Beginner Hints</div>
                <div className="text-[11px] text-[#8A94A6]">
                  Show one-line explanations for blocks and key parameters in the editor.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={beginnerHints}
                aria-label="Toggle Beginner Hints"
                onClick={toggleBeginnerHints}
                className={`w-10 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                  beginnerHints ? "bg-amber-400 justify-end" : "bg-[#2C3442] justify-start"
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-white shadow" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#13161C] border border-white/[0.07]">
              <div>
                <div className="font-semibold text-[#F8FAFC]">Simple view</div>
                <div className="text-[11px] text-[#8A94A6]">
                  Use the lightweight Classic skin everywhere (no backdrop artwork or heavy SVG).
                </div>
              </div>
              <button
                type="button"
                role="switch"
                data-testid="simple-view-toggle"
                aria-checked={simpleView}
                aria-label="Toggle Simple view"
                onClick={toggleSimpleView}
                className={`w-10 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                  simpleView ? "bg-amber-400 justify-end" : "bg-[#2C3442] justify-start"
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-white shadow" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#13161C] border border-white/[0.07]">
              <div>
                <div className="font-semibold text-[#F8FAFC]">Low power mode</div>
                <div className="text-[11px] text-[#8A94A6]">
                  Classic skin, no animations, and lazy extras turned off for maximum battery.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                data-testid="low-power-mode-toggle"
                aria-checked={lowPowerMode}
                aria-label="Toggle Low power mode"
                onClick={toggleLowPowerMode}
                className={`w-10 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                  lowPowerMode ? "bg-amber-400 justify-end" : "bg-[#2C3442] justify-start"
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-white shadow" />
              </button>
            </div>

            {/* Light Extras (Lazy-Loaded & Independently Switchable) */}
            <div className="p-3 rounded-lg bg-[#13161C] border border-white/[0.07] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#F8FAFC]">Optional Features</span>
                {!isAndroidTarget && (
                  <span className="text-[10px] font-mono text-[#64748B]">0 ms cold-start</span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                {(
                  [
                    ["toneTweaker", "Tone Tweaker"],
                    ["guitarGate", "GuitarGate"],
                    ["matchTone", "Match Tone (Lite)"],
                    ["patchSharing", "Patch Share Sheet"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 cursor-pointer text-[#CBD5E1]">
                    <input
                      type="checkbox"
                      checked={lightExtrasEnabled[key]}
                      onChange={() => toggleLightExtra(key)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              {!isAndroidTarget && getExtraCostReports().length > 0 && (
                <div className="text-[10px] font-mono text-[#8A94A6] pt-1 border-t border-white/[0.05]">
                  {getExtraCostReports()
                    .map((r) => `${r.id}: ${r.loadMs}ms${r.heapMb ? ` (${r.heapMb}MB)` : ""}`)
                    .join(" · ")}
                </div>
              )}
            </div>
          </section>

          {/* 3b. AI / LLM Provider Settings (Desktop full options; Android Cloud/Offline only) */}
          <section className="space-y-3 border-t border-white/[0.07] pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#F8FAFC]">AI Tone Tweaker Provider</h3>
              <span className="text-[10px] text-[#8A94A6]">
                {isAndroidTarget ? "Stored in AndroidKeyStore" : "Keys stored encrypted in ./data only"}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ...(!isAndroidTarget ? ([["local", "Local LLM (Ollama)"]] as Array<[LlmProviderMode, string]>) : []),
                  ["cloud", isAndroidTarget ? "Cloud LLM" : "Cloud LLM (Proxy)"],
                  ["keyword", "Offline Keyword Mode"],
                ] as Array<[LlmProviderMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setLlmConfig({ mode })}
                  className={`px-2.5 py-1.5 rounded border transition-colors ${
                    llmConfig.mode === mode
                      ? "bg-violet-500/20 border-violet-500/45 text-violet-200 font-semibold"
                      : "bg-[#13161C] border-white/[0.08] text-[#94A3B8] hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {llmConfig.mode === "local" && (
              <div className="p-3 rounded-lg bg-[#13161C] border border-white/[0.07] space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-[#94A3B8] mb-1">Local Endpoint</label>
                    <input
                      type="text"
                      value={llmConfig.localEndpoint}
                      onChange={(e) => setLlmConfig({ localEndpoint: e.target.value })}
                      className="w-full px-2 py-1 rounded bg-[#0D1015] border border-white/[0.1] text-xs font-mono text-[#F1F5F9]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#94A3B8] mb-1">Model Name</label>
                    <select
                      value={llmConfig.localModel}
                      onChange={(e) => setLlmConfig({ localModel: e.target.value })}
                      className="w-full px-2 py-1 rounded bg-[#0D1015] border border-white/[0.1] text-xs text-[#F1F5F9]"
                    >
                      {RECOMMENDED_LOCAL_MODELS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label} (~{m.downloadSizeGb} GB · {m.minRamGb} GB RAM)
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 text-[10px] text-[#8A94A6]">
                  <span>
                    Models download on demand into <code>./data/models</code> or Ollama (never bundled). Install via{" "}
                    <code className="text-violet-300">ollama pull {llmConfig.localModel}</code>.
                  </span>
                  <a
                    href="https://docs.ollama.com/quickstart"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 hover:underline shrink-0 font-medium"
                  >
                    <span>Ollama Docs</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                </div>
              </div>
            )}

            {llmConfig.mode === "cloud" && (
              <div className="p-3 rounded-lg bg-[#13161C] border border-white/[0.07] space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-[#94A3B8] mb-1">Cloud Vendor</label>
                    <select
                      value={llmConfig.cloudVendor}
                      onChange={(e) => setLlmConfig({ cloudVendor: e.target.value as CloudVendor })}
                      className="w-full px-2 py-1 rounded bg-[#0D1015] border border-white/[0.1] text-xs text-[#F1F5F9]"
                    >
                      <option value="gemini">Google Gemini</option>
                      <option value="openai">OpenAI</option>
                      <option value="claude">Anthropic Claude</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#94A3B8] mb-1">Model Name</label>
                    <input
                      type="text"
                      value={llmConfig.cloudModel}
                      onChange={(e) => setLlmConfig({ cloudModel: e.target.value })}
                      className="w-full px-2 py-1 rounded bg-[#0D1015] border border-white/[0.1] text-xs font-mono text-[#F1F5F9]"
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder="Paste API key (sent only to local proxy to encrypt)"
                    className="flex-1 px-2 py-1 rounded bg-[#0D1015] border border-white/[0.1] text-xs text-[#F1F5F9]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveCloudKey()}
                    className="px-3 py-1 rounded bg-violet-500/25 hover:bg-violet-500/35 border border-violet-500/45 text-violet-200 font-medium"
                  >
                    Save Key
                  </button>
                </div>

                {/* How to get API key -> Official Vendor API Documentation */}
                {(() => {
                  const vendorGuide =
                    llmConfig.cloudVendor === "openai"
                      ? {
                          name: "OpenAI",
                          docsUrl: "https://platform.openai.com/docs/quickstart",
                          keysUrl: "https://platform.openai.com/api-keys",
                          steps: "Sign in to OpenAI Platform → API Keys → Create new secret key, then paste it above.",
                        }
                      : llmConfig.cloudVendor === "claude"
                        ? {
                            name: "Anthropic Claude",
                            docsUrl: "https://docs.anthropic.com/en/api/getting-started",
                            keysUrl: "https://console.anthropic.com/settings/keys",
                            steps: "Open Anthropic Console → Settings → API Keys → Create Key, then paste it above.",
                          }
                        : {
                            name: "Google Gemini",
                            docsUrl: "https://ai.google.dev/gemini-api/docs/api-key",
                            keysUrl: "https://aistudio.google.com/app/apikey",
                            steps: "Open Google AI Studio → Get API key → Create API key, then paste it above.",
                          };
                  return (
                    <div
                      data-testid="how-to-get-api-key-box"
                      className="p-2.5 rounded-md bg-[#0D1015] border border-sky-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="flex items-start gap-1.5 text-[#94A3B8]">
                        <HelpCircle className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-semibold text-[#E2E8F0]">
                            How to get a {vendorGuide.name} API key:{" "}
                          </span>
                          <span>{vendorGuide.steps}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <a
                          href={vendorGuide.docsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="llm-api-docs-link"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/35 text-sky-200 font-medium transition-colors"
                        >
                          <span>API Documentation</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <a
                          href={vendorGuide.keysUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid="llm-get-key-link"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[#E2E8F0] font-medium transition-colors"
                        >
                          <span>Get Key</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  );
                })()}
                {keyStatus && <div className="text-[10px] text-amber-300">{keyStatus}</div>}
              </div>
            )}

            {!isAndroidTarget && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={llmConfig.experimentalUnverified}
                    onChange={(e) => {
                      setLlmConfig({ experimentalUnverified: e.target.checked });
                      useEditorStore.getState().setExperimentalWrites(e.target.checked);
                    }}
                  />
                  <span>Allow UNVERIFIED parameters (Experimental)</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={trainingOptIn}
                    onChange={toggleTrainingOptIn}
                  />
                  <span>Opt-in: log accepted diffs for local LoRA dataset</span>
                </label>
              </div>
            )}
          </section>

          {/* 4. Utility Row: MIDI List, Reset, Language, Version/Firmware */}
          <section className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-4 text-[11px]">
            <div className="space-y-1.5">
              <div className="flex items-center gap-3">
                {!isAndroidTarget && (
                  <button
                    type="button"
                    onClick={() => {
                      toggleProtocolLog();
                      onClose();
                    }}
                    className="text-sky-300 hover:underline font-medium"
                  >
                    MIDI List / Protocol Log
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleReset}
                  className="text-[#94A3B8] hover:text-white flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Settings Reset to Default</span>
                </button>
              </div>
              <div className="text-[#64748B] font-mono">
                Version: TRIDENT TWEAKER 0.1.0-beta (Beta) · Protocol: NUX NME-5 v2.0.1
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="settings-orientation" className="text-[#94A3B8]">
                  Orientation
                </label>
                <select
                  id="settings-orientation"
                  data-testid="settings-orientation-select"
                  value={orientationLock}
                  onChange={(e) =>
                    setOrientationLock(e.target.value as "portrait" | "landscape" | "auto")
                  }
                  className="px-2.5 py-1 rounded bg-[#13161C] border border-white/[0.1] text-xs text-[#F1F5F9]"
                >
                  <option value="portrait">Portrait (Locked)</option>
                  <option value="landscape">Landscape (Locked)</option>
                  <option value="auto">Auto (System)</option>
                </select>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="settings-lang" className="text-[#94A3B8]">
                  {language === "id" ? "Bahasa" : "Language"}
                </label>
                <select
                  id="settings-lang"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value === "id" ? "id" : "en")}
                  className="px-2.5 py-1 rounded bg-[#13161C] border border-white/[0.1] text-xs text-[#F1F5F9]"
                >
                  <option value="en">English</option>
                  <option value="id">Bahasa Indonesia</option>
                </select>
              </div>
            </div>
          </section>

          <section data-testid="about-section" className="p-3.5 rounded-xl bg-[#13161C] border border-white/[0.08] space-y-2 text-[11px] leading-relaxed text-[#94A3B8]">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-semibold text-[#F8FAFC]">
                {language === "id" ? "Tentang TRIDENT TWEAKER" : "About TRIDENT TWEAKER"}
              </h3>
              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-[9px] font-bold tracking-wider text-amber-200">
                BETA
              </span>
              <span className="font-mono text-[#64748B]">v0.1.1-beta</span>
            </div>
            <p>
              <strong className="text-[#CBD5E1]">
                {language === "id" ? "Tujuan aplikasi ini:" : "Why this app exists:"}
              </strong>{" "}
              {language === "id"
                ? "memudahkan gitaris mengedit preset, amp, kabinet, dan efek di NUX Trident langsung dari HP atau tablet lewat USB OTG, tanpa perlu PC di rumah, studio latihan, maupun panggung."
                : "so guitarists can edit presets, amps, cabinets and effects on their NUX Trident straight from a phone or tablet over USB OTG, with no PC needed at home, at rehearsal or on stage."}
            </p>
            <p>
              <strong className="text-[#CBD5E1]">
                {language === "id" ? "Sumber terbuka:" : "Open source:"}
              </strong>{" "}
              {language === "id"
                ? "perangkat lunak gratis dengan lisensi ganda MIT License dan Apache License 2.0."
                : "free software dual-licensed under the MIT License and Apache License 2.0."}
            </p>
            <p>
              <strong className="text-[#CBD5E1]">GitHub:</strong>{" "}
              <a
                href="https://github.com/aferdians12/NUX-Trident-Tweaker"
                target="_blank"
                rel="noopener noreferrer"
                data-testid="about-github-link"
                className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 underline"
              >
                <span>github.com/aferdians12/NUX-Trident-Tweaker</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </p>
            <p>
              <strong className="text-[#CBD5E1]">No association with NUX:</strong> this is an independent community project. It is not affiliated with, endorsed by or sponsored by NUX or Cherub Technology Co., Ltd.
            </p>
            <p>
              <strong className="text-[#CBD5E1]">Brand disclaimer:</strong> all product, amplifier, cabinet, effect and brand names are trademarks of their respective owners. They are used only to identify the hardware models emulated by the unit.
            </p>
            <p className="text-[#64748B]">This is beta software. Back up your presets before saving to the device.</p>
          </section>
          <p className="text-[10px] text-[#64748B]">
            Names identify the hardware each model is based on. Not affiliated with or endorsed by any brand.
          </p>
        </div>

        {/* Footer CANCEL / OK */}
        <div className="px-5 py-3 border-t border-white/[0.08] bg-[#14171E] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded border border-white/[0.12] bg-[#1F242E] hover:bg-[#2A303D] text-xs font-medium text-[#CBD5E1]"
          >
            CANCEL
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-1.5 rounded bg-[#2B72C6] hover:bg-[#3582DE] text-xs font-semibold text-white"
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
};
