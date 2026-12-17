import React, { useState } from "react";
import {
  Search,
  ExternalLink,
  AlertTriangle,
  CheckCircle2,
  Sliders,
  Send,
  Info,
  ShieldCheck,
  Guitar,
} from "lucide-react";
import { ResearchPipelineResult, runArtistResearch } from "@research/index";
import { ArtistPresetResult, generatePresetFromRig } from "@matching/index";
import { useEditorStore } from "@ui/store/useEditorStore";
import { GuitarGateBar } from "./GuitarGateBar";
import { useGuitarStore } from "../state/guitarStore";
import { applyGuitarCompensation } from "../../matching/guitar/compensate";

const QUICK_ARTISTS = [
  { artist: "John Mayer", song: "Slow Dancing in a Burning Room", era: "2006 Continuum" },
  { artist: "Slash", song: "Sweet Child O' Mine", era: "Late 1980s" },
  { artist: "David Gilmour", song: "Comfortably Numb", era: "1979 The Wall" },
  { artist: "James Hetfield", song: "Master of Puppets", era: "1986" },
  { artist: "The Edge", song: "Where the Streets Have No Name", era: "1987" },
];

export const ArtistResearchPanel: React.FC = () => {
  const { activeSlot, connected, readOnly, applyGeneratedPreset } = useEditorStore();
  const { activeGuitar, applyCompensation } = useGuitarStore();

  const [artist, setArtist] = useState("");
  const [song, setSong] = useState("");
  const [album, setAlbum] = useState("");
  const [era, setEra] = useState("");
  const [guitarType, setGuitarType] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [researchRes, setResearchRes] = useState<ResearchPipelineResult | null>(null);
  const [presetRes, setPresetRes] = useState<ArtistPresetResult | null>(null);

  const runSearch = async (override?: { artist: string; song?: string; era?: string }) => {
    const qArtist = (override?.artist ?? artist).trim();
    if (!qArtist) {
      setError("Please enter an artist, band, or guitarist name.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const r = await runArtistResearch({
        artist: qArtist,
        song: (override?.song ?? song).trim() || undefined,
        album: album.trim() || undefined,
        era: (override?.era ?? era).trim() || undefined,
        guitarType: guitarType.trim() || undefined,
      });
      const mapped = generatePresetFromRig(qArtist, r.rig, activeSlot);
      if (applyCompensation) {
        const comp = applyGuitarCompensation(mapped.preset, activeGuitar.profile);
        mapped.preset = comp.preset;
      }
      setResearchRes(r);
      setPresetRes(mapped);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Research pipeline failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runSearch();
  };

  return (
    <main className="flex-1 overflow-y-auto bg-[#111419] p-5">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-[#F8FAFC]">Artist & Rig Research</h1>
            <p className="text-xs text-[#8E98A8]">
              Research public rig rundowns and gear lists, validate every claim against cited URLs,
              and map real-world gear to the nearest NUX Trident models via{" "}
              <code className="text-[#CBD5E1]">matching/gearMap.json</code>.
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 rounded-full">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Source-Cited Hallucination Guard Active</span>
          </div>
        </div>

        <GuitarGateBar contextLabel="Research" />

        {/* Query Form */}
        <form
          onSubmit={handleSubmit}
          className="rounded-xl bg-[#161A22] border border-[#262E3B] p-4 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="lg:col-span-2">
              <label htmlFor="res-artist" className="block text-[11px] font-medium text-[#94A3B8] mb-1">
                Artist / Band / Guitarist *
              </label>
              <input
                id="res-artist"
                type="text"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                placeholder="e.g. John Mayer, Slash, David Gilmour"
                className="w-full bg-[#101318] border border-[#2B3340] rounded-md px-3 py-1.5 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:border-amber-500"
              />
            </div>

            <div>
              <label htmlFor="res-song" className="block text-[11px] font-medium text-[#94A3B8] mb-1">
                Song (optional)
              </label>
              <input
                id="res-song"
                type="text"
                value={song}
                onChange={(e) => setSong(e.target.value)}
                placeholder="e.g. Comfortably Numb"
                className="w-full bg-[#101318] border border-[#2B3340] rounded-md px-3 py-1.5 text-xs text-[#F1F5F9] placeholder-[#64748B] focus:border-amber-500"
              />
            </div>

            <div>
              <label htmlFor="res-era" className="block text-[11px] font-medium text-[#94A3B8] mb-1">
                Album / Era (optional)
              </label>
              <input
                id="res-era"
                type="text"
                value={era}
                onChange={(e) => setEra(e.target.value)}
                placeholder="e.g. 1987, Continuum"
                className="w-full bg-[#101318] border border-[#2B3340] rounded-md px-3 py-1.5 text-xs text-[#F1F5F9] placeholder-[#64748B] focus:border-amber-500"
              />
            </div>

            <div>
              <label htmlFor="res-guitar" className="block text-[11px] font-medium text-[#94A3B8] mb-1">
                Your Guitar (optional)
              </label>
              <input
                id="res-guitar"
                type="text"
                value={guitarType}
                onChange={(e) => setGuitarType(e.target.value)}
                placeholder="e.g. Stratocaster, Les Paul"
                className="w-full bg-[#101318] border border-[#2B3340] rounded-md px-3 py-1.5 text-xs text-[#F1F5F9] placeholder-[#64748B] focus:border-amber-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[#64748B]">Quick examples:</span>
              {QUICK_ARTISTS.map((ex) => (
                <button
                  key={ex.artist}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setArtist(ex.artist);
                    setSong(ex.song);
                    setEra(ex.era);
                    setAlbum("");
                    runSearch(ex);
                  }}
                  className="px-2 py-0.5 rounded bg-[#1E242E] hover:bg-[#283140] border border-[#2F3847] text-[11px] text-[#CBD5E1] transition-colors"
                >
                  {ex.artist}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={busy}
              className="px-4 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-[#111419] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{busy ? "Researching..." : "Research Rig & Build Preset"}</span>
            </button>
          </div>
        </form>

        {error && (
          <div
            role="alert"
            className="rounded-lg bg-rose-500/12 border border-rose-500/35 px-4 py-3 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        {/* Results */}
        {researchRes && presetRes && (
          <div className="space-y-5">
            {/* Summary + Action Buttons */}
            <div className="rounded-xl bg-[#181C24] border border-[#2A3240] p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div>
                  <div className="text-sm font-semibold text-[#F8FAFC] flex flex-wrap items-center gap-2">
                    <span>Generated Preset: {presetRes.preset.name}</span>
                    <span className="text-[11px] font-mono text-[#8E98A8]">
                      ({presetRes.sources.length} cited sources · {researchRes.elapsedMs} ms)
                    </span>
                  </div>
                  <div className="text-xs text-[#94A3B8] mt-0.5 flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>{presetRes.honestyDisclaimer}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => applyGeneratedPreset(presetRes.preset, false)}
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
                  onClick={() => applyGeneratedPreset(presetRes.preset, true)}
                  className="px-3.5 py-2 rounded-md bg-amber-500 hover:bg-amber-400 text-[#111419] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send to Device (Backup)</span>
                </button>
              </div>
            </div>

            {/* Warnings */}
            {[...researchRes.warnings, ...presetRes.warnings].length > 0 && (
              <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-4 py-3 space-y-1">
                {[...researchRes.warnings, ...presetRes.warnings].map((w, i) => (
                  <div key={i} className="text-xs text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Extracted Rig Metadata */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="rounded-lg bg-[#161A22] border border-[#262E3B] p-3">
                <div className="text-[11px] text-[#8E98A8] flex items-center gap-1">
                  <Guitar className="w-3 h-3 text-amber-400" />
                  Guitar
                </div>
                <div className="text-xs font-medium text-[#F1F5F9] mt-1">{researchRes.rig.guitar}</div>
              </div>
              <div className="rounded-lg bg-[#161A22] border border-[#262E3B] p-3">
                <div className="text-[11px] text-[#8E98A8]">Pickups</div>
                <div className="text-xs font-medium text-[#F1F5F9] mt-1">{researchRes.rig.pickups}</div>
              </div>
              <div className="rounded-lg bg-[#161A22] border border-[#262E3B] p-3">
                <div className="text-[11px] text-[#8E98A8]">Genre</div>
                <div className="text-xs font-medium text-sky-300 mt-1">{researchRes.rig.genre}</div>
              </div>
              <div className="rounded-lg bg-[#161A22] border border-[#262E3B] p-3">
                <div className="text-[11px] text-[#8E98A8]">Era</div>
                <div className="text-xs font-medium text-amber-300 mt-1">{researchRes.rig.era}</div>
              </div>
            </div>

            {/* Why These Settings — Gear Breakdown */}
            <div className="rounded-xl bg-[#161A22] border border-[#262E3B] p-4">
              <h2 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2 mb-3">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>Why these settings (Real Gear → NUX Trident Mapping)</span>
              </h2>
              <div className="divide-y divide-[#222935]">
                {presetRes.breakdown.map((item, idx) => (
                  <div
                    key={idx}
                    className="py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2 min-w-[260px]">
                      <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#232A36] text-amber-300">
                        {item.tridentBlock}
                      </span>
                      <span className="text-[#CBD5E1] font-medium">{item.realGear}</span>
                      <span className="text-[#64748B]">→</span>
                      <span className="font-mono text-sky-300 font-semibold">
                        {item.tridentModelId}. {item.tridentModelName}
                      </span>
                    </div>
                    <div className="text-[#94A3B8] flex-1">{item.explanation}</div>
                    {item.sourceUrl && (
                      <a
                        href={item.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sky-400 hover:text-sky-300 inline-flex items-center gap-1 text-[11px] shrink-0"
                      >
                        <span>Source</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Cited Sources */}
            <div className="rounded-xl bg-[#161A22] border border-[#262E3B] p-4">
              <h2 className="text-sm font-semibold text-[#F8FAFC] mb-2.5">
                Cited Sources ({presetRes.sources.length})
              </h2>
              <ul className="space-y-2">
                {presetRes.sources.map((src, i) => (
                  <li
                    key={i}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs bg-[#111419] border border-[#222935] rounded-lg px-3 py-2"
                  >
                    <div>
                      <div className="font-medium text-[#E6EAF0]">{src.title}</div>
                      {src.publisher && (
                        <div className="text-[11px] text-[#8E98A8]">{src.publisher}</div>
                      )}
                    </div>
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sky-400 hover:underline inline-flex items-center gap-1 font-mono text-[11px]"
                    >
                      <span>{src.url}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </main>
  );
};
