import React, { useEffect, useRef, useState } from "react";
import { Sparkles, Check, AlertTriangle, Download, BookmarkPlus, Mic, MicOff, X, Guitar, Music2, History } from "lucide-react";
import { useSpeechToText } from "../../src/hooks/useSpeechToText";
import {
  autoCorrectTonePrompt,
  ensureToneKbStarted,
  generateSmartToneVariations,
  refreshToneKbInBackground,
  type SmartToneResult,
  type SmartToneVariation,
} from "../../src/lib/smartToneEngine";
import { describeSignalChain } from "../../src/lib/tridentHardwareAdapter";
import { GuitarGateBar } from "./GuitarGateBar";
import { useGuitarStore } from "../state/guitarStore";
import { useEditorStore } from "@ui/store/useEditorStore";

const ARTIST_BACKDROPS: Array<{ test: RegExp; src: string; alt: string }> = [
  {
    test: /\b(bon[\s-]?jovi|richie\s+sambora|sambora|livin['’]?\s+on\s+a\s+prayer|it['’]?s\s+my\s+life|wanted\s+dead\s+or\s+alive|always\s+bon\s+jovi|bed\s+of\s+roses)\b/i,
    src: "/artist-bg/bon-jovi.webp",
    alt: "Bon Jovi / Richie Sambora live concert photo",
  },
  {
    test: /\b(green[\s-]?day|billie\s+joe|american\s+idiot|dookie|basket\s+case|boulevard\s+of\s+broken\s+dreams|when\s+i\s+come\s+around)\b/i,
    src: "/artist-bg/green-day.webp",
    alt: "Green Day / Billie Joe Armstrong live concert photo",
  },
  {
    test: /\b(slash|guns\s*n['’]?\s*roses|gnr|sweet\s+child\s+o['’]?\s*mine|november\s+rain|welcome\s+to\s+the\s+jungle|paradise\s+city|velvet\s+revolver)\b/i,
    src: "/artist-bg/slash.webp",
    alt: "Slash live concert photo",
  },
  {
    test: /\b(john[\s-]?mayer|slow\s+dancing|gravity|neon\s+mayer|continuum|sob\s+rock|silver\s+sky)\b/i,
    src: "/artist-bg/john-mayer.webp",
    alt: "John Mayer live concert photo",
  },
  {
    test: /\b(david[\s-]?gilmour|gilmour|pink[\s-]?floyd|comfortably\s+numb|shine\s+on\s+you\s+crazy|wish\s+you\s+were\s+here|time\s+solo)\b/i,
    src: "/artist-bg/david-gilmour.webp",
    alt: "David Gilmour live concert photo",
  },
  {
    test: /\b(metallica|james[\s-]?hetfield|hetfield|kirk[\s-]?hammett|master\s+of\s+puppets|enter\s+sandman|nothing\s+else\s+matters|fade\s+to\s+black|seek\s+and\s+destroy)\b/i,
    src: "/artist-bg/metallica.webp",
    alt: "James Hetfield / Metallica live concert photo",
  },
];

function resolveArtistBackdrop(result: SmartToneResult | null, prompt: string) {
  if (!result || result.variations.length === 0) return null;
  const haystack = [
    prompt,
    ...result.variations.map((v) => `${v.id} ${v.title} ${v.genre}`),
  ].join(" ");
  return ARTIST_BACKDROPS.find((entry) => entry.test.test(haystack)) ?? null;
}

const THINKING_STEPS = [
  "Analyzing your tone request...",
  "Matching NUX Trident amps & cabs...",
  "Checking hardware slots & workarounds...",
  "Dialing in 3 tailored variations...",
];

const RECENT_SEARCHES_KEY = "trident_smart_tone_recent_v1";
const LAST_SESSION_KEY = "trident_smart_tone_last_session_v1";
const MAX_RECENT_SEARCHES = 5;

interface SavedSmartToneSession {
  prompt: string;
  result: SmartToneResult;
}

let lastSmartToneSessionCache: SavedSmartToneSession | null = null;

function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

function saveRecentSearches(items: string[]): void {
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(items.slice(0, MAX_RECENT_SEARCHES)));
  } catch {
    // Ignore storage errors
  }
}

function loadLastSession(): SavedSmartToneSession | null {
  if (lastSmartToneSessionCache) return lastSmartToneSessionCache;
  try {
    const raw = localStorage.getItem(LAST_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedSmartToneSession;
    if (parsed && typeof parsed.prompt === "string" && parsed.result && Array.isArray(parsed.result.variations)) {
      lastSmartToneSessionCache = parsed;
      return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function saveLastSession(session: SavedSmartToneSession): void {
  lastSmartToneSessionCache = session;
  try {
    localStorage.setItem(LAST_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage errors
  }
}

export const SmartTonePanel: React.FC = () => {
  const activeSlot = useEditorStore((s) => s.activeSlot);
  const requestExternalPresetApply = useEditorStore((s) => s.requestExternalPresetApply);
  const activeGuitar = useGuitarStore((s) => s.activeGuitar);
  const applyCompensation = useGuitarStore((s) => s.applyCompensation);

  const initialSession = useRef<SavedSmartToneSession | null>(loadLastSession());
  const [prompt, setPrompt] = useState(() => initialSession.current?.prompt ?? "");
  const [result, setResult] = useState<SmartToneResult | null>(() => initialSession.current?.result ?? null);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const [isGenerating, setIsGenerating] = useState(false);
  const [thinkingStepIdx, setThinkingStepIdx] = useState(0);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const genTimerRef = useRef<number | null>(null);
  const stepIntervalRef = useRef<number | null>(null);

  const speech = useSpeechToText({
    initialLang: "en-US",
    onFinalTranscript: (text) => {
      const corrected = autoCorrectTonePrompt(text);
      setPrompt(corrected);
      window.setTimeout(() => setVoiceModalOpen(false), 450);
    },
  });

  useEffect(() => {
    if (speech.isListening && speech.transcript) {
      setPrompt(autoCorrectTonePrompt(speech.transcript));
    }
  }, [speech.isListening, speech.transcript]);

  const openVoicePopup = () => {
    setVoiceModalOpen(true);
  };

  const closeVoicePopup = () => {
    speech.stop();
    setVoiceModalOpen(false);
  };

  const handlePttStart = () => {
    if (!speech.isListening) {
      speech.start();
    }
  };

  const handlePttEnd = () => {
    if (speech.isListening) {
      speech.stop();
    }
  };

  useEffect(() => {
    ensureToneKbStarted();
    void refreshToneKbInBackground();
    return () => {
      if (genTimerRef.current !== null) window.clearTimeout(genTimerRef.current);
      if (stepIntervalRef.current !== null) window.clearInterval(stepIntervalRef.current);
    };
  }, []);

  const runGenerate = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    if (genTimerRef.current !== null) window.clearTimeout(genTimerRef.current);
    if (stepIntervalRef.current !== null) window.clearInterval(stepIntervalRef.current);

    setPrompt(clean);
    setResult(null);
    setIsGenerating(true);
    setThinkingStepIdx(0);

    // Update recent searches (max 5, case-insensitive dedupe, newest first)
    setRecentSearches((prev) => {
      const next = [
        clean,
        ...prev.filter((item) => item.toLowerCase() !== clean.toLowerCase()),
      ].slice(0, MAX_RECENT_SEARCHES);
      saveRecentSearches(next);
      return next;
    });

    // Always refresh KB from Supabase when user presses Generate Tone
    const refreshPromise = refreshToneKbInBackground().catch(() => null);

    stepIntervalRef.current = window.setInterval(() => {
      setThinkingStepIdx((i) => Math.min(THINKING_STEPS.length - 1, i + 1));
    }, 480);

    genTimerRef.current = window.setTimeout(async () => {
      await Promise.race([
        refreshPromise,
        new Promise((resolve) => window.setTimeout(resolve, 2500)),
      ]);
      if (stepIntervalRef.current !== null) {
        window.clearInterval(stepIntervalRef.current);
        stepIntervalRef.current = null;
      }
      const res = generateSmartToneVariations(clean, activeSlot, {
        userProfile: activeGuitar.profile,
        enabled: applyCompensation,
      });
      setResult(res);
      saveLastSession({ prompt: clean, result: res });
      setIsGenerating(false);
      genTimerRef.current = null;
    }, 1200);
  };

  const handleSaveCopy = (v: SmartToneVariation) => {
    try {
      const key = "trident_smart_tone_saved_v1";
      const raw = localStorage.getItem(key);
      const list = raw ? (JSON.parse(raw) as unknown[]) : [];
      list.unshift({
        id: `st-${Date.now()}-${v.id}`,
        name: v.preset_data.name,
        genre: v.genre,
        preset: v.preset_data,
        savedAt: new Date().toISOString(),
      });
      localStorage.setItem(key, JSON.stringify(list.slice(0, 50)));
      setSavedId(v.id);
      window.setTimeout(() => setSavedId((cur) => (cur === v.id ? null : cur)), 1800);
    } catch {
      // Ignore storage errors
    }
  };

  const activeBackdrop = resolveArtistBackdrop(result, prompt);

  return (
    <div
      data-testid="smart-tone-panel"
      className="relative flex-1 min-h-0 w-full max-w-full overflow-y-auto overflow-x-hidden bg-transparent text-[#E8ECF2]"
    >
      {/* Blended Artist Stage Backdrop (trial: Bon Jovi & Green Day) */}
      {activeBackdrop && (
        <div
          data-testid="smart-tone-artist-backdrop"
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden transition-opacity duration-700"
        >
          <img
            src={activeBackdrop.src}
            alt={activeBackdrop.alt}
            className="w-full h-full object-cover object-[50%_18%] opacity-40 scale-[1.02] transition-opacity duration-700"
          />
          {/* Dark vignette & vertical blend so foreground cards stay crisp */}
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(10,15,29,0.55) 0%, rgba(10,15,29,0.35) 32%, rgba(10,15,29,0.78) 72%, rgba(10,15,29,0.96) 100%)",
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                "radial-gradient(ellipse at 68% 24%, rgba(10,15,29,0.08) 0%, rgba(10,15,29,0.62) 60%, rgba(10,15,29,0.92) 100%)",
            }}
          />
        </div>
      )}

      <div className="relative z-10 w-full max-w-4xl mx-auto min-h-full px-3 sm:px-5 py-6 flex flex-col justify-center items-center gap-4">
        {/* Centered Header */}
        <div className="flex flex-col items-center justify-center text-center gap-2">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5 text-amber-300" />
          </div>
          <h1 className="text-base sm:text-lg font-bold text-[#F8FAFC] flex items-center gap-1.5">
            <span>Smart Tone</span>
            <span className="text-[11px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-300 uppercase tracking-wider">
              Beta
            </span>
          </h1>
        </div>

        {/* Prompt Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runGenerate(prompt);
          }}
          className="w-full max-w-xl rounded-xl bg-[#101526]/75 backdrop-blur-md border border-blue-400/20 p-3.5 space-y-3 shadow-[0_8px_32px_rgba(0,0,0,0.35)]"
        >
          <div className="relative">
            <textarea
              value={prompt}
              onChange={(e) => {
                setPrompt(e.target.value);
                if (speech.error) speech.clearError();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (prompt.trim() && !isGenerating) {
                    runGenerate(prompt);
                  }
                }
              }}
              enterKeyHint="search"
              rows={2}
              placeholder={
                speech.isListening
                  ? "Listening..."
                  : 'e.g. "warm blues dual drive without delay" or "blues anget tanpa delay"'
              }
              className={`w-full rounded-lg bg-[#0F131A] border px-3 py-2 text-xs sm:text-sm text-[#F8FAFC] placeholder-[#64748B] focus:outline-none resize-none transition-colors ${
                speech.isSupported ? "pr-20" : "pr-11"
              } ${
                speech.isListening
                  ? "border-rose-400/70 ring-1 ring-rose-400/40"
                  : "border-white/[0.1] focus:border-amber-400/60"
              }`}
            />
            {prompt.length > 0 && (
              <button
                type="button"
                data-testid="smart-tone-clear-btn"
                aria-label="Clear search"
                onClick={() => {
                  setPrompt("");
                  if (speech.error) speech.clearError();
                }}
                title="Clear search"
                className={`absolute top-2 w-8 h-8 rounded-lg flex items-center justify-center border bg-[#1A202B] border-white/[0.1] text-[#94A3B8] hover:text-white hover:border-white/[0.25] transition-colors ${
                  speech.isSupported ? "right-11" : "right-2"
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            )}
            {speech.isSupported && (
              <button
                type="button"
                data-testid="smart-tone-mic-btn"
                aria-label={speech.isListening ? "Stop voice input" : "Start voice input"}
                aria-pressed={speech.isListening}
                onClick={() => (voiceModalOpen && speech.isListening ? closeVoicePopup() : openVoicePopup())}
                title={speech.isListening ? "Stop listening" : "Speak tone description"}
                className={`absolute right-2 top-2 w-8 h-8 rounded-lg flex items-center justify-center border transition-all ${
                  speech.isListening
                    ? "bg-rose-500/20 border-rose-400 text-rose-300 animate-pulse"
                    : "bg-[#1A202B] border-white/[0.1] text-[#CBD5E1] hover:text-amber-300 hover:border-amber-400/40"
                }`}
              >
                {speech.isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            )}
          </div>

          {speech.isSupported && (speech.isListening || speech.error) && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              {speech.isListening ? (
                <span className="text-rose-300 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse" />
                  <span>Listening ({speech.lang === "id-ID" ? "ID" : "EN"})...</span>
                </span>
              ) : (
                <span className="text-amber-300/90 break-words min-w-0">{speech.error}</span>
              )}
            </div>
          )}

          <div className="flex flex-col items-center justify-center gap-2.5">
            <button
              type="submit"
              disabled={!prompt.trim() || isGenerating}
              className="px-6 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0F1218] text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-40 transition-colors"
            >
              <Sparkles className={`w-3.5 h-3.5 ${isGenerating ? "animate-pulse" : ""}`} />
              <span>Generate Tone</span>
            </button>
          </div>
        </form>

        {/* User Guitar Profile / Pickup Questionnaire Fallback (below Generate button) */}
        <div className="w-full max-w-xl">
          <GuitarGateBar contextLabel="Smart Tone" compact />
        </div>

        {/* Recent Searches (max 5) */}
        {recentSearches.length > 0 && (
          <div
            data-testid="smart-tone-recent-searches"
            className="w-full max-w-xl flex flex-wrap items-center justify-center gap-1.5"
          >
            <span className="text-[10.5px] text-[#94A3B8] flex items-center gap-1 mr-0.5">
              <History className="w-3 h-3" />
              <span>Recent:</span>
            </span>
            {recentSearches.map((item) => (
              <button
                key={item}
                type="button"
                disabled={isGenerating}
                onClick={() => runGenerate(item)}
                className="px-2.5 py-1 rounded-full bg-[#131926] hover:bg-[#1E293B] border border-white/[0.1] hover:border-amber-400/40 text-[11px] text-[#CBD5E1] hover:text-amber-200 transition-colors disabled:opacity-40 max-w-[180px] truncate"
                title={item}
              >
                {item}
              </button>
            ))}
          </div>
        )}

        {/* Siri-style AI Thinking Animation */}
        {isGenerating && (
          <div
            data-testid="smart-tone-thinking"
            role="status"
            aria-live="polite"
            className="w-full max-w-xl rounded-2xl bg-[#131722] border border-white/[0.1] px-5 py-8 flex flex-col items-center justify-center gap-4 text-center relative overflow-hidden"
          >
            <div className="siri-orb-glow absolute w-44 h-44 rounded-full blur-2xl pointer-events-none" />
            <div className="relative w-16 h-16 flex items-center justify-center">
              <div className="siri-orb-ring absolute inset-0 rounded-full p-[3px] opacity-95">
                <div className="w-full h-full rounded-full bg-[#131722]" />
              </div>
              <div className="relative z-10 flex items-center justify-center gap-[3px] h-7">
                {[
                  { color: "#38BDF8", delay: "0ms" },
                  { color: "#A855F7", delay: "120ms" },
                  { color: "#EC4899", delay: "240ms" },
                  { color: "#F59E0B", delay: "360ms" },
                  { color: "#34D399", delay: "180ms" },
                ].map((bar, idx) => (
                  <span
                    key={idx}
                    className="siri-wave-bar w-[3.5px] h-full rounded-full origin-center"
                    style={{ backgroundColor: bar.color, animationDelay: bar.delay }}
                  />
                ))}
              </div>
            </div>
            <div className="relative z-10 space-y-1">
              <div className="text-xs sm:text-sm font-semibold text-[#F8FAFC] tracking-wide">
                {THINKING_STEPS[thinkingStepIdx]}
              </div>
              <div className="text-[11px] text-[#94A3B8]">
                AI is crafting your NUX Trident signal chain
              </div>
            </div>
          </div>
        )}

        {/* Empty / Unrecognized Prompt State */}
        {!isGenerating && result && result.variations.length === 0 && (
          <div
            data-testid="smart-tone-empty"
            className="w-full max-w-xl rounded-2xl bg-[#101526]/75 backdrop-blur-md border border-blue-400/20 px-5 py-6 text-center space-y-2"
          >
            <div className="text-sm font-semibold text-[#F8FAFC]">
              No matching tone found
            </div>
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              Smart Tone couldn&apos;t recognize enough tone cues from &ldquo;{prompt.trim()}&rdquo;. Try mentioning a genre, vibe, amp style, effect, or artist (for example: &ldquo;warm blues&rdquo;, &ldquo;tight metal no noise&rdquo;, &ldquo;ambient worship&rdquo;, or &ldquo;John Mayer&rdquo;).
            </p>
          </div>
        )}

        {/* 3 Variations */}
        {!isGenerating && result && result.variations.length > 0 && (
          <div className="w-full grid grid-cols-1 md:grid-cols-3 gap-3">
            {result.variations.map((v) => {
              const chain = describeSignalChain(v.preset_data);
              const isSaved = savedId === v.id;
              return (
                <div
                  key={v.id}
                  data-testid={`smart-tone-card-${v.id}`}
                  className="min-w-0 flex flex-col rounded-xl bg-[#161B24] border border-white/[0.1] p-3.5 gap-2.5"
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/90">
                        {v.label}
                      </div>
                      <h2 className="text-sm font-bold text-[#F8FAFC] truncate">
                        {v.title}
                      </h2>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/30 text-[10px] font-medium text-sky-200 shrink-0">
                      {v.genre}
                    </span>
                  </div>

                  {v.workaround_note && (
                    <div className="rounded-lg bg-amber-500/10 border border-amber-400/35 px-2.5 py-1.5 text-[10.5px] text-amber-100 leading-snug flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="font-semibold text-amber-200">Trident Workaround: </span>
                        <span className="break-words">{v.workaround_note}</span>
                      </div>
                    </div>
                  )}

                  <p className="text-[11px] text-[#CBD5E1] leading-relaxed break-words">
                    {v.explanation}
                  </p>

                  {/* Tone Details: Guitar, Pickup & Song References */}
                  <div className="rounded-lg bg-[#0D121E]/80 border border-white/[0.07] px-2.5 py-2 space-y-1 text-[10.5px]">
                    <div className="flex items-start gap-1.5 text-[#E2E8F0]">
                      <Guitar className="w-3.5 h-3.5 text-sky-300 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="font-semibold text-sky-200">{v.meta.guitar}</span>
                        <span className="text-[#94A3B8]"> · {v.meta.pickup}</span>
                      </div>
                    </div>
                    <div className="flex items-start gap-1.5 text-[#CBD5E1]">
                      <Music2 className="w-3.5 h-3.5 text-rose-300 shrink-0 mt-0.5" />
                      <span className="min-w-0 break-words">
                        <span className="text-[#94A3B8]">Songs: </span>
                        {v.meta.songs.join(", ")}
                      </span>
                    </div>
                    {v.compensation?.applied && (
                      <div className="pt-1 mt-1 border-t border-white/[0.07] text-[10px] text-emerald-200/90 leading-snug">
                        <span className="font-semibold text-emerald-300">Guitar-Matched: </span>
                        {v.compensation.adjustments
                          .slice(0, 3)
                          .map((a) => `${a.block} ${a.paramLabel} ${a.delta > 0 ? `+${a.delta}` : a.delta}`)
                          .join(" · ")}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1">
                    {chain.map((step) => (
                      <span
                        key={step}
                        className="px-1.5 py-0.5 rounded bg-[#0E1218] border border-white/[0.08] text-[9.5px] font-mono text-[#94A3B8] max-w-full truncate"
                      >
                        {step}
                      </span>
                    ))}
                  </div>

                  <div className="mt-auto pt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (result) {
                          saveLastSession({ prompt: prompt.trim(), result });
                        }
                        requestExternalPresetApply({
                          preset: v.preset_data,
                          sourceLabel: "Smart Tone",
                          writeToDevice: true,
                        });
                      }}
                      className="flex-1 min-w-[120px] py-2 px-2.5 rounded-lg bg-[#2B72C6] hover:bg-[#3582DE] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Load to Trident</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveCopy(v)}
                      className="py-2 px-2.5 rounded-lg bg-[#1F2633] hover:bg-[#2A3344] border border-white/[0.1] text-[#E2E8F0] text-xs font-medium flex items-center justify-center gap-1 shrink-0 transition-colors"
                      title="Save a local copy"
                    >
                      {isSaved ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
                      <span>{isSaved ? "Saved" : "Save Copy"}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Disclaimer Footer */}
        <p className="max-w-lg text-center text-[10.5px] text-[#64748B] leading-relaxed pt-1">
          Generated presets are starting points and may need fine-tuning for your guitar, pickups, and playing style.
        </p>
      </div>

      {/* Modern Studio Voice Input Popup */}
      {voiceModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Voice input"
          data-testid="smart-tone-voice-modal"
          className="fixed inset-0 z-[80] flex flex-col items-center justify-between p-6 text-center overflow-hidden select-none"
          style={{
            background:
              "radial-gradient(circle at 50% 0%, rgba(225, 29, 72, 0.36), transparent 46%), radial-gradient(circle at 18% 28%, rgba(37, 99, 235, 0.38), transparent 54%), radial-gradient(circle at 82% 76%, rgba(225, 29, 72, 0.32), transparent 54%), linear-gradient(160deg, #120916 0%, #090D1A 48%, #160A14 100%)",
          }}
        >
          {/* Ambient studio glow blobs */}
          <div className="pointer-events-none absolute -top-24 -left-24 w-72 h-72 rounded-full bg-blue-500/25 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -right-24 w-72 h-72 rounded-full bg-rose-500/25 blur-3xl" />

          {/* Top bar */}
          <div className="relative z-10 w-full max-w-md flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-widest text-blue-200/80">
              Voice Tone
            </span>
            <button
              type="button"
              aria-label="Close voice input"
              onClick={closeVoicePopup}
              className="w-9 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.14] flex items-center justify-center text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Center: Guitarist Illustration + Siri-style Audio Wave */}
          <div className="relative z-10 flex flex-col items-center gap-6 w-full max-w-sm">
            {/* Stylized Studio Guitarist SVG */}
            <div className="relative w-44 h-44 flex items-center justify-center">
              <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-blue-500/30 via-purple-500/20 to-rose-500/30 blur-xl" />
              <svg
                viewBox="0 0 200 200"
                className="relative w-40 h-40 drop-shadow-[0_12px_28px_rgba(37,99,235,0.35)]"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="gtrGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#60A5FA" />
                    <stop offset="50%" stopColor="#C084FC" />
                    <stop offset="100%" stopColor="#FB7185" />
                  </linearGradient>
                  <linearGradient id="studioBg" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#1E293B" stopOpacity="0.85" />
                    <stop offset="100%" stopColor="#0F172A" stopOpacity="0.95" />
                  </linearGradient>
                </defs>
                {/* Studio circle frame */}
                <circle cx="100" cy="100" r="88" fill="url(#studioBg)" stroke="url(#gtrGrad)" strokeWidth="2.5" />
                {/* Subtle studio acoustic foam lines */}
                <path d="M35 128 H165 M42 142 H158" stroke="#334155" strokeWidth="1.5" strokeLinecap="round" opacity="0.55" />
                {/* Guitarist silhouette */}
                <circle cx="96" cy="60" r="16" fill="url(#gtrGrad)" opacity="0.95" />
                <path
                  d="M68 118 C68 92, 78 82, 96 82 C114 82, 124 92, 126 118 L120 156 L74 156 Z"
                  fill="#0B1120"
                  stroke="url(#gtrGrad)"
                  strokeWidth="2"
                />
                {/* Electric guitar body & neck */}
                <g transform="rotate(-24 100 116)">
                  <rect x="64" y="113" width="90" height="7" rx="3.5" fill="url(#gtrGrad)" />
                  <circle cx="156" cy="116.5" r="7" fill="#0B1120" stroke="url(#gtrGrad)" strokeWidth="2" />
                  <path
                    d="M52 104 C44 100, 38 106, 40 116 C38 126, 44 134, 54 130 C62 128, 66 135, 76 132 C84 128, 86 118, 82 110 C78 102, 70 100, 62 104 Z"
                    fill="#111827"
                    stroke="url(#gtrGrad)"
                    strokeWidth="2.5"
                  />
                  <circle cx="62" cy="116.5" r="4" fill="#38BDF8" opacity="0.9" />
                  <circle cx="72" cy="116.5" r="2.5" fill="#FB7185" opacity="0.9" />
                </g>
              </svg>
            </div>

            {/* Siri-like Multi-Bar Audio Wave */}
            <div className="h-14 flex items-center justify-center gap-1.5" aria-hidden="true">
              {[
                { h: 24, color: "#3B82F6", delay: "0ms" },
                { h: 38, color: "#38BDF8", delay: "120ms" },
                { h: 48, color: "#60A5FA", delay: "240ms" },
                { h: 56, color: "#A855F7", delay: "80ms" },
                { h: 44, color: "#EC4899", delay: "300ms" },
                { h: 52, color: "#F43F5E", delay: "160ms" },
                { h: 36, color: "#FB7185", delay: "220ms" },
                { h: 46, color: "#38BDF8", delay: "40ms" },
                { h: 30, color: "#3B82F6", delay: "190ms" },
              ].map((bar, i) => (
                <span
                  key={i}
                  className={speech.isListening ? "voice-wave-bar w-1.5 rounded-full" : "w-1.5 rounded-full opacity-40"}
                  style={{
                    height: `${bar.h}px`,
                    backgroundColor: bar.color,
                    boxShadow: speech.isListening ? `0 0 12px ${bar.color}` : "none",
                    animationDelay: bar.delay,
                  }}
                />
              ))}
            </div>

            {/* Status & Live Transcript */}
            <div className="space-y-2 px-2">
              <p className="text-sm font-semibold text-white">
                {speech.isListening
                  ? "Listening... Release when done"
                  : speech.error
                    ? "Microphone issue"
                    : "Hold mic to talk"}
              </p>
              <p className="text-sm text-blue-100/90 min-h-[2.5rem] leading-relaxed break-words">
                {speech.transcript
                  ? `"${autoCorrectTonePrompt(speech.transcript)}"`
                  : speech.error
                    ? speech.error
                    : "Push & hold the mic button and describe your tone..."}
              </p>
            </div>
          </div>

          {/* Bottom Controls (Push-to-Talk) */}
          <div className="relative z-10 w-full max-w-xs flex items-center justify-center gap-4 pb-2">
            <button
              type="button"
              onClick={closeVoicePopup}
              className="px-5 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.14] text-xs font-medium text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                handlePttStart();
              }}
              onPointerUp={(e) => {
                e.preventDefault();
                handlePttEnd();
              }}
              onPointerCancel={handlePttEnd}
              onPointerLeave={handlePttEnd}
              className={`w-16 h-16 rounded-full bg-gradient-to-tr from-blue-500 via-purple-500 to-rose-500 flex items-center justify-center text-white transition-transform touch-none select-none ${
                speech.isListening
                  ? "scale-110 shadow-[0_0_36px_rgba(244,63,94,0.85)]"
                  : "shadow-[0_0_24px_rgba(244,63,94,0.45)]"
              }`}
              aria-label={speech.isListening ? "Release to finish speaking" : "Hold to talk"}
            >
              {speech.isListening ? <MicOff className="w-7 h-7" /> : <Mic className="w-7 h-7" />}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
