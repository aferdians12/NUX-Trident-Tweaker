import React, { useRef, useState } from "react";
import {
  Upload,
  Wand2,
  AlertTriangle,
  CheckCircle2,
  Send,
  Sliders,
  Info,
  Activity,
  AudioWaveform,
} from "lucide-react";
import {
  analyzeAudioBuffer,
  AudioAnalysisReport,
  decodeAudioFile,
  generateSyntheticDemoClip,
} from "@analysis/index";
import { generatePresetFromAnalysis, ToneMatchResult } from "@matching/index";
import { BLOCK_CATALOG } from "@core/index";
import { useEditorStore } from "@ui/store/useEditorStore";
import { GuitarGateBar } from "./GuitarGateBar";
import { useGuitarStore } from "../state/guitarStore";
import { applyGuitarCompensation } from "../../matching/guitar/compensate";

export const ToneMatchPanel: React.FC = () => {
  const { activeSlot, connected, readOnly, requestExternalPresetApply } = useEditorStore();
  const { activeGuitar, applyCompensation } = useGuitarStore();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progressStage, setProgressStage] = useState("");
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<AudioAnalysisReport | null>(null);
  const [match, setMatch] = useState<ToneMatchResult | null>(null);

  const runAnalysis = async (samples: Float32Array, sampleRate: number, fileName: string) => {
    setBusy(true);
    setError(null);
    setProgressStage("Starting analysis...");
    setProgressPct(10);

    try {
      const analysisReport = await analyzeAudioBuffer(samples, sampleRate, {
        fileName,
        onProgress: (stage, pct) => {
          setProgressStage(stage);
          setProgressPct(pct);
        },
      });
      setProgressStage("Generating NUX Trident preset...");
      setProgressPct(95);
      const result = generatePresetFromAnalysis(analysisReport, activeSlot);
      if (applyCompensation) {
        const comp = applyGuitarCompensation(result.preset, activeGuitar.profile);
        result.preset = comp.preset;
        for (const adj of comp.compensation.adjustments) {
          result.reasons.push({
            block: adj.block as ToneMatchResult["reasons"][number]["block"],
            parameter: adj.paramLabel,
            value: `${adj.oldVal} → ${adj.newVal}`,
            reason: adj.reason,
            confidence: "low",
          });
        }
      }
      setReport(analysisReport);
      setMatch(result);
      setProgressStage("Ready");
      setProgressPct(100);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Audio analysis failed");
    } finally {
      setBusy(false);
    }
  };

  const handleFile = async (file: File) => {
    setBusy(true);
    setError(null);
    setProgressStage(`Decoding ${file.name}...`);
    setProgressPct(5);
    try {
      const decoded = await decodeAudioFile(file);
      await runAnalysis(decoded.samples, decoded.sampleRate, file.name);
    } catch (err) {
      setBusy(false);
      setError(
        err instanceof Error
          ? `Could not decode "${file.name}": ${err.message}`
          : "Unsupported or corrupted audio file"
      );
    }
  };

  const handleRunDemo = async () => {
    const demo = generateSyntheticDemoClip(44100);
    await runAnalysis(demo.samples, demo.sampleRate, "Demo_Rock_Crunch_360ms.wav");
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  };

  return (
    <main className="flex-1 overflow-y-auto bg-[#111419] p-5">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header + Honest Approximation Notice */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-[#F8FAFC]">Reference Tone Match</h1>
            <p className="text-xs text-[#8E98A8]">
              Drop a reference guitar clip (WAV, MP3, FLAC, M4A) to analyze spectral, dynamic, and
              time-based features and generate a starting NUX Trident preset.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleRunDemo}
            className="px-3 py-1.5 rounded-md bg-[#1E242E] hover:bg-[#283140] border border-[#323C4D] text-xs font-medium text-amber-300 flex items-center gap-1.5 disabled:opacity-50"
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>Analyze Demo Guitar Clip</span>
          </button>
        </div>

        <GuitarGateBar contextLabel="Tone Match" />

        {/* Drop Zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`rounded-xl border-2 border-dashed p-6 transition-colors flex flex-col sm:flex-row items-center justify-between gap-4 ${
            dragging
              ? "border-amber-400 bg-amber-500/10"
              : "border-[#2B3340] bg-[#161A22] hover:border-[#3D485A]"
          }`}
        >
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-lg bg-amber-500/12 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-medium text-[#F1F5F9]">
                Drag and drop reference audio here
              </div>
              <div className="text-xs text-[#8E98A8]">
                Supports WAV, MP3, FLAC, M4A · Processed locally in browser (&lt; 15s)
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-[#111419] text-xs font-semibold shrink-0 disabled:opacity-50"
          >
            Choose Audio File
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".wav,.mp3,.flac,.m4a,audio/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) handleFile(f);
            }}
            className="hidden"
            aria-label="Choose reference audio file"
          />
        </div>

        {/* Progress Bar */}
        {busy && (
          <div className="rounded-lg bg-[#161A22] border border-[#283140] p-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#E6EAF0] font-medium">{progressStage}</span>
              <span className="font-mono text-amber-400 tabular-nums">{progressPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-[#101318] overflow-hidden">
              <div
                className="h-full bg-amber-400 transition-all duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-lg bg-rose-500/12 border border-rose-500/35 px-4 py-3 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        {/* Results Screen */}
        {report && match && (
          <div className="space-y-5">
            {/* Honesty Banner + Action Buttons */}
            <div className="rounded-xl bg-[#181C24] border border-[#2A3240] p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div>
                  <div className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                    <span>Generated Preset: {match.preset.name}</span>
                    <span className="text-[11px] font-mono text-[#8E98A8]">
                      ({report.durationSec}s analyzed in {report.analysisTimeMs} ms)
                    </span>
                  </div>
                  <div className="text-xs text-[#94A3B8] mt-0.5 flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>{match.honestyDisclaimer}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    requestExternalPresetApply({
                      preset: match.preset,
                      sourceLabel: "Tone Match",
                      writeToDevice: false,
                    })
                  }
                  className="px-3 py-2 rounded-md bg-[#232A36] hover:bg-[#2C3545] border border-[#364152] text-xs font-semibold text-[#F1F5F9] flex items-center gap-1.5"
                >
                  <Sliders className="w-3.5 h-3.5 text-amber-400" />
                  <span>Apply to Editor</span>
                </button>
                <button
                  type="button"
                  disabled={!connected || readOnly}
                  title={
                    readOnly
                      ? "Hardware is in Phase A Read-Only mode"
                      : "Apply preset and save to active slot (auto-backs up previous slot first)"
                  }
                  onClick={() =>
                    requestExternalPresetApply({
                      preset: match.preset,
                      sourceLabel: "Tone Match",
                      writeToDevice: true,
                    })
                  }
                  className="px-3.5 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-[#111419] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send to Device (Backup)</span>
                </button>
              </div>
            </div>

            {/* Warnings */}
            {match.warnings.length > 0 && (
              <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-4 py-3 space-y-1">
                {match.warnings.map((w, i) => (
                  <div key={i} className="text-xs text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Waveform & 1/3-Octave Spectrum Previews */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Waveform */}
              <div className="rounded-xl bg-[#161A22] border border-[#262E3B] p-4">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-[#E6EAF0] flex items-center gap-1.5">
                    <AudioWaveform className="w-3.5 h-3.5 text-amber-400" />
                    Waveform ({report.fileName})
                  </span>
                  <span className="text-[11px] font-mono text-[#8E98A8]">
                    {report.sampleRate} Hz · {report.durationSec}s
                  </span>
                </div>
                <svg viewBox="0 0 480 96" className="w-full h-24 bg-[#101318] rounded border border-[#222935]">
                  <line x1="0" y1="48" x2="480" y2="48" stroke="#232A36" strokeWidth="1" />
                  {report.waveformPeaks.map((p, i) => {
                    const x = (i / Math.max(1, report.waveformPeaks.length)) * 480;
                    const h = Math.max(2, p * 42);
                    return (
                      <line
                        key={i}
                        x1={x}
                        y1={48 - h}
                        x2={x}
                        y2={48 + h}
                        stroke="#F59E0B"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      />
                    );
                  })}
                </svg>
              </div>

              {/* 1/3-Octave LTAS Spectrum */}
              <div className="rounded-xl bg-[#161A22] border border-[#262E3B] p-4">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-[#E6EAF0] flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-sky-400" />
                    1/3-Octave LTAS Spectrum
                  </span>
                  <span className="text-[11px] font-mono text-[#8E98A8]">
                    Centroid {report.spectrum.spectralCentroidHz} Hz · Rolloff{" "}
                    {report.spectrum.spectralRolloffHz} Hz
                  </span>
                </div>
                <svg viewBox="0 0 480 96" className="w-full h-24 bg-[#101318] rounded border border-[#222935]">
                  {report.spectrum.thirdOctaveBands.map((b, i) => {
                    const w = 460 / report.spectrum.thirdOctaveBands.length;
                    const x = 10 + i * w;
                    const norm = Math.min(1, Math.max(0.05, (b.relativeDb + 24) / 40));
                    const barH = norm * 68;
                    return (
                      <g key={b.centerHz}>
                        <rect
                          x={x + 1.5}
                          y={78 - barH}
                          width={Math.max(4, w - 3)}
                          height={barH}
                          rx="1.5"
                          fill="#38BDF8"
                          fillOpacity="0.82"
                        />
                        {i % 4 === 0 && (
                          <text
                            x={x + w / 2}
                            y="91"
                            textAnchor="middle"
                            fontSize="8"
                            fill="#64748B"
                            fontFamily="monospace"
                          >
                            {b.label}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>

            {/* Feature Metrics Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="rounded-lg bg-[#161A22] border border-[#262E3B] p-3">
                <div className="text-[11px] text-[#8E98A8]">Gain / Dynamics</div>
                <div className="text-sm font-semibold text-amber-300 capitalize mt-0.5">
                  {report.gain.category}
                </div>
                <div className="text-[11px] font-mono text-[#94A3B8] mt-1">
                  Crest {report.gain.crestFactorDb} dB · Harm {report.gain.harmonicRatio}
                </div>
              </div>

              <div className="rounded-lg bg-[#161A22] border border-[#262E3B] p-3">
                <div className="text-[11px] text-[#8E98A8]">Spectral Tilt</div>
                <div className="text-sm font-semibold text-sky-300 font-mono mt-0.5">
                  {report.spectrum.spectralTiltDbPerOct} dB/oct
                </div>
                <div className="text-[11px] font-mono text-[#94A3B8] mt-1">
                  Centroid {report.spectrum.spectralCentroidHz} Hz
                </div>
              </div>

              <div className="rounded-lg bg-[#161A22] border border-[#262E3B] p-3">
                <div className="text-[11px] text-[#8E98A8]">Reverb (RT60)</div>
                <div className="text-sm font-semibold text-violet-300 font-mono mt-0.5">
                  {report.reverb.detected ? `${report.reverb.rt60Sec} s` : "Dry"}
                </div>
                <div className="text-[11px] font-mono text-[#94A3B8] mt-1">
                  Wet {Math.round(report.reverb.wetness * 100)}%
                </div>
              </div>

              <div className="rounded-lg bg-[#161A22] border border-[#262E3B] p-3">
                <div className="text-[11px] text-[#8E98A8]">Delay & Modulation</div>
                <div className="text-sm font-semibold text-emerald-300 font-mono mt-0.5">
                  {report.delay.detected ? `${report.delay.tapTimeMs} ms` : "No Delay"}
                </div>
                <div className="text-[11px] font-mono text-[#94A3B8] mt-1">
                  Mod: {report.modulation.detected ? report.modulation.type : "None"}
                </div>
              </div>
            </div>

            {/* Why These Settings Panel */}
            <div className="rounded-xl bg-[#161A22] border border-[#262E3B] p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>Why these settings</span>
                </h2>
                <span className="text-[11px] text-[#8E98A8]">
                  Amp: {BLOCK_CATALOG.AMP.models.find((m) => m.id === match.preset.blocks.AMP.modelId)?.name} · Cab:{" "}
                  {BLOCK_CATALOG.CAB.models.find((m) => m.id === match.preset.blocks.CAB.modelId)?.name}
                </span>
              </div>

              <div className="divide-y divide-[#222935]">
                {match.reasons.map((r, i) => (
                  <div key={i} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-[200px]">
                      <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#232A36] text-amber-300">
                        {r.block}
                      </span>
                      <span className="font-medium text-[#E6EAF0]">{r.parameter}</span>
                      <span className="font-mono text-sky-300">{r.value}</span>
                    </div>
                    <div className="text-[#94A3B8] flex-1">{r.reason}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </main>
  );
};
