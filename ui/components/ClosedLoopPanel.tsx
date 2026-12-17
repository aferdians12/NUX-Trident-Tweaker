import React, { useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Gauge,
  Info,
  Play,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Star,
  Upload,
} from "lucide-react";
import {
  applyValidatedParam,
  clonePreset,
  Preset,
} from "@core/index";
import {
  AudioIOAdapter,
  CalibrationResult,
  generateTestSignal,
  MockAudioSimulator,
  simulateTridentPresetAudio,
  TestSignalKind,
  WebAudioTridentIO,
} from "@device/index";
import {
  CLOSED_LOOP_BANDS_HZ,
  decodeAudioFile,
} from "@analysis/index";
import {
  ClosedLoopResult,
  HARD_MAX_AMP_OUTPUT,
  HARD_MAX_PATCH_LEVEL,
  IterationRecord,
  OptimizerStrategy,
  runClosedLoopToneMatch,
  SafeParameterGroups,
} from "@matching/index";
import { useEditorStore } from "@ui/store/useEditorStore";
import { GuitarGateBar } from "./GuitarGateBar";

type BuiltInTargetId = "warm-blues" | "scooped-metal" | "bright-clean" | "uploaded";

const BUILT_IN_TARGETS: Array<{
  id: Exclude<BuiltInTargetId, "uploaded">;
  label: string;
  description: string;
  eqCurve: [number, number, number, number, number, number, number];
  ampGain: number;
  ampBass: number;
  ampMid: number;
  ampTreble: number;
}> = [
  {
    id: "warm-blues",
    label: "Warm Blues Mid-Push",
    description: "Mid-forward 400–800 Hz push, smooth highs, medium breakup",
    eqCurve: [54, 62, 74, 72, 58, 42, 36],
    ampGain: 58,
    ampBass: 55,
    ampMid: 72,
    ampTreble: 46,
  },
  {
    id: "scooped-metal",
    label: "Scooped Modern High-Gain",
    description: "Tight lows, scooped 800 Hz mids, aggressive upper-mid bite",
    eqCurve: [68, 56, 36, 26, 62, 76, 68],
    ampGain: 82,
    ampBass: 68,
    ampMid: 28,
    ampTreble: 74,
  },
  {
    id: "bright-clean",
    label: "Bright Sparkling Clean",
    description: "Clean headroom, gentle low-cut, glassy 3.2–6.4 kHz chime",
    eqCurve: [38, 44, 50, 54, 66, 78, 82],
    ampGain: 22,
    ampBass: 44,
    ampMid: 52,
    ampTreble: 76,
  },
];

function buildSimulatedTargetAudio(
  basePreset: Preset,
  testSignal: Float32Array,
  targetId: Exclude<BuiltInTargetId, "uploaded">,
  sampleRate: number
): Float32Array {
  const cfg = BUILT_IN_TARGETS.find((t) => t.id === targetId) ?? BUILT_IN_TARGETS[0];
  const targetPreset = clonePreset(basePreset);
  targetPreset.blocks.EQ.enabled = true;
  cfg.eqCurve.forEach((val, idx) => {
    const key = `knob${idx + 1}`;
    if (key in targetPreset.blocks.EQ.params) {
      targetPreset.blocks.EQ = applyValidatedParam(targetPreset.blocks.EQ, key, val).nextBlock;
    }
  });
  const ampParams = targetPreset.blocks.AMP.params;
  if ("knob1" in ampParams) {
    targetPreset.blocks.AMP = applyValidatedParam(targetPreset.blocks.AMP, "knob1", cfg.ampGain).nextBlock;
  }
  if ("knob3" in ampParams) {
    targetPreset.blocks.AMP = applyValidatedParam(targetPreset.blocks.AMP, "knob3", cfg.ampBass).nextBlock;
  }
  if ("knob4" in ampParams) {
    targetPreset.blocks.AMP = applyValidatedParam(targetPreset.blocks.AMP, "knob4", cfg.ampMid).nextBlock;
  }
  if ("knob5" in ampParams) {
    targetPreset.blocks.AMP = applyValidatedParam(targetPreset.blocks.AMP, "knob5", cfg.ampTreble).nextBlock;
  }
  return simulateTridentPresetAudio(testSignal, targetPreset, sampleRate);
}

const SpectrumOverlaySvg: React.FC<{
  targetBandsDb: number[] | null;
  currentBandsDb: number[] | null;
}> = ({ targetBandsDb, currentBandsDb }) => {
  const width = 760;
  const height = 210;
  const padL = 42;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allVals = [
    ...(targetBandsDb ?? []),
    ...(currentBandsDb ?? []),
  ].filter((v) => Number.isFinite(v));

  const maxDb = allVals.length > 0 ? Math.max(...allVals, -20) + 4 : -10;
  const minDb = allVals.length > 0 ? Math.max(-100, Math.min(...allVals, -75) - 4) : -85;
  const span = Math.max(12, maxDb - minDb);

  const toPoints = (bands: number[]) =>
    bands
      .map((db, idx) => {
        const x = padL + (idx / Math.max(1, bands.length - 1)) * plotW;
        const clamped = Math.max(minDb, Math.min(maxDb, db));
        const y = padT + ((maxDb - clamped) / span) * plotH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

  const labelIndices = [0, 3, 6, 9, 12, 15, 18, 22];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-52 bg-[#0D1016] rounded-md border border-[#232A36]"
      role="img"
      aria-label="Live Target vs Current 1/3-Octave Spectrum Overlay"
    >
      {/* Horizontal dB gridlines */}
      {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
        const y = padT + frac * plotH;
        const dbVal = Math.round(maxDb - frac * span);
        return (
          <g key={frac}>
            <line
              x1={padL}
              y1={y}
              x2={width - padR}
              y2={y}
              stroke="#1E2532"
              strokeWidth="1"
            />
            <text
              x={padL - 6}
              y={y + 3}
              textAnchor="end"
              fill="#64748B"
              fontSize="10"
              fontFamily="monospace"
            >
              {dbVal}
            </text>
          </g>
        );
      })}

      {/* Frequency labels */}
      {labelIndices.map((idx) => {
        const hz = CLOSED_LOOP_BANDS_HZ[idx];
        const x = padL + (idx / (CLOSED_LOOP_BANDS_HZ.length - 1)) * plotW;
        const label = hz >= 1000 ? `${hz / 1000}k` : `${hz}`;
        return (
          <g key={hz}>
            <line
              x1={x}
              y1={padT}
              x2={x}
              y2={height - padB}
              stroke="#19202B"
              strokeWidth="1"
            />
            <text
              x={x}
              y={height - 10}
              textAnchor="middle"
              fill="#7C8798"
              fontSize="10"
              fontFamily="monospace"
            >
              {label}
            </text>
          </g>
        );
      })}

      {/* Target curve (cyan dashed) */}
      {targetBandsDb && targetBandsDb.length > 0 && (
        <polyline
          fill="none"
          stroke="#38BDF8"
          strokeWidth="2.2"
          strokeDasharray="6 4"
          points={toPoints(targetBandsDb)}
        />
      )}

      {/* Current/Best curve (amber solid) */}
      {currentBandsDb && currentBandsDb.length > 0 && (
        <polyline
          fill="none"
          stroke="#F59E0B"
          strokeWidth="2.4"
          points={toPoints(currentBandsDb)}
        />
      )}

      {!targetBandsDb && !currentBandsDb && (
        <text
          x={width / 2}
          y={height / 2}
          textAnchor="middle"
          fill="#64748B"
          fontSize="12"
        >
          Click "Start Closed-Loop" to capture and overlay live 1/3-octave spectra
        </text>
      )}
    </svg>
  );
};

export const ClosedLoopPanel: React.FC = () => {
  const {
    adapter,
    deviceMode,
    readOnly,
    activePreset,
    applyGeneratedPreset,
  } = useEditorStore();

  const [targetId, setTargetId] = useState<BuiltInTargetId>("warm-blues");
  const [uploadedTarget, setUploadedTarget] = useState<{
    name: string;
    samples: Float32Array;
    sampleRate: number;
  } | null>(null);
  const [testSignalKind, setTestSignalKind] = useState<TestSignalKind>("di-riff");
  const [livePlayMode, setLivePlayMode] = useState(false);

  const [strategy, setStrategy] = useState<OptimizerStrategy>("bayesian");
  const [maxIterations, setMaxIterations] = useState(12);
  const [groups, setGroups] = useState<SafeParameterGroups>({
    ampTone: true,
    eq: true,
    cab: true,
    reverb: true,
  });

  const [calibration, setCalibration] = useState<CalibrationResult | null>(null);
  const [calibrating, setCalibrating] = useState(false);
  const [running, setRunning] = useState(false);
  const [iterations, setIterations] = useState<IterationRecord[]>([]);
  const [result, setResult] = useState<ClosedLoopResult | null>(null);
  const [abView, setAbView] = useState<"best" | "original">("best");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const audioIO: AudioIOAdapter = useMemo(
    () => (deviceMode === "mock" ? new MockAudioSimulator(44100) : new WebAudioTridentIO()),
    [deviceMode]
  );

  const latestIter = iterations.length > 0 ? iterations[iterations.length - 1] : null;
  const bestIter = useMemo(() => {
    if (iterations.length === 0) return null;
    return iterations.reduce((best, cur) =>
      cur.combinedDistance < best.combinedDistance ? cur : best
    );
  }, [iterations]);

  const displayedComparison =
    abView === "original" && iterations[0]
      ? iterations[0].comparison
      : bestIter?.comparison ?? latestIter?.comparison ?? null;

  const handleCalibrate = async () => {
    setErrorMsg(null);
    setCalibrating(true);
    try {
      const cal = await audioIO.calibrate(activePreset);
      setCalibration(cal);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setCalibrating(false);
    }
  };

  const handleUploadTarget = async (file: File) => {
    setErrorMsg(null);
    try {
      const decoded = await decodeAudioFile(file);
      // Use first 2.5 seconds for fast closed-loop spectral target
      const maxSamples = Math.min(decoded.samples.length, Math.floor(decoded.sampleRate * 2.5));
      setUploadedTarget({
        name: file.name,
        samples: decoded.samples.slice(0, maxSamples),
        sampleRate: decoded.sampleRate,
      });
      setTargetId("uploaded");
    } catch (err) {
      setErrorMsg(`Failed to decode target audio: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleStart = async () => {
    setErrorMsg(null);
    setResult(null);
    setIterations([]);
    setAbView("best");

    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);

    try {
      const testSignal = generateTestSignal(testSignalKind, audioIO.sampleRate, 1.0);
      const targetAudio =
        targetId === "uploaded" && uploadedTarget
          ? uploadedTarget.samples
          : buildSimulatedTargetAudio(
              activePreset,
              testSignal,
              targetId === "uploaded" ? "warm-blues" : targetId,
              audioIO.sampleRate
            );

      const res = await runClosedLoopToneMatch({
        adapter,
        audioIO,
        initialPreset: activePreset,
        targetAudio,
        testSignal,
        strategy,
        maxIterations,
        groups,
        liveMode: livePlayMode,
        signal: controller.signal,
        onIteration: (rec) => {
          setIterations((prev) => [...prev, rec]);
        },
      });

      setResult(res);
      if (res.status === "aborted-error" || res.status === "aborted-clipping") {
        setErrorMsg(res.reason);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    audioIO.stop();
  };

  const handleToggleAB = async () => {
    if (!result) return;
    const nextView = abView === "best" ? "original" : "best";
    setAbView(nextView);
    const presetToLoad = nextView === "best" ? result.bestPreset : result.originalPreset;
    if (!adapter.readOnly) {
      await adapter.writePreset(presetToLoad.slot, clonePreset(presetToLoad));
    }
  };

  const handleApplyBest = async () => {
    if (!result) return;
    const best = clonePreset(result.bestPreset);
    best.name = `CL:${activePreset.name}`.slice(0, 16);
    await applyGeneratedPreset(best, true);
  };

  const handleRestoreBackup = async () => {
    if (!result) return;
    await applyGeneratedPreset(clonePreset(result.originalPreset), true);
  };

  const improvementDb =
    result && Number.isFinite(result.initialDistance) && Number.isFinite(result.bestDistance)
      ? Math.max(0, result.initialDistance - result.bestDistance)
      : bestIter && iterations[0]
        ? Math.max(0, iterations[0].combinedDistance - bestIter.combinedDistance)
        : 0;

  return (
    <main className="flex-1 min-h-0 overflow-y-auto p-4 md:p-5 bg-[#111419]">
      <div className="max-w-6xl mx-auto space-y-4">
        {/* Header & Honest Disclaimer */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-[#F1F5F9] flex items-center gap-2">
              <Activity className="w-5 h-5 text-emerald-400" />
              <span>Closed-Loop Tone Matching</span>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                LUFS-Normalized LSD + MFCC
              </span>
            </h1>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Iteratively optimizes safe Trident parameters (AMP tone, 7-band EQ, CAB cut, RVB mix) with live spectrum feedback.
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-md bg-[#171C24] border border-[#2A3240] text-[#CBD5E1] flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>
                Safety Caps: Patch &le; {HARD_MAX_PATCH_LEVEL} · AMP Out &le; {HARD_MAX_AMP_OUTPUT} · Clip Abort
              </span>
            </span>
          </div>
        </div>

        {/* Approximation Honesty Banner */}
        <GuitarGateBar contextLabel="Closed-Loop" />

        <div className="px-3.5 py-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex items-center gap-2">
          <Info className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            Closed-loop tone matching minimizes spectral &amp; MFCC distance within safe parameter bounds. It produces an approximation — never an exact clone of a studio recording.
          </span>
        </div>

        {readOnly && (
          <div className="px-3.5 py-2 rounded-lg bg-sky-500/10 border border-sky-500/30 text-xs text-sky-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-sky-400 shrink-0" />
            <span>
              Hardware adapter is in <strong>Read-Only</strong> mode. Switch to <strong>Live Sync</strong> in Settings to run the closed-loop hardware optimizer.
            </span>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="px-3.5 py-2.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center justify-between"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              {errorMsg}
            </span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="underline text-rose-300 hover:text-white ml-3"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Top Control Grid: Audio I/O Calibration + Optimizer Settings */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Card 1: Audio I/O & Calibration */}
          <section className="p-4 rounded-xl bg-[#161B22] border border-[#262E3B] space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F1F5F9] flex items-center gap-2">
                <Gauge className="w-4 h-4 text-sky-400" />
                <span>1. Audio I/O &amp; Level Calibration</span>
              </h2>
              <span className="text-[11px] px-2 py-0.5 rounded bg-[#101318] border border-[#2A3240] text-amber-300">
                {deviceMode === "hardware" ? "Trident USB Audio" : "Offline Audio Preview"}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">
                  Target Reference Tone
                </label>
                <select
                  aria-label="Target Reference Tone"
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value as BuiltInTargetId)}
                  disabled={running}
                  className="w-full px-2.5 py-1.5 rounded-md bg-[#101318] border border-[#2C3545] text-xs text-[#F1F5F9]"
                >
                  {BUILT_IN_TARGETS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                  {uploadedTarget && (
                    <option value="uploaded">Uploaded: {uploadedTarget.name}</option>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">
                  Test Signal
                </label>
                <select
                  aria-label="Test Signal"
                  value={testSignalKind}
                  onChange={(e) => setTestSignalKind(e.target.value as TestSignalKind)}
                  disabled={running}
                  className="w-full px-2.5 py-1.5 rounded-md bg-[#101318] border border-[#2C3545] text-xs text-[#F1F5F9]"
                >
                  <option value="di-riff">Reference DI Guitar Riff</option>
                  <option value="pink-sweep">Broadband Pink Harmonic Sweep</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleCalibrate}
                disabled={calibrating || running}
                className="px-3 py-1.5 rounded-md bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-xs font-medium text-sky-200 transition-colors disabled:opacity-50"
              >
                {calibrating ? "Calibrating..." : "Calibrate Levels"}
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={running}
                className="px-3 py-1.5 rounded-md bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-xs text-[#E2E8F0] flex items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Load Target Audio</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".wav,.mp3,.flac,.m4a,audio/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadTarget(file);
                }}
              />

              <label className="ml-auto flex items-center gap-1.5 text-xs text-[#94A3B8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={livePlayMode}
                  onChange={(e) => setLivePlayMode(e.target.checked)}
                  disabled={running}
                  className="rounded border-[#323C4D]"
                />
                <span>Live Play</span>
              </label>
            </div>

            {calibration && (
              <div
                data-testid="calibration-status"
                className={`px-3 py-2 rounded-md border text-xs flex items-center justify-between ${
                  calibration.passed
                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
                    : "bg-rose-500/10 border-rose-500/35 text-rose-200"
                }`}
              >
                <span className="flex items-center gap-1.5">
                  {calibration.passed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
                  )}
                  <span>{calibration.message}</span>
                </span>
                <span className="font-mono text-[11px] opacity-85">
                  Peak {calibration.metrics.peakDbfs} dBFS
                </span>
              </div>
            )}
          </section>

          {/* Card 2: Optimizer Settings & Run Controls */}
          <section className="p-4 rounded-xl bg-[#161B22] border border-[#262E3B] space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F1F5F9] flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-amber-400" />
                <span>2. Bounded Optimizer &amp; Controls</span>
              </h2>
              <span className="text-[11px] text-[#94A3B8]">
                Auto-backup before iteration 0
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">
                  Optimizer Strategy
                </label>
                <select
                  aria-label="Optimizer Strategy"
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value as OptimizerStrategy)}
                  disabled={running}
                  className="w-full px-2.5 py-1.5 rounded-md bg-[#101318] border border-[#2C3545] text-xs text-[#F1F5F9]"
                >
                  <option value="bayesian">Bayesian (RBF-EI) + Coord Fallback</option>
                  <option value="coordinate">Adaptive Coordinate Descent</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">
                  Max Iterations: <strong className="text-[#F1F5F9]">{maxIterations}</strong>
                </label>
                <input
                  type="range"
                  min={5}
                  max={24}
                  value={maxIterations}
                  onChange={(e) => setMaxIterations(Number(e.target.value))}
                  disabled={running}
                  className="w-full accent-amber-400 mt-1"
                />
              </div>
            </div>

            {/* Safe Parameter Subset Checkboxes */}
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#CBD5E1]">
              {(
                [
                  ["ampTone", "AMP Gain/Tone"],
                  ["eq", "7-Band EQ"],
                  ["cab", "CAB Cut"],
                  ["reverb", "RVB Mix"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={groups[key]}
                    disabled={running}
                    onChange={(e) =>
                      setGroups((g) => ({ ...g, [key]: e.target.checked }))
                    }
                    className="rounded border-[#323C4D]"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {!running ? (
                <button
                  type="button"
                  onClick={handleStart}
                  className="px-3.5 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-[#0B0F14] font-semibold text-xs flex items-center gap-1.5 transition-colors"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Start Closed-Loop</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStop}
                  className="px-3.5 py-1.5 rounded-md bg-rose-500 hover:bg-rose-400 text-white font-semibold text-xs flex items-center gap-1.5 transition-colors"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleToggleAB}
                disabled={!result || running}
                className="px-3 py-1.5 rounded-md bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-xs font-medium text-[#E2E8F0] disabled:opacity-40"
              >
                A/B: {abView === "best" ? "Best Match" : "Original"}
              </button>

              <button
                type="button"
                onClick={handleApplyBest}
                disabled={!result || running}
                className="px-3 py-1.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-xs font-medium text-amber-200 disabled:opacity-40"
              >
                Revert / Apply Best
              </button>

              <button
                type="button"
                onClick={handleRestoreBackup}
                disabled={!result || running}
                className="px-3 py-1.5 rounded-md bg-[#1A202B] hover:bg-[#242C3B] border border-[#323C4D] text-xs text-[#CBD5E1] flex items-center gap-1 disabled:opacity-40"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restore Backup</span>
              </button>
            </div>
          </section>
        </div>

        {/* Live Spectrum Overlay + KPI Row */}
        <section className="p-4 rounded-xl bg-[#161B22] border border-[#262E3B] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F1F5F9]">
              Live Target vs Current Spectrum Overlay (LUFS-Normalized)
            </h2>
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5 text-sky-300">
                <span className="w-4 h-0.5 border-t-2 border-dashed border-sky-400 inline-block" />
                Target Spectrum
              </span>
              <span className="flex items-center gap-1.5 text-amber-300">
                <span className="w-4 h-0.5 bg-amber-400 inline-block" />
                {abView === "original" ? "Original Baseline" : "Best / Current"}
              </span>
            </div>
          </div>

          <SpectrumOverlaySvg
            targetBandsDb={displayedComparison?.targetBandsDb ?? null}
            currentBandsDb={displayedComparison?.currentBandsDb ?? null}
          />

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="p-2.5 rounded-lg bg-[#101318] border border-[#242C38]">
              <div className="text-[11px] text-[#8E98A8]">Best Match</div>
              <div
                data-testid="closed-loop-match-pct"
                className="text-lg font-bold text-emerald-400 font-mono"
              >
                {bestIter ? `${bestIter.matchPercent.toFixed(1)}%` : "—"}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[#101318] border border-[#242C38]">
              <div className="text-[11px] text-[#8E98A8]">LSD (dB)</div>
              <div className="text-lg font-bold text-amber-300 font-mono">
                {displayedComparison ? `${displayedComparison.lsdDb.toFixed(2)}` : "—"}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[#101318] border border-[#242C38]">
              <div className="text-[11px] text-[#8E98A8]">MFCC Dist</div>
              <div className="text-lg font-bold text-sky-300 font-mono">
                {displayedComparison ? `${displayedComparison.mfccDistance.toFixed(2)}` : "—"}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[#101318] border border-[#242C38]">
              <div className="text-[11px] text-[#8E98A8]">Improvement</div>
              <div className="text-lg font-bold text-emerald-300 font-mono">
                {iterations.length > 1 ? `-${improvementDb.toFixed(2)} dB` : "—"}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[#101318] border border-[#242C38]">
              <div className="text-[11px] text-[#8E98A8]">Status</div>
              <div className="text-xs font-medium text-[#E2E8F0] mt-1 truncate">
                {running
                  ? `Running (${iterations.length}/${maxIterations})`
                  : result
                    ? result.status
                    : "Idle"}
              </div>
            </div>
          </div>

          {result && (
            <p className="text-xs text-[#94A3B8]">
              {result.reason}
            </p>
          )}
        </section>

        {/* Iteration Log Table */}
        <section className="p-4 rounded-xl bg-[#161B22] border border-[#262E3B] space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F1F5F9]">
              Iteration Log ({iterations.length})
            </h2>
            <span className="text-[11px] text-[#8E98A8]">
              Starred rows mark new best spectral distance
            </span>
          </div>

          <div className="overflow-x-auto max-h-64 overflow-y-auto border border-[#232A36] rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#101318] text-[#8E98A8] sticky top-0">
                <tr>
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">Step</th>
                  <th className="px-3 py-2">LSD (dB)</th>
                  <th className="px-3 py-2">MFCC</th>
                  <th className="px-3 py-2">Combined</th>
                  <th className="px-3 py-2">Match %</th>
                  <th className="px-3 py-2">Peak</th>
                  <th className="px-3 py-2">Parameter Moves</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2532]">
                {iterations.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-3 py-6 text-center text-[#64748B]">
                      No iterations yet. Calibrate levels and click Start Closed-Loop.
                    </td>
                  </tr>
                ) : (
                  iterations.map((row) => (
                    <tr
                      key={row.iteration}
                      className={row.isNewBest ? "bg-emerald-500/8" : ""}
                    >
                      <td className="px-3 py-1.5 font-mono text-[#CBD5E1] flex items-center gap-1">
                        {row.isNewBest && (
                          <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                        )}
                        {row.iteration}
                      </td>
                      <td className="px-3 py-1.5 text-[#94A3B8]">{row.strategyUsed}</td>
                      <td className="px-3 py-1.5 font-mono text-amber-300">
                        {row.lsdDb.toFixed(2)}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-sky-300">
                        {row.mfccDistance.toFixed(2)}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-[#E2E8F0]">
                        {row.combinedDistance.toFixed(2)}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-emerald-300">
                        {row.matchPercent.toFixed(1)}%
                      </td>
                      <td className="px-3 py-1.5 font-mono text-[#94A3B8]">
                        {row.levels.peakDbfs.toFixed(1)} dB
                      </td>
                      <td className="px-3 py-1.5 text-[#94A3B8] max-w-xs truncate">
                        {row.changedParams.length === 0
                          ? "Baseline"
                          : row.changedParams
                              .slice(0, 3)
                              .map((c) => `${c.label}: ${c.from}→${c.to}`)
                              .join(", ") +
                            (row.changedParams.length > 3
                              ? ` (+${row.changedParams.length - 3})`
                              : "")}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
};
