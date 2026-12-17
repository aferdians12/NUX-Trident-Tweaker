import React, { useEffect, useRef, useState } from "react";
import { X, Upload, Download, Play, Trash2, Edit3, AlertTriangle, CheckCircle2, Disc } from "lucide-react";
import {
  computeIrHash,
  parseWavBuffer,
  prepareIrForDevice,
  sanitizeIrName,
} from "../../core/ir/irProcessor";
import {
  addLocalIrEntry,
  base64ToUint8,
  deleteLocalIrEntry,
  getIrRightsNoticeAccepted,
  loadLocalIrLibrary,
  renameLocalIrEntry,
  setIrRightsNoticeAccepted,
  uint8ToBase64,
  type LocalIrEntry,
} from "../../data/irLibrary";

interface CabIrModalProps {
  open: boolean;
  initialFile?: File | null;
  onClose: () => void;
}

export const CabIrModal: React.FC<CabIrModalProps> = ({ open, initialFile, onClose }) => {
  const [entries, setEntries] = useState<LocalIrEntry[]>(() => loadLocalIrLibrary());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [noticeAccepted, setNoticeAccepted] = useState<boolean>(() => getIrRightsNoticeAccepted());
  const [normalize, setNormalize] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [auditionMode, setAuditionMode] = useState<"ir" | "dry">("ir");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selected = entries.find((e) => e.id === selectedId) ?? entries[0] ?? null;

  const importWavFile = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const parsed = parseWavBuffer(buf);
      const prepared = prepareIrForDevice(parsed, { normalize });
      const cleanName = sanitizeIrName(file.name);
      const entry: LocalIrEntry = {
        id: `${Date.now()}-${prepared.hash.slice(0, 8)}`,
        name: cleanName,
        fileHash: computeIrHash(buf),
        originalFormat: {
          sampleRate: parsed.sampleRate,
          bitDepth: parsed.bitDepth,
          channels: parsed.channels,
          samples: parsed.sampleCountPerChannel,
          durationMs: parsed.durationMs,
          peakDb: parsed.peakDb,
        },
        preparedFormat: {
          sampleRate: prepared.sampleRate,
          bitDepth: prepared.bitDepth,
          channels: prepared.channels,
          samples: prepared.samples.length,
          durationMs: prepared.durationMs,
          peakDb: prepared.peakDb,
          spectrumBins: prepared.spectrumBins,
          hash: prepared.hash,
        },
        preparedWavBase64: uint8ToBase64(prepared.wavBytes),
        tags: [],
        notes: "",
        createdAt: new Date().toISOString(),
      };
      const next = addLocalIrEntry(entry);
      setEntries(next);
      setSelectedId(entry.id);
      setStatusMsg(`Validated & prepared "${cleanName}" (48 kHz / 24-bit / Mono).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to parse WAV file.");
    }
  };

  useEffect(() => {
    if (open && initialFile) {
      void importWavFile(initialFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialFile]);

  if (!open) return null;

  const handleExportPrepared = (entry: LocalIrEntry) => {
    const bytes = base64ToUint8(entry.preparedWavBase64);
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "audio/wav" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${sanitizeIrName(entry.name)}_48k_24b_mono.wav`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setStatusMsg(`Exported "${entry.name}_48k_24b_mono.wav" for the official NUX editor.`);
  };

  const handleAudition = async (entry: LocalIrEntry) => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        setErrorMsg("Web Audio API is unavailable in this environment.");
        return;
      }
      const ctx = new AudioCtx();
      // Synthesize a short DI guitar-like pluck (0.35s)
      const len = Math.floor(ctx.sampleRate * 0.35);
      const dryBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = dryBuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const t = i / ctx.sampleRate;
        const env = Math.exp(-t * 9);
        ch[i] = env * (0.5 * Math.sin(2 * Math.PI * 196 * t) + 0.3 * Math.sin(2 * Math.PI * 392 * t) + 0.2 * Math.sin(2 * Math.PI * 588 * t));
      }

      const src = ctx.createBufferSource();
      src.buffer = dryBuf;

      if (auditionMode === "ir") {
        const irBytes = base64ToUint8(entry.preparedWavBase64);
        const decodedIr = await ctx.decodeAudioData(irBytes.buffer.slice(0) as ArrayBuffer);
        const conv = ctx.createConvolver();
        conv.buffer = decodedIr;
        src.connect(conv);
        conv.connect(ctx.destination);
      } else {
        src.connect(ctx.destination);
      }
      src.start();
      setStatusMsg(`Playing ${auditionMode === "ir" ? "IR-processed" : "Dry"} in-app preview (no device writes).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Audio preview failed.");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Impulse Response Library & Prepare"
      data-testid="cab-ir-modal"
      className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-3xl max-h-[88vh] overflow-y-auto rounded-t-2xl sm:rounded-xl border border-white/15 bg-[#11151E] p-5 space-y-4 text-slate-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <Disc className="w-4 h-4 text-amber-400" />
            <div>
              <h3 className="text-sm font-semibold">Load IR — Local Library, Prepare & Export</h3>
              <p className="text-[11px] text-slate-400">
                Validates WAV, prepares 48 kHz Mono 24-bit copies, and exports for the official NUX editor
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close IR modal"
            className="p-1.5 rounded hover:bg-white/10 text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* One-time Rights Notice */}
        {!noticeAccepted && (
          <div
            data-testid="ir-rights-notice"
            className="px-3 py-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 flex items-center justify-between gap-3 text-xs text-amber-100"
          >
            <span>Only use IRs you have the right to use. Files stay locally in your library.</span>
            <button
              type="button"
              onClick={() => {
                setIrRightsNoticeAccepted(true);
                setNoticeAccepted(true);
              }}
              className="px-2.5 py-1 rounded bg-amber-500 text-black font-semibold shrink-0"
            >
              Understood
            </button>
          </div>
        )}

        {/* UNVERIFIED Hardware Upload Banner + Capture Task */}
        <div
          data-testid="ir-upload-unverified-banner"
          className="px-3 py-2.5 rounded-lg border border-rose-500/35 bg-rose-500/10 text-xs text-rose-100 space-y-1"
        >
          <div className="font-semibold flex items-center gap-1.5 text-rose-200">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>Direct Hardware IR Upload (`0x10` / `0x6A`) is UNVERIFIED — Prepare & Export Mode</span>
          </div>
          <p className="text-[11px] opacity-90">
            Exact 4-byte chunk framing and the 1,200 B trailer are not yet confirmed. Use{" "}
            <strong>Prepare &amp; Export</strong> below to save a clean `.wav` for the official NUX editor.
          </p>
          <p className="text-[11px] font-mono text-rose-200/85">
            Capture task: In the official NUX editor, load a .wav IR into User IR slot 1, rename it, then delete it; export the MIDI/USB capture + a .tridentpatch.
          </p>
          <p className="text-[10px] text-slate-300">
            Backup scope: Preset backups cover parameters &amp; IR name/flag (`0x09`); custom IR audio (`0x10`) is not covered until verified.
          </p>
        </div>

        {/* Import Dropzone + Controls */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) void importWavFile(f);
          }}
          className="p-4 rounded-lg border border-dashed border-white/20 bg-black/35 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="space-y-1">
            <div className="text-xs font-medium text-slate-200">Drop a `.wav` IR file here or import from disk</div>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={normalize}
                onChange={(e) => setNormalize(e.target.checked)}
                className="accent-amber-400"
              />
              <span>Peak-normalize prepared copy to -1 dBFS</span>
            </label>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".wav,audio/wav"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importWavFile(f);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              data-testid="ir-import-btn"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-amber-500 text-black font-semibold text-xs hover:bg-amber-400"
            >
              <Upload className="w-3.5 h-3.5" />
              Import .wav
            </button>
          </div>
        </div>

        {errorMsg && (
          <div data-testid="ir-error-msg" className="px-3 py-2 rounded bg-rose-500/20 border border-rose-500/40 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
        {statusMsg && (
          <div data-testid="ir-status-msg" className="px-3 py-2 rounded bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-200 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {/* Library + Inspector */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Left: Library list */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-300">
              Local IR Library ({entries.length})
            </div>
            {entries.length === 0 ? (
              <div className="p-4 rounded-lg border border-white/10 bg-black/25 text-xs text-slate-400">
                No IRs imported yet. Drop a `.wav` file above to validate and prepare it.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                {entries.map((entry) => {
                  const active = selected?.id === entry.id;
                  return (
                    <div
                      key={entry.id}
                      onClick={() => setSelectedId(entry.id)}
                      className={`p-2.5 rounded-lg border cursor-pointer transition-colors ${
                        active
                          ? "bg-amber-500/15 border-amber-400/50"
                          : "bg-white/[0.03] border-white/10 hover:border-white/25"
                      }`}
                    >
                      {editingId === entry.id ? (
                        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="text"
                            maxLength={32}
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            className="flex-1 px-2 py-1 rounded bg-black/60 border border-white/20 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              setEntries(renameLocalIrEntry(entry.id, renameDraft));
                              setEditingId(null);
                            }}
                            className="px-2 py-1 rounded bg-emerald-500 text-black text-[11px] font-semibold"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">{entry.name}</div>
                            <div className="text-[10px] font-mono text-slate-400">
                              {entry.originalFormat.sampleRate / 1000}kHz · {entry.originalFormat.bitDepth}b ·{" "}
                              {entry.originalFormat.channels === 2 ? "Stereo" : "Mono"} → 48k Mono
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              aria-label={`Rename ${entry.name}`}
                              onClick={() => {
                                setEditingId(entry.id);
                                setRenameDraft(entry.name);
                              }}
                              className="p-1 rounded hover:bg-white/10 text-slate-300"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${entry.name}`}
                              onClick={() => {
                                setEntries(deleteLocalIrEntry(entry.id));
                                if (selectedId === entry.id) setSelectedId(null);
                              }}
                              className="p-1 rounded hover:bg-rose-500/20 text-rose-300"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Before/After, Spectrum Preview, A/B & Export */}
          <div className="space-y-3">
            {selected ? (
              <div className="p-3 rounded-lg border border-white/10 bg-black/35 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">{selected.name}</span>
                  <span className="text-[10px] font-mono text-slate-400">#{selected.preparedFormat.hash.slice(0, 8)}</span>
                </div>

                {/* Before / After Stats */}
                <div className="grid grid-cols-2 gap-2 text-[10px] font-mono">
                  <div className="p-2 rounded bg-white/[0.03] border border-white/[0.07]">
                    <div className="text-slate-400 mb-0.5">Original</div>
                    <div>{selected.originalFormat.sampleRate} Hz · {selected.originalFormat.bitDepth}-bit</div>
                    <div>{selected.originalFormat.channels === 2 ? "Stereo" : "Mono"} · {selected.originalFormat.durationMs.toFixed(1)} ms</div>
                    <div>Peak: {selected.originalFormat.peakDb.toFixed(1)} dBFS</div>
                  </div>
                  <div className="p-2 rounded bg-amber-500/10 border border-amber-500/25">
                    <div className="text-amber-300 mb-0.5">Prepared</div>
                    <div>{selected.preparedFormat.sampleRate} Hz · 24-bit</div>
                    <div>Mono · {selected.preparedFormat.durationMs.toFixed(1)} ms</div>
                    <div>Peak: {selected.preparedFormat.peakDb.toFixed(1)} dBFS</div>
                  </div>
                </div>

                {/* 16-Band Spectrum Preview */}
                <div className="space-y-1">
                  <div className="text-[10px] font-mono text-slate-400">Prepared Magnitude Spectrum</div>
                  <div className="h-14 flex items-end gap-1 px-2 py-1.5 rounded bg-black/50 border border-white/10">
                    {selected.preparedFormat.spectrumBins.map((mag, idx) => (
                      <div
                        key={idx}
                        className="flex-1 rounded-t bg-amber-400/80"
                        style={{ height: `${Math.round(mag * 100)}%` }}
                      />
                    ))}
                  </div>
                </div>

                {/* A/B Audition & Prepare/Export */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAuditionMode((m) => (m === "ir" ? "dry" : "ir"))}
                      className="px-2 py-1 rounded border border-white/15 text-[11px] font-mono text-slate-200 hover:bg-white/10"
                    >
                      A/B: {auditionMode === "ir" ? "IR" : "Dry"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleAudition(selected)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-xs"
                    >
                      <Play className="w-3 h-3" />
                      Preview
                    </button>
                  </div>

                  <button
                    type="button"
                    data-testid="ir-export-prepared-btn"
                    onClick={() => handleExportPrepared(selected)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-500 text-black font-semibold text-xs hover:bg-emerald-400"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Prepare &amp; Export .wav
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-lg border border-white/10 bg-black/25 text-xs text-slate-400">
                Select an IR from the library to inspect before/after stats, spectrum, A/B preview, or export.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
