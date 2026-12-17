import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookmarkPlus,
  Cpu,
  ExternalLink,
  Info,
  Play,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Upload,
  Volume2,
} from "lucide-react";
import { PresetLibraryStore } from "@core/index";
import {
  AudioIOAdapter,
  MockAudioSimulator,
  WebAudioTridentIO,
} from "@device/index";
import {
  namHeaderToCatalogModel,
  parseNamFile,
} from "@analysis/index";
import {
  ManualNamImportProvider,
  NamCatalogModel,
  NamGearType,
  Tone3000CatalogProvider,
} from "@research/index";
import {
  matchNamModelToTrident,
  NamMatchResult,
} from "@matching/index";
import { useEditorStore } from "@ui/store/useEditorStore";

function createSyntheticTestNamJson(): string {
  // Deterministic tiny WaveNet JSON synthesized in-memory for Mock Mode testing (no bundled .nam file)
  return JSON.stringify({
    version: "0.5.4",
    architecture: "WaveNet",
    sample_rate: 48000,
    config: {
      activation: "Tanh",
      head_scale: 0.6,
      layers_configs: [
        {
          input_size: 1,
          channels: 8,
          kernel_size: 3,
          dilations: [1, 2, 4, 8],
        },
      ],
    },
    metadata: {
      name: "Synthetic Brit Crunch Capture",
      modeled_by: "Local Mock Generator",
      license: "CC-BY-4.0",
      gear_make: "British 800",
      gear_model: "2203 Full Rig",
      gear_type: "full-rig",
      cab: "4x12 V30",
      genre: "Rock",
      tags: ["wavenet", "crunch", "mock-test"],
      loudness: -17.5,
    },
    weights: [
      0.42, 0.35, -0.18, 0.24, 0.05, 0.2, 0.3,
      -0.25, 0.48, 0.12, -0.04, 0.15, 0.35,
      0.31, -0.22, 0.19, 0.02, 0.25, 0.28,
      -0.14, 0.39, -0.09, 0.01, 0.18, 0.22,
    ],
  });
}

export const NamPanel: React.FC = () => {
  const { adapter, deviceMode, activeSlot, applyGeneratedPreset } = useEditorStore();

  const manualProviderRef = useRef<ManualNamImportProvider | null>(null);
  if (!manualProviderRef.current) manualProviderRef.current = new ManualNamImportProvider();
  const onlineProviderRef = useRef<Tone3000CatalogProvider | null>(null);
  if (!onlineProviderRef.current) onlineProviderRef.current = new Tone3000CatalogProvider();

  const [catalogRevision, setCatalogRevision] = useState(0);
  const [models, setModels] = useState<NamCatalogModel[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [gearFilter, setGearFilter] = useState<NamGearType | "all">("all");
  const [tagFilter, setTagFilter] = useState("");

  const [dragOver, setDragOver] = useState(false);
  const [matching, setMatching] = useState(false);
  const [progressStage, setProgressStage] = useState("");
  const [progressPct, setProgressPct] = useState(0);
  const [matchResult, setMatchResult] = useState<NamMatchResult | null>(null);
  const [auditionPlaying, setAuditionPlaying] = useState<"nam" | "trident" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const audioIO: AudioIOAdapter = useMemo(
    () => (deviceMode === "mock" ? new MockAudioSimulator(48000) : new WebAudioTridentIO()),
    [deviceMode]
  );

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const [localList, onlineList] = await Promise.all([
        manualProviderRef.current!.search({ query, gearType: gearFilter, tag: tagFilter || undefined }),
        onlineProviderRef.current!.search({ query, gearType: gearFilter, tag: tagFilter || undefined }),
      ]);
      if (cancelled) return;
      const merged = [...localList, ...onlineList];
      setModels(merged);
      setSelectedId((prev) =>
        prev && merged.some((m) => m.id === prev) ? prev : merged[0]?.id ?? null
      );
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [query, gearFilter, tagFilter, catalogRevision]);

  const selectedModel = useMemo(
    () => models.find((m) => m.id === selectedId) ?? null,
    [models, selectedId]
  );

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const m of models) for (const t of m.tags) set.add(t);
    return Array.from(set).slice(0, 10);
  }, [models]);

  const importNamText = (jsonText: string, fileName: string) => {
    setErrorMsg(null);
    setNotice(null);
    try {
      const header = parseNamFile(jsonText, fileName);
      const entry = namHeaderToCatalogModel(header, jsonText);
      manualProviderRef.current!.addModel(entry);
      setCatalogRevision((r) => r + 1);
      setSelectedId(entry.id);
      setMatchResult(null);
      setNotice(
        `Imported "${entry.name}" (${entry.architecture} · ${entry.sampleRate} Hz · hash ${entry.fileHash.slice(0, 8)}). Stored locally only.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleFileImport = async (file: File) => {
    const text = await file.text();
    importNamText(text, file.name);
  };

  const handleLoadSyntheticTest = () => {
    importNamText(createSyntheticTestNamJson(), "Synthetic_Brit_Crunch.nam");
  };

  const handleMatchOnTrident = async () => {
    if (!selectedModel) return;
    setErrorMsg(null);
    setNotice(null);
    setMatching(true);
    setProgressPct(5);
    setProgressStage("Initializing NAM offline render...");

    try {
      const res = await matchNamModelToTrident({
        model: selectedModel,
        adapter,
        audioIO,
        targetSlot: activeSlot,
        maxIterations: 8,
        onProgress: (stage, pct) => {
          setProgressStage(stage);
          setProgressPct(pct);
        },
      });
      setMatchResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setMatching(false);
    }
  };

  const stopAudition = () => {
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAuditionPlaying(null);
  };

  const playAudition = (which: "nam" | "trident") => {
    if (!matchResult) return;
    stopAudition();
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      setErrorMsg("Web Audio playback is not available in this browser.");
      return;
    }
    const samples =
      which === "nam" ? matchResult.render.normalizedOutput : matchResult.tridentAudio;
    const ctx = new AudioCtx({ sampleRate: matchResult.render.sampleRate });
    audioCtxRef.current = ctx;
    const buf = ctx.createBuffer(1, samples.length, matchResult.render.sampleRate);
    buf.copyToChannel(new Float32Array(samples), 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.onended = () => {
      setAuditionPlaying(null);
    };
    setAuditionPlaying(which);
    src.start();
  };

  const handleSaveToLibrary = () => {
    if (!matchResult) return;
    const lib = new PresetLibraryStore({ persist: true });
    const entry = lib.savePreset({
      preset: matchResult.preset,
      name: `${matchResult.model.name}`.slice(0, 40),
      tags: ["nam-match", ...matchResult.model.tags.slice(0, 4)],
      notes: `Matched from NAM capture "${matchResult.model.name}" by ${matchResult.model.author} (${matchResult.model.license}). Match: ${matchResult.matchPercent}%, LSD: ${matchResult.lsdDb} dB.`,
      namSource: {
        name: matchResult.model.name,
        author: matchResult.model.author,
        license: matchResult.model.license,
        licenseStatus: matchResult.model.licenseStatus,
        sourceUrl: matchResult.model.sourceUrl,
        fileHash: matchResult.model.fileHash,
        architecture: matchResult.model.architecture,
      },
    });
    setNotice(`Saved "${entry.name}" to Library with NAM creator & license attribution.`);
  };

  return (
    <main className="flex-1 min-h-0 overflow-y-auto p-4 md:p-5 bg-[#111419]">
      <div className="max-w-6xl mx-auto space-y-4">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-[#F1F5F9] flex items-center gap-2">
              <Cpu className="w-5 h-5 text-cyan-400" />
              <span>NAM Catalog &amp; Offline Tone Matching</span>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/35 text-cyan-300">
                NeuralAmpModelerCore (MIT)
              </span>
            </h1>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Import local <code>.nam</code> captures or browse TONE3000 metadata, render offline to reference audio, and approximate the tone on your NUX Trident.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleLoadSyntheticTest}
              className="px-3 py-1.5 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-xs font-medium text-cyan-200 flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Import Synthetic Test .nam</span>
            </button>
          </div>
        </div>

        {/* Honesty & License Policy Banner */}
        <div className="px-3.5 py-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex items-center gap-2">
          <Info className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            NAM is used purely as the rendered audio target — TRIDENT TWEAKER never converts NAM neural weights directly or re-hosts <code>.nam</code> files. Results are the closest achievable Trident approximation.
          </span>
        </div>

        {notice && (
          <div className="px-3.5 py-2 rounded-lg bg-emerald-500/12 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="underline">
              Dismiss
            </button>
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
            <button type="button" onClick={() => setErrorMsg(null)} className="underline ml-3">
              Dismiss
            </button>
          </div>
        )}

        {/* Drag & Drop Local .nam Import Zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const file = e.dataTransfer.files?.[0];
            if (file) void handleFileImport(file);
          }}
          className={`p-4 rounded-xl border-2 border-dashed transition-colors flex flex-wrap items-center justify-between gap-3 ${
            dragOver
              ? "border-cyan-400 bg-cyan-500/10"
              : "border-[#2B3444] bg-[#161B22]"
          }`}
        >
          <div className="flex items-center gap-3">
            <Upload className="w-5 h-5 text-cyan-400 shrink-0" />
            <div>
              <div className="text-sm font-medium text-[#F1F5F9]">
                Drag &amp; drop a local <code>.nam</code> file here (100% offline, never uploaded)
              </div>
              <div className="text-xs text-[#8E98A8]">
                Supports WaveNet, LSTM, and Linear NAM JSON captures. License &amp; metadata are parsed automatically.
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-3 py-1.5 rounded-md bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-xs font-medium text-[#E2E8F0]"
          >
            Browse .nam File
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".nam,.json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFileImport(file);
            }}
          />
        </div>

        {/* Main 2-Column Workspace: Catalog List + Model Detail & Match Results */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Catalog Search & List */}
          <section className="lg:col-span-5 p-4 rounded-xl bg-[#161B22] border border-[#262E3B] space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F1F5F9]">
                NAM Catalog ({models.length})
              </h2>
              <span className="text-[11px] text-[#8E98A8]">Local + TONE3000 Metadata</span>
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  aria-label="Search NAM catalog"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search amp, cab, author, genre..."
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-md bg-[#101318] border border-[#2C3545] text-xs text-[#F1F5F9]"
                />
              </div>
              <select
                aria-label="Filter by gear type"
                value={gearFilter}
                onChange={(e) => setGearFilter(e.target.value as NamGearType | "all")}
                className="px-2 py-1.5 rounded-md bg-[#101318] border border-[#2C3545] text-xs text-[#F1F5F9]"
              >
                <option value="all">All Gear</option>
                <option value="full-rig">Full Rig</option>
                <option value="amp">Amp Only</option>
                <option value="pedal">Pedal</option>
                <option value="preamp">Preamp</option>
              </select>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {allTags.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTagFilter((cur) => (cur === t ? "" : t))}
                  className={`px-2 py-0.5 rounded-full text-[11px] border ${
                    tagFilter === t
                      ? "bg-cyan-500/20 border-cyan-500/40 text-cyan-200"
                      : "bg-[#101318] border-[#262E3B] text-[#8E98A8] hover:text-white"
                  }`}
                >
                  #{t}
                </button>
              ))}
            </div>

            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {models.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(m.id);
                    setMatchResult(null);
                  }}
                  data-testid="nam-catalog-item"
                  className={`w-full text-left p-3 rounded-lg border transition-colors ${
                    selectedId === m.id
                      ? "bg-cyan-500/12 border-cyan-500/45"
                      : "bg-[#101318] border-[#232A36] hover:border-[#354054]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-semibold text-[#F1F5F9]">{m.name}</div>
                    <span
                      className={`shrink-0 text-[10px] px-1.5 py-0.5 rounded font-medium ${
                        m.localNamJson
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-slate-700 text-slate-300"
                      }`}
                    >
                      {m.localNamJson ? "Local .nam" : "Metadata"}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#94A3B8] mt-0.5">
                    by {m.author} · {m.architecture} {m.modelSize ? `(${m.modelSize})` : ""} ·{" "}
                    {m.gearType}
                  </div>
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded border ${
                        m.licenseStatus === "permissive"
                          ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                          : m.licenseStatus === "restrictive"
                            ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
                            : "bg-rose-500/10 border-rose-500/35 text-rose-300"
                      }`}
                    >
                      {m.license}
                    </span>
                    {m.genre && (
                      <span className="text-[10px] text-[#8E98A8]">{m.genre}</span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* Right: Selected Model Detail + Render & Match Panel */}
          <section className="lg:col-span-7 p-4 rounded-xl bg-[#161B22] border border-[#262E3B] space-y-4">
            {!selectedModel ? (
              <div className="p-8 text-center text-xs text-[#64748B]">
                Select a NAM model from the catalog or drop a local <code>.nam</code> file.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold text-[#F1F5F9]">
                      {selectedModel.name}
                    </h2>
                    <div className="text-xs text-[#94A3B8] mt-0.5">
                      Author: <strong className="text-[#E2E8F0]">{selectedModel.author}</strong> ·{" "}
                      {selectedModel.architecture}{" "}
                      {selectedModel.modelSize ? `(${selectedModel.modelSize})` : ""} ·{" "}
                      {selectedModel.sampleRate} Hz · Hash{" "}
                      <code className="text-[11px] text-cyan-300">
                        {selectedModel.fileHash.slice(0, 10)}
                      </code>
                    </div>
                  </div>

                  {selectedModel.sourceUrl && (
                    <a
                      href={selectedModel.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-2.5 py-1 rounded bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-xs text-sky-300 flex items-center gap-1"
                    >
                      <span>Source Page</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>

                {/* License Status Card */}
                <div
                  data-testid="nam-license-banner"
                  className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                    selectedModel.licenseStatus === "permissive"
                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
                      : selectedModel.licenseStatus === "restrictive"
                        ? "bg-amber-500/12 border-amber-500/35 text-amber-200"
                        : "bg-rose-500/12 border-rose-500/35 text-rose-200"
                  }`}
                >
                  {selectedModel.licenseStatus === "permissive" ? (
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="font-semibold">License: {selectedModel.license}</div>
                    {selectedModel.licenseWarning && (
                      <div className="mt-0.5 opacity-90">{selectedModel.licenseWarning}</div>
                    )}
                  </div>
                </div>

                {/* Match Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleMatchOnTrident()}
                    disabled={matching || !selectedModel.localNamJson}
                    className="px-4 py-2 rounded-md bg-cyan-500 hover:bg-cyan-400 text-[#0B0F14] font-semibold text-xs flex items-center gap-1.5 transition-colors disabled:opacity-40"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>{matching ? "Rendering & Matching..." : "Match on Trident"}</span>
                  </button>

                  {!selectedModel.localNamJson && (
                    <span className="text-xs text-[#94A3B8]">
                      Metadata-only entry — download from source page &amp; drag-drop locally (no auto-scraping/re-hosting).
                    </span>
                  )}
                </div>

                {/* Progress Bar */}
                {matching && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-cyan-300">
                      <span>{progressStage}</span>
                      <span className="font-mono">{progressPct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-[#101318] overflow-hidden border border-[#232A36]">
                      <div
                        className="h-full bg-cyan-400 transition-all"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Match Results */}
                {matchResult && (
                  <div data-testid="nam-match-results" className="space-y-3 pt-2 border-t border-[#232A36]">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="p-2.5 rounded-lg bg-[#101318] border border-[#242C38]">
                        <div className="text-[11px] text-[#8E98A8]">Match %</div>
                        <div className="text-lg font-bold text-emerald-400 font-mono">
                          {matchResult.matchPercent.toFixed(1)}%
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#101318] border border-[#242C38]">
                        <div className="text-[11px] text-[#8E98A8]">LSD (dB)</div>
                        <div className="text-lg font-bold text-amber-300 font-mono">
                          {matchResult.lsdDb.toFixed(2)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#101318] border border-[#242C38]">
                        <div className="text-[11px] text-[#8E98A8]">MFCC Dist</div>
                        <div className="text-lg font-bold text-sky-300 font-mono">
                          {matchResult.mfccDistance.toFixed(2)}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#101318] border border-[#242C38]">
                        <div className="text-[11px] text-[#8E98A8]">Render Hash</div>
                        <div className="text-xs font-mono text-cyan-300 mt-1">
                          {matchResult.render.outputHash.slice(0, 10)}
                        </div>
                      </div>
                    </div>

                    {/* A/B Audition + Apply + Save to Library */}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          auditionPlaying === "nam" ? stopAudition() : playAudition("nam")
                        }
                        className="px-3 py-1.5 rounded-md bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-xs text-cyan-200 flex items-center gap-1.5"
                      >
                        {auditionPlaying === "nam" ? (
                          <Square className="w-3.5 h-3.5 fill-current" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                        <span>Audition A: NAM Target</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          auditionPlaying === "trident"
                            ? stopAudition()
                            : playAudition("trident")
                        }
                        className="px-3 py-1.5 rounded-md bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-xs text-amber-200 flex items-center gap-1.5"
                      >
                        {auditionPlaying === "trident" ? (
                          <Square className="w-3.5 h-3.5 fill-current" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                        <span>Audition B: Trident Match</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void applyGeneratedPreset(matchResult.preset, true)}
                        className="px-3 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-[#0B0F14] font-semibold text-xs"
                      >
                        Apply &amp; Send (Backup)
                      </button>

                      <button
                        type="button"
                        onClick={handleSaveToLibrary}
                        className="px-3 py-1.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-xs text-amber-200 flex items-center gap-1"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                        <span>Save to Library</span>
                      </button>
                    </div>

                    {/* Why These Settings (including Amp+Cab reasoning) */}
                    <div className="p-3 rounded-lg bg-[#101318] border border-[#232A36] space-y-2">
                      <div className="text-xs font-semibold text-[#F1F5F9]">
                        Why these settings (Closest Achievable Approximation)
                      </div>
                      <ul className="space-y-1.5 text-xs text-[#94A3B8]">
                        {matchResult.reasons.slice(0, 5).map((r, idx) => (
                          <li key={idx}>
                            <strong className="text-[#E2E8F0]">
                              [{r.block}] {r.parameter}
                            </strong>{" "}
                            → <span className="text-amber-300">{r.value}</span>:{" "}
                            {r.reason}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </div>
    </main>
  );
};
