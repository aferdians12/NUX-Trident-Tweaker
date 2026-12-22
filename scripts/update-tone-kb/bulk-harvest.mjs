#!/usr/bin/env node
/**
 * Standalone Bulk Tone Knowledge Base Harvester for NUX Trident Tweaker.
 * - Politely fetches public URLs from sources.json (rate limit, timeout, retry, graceful skip)
 * - Merges comprehensive EN + ID guitarist slang, tone archetypes, artist refs, modifiers,
 *   negations, intensities, and NUX Trident auto-workaround rules
 * - Deduplicates & clamps all deltas strictly to real NUX Trident hardware IDs & ranges
 * - Outputs:
 *     scripts/update-tone-kb/output/kb-seed-full.json
 *     scripts/update-tone-kb/output/harvest-report.md
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SOURCES_PATH = path.join(__dirname, "sources.json");
const OUTPUT_DIR = path.join(__dirname, "output");
const MODELS_PATH = path.resolve(__dirname, "../../docs/protocol/models.json");
const ENRICHED_DIR = path.resolve(__dirname, "../../data/seed/enriched");
const USER_AGENT = "TridentTweakerToneKB/1.0 (+https://github.com/aferdians12/NUX-Trident-Tweaker)";

const MODEL_LIMITS = (() => {
  try {
    const raw = JSON.parse(fs.readFileSync(MODELS_PATH, "utf8"));
    const limits = {};
    for (const [blk, data] of Object.entries(raw.blocks || {})) {
      const ids = (data.models || []).map((m) => m.id);
      limits[blk] = new Set(ids);
    }
    return limits;
  } catch {
    return null;
  }
})();

const VALID_BLOCKS = new Set(["NG", "BST", "FX", "SR", "AMP", "CAB", "EQ", "MOD", "DLY", "RVB"]);
const VALID_CATEGORIES = new Set([
  "base_archetype",
  "modifier",
  "artist_ref",
  "workaround_rule",
  "negation",
  "intensity",
]);

function clamp(val, min = 0, max = 100) {
  return Math.max(min, Math.min(max, Math.round(val)));
}

function normalizeDelta(delta) {
  if (!delta || typeof delta !== "object") return {};
  const out = {};
  if (typeof delta.genre === "string") out.genre = delta.genre;
  if (typeof delta.patchLevel === "number") out.patchLevel = clamp(delta.patchLevel, 0, 100);
  if (typeof delta.patchLevelDelta === "number") out.patchLevelDelta = clamp(delta.patchLevelDelta, -40, 40);
  if (delta.dlyRvbRouting === "serial" || delta.dlyRvbRouting === "parallel") {
    out.dlyRvbRouting = delta.dlyRvbRouting;
  }
  if (delta.meta && typeof delta.meta === "object") {
    out.meta = {
      guitar: typeof delta.meta.guitar === "string" ? delta.meta.guitar.slice(0, 80) : "Electric Guitar",
      pickup: typeof delta.meta.pickup === "string" ? delta.meta.pickup.slice(0, 80) : "Bridge / Neck",
      songs: Array.isArray(delta.meta.songs)
        ? delta.meta.songs.map((s) => String(s)).filter(Boolean).slice(0, 4)
        : [],
    };
  }
  if (delta.blocks && typeof delta.blocks === "object") {
    out.blocks = {};
    for (const [blk, cfg] of Object.entries(delta.blocks)) {
      if (!VALID_BLOCKS.has(blk) || !cfg || typeof cfg !== "object") continue;
      const clean = {};
      if (typeof cfg.enabled === "boolean") clean.enabled = cfg.enabled;
      if (typeof cfg.modelId === "number") {
        const id = Math.round(cfg.modelId);
        if (!MODEL_LIMITS || !MODEL_LIMITS[blk] || MODEL_LIMITS[blk].has(id)) {
          clean.modelId = id;
        }
      }
      if (cfg.setParams && typeof cfg.setParams === "object") {
        clean.setParams = {};
        for (const [k, v] of Object.entries(cfg.setParams)) {
          if (typeof v === "number" && Number.isFinite(v)) {
            clean.setParams[k] = clamp(v, 0, 100);
          }
        }
      }
      if (cfg.params && typeof cfg.params === "object") {
        clean.params = {};
        for (const [k, v] of Object.entries(cfg.params)) {
          if (typeof v === "number" && Number.isFinite(v)) {
            clean.params[k] = clamp(v, -60, 60);
          }
        }
      }
      out.blocks[blk] = clean;
    }
  }
  return out;
}

const CURATED_ENTRIES = [
  // ================= BASE ARCHETYPES (EN + ID) =================
  {
    id: "arch-clean-glass",
    category: "base_archetype",
    keywords: ["clean", "glassy", "sparkle", "bening", "clean bening", "jernih", "cristal", "crystal", "twin", "blackface", "chimey clean"],
    delta: {
      genre: "Clean / Jazz",
      blocks: {
        NG: { enabled: false },
        BST: { enabled: false },
        FX: { enabled: true, modelId: 3, setParams: { knob1: 35, knob2: 55 } },
        AMP: { enabled: true, modelId: 5, setParams: { knob2: 28, knob3: 55, knob4: 48, knob5: 68, knob6: 60 } },
        CAB: { enabled: true, modelId: 5, setParams: { knob1: 2, knob2: 1, knob3: 52, knob4: 18, knob5: 80 } },
        RVB: { enabled: true, modelId: 1, setParams: { knob1: 32, knob2: 40 } },
      },
    },
    explanation_en: "Twin RVB (model 5) with subtle studio compression and spring reverb for sparkly, glassy headroom.",
    explanation_id: "Menggunakan Twin RVB (model 5) dengan kompresi studio halus dan spring reverb untuk clean yang bening dan jernih.",
  },
  {
    id: "arch-jazz-warm",
    category: "base_archetype",
    keywords: ["jazz", "warm clean", "hollowbody", "neo soul", "neosoul", "mellow", "bulat", "hangat clean", "lembut"],
    delta: {
      genre: "Clean / Jazz",
      blocks: {
        NG: { enabled: false },
        BST: { enabled: false },
        FX: { enabled: true, modelId: 1, setParams: { knob1: 38, knob2: 52 } },
        AMP: { enabled: true, modelId: 1, setParams: { knob2: 24, knob3: 62, knob4: 58, knob5: 42, knob6: 56 } },
        CAB: { enabled: true, modelId: 1, setParams: { knob1: 2, knob2: 1, knob3: 50, knob4: 15, knob5: 62 } },
        RVB: { enabled: true, modelId: 4, setParams: { knob1: 30, knob2: 36 } },
      },
    },
    explanation_en: "Jazz Clean (model 1) paired with Jazz 212 cab, rolled-off highs, and gentle room reverb for warm chord voicings.",
    explanation_id: "Jazz Clean (model 1) dengan kabinet Jazz 212, high cut lebih lembut, dan room reverb hangat.",
  },
  {
    id: "arch-edge-breakup",
    category: "base_archetype",
    keywords: ["edge of breakup", "edge breakup", "crunch tipis", "tipis", "semi crunch", "low gain", "indie", "brit pop", "pop rock", "ac30", "vox", "chime"],
    delta: {
      genre: "Pop / Indie",
      blocks: {
        NG: { enabled: false },
        BST: { enabled: false },
        AMP: { enabled: true, modelId: 9, setParams: { knob2: 44, knob3: 50, knob4: 56, knob5: 62, knob6: 58 } },
        CAB: { enabled: true, modelId: 9, setParams: { knob1: 0, knob2: 1, knob3: 50, knob4: 20, knob5: 76 } },
        DLY: { enabled: true, modelId: 3, setParams: { knob1: 28, knob2: 35, knob3: 24 } },
        RVB: { enabled: true, modelId: 2, setParams: { knob1: 36, knob2: 42 } },
      },
    },
    explanation_en: "Class A 30 (model 9) hovering right at breakup so light picking stays clean and digging in adds chimey grit.",
    explanation_id: "Class A 30 (model 9) diset di ambang pecah agar petikan halus tetap clean dan petikan keras menghasilkan crunch tipis.",
  },
  {
    id: "arch-blues-warm",
    category: "base_archetype",
    keywords: ["blues", "blues anget", "anget", "texas", "srv", "slow blues", "bluesy", "tube breakup", "overdrive hangat"],
    delta: {
      genre: "Blues",
      blocks: {
        NG: { enabled: false },
        BST: { enabled: true, modelId: 5, setParams: { knob1: 38, knob2: 60, knob3: 54 } },
        AMP: { enabled: true, modelId: 2, setParams: { knob2: 48, knob3: 58, knob4: 60, knob5: 56, knob6: 54 } },
        CAB: { enabled: true, modelId: 2, setParams: { knob1: 0, knob2: 1, knob3: 50, knob4: 20, knob5: 72 } },
        RVB: { enabled: true, modelId: 1, setParams: { knob1: 34, knob2: 42 } },
      },
    },
    explanation_en: "Deluxe RVB (model 2) pushed gently by Blues Drive for warm, touch-sensitive Texas blues grit.",
    explanation_id: "Deluxe RVB (model 2) didorong Blues Drive halus untuk karakter blues anget yang responsif terhadap dinamika petikan.",
  },
  {
    id: "arch-classic-rock",
    category: "base_archetype",
    keywords: ["classic rock", "rock", "crunch", "plexi", "marshall", "jcm800", "brit", "acdc", "70s", "80s rock", "rok klasik"],
    delta: {
      genre: "Rock",
      blocks: {
        NG: { enabled: true, modelId: 1, setParams: { knob1: 28, knob2: 42 } },
        BST: { enabled: true, modelId: 4, setParams: { knob1: 24, knob2: 68, knob3: 56 } },
        AMP: { enabled: true, modelId: 12, setParams: { knob2: 64, knob3: 56, knob4: 62, knob5: 58, knob6: 56 } },
        CAB: { enabled: true, modelId: 10, setParams: { knob1: 0, knob2: 1, knob3: 50, knob4: 22, knob5: 70 } },
        RVB: { enabled: true, modelId: 4, setParams: { knob1: 24, knob2: 34 } },
      },
    },
    explanation_en: "Brit 800 (model 12) + Green 412 cab with a mild T Screamer push for punchy classic rock crunch.",
    explanation_id: "Brit 800 (model 12) dengan kabinet Green 412 dan dorongan T Screamer tipis untuk crunch rock klasik yang punchy.",
  },
  {
    id: "arch-hard-rock-lead",
    category: "base_archetype",
    keywords: ["lead", "solo", "melengking", "solo melengking", "shred", "liquid lead", "hi gain lead", "sustain", "lead gitar"],
    delta: {
      genre: "Rock",
      blocks: {
        NG: { enabled: true, modelId: 1, setParams: { knob1: 42, knob2: 40 } },
        BST: { enabled: true, modelId: 4, setParams: { knob1: 28, knob2: 72, knob3: 60 } },
        AMP: { enabled: true, modelId: 14, setParams: { knob2: 74, knob3: 54, knob4: 66, knob5: 60, knob6: 58 } },
        CAB: { enabled: true, modelId: 14, setParams: { knob1: 0, knob2: 1, knob3: 52, knob4: 26, knob5: 74 } },
        DLY: { enabled: true, modelId: 4, setParams: { knob1: 38, knob2: 36, knob3: 32 } },
        RVB: { enabled: true, modelId: 2, setParams: { knob1: 34, knob2: 46 } },
      },
    },
    explanation_en: "SLO 100 (model 14) with pushed mids, digital delay, and plate reverb for soaring, singing lead sustain.",
    explanation_id: "SLO 100 (model 14) dengan mid menonjol, digital delay, dan plate reverb agar solo melengking dengan sustain panjang.",
  },
  {
    id: "arch-modern-metal",
    category: "base_archetype",
    keywords: ["metal", "metal gahar", "gahar", "djent", "chug", "heavy", "high gain", "hi-gain", "higain", "recto", "modern metal", "drop d", "drop c", "berat", "sangarr", "cadas"],
    delta: {
      genre: "Metal",
      blocks: {
        NG: { enabled: true, modelId: 1, setParams: { knob1: 62, knob2: 30 } },
        BST: { enabled: true, modelId: 4, setParams: { knob1: 12, knob2: 86, knob3: 62 } },
        AMP: { enabled: true, modelId: 16, setParams: { knob2: 78, knob3: 56, knob4: 46, knob5: 64, knob6: 54 } },
        CAB: { enabled: true, modelId: 16, setParams: { knob1: 0, knob2: 2, knob3: 52, knob4: 34, knob5: 68 } },
        EQ: { enabled: true, modelId: 1, setParams: { knob1: 36, knob2: 44, knob3: 48, knob4: 52, knob5: 60, knob6: 56, knob7: 54, knob8: 50 } },
      },
    },
    explanation_en: "Dual Rect (model 16) tightened by a fast Noise Gate, clean-boosted T Screamer, and low-end EQ trim for aggressive chug.",
    explanation_id: "Dual Rect (model 16) diketatkan Noise Gate cepat, boost T Screamer low-drive, dan cut low di EQ untuk chug metal yang gahar.",
  },
  {
    id: "arch-funk-pop",
    category: "base_archetype",
    keywords: ["funk", "funky", "pop", "disco", "strat", "quack", "chanky", "rhythm pop", "nile rodgers", "groove"],
    delta: {
      genre: "Pop / Indie",
      blocks: {
        NG: { enabled: false },
        BST: { enabled: false },
        FX: { enabled: true, modelId: 1, setParams: { knob1: 64, knob2: 58 } },
        AMP: { enabled: true, modelId: 2, setParams: { knob2: 30, knob3: 44, knob4: 50, knob5: 72, knob6: 56 } },
        CAB: { enabled: true, modelId: 2, setParams: { knob1: 2, knob2: 1, knob3: 52, knob4: 26, knob5: 80 } },
        RVB: { enabled: true, modelId: 4, setParams: { knob1: 18, knob2: 28 } },
      },
    },
    explanation_en: "Snappy Red Comp into Deluxe RVB with crisp treble and tight low-end cut for percussive funk strumming.",
    explanation_id: "Kompresor snappy masuk ke Deluxe RVB dengan treble renyah dan low cut rapi untuk rhythm funk/pop.",
  },
  {
    id: "arch-ambient-worship",
    category: "base_archetype",
    keywords: ["ambient", "worship", "ambient worship", "swell", "pad", "shimmer", "atmospheric", "post rock", "post-rock", "dreamy", "mengambang", "luas", "syahdu", "gereja", "praise"],
    delta: {
      genre: "Ambient",
      dlyRvbRouting: "parallel",
      blocks: {
        NG: { enabled: false },
        BST: { enabled: false },
        AMP: { enabled: true, modelId: 9, setParams: { knob2: 34, knob3: 52, knob4: 50, knob5: 62, knob6: 56 } },
        CAB: { enabled: true, modelId: 9, setParams: { knob1: 2, knob2: 1, knob3: 50, knob4: 20, knob5: 74 } },
        MOD: { enabled: true, modelId: 2, setParams: { knob1: 30, knob2: 38, knob3: 42 } },
        DLY: { enabled: true, modelId: 2, setParams: { knob1: 52, knob2: 58, knob3: 46 } },
        RVB: { enabled: true, modelId: 3, setParams: { knob1: 72, knob2: 64 } },
      },
    },
    explanation_en: "Parallel Delay + Shimmer Reverb with lush stereo chorus over a chimey Class A 30 for wide ambient worship pads.",
    explanation_id: "Routing paralel Delay + Shimmer Reverb dengan stereo chorus lembut di atas Class A 30 untuk ambience worship yang luas.",
  },
  {
    id: "arch-acoustic",
    category: "base_archetype",
    keywords: ["acoustic", "akustik", "piezo", "unplugged", "fingerstyle", "stageman", "genjrengan"],
    delta: {
      genre: "Bass / Acoustic",
      blocks: {
        NG: { enabled: false },
        BST: { enabled: false },
        AMP: { enabled: true, modelId: 28, setParams: { knob2: 40, knob3: 50, knob4: 46, knob5: 56 } },
        CAB: { enabled: true, modelId: 28, setParams: { knob1: 3, knob2: 1, knob3: 50, knob4: 18, knob5: 80 } },
        RVB: { enabled: true, modelId: 5, setParams: { knob1: 34, knob2: 38 } },
      },
    },
    explanation_en: "Stageman acoustic preamp (model 28) with M-D45 body resonance cab and airy hall reverb.",
    explanation_id: "Preamp akustik Stageman (model 28) dengan kabinet M-D45 dan hall reverb yang natural.",
  },

  // ================= MODIFIERS (EN + ID) =================
  {
    id: "mod-bright",
    category: "modifier",
    keywords: ["bright", "terang", "crisp", "tajam", "sparkly", "nyaring", "treble"],
    delta: { blocks: { AMP: { params: { knob5: 14, knob6: 8 } }, CAB: { params: { knob5: 10 } } } },
    explanation_en: "Boosts amp treble/presence and opens up cab high cut for extra top-end sparkle.",
    explanation_id: "Menambah treble/presence amp dan membuka high cut kabinet agar lebih terang.",
  },
  {
    id: "mod-dark-warm",
    category: "modifier",
    keywords: ["warm", "dark", "hangat", "anget", "gelap", "bulat", "thick", "tebal", "fat", "lembut", "smooth"],
    delta: { blocks: { AMP: { params: { knob3: 10, knob5: -12, knob6: -8 } }, CAB: { params: { knob5: -12 } } } },
    explanation_en: "Adds low-end body and tames high frequencies for a warmer, smoother response.",
    explanation_id: "Menambah body bass dan menurunkan treble/high cut agar karakter lebih hangat dan bulat.",
  },
  {
    id: "mod-tight",
    category: "modifier",
    keywords: ["tight", "ketat", "punchy", "nendang", "focused", "fokus", "palm mute", "rapi"],
    delta: { blocks: { NG: { enabled: true, modelId: 1, params: { knob1: 12 } }, BST: { enabled: true, modelId: 4, setParams: { knob1: 10, knob2: 84, knob3: 60 } }, CAB: { params: { knob4: 14 } } } },
    explanation_en: "Engages tight noise gate, clean overdrive boost, and higher cab low cut to tighten palm mutes.",
    explanation_id: "Mengaktifkan noise gate ketat, boost overdrive low-drive, dan menaikkan low cut kabinet agar palm mute lebih rapi.",
  },
  {
    id: "mod-scooped",
    category: "modifier",
    keywords: ["scoop", "scooped", "v-shape", "mid cut", "90s metal", "thrash"],
    delta: { blocks: { AMP: { params: { knob3: 10, knob4: -16, knob5: 10 } }, EQ: { enabled: true, modelId: 1, setParams: { knob1: 62, knob2: 54, knob3: 40, knob4: 34, knob5: 44, knob6: 58, knob7: 62, knob8: 50 } } } },
    explanation_en: "Scoops midrange while lifting lows and highs for classic thrash/90s rhythm snap.",
    explanation_id: "Menurunkan frekuensi mid dan mengangkat bass/treble untuk karakter thrash/metal 90-an.",
  },
  {
    id: "mod-mid-push",
    category: "modifier",
    keywords: ["mid boost", "mid push", "cut through", "tembus mix", "honky", "mid forward"],
    delta: { blocks: { AMP: { params: { knob4: 16 } }, EQ: { enabled: true, modelId: 1, setParams: { knob1: 44, knob2: 48, knob3: 56, knob4: 64, knob5: 62, knob6: 52, knob7: 48, knob8: 54 } } } },
    explanation_en: "Pushes upper mids so the guitar cuts cleanly through a dense band mix.",
    explanation_id: "Menaikkan mid agar gitar lebih menonjol dan tembus di dalam mix band.",
  },
  {
    id: "mod-chorus",
    category: "modifier",
    keywords: ["chorus", "korus", "lush", "80s clean", "detune"],
    delta: { blocks: { MOD: { enabled: true, modelId: 2, setParams: { knob1: 36, knob2: 48, knob3: 46 } } } },
    explanation_en: "Adds Stereo Chorus (MOD model 2) for wide shimmer and 80s texture.",
    explanation_id: "Menambahkan Stereo Chorus (MOD model 2) untuk tekstur lebar khas 80-an.",
  },
  {
    id: "mod-phaser",
    category: "modifier",
    keywords: ["phaser", "phase", "swirl", "van halen", "psychedelic"],
    delta: { blocks: { MOD: { enabled: true, modelId: 11, setParams: { knob1: 42, knob2: 50 } } } },
    explanation_en: "Engages Phase 90 (MOD model 11) for classic swirling sweep.",
    explanation_id: "Mengaktifkan Phase 90 (MOD model 11) untuk efek putaran sweep klasik.",
  },
  {
    id: "mod-tremolo",
    category: "modifier",
    keywords: ["tremolo", "pulse", "vintage surf", "wobbly"],
    delta: { blocks: { MOD: { enabled: true, modelId: 10, setParams: { knob1: 48, knob2: 55 } } } },
    explanation_en: "Adds vintage Tremolo modulation for rhythmic volume movement.",
    explanation_id: "Menambahkan Tremolo vintage untuk dinamika volume yang berayun.",
  },
  {
    id: "mod-delay-tape",
    category: "modifier",
    keywords: ["delay", "echo", "tape echo", "slapback", "gema", "pantul"],
    delta: { blocks: { DLY: { enabled: true, modelId: 3, setParams: { knob1: 40, knob2: 38, knob3: 32 } } } },
    explanation_en: "Adds warm Tape Echo repeats that blend smoothly behind your playing.",
    explanation_id: "Menambahkan Tape Echo hangat yang menyatu rapi di belakang permainan.",
  },
  {
    id: "mod-reverb-big",
    category: "modifier",
    keywords: ["reverb", "hall", "plate", "spacious", "gema besar", "luas", "roomy", "basah", "wet"],
    delta: { blocks: { RVB: { enabled: true, modelId: 5, setParams: { knob1: 58, knob2: 54 } } } },
    explanation_en: "Opens up a spacious Hall reverb for extra depth and room tail.",
    explanation_id: "Membuka Hall reverb yang luas untuk kedalaman suara lebih besar.",
  },
  {
    id: "mod-comp",
    category: "modifier",
    keywords: ["compress", "compressor", "comp", "kompresor", "even", "sustain clean", "pick attack"],
    delta: { blocks: { FX: { enabled: true, modelId: 3, setParams: { knob1: 48, knob2: 58 } } } },
    explanation_en: "Engages Studio Comp (FX model 3) to even out dynamics and add clean sustain.",
    explanation_id: "Mengaktifkan Studio Comp (FX model 3) agar dinamika lebih rata dan sustain lebih panjang.",
  },
  {
    id: "mod-more-gain",
    category: "modifier",
    keywords: ["gain", "more gain", "distorsi", "distortion", "dirty", "kotor", "crunchier", "galak"],
    delta: { blocks: { AMP: { params: { knob2: 16 } } } },
    explanation_en: "Increases amp gain for extra saturation and harmonic grit.",
    explanation_id: "Menaikkan gain amp untuk distorsi dan saturasi lebih tebal.",
  },
  {
    id: "mod-less-gain",
    category: "modifier",
    keywords: ["cleaner", "kurang gain", "tipisin", "low gain", "clean up"],
    delta: { blocks: { AMP: { params: { knob2: -18 } }, BST: { params: { knob1: -14 } } } },
    explanation_en: "Pulls back amp and boost gain to preserve pick clarity and dynamics.",
    explanation_id: "Menurunkan gain amp dan booster agar kejernihan petikan lebih terjaga.",
  },

  // ================= ARTIST REFERENCES =================
  {
    id: "artist-john-mayer",
    category: "artist_ref",
    keywords: ["john mayer", "mayer", "slow dancing", "gravity"],
    delta: {
      genre: "Blues",
      blocks: {
        BST: { enabled: true, modelId: 5, setParams: { knob1: 30, knob2: 64, knob3: 56 } },
        AMP: { enabled: true, modelId: 5, setParams: { knob2: 36, knob3: 54, knob4: 44, knob5: 62, knob6: 56 } },
        CAB: { enabled: true, modelId: 5, setParams: { knob1: 2, knob2: 1, knob3: 50, knob4: 20, knob5: 76 } },
        RVB: { enabled: true, modelId: 1, setParams: { knob1: 40, knob2: 44 } },
      },
    },
    explanation_en: "Scooped American clean platform with spring reverb and light Blues Drive for silky neck-pickup phrasing.",
    explanation_id: "Platform clean Amerika mid-scoop tipis dengan spring reverb dan Blues Drive ringan khas permainan neck pickup.",
  },
  {
    id: "artist-gilmour",
    category: "artist_ref",
    keywords: ["pink floyd", "gilmour", "david gilmour", "comfortably numb", "time solo"],
    delta: {
      genre: "Rock",
      blocks: {
        FX: { enabled: true, modelId: 1, setParams: { knob1: 52, knob2: 60 } },
        BST: { enabled: true, modelId: 7, setParams: { knob1: 62, knob2: 66, knob3: 52 } },
        AMP: { enabled: true, modelId: 6, setParams: { knob2: 48, knob3: 56, knob4: 58, knob5: 58, knob6: 56 } },
        CAB: { enabled: true, modelId: 10, setParams: { knob1: 0, knob2: 1, knob3: 50, knob4: 20, knob5: 72 } },
        DLY: { enabled: true, modelId: 4, setParams: { knob1: 48, knob2: 42, knob3: 44 } },
        RVB: { enabled: true, modelId: 5, setParams: { knob1: 44, knob2: 52 } },
      },
    },
    explanation_en: "Hiwire headroom amp (model 6) pushed by Red Dirt with wide dotted-style delay and hall tail.",
    explanation_id: "Hiwire headroom besar (model 6) didorong Red Dirt dengan delay dan hall reverb lebar.",
  },
  {
    id: "artist-srv",
    category: "artist_ref",
    keywords: ["srv", "stevie ray vaughan", "pride and joy", "texas flood"],
    delta: {
      genre: "Blues",
      blocks: {
        BST: { enabled: true, modelId: 4, setParams: { knob1: 28, knob2: 80, knob3: 58 } },
        AMP: { enabled: true, modelId: 3, setParams: { knob2: 52, knob3: 60, knob4: 62, knob5: 60, knob6: 54 } },
        CAB: { enabled: true, modelId: 3, setParams: { knob1: 0, knob2: 1, knob3: 52, knob4: 18, knob5: 72 } },
        RVB: { enabled: true, modelId: 1, setParams: { knob1: 30, knob2: 38 } },
      },
    },
    explanation_en: "Bass Mate 4x10 pushed by a hot-level T Screamer for thick Texas bite and midrange bark.",
    explanation_id: "Bass Mate 4x10 didorong level tinggi T Screamer untuk karakter Texas blues tebal dan menggigit.",
  },
  {
    id: "artist-metallica",
    category: "artist_ref",
    keywords: ["metallica", "hetfield", "master of puppets", "enter sandman", "thrash"],
    delta: {
      genre: "Metal",
      blocks: {
        NG: { enabled: true, modelId: 1, setParams: { knob1: 60, knob2: 32 } },
        BST: { enabled: true, modelId: 4, setParams: { knob1: 14, knob2: 80, knob3: 60 } },
        AMP: { enabled: true, modelId: 16, setParams: { knob2: 76, knob3: 62, knob4: 34, knob5: 66, knob6: 56 } },
        CAB: { enabled: true, modelId: 13, setParams: { knob1: 0, knob2: 2, knob3: 52, knob4: 32, knob5: 70 } },
        EQ: { enabled: true, modelId: 1, setParams: { knob1: 64, knob2: 58, knob3: 38, knob4: 30, knob5: 42, knob6: 62, knob7: 60, knob8: 50 } },
      },
    },
    explanation_en: "Classic V-curve scooped rhythm EQ into a V30 4x12 cab for tight, biting thrash downpicking.",
    explanation_id: "EQ V-curve klasik dengan kabinet V30 4x12 untuk riff thrash yang tajam dan padat.",
  },
  {
    id: "artist-satriani-vai",
    category: "artist_ref",
    keywords: ["joe satriani", "satriani", "steve vai", "vai", "surfing with the alien", "tender surrender"],
    delta: {
      genre: "Rock",
      blocks: {
        NG: { enabled: true, modelId: 1, setParams: { knob1: 42, knob2: 38 } },
        BST: { enabled: true, modelId: 4, setParams: { knob1: 30, knob2: 72, knob3: 62 } },
        AMP: { enabled: true, modelId: 14, setParams: { knob2: 76, knob3: 52, knob4: 66, knob5: 64, knob6: 60 } },
        CAB: { enabled: true, modelId: 13, setParams: { knob1: 0, knob2: 1, knob3: 52, knob4: 26, knob5: 74 } },
        DLY: { enabled: true, modelId: 4, setParams: { knob1: 42, knob2: 38, knob3: 36 } },
        RVB: { enabled: true, modelId: 2, setParams: { knob1: 34, knob2: 44 } },
      },
    },
    explanation_en: "Harmonic-rich SLO 100 lead rig with tight T Screamer push, stereo digital delay, and plate reverb.",
    explanation_id: "SLO 100 lead kaya harmonik dengan T Screamer, digital delay stereo, dan plate reverb.",
  },

  // ================= NUX TRIDENT AUTO-WORKAROUND RULES =================
  {
    id: "wa-dual-drive",
    category: "workaround_rule",
    keywords: ["dual drive", "two drives", "stack drive", "gain staging", "ts + klon", "klon + ts", "tumpuk drive", "2 drive", "dua overdrive", "stack pedal", "2 booster"],
    delta: {
      blocks: {
        BST: { enabled: true, modelId: 4, setParams: { knob1: 28, knob2: 70, knob3: 58 } },
        AMP: { enabled: true, modelId: 7, setParams: { knob2: 52, knob3: 56, knob4: 60, knob5: 58, knob6: 54 } },
        EQ: { enabled: true, modelId: 1, setParams: { knob1: 46, knob2: 50, knob3: 56, knob4: 60, knob5: 58, knob6: 52, knob7: 50, knob8: 54 } },
      },
    },
    workaround_note_en: "Trident has 1 BST slot: used natural breakup AMP (Cali Crunch) as gain stage 1 + 1 T Screamer BST + mid-focused EQ.",
    workaround_note_id: "Trident hanya memiliki 1 slot BST: menggunakan AMP crunch natural sebagai stage 1 + 1 BST T Screamer + EQ mid-focus.",
  },
  {
    id: "wa-boutique-amp",
    category: "workaround_rule",
    keywords: ["dumble", "two-rock", "two rock", "matchless", "ods", "overdrive special", "boutique", "trainwreck", "fuchs", "ceriatone", "morgan"],
    delta: {
      blocks: {
        AMP: { enabled: true, modelId: 23, setParams: { knob2: 46, knob3: 58, knob4: 62, knob5: 56, knob6: 54 } },
        CAB: { enabled: true, modelId: 20, setParams: { knob1: 2, knob2: 1, knob3: 52, knob4: 20, knob5: 72 } },
        EQ: { enabled: true, modelId: 1, setParams: { knob1: 48, knob2: 52, knob3: 56, knob4: 60, knob5: 58, knob6: 52, knob7: 48, knob8: 52 } },
      },
    },
    workaround_note_en: "Unlisted boutique amp: mapped to closest Trident Match D30 + EQ sculpting. Tip: load a Custom IR in CAB for even closer voicing.",
    workaround_note_id: "Amp butik tidak tersedia native: dipetakan ke Match D30 terdekat + pembentukan EQ. Tips: gunakan Custom IR di slot CAB agar lebih mirip.",
  },
  {
    id: "wa-shimmer-pad",
    category: "workaround_rule",
    keywords: ["ultra ambient", "massive pad", "freeze", "cloud reverb", "bigsky", "strymon", "pitch shimmer", "octave reverb", "pad luas", "shimmer panjang"],
    delta: {
      dlyRvbRouting: "parallel",
      blocks: {
        MOD: { enabled: true, modelId: 5, setParams: { knob1: 24, knob2: 42, knob3: 46 } },
        DLY: { enabled: true, modelId: 2, setParams: { knob1: 60, knob2: 64, knob3: 50 } },
        RVB: { enabled: true, modelId: 3, setParams: { knob1: 78, knob2: 70 } },
      },
    },
    workaround_note_en: "No dedicated granular/freeze pedal: used parallel Rotary/Chorus MOD + long Mod Delay + Shimmer RVB for expansive pad sustain.",
    workaround_note_id: "Tidak ada pedal freeze/granular khusus: memakai routing paralel MOD Rotary/Chorus + Mod Delay panjang + Shimmer RVB.",
  },
  {
    id: "wa-tight-metal-silent",
    category: "workaround_rule",
    keywords: ["no noise", "silent metal", "tanpa noise", "noise free metal", "anti dengung", "bebas noise", "tight metal"],
    delta: {
      blocks: {
        NG: { enabled: true, modelId: 1, setParams: { knob1: 68, knob2: 26 } },
        BST: { enabled: true, modelId: 4, setParams: { knob1: 8, knob2: 88, knob3: 60 } },
        AMP: { enabled: true, modelId: 17, setParams: { knob2: 74, knob3: 52, knob4: 54, knob5: 62, knob6: 54 } },
        EQ: { enabled: true, modelId: 1, setParams: { knob1: 30, knob2: 42, knob3: 50, knob4: 56, knob5: 60, knob6: 56, knob7: 54, knob8: 52 } },
      },
    },
    workaround_note_en: "Auto-engaged fast Noise Gate (NG) + low-drive T Screamer + Die VH4 + low-end EQ cut for tight, low-noise high gain.",
    workaround_note_id: "Otomatis mengaktifkan Noise Gate cepat (NG) + T Screamer low-drive + Die VH4 + low-cut EQ agar high gain rapat dan minim noise.",
  },
  {
    id: "wa-dual-amp-routing",
    category: "workaround_rule",
    keywords: ["dual amp", "stereo amp", "bi-amp", "wet dry wet", "wet/dry", "2 amp", "dua amp"],
    delta: {
      dlyRvbRouting: "parallel",
      blocks: {
        EQ: { enabled: true, modelId: 1, setParams: { knob1: 46, knob2: 52, knob3: 54, knob4: 58, knob5: 56, knob6: 54, knob7: 52, knob8: 54 } },
        DLY: { enabled: true, modelId: 5, setParams: { knob1: 36, knob2: 40, knob3: 32 } },
      },
    },
    workaround_note_en: "Trident supports 1 AMP block: adapted to Parallel DLY/RVB routing with Pan Delay + EQ shaping to emulate stereo dual-amp width.",
    workaround_note_id: "Trident mendukung 1 blok AMP: diadaptasi memakai routing paralel DLY/RVB dengan Pan Delay + EQ untuk kesan lebar seperti dual-amp.",
  },

  // ================= NEGATION & INTENSITY TOKENS =================
  {
    id: "neg-global",
    category: "negation",
    keywords: ["no", "without", "less", "not", "skip", "disable", "tanpa", "jangan", "kurang", "gak usah", "ga usah", "tidak pakai", "no need", "remove"],
    delta: {},
    explanation_en: "Negation markers disable matching blocks or invert relative knob deltas.",
    explanation_id: "Kata negasi mematikan blok terkait atau membalikkan arah perubahan knob.",
  },
  {
    id: "int-strong",
    category: "intensity",
    keywords: ["very", "super", "ultra", "extreme", "massive", "heavy", "banget", "parah", "poll", "maksimal", "sangat", "bangett"],
    delta: { patchLevelDelta: 0 },
    explanation_en: "Scales relative parameter adjustments by 1.4x.",
    explanation_id: "Mengalikan penyesuaian parameter relatif sebesar 1.4x.",
  },
  {
    id: "int-mild",
    category: "intensity",
    keywords: ["slight", "slightly", "subtle", "a bit", "little", "soft", "tipis", "dikit", "sedikit", "agak", "halus", "kalem"],
    delta: { patchLevelDelta: 0 },
    explanation_en: "Scales relative parameter adjustments by 0.5x.",
    explanation_id: "Mengalikan penyesuaian parameter relatif sebesar 0.5x.",
  },
];

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchWithRetry(url, timeoutMs, maxRetries) {
  let lastErr;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml" },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < maxRetries) await sleep(600 * (attempt + 1));
    }
  }
  throw lastErr;
}

const BOUTIQUE_WATCHLIST = [
  "dumble", "two-rock", "matchless", "trainwreck", "bogner", "friedman",
  "soldano", "mesa", "orange", "suhr", "bad cat", "dr. z", "roland", "fender",
  "marshall", "vox", "peavey", "diezel", "engls", "hiwatt", "strymon",
];

function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

async function main() {
  const cfg = JSON.parse(fs.readFileSync(SOURCES_PATH, "utf8"));
  const entriesById = new Map();
  let mergedDuplicates = 0;

  const upsertEntry = (raw) => {
    if (!raw?.id || !VALID_CATEGORIES.has(raw.category)) return;
    const cleanKeywords = [...new Set((raw.keywords || []).map((k) => String(k).trim().toLowerCase()).filter(Boolean))];
    const normalized = {
      id: String(raw.id).trim().toLowerCase(),
      version: cfg.version || "1.0",
      category: raw.category,
      keywords: cleanKeywords,
      delta: normalizeDelta(raw.delta),
      workaround_note_en: raw.workaround_note_en || null,
      workaround_note_id: raw.workaround_note_id || null,
      explanation_en: raw.explanation_en || null,
      explanation_id: raw.explanation_id || null,
    };

    if (entriesById.has(normalized.id)) {
      mergedDuplicates++;
      const prev = entriesById.get(normalized.id);
      prev.keywords = [...new Set([...prev.keywords, ...normalized.keywords])];
      if (!prev.explanation_en && normalized.explanation_en) prev.explanation_en = normalized.explanation_en;
      if (!prev.explanation_id && normalized.explanation_id) prev.explanation_id = normalized.explanation_id;
    } else {
      entriesById.set(normalized.id, normalized);
    }
  };

  for (const entry of CURATED_ENTRIES) upsertEntry(entry);

  // Ingest deep enriched artist/band/rig database from data/seed/enriched/*.json
  if (fs.existsSync(ENRICHED_DIR)) {
    const files = fs.readdirSync(ENRICHED_DIR).filter((f) => f.endsWith(".json")).sort();
    for (const file of files) {
      try {
        const doc = JSON.parse(fs.readFileSync(path.join(ENRICHED_DIR, file), "utf8"));
        const band = String(doc.band || "").trim();
        if (!band) continue;
        const slug = `artist-${file.replace(/\.json$/i, "").toLowerCase()}`;
        if (entriesById.has(slug)) continue;

        const guitarists = Array.isArray(doc.guitarists)
          ? doc.guitarists.map((g) => String(g?.name || "").trim()).filter(Boolean)
          : [];
        const allGear = [];
        for (const era of Array.isArray(doc.eras) ? doc.eras : []) {
          for (const g of Array.isArray(era?.gear) ? era.gear : []) {
            if (g && g.name) allGear.push(g);
          }
        }
        const guitars = [...new Set(allGear.filter((g) => g.type === "guitar").map((g) => String(g.name).trim()))];
        const amps = [...new Set(allGear.filter((g) => g.type === "amp").map((g) => String(g.name).trim()))];
        const pedals = [...new Set(allGear.filter((g) => g.type === "pedal").map((g) => String(g.name).trim()))];
        const songs = Array.isArray(doc.songs)
          ? doc.songs.map((s) => String(s?.title || s || "").trim()).filter(Boolean).slice(0, 3)
          : [];

        // Map real amp/genre cues to closest valid NUX Trident AMP + CAB model IDs
        const ampText = amps.join(" ").toLowerCase();
        const pedalText = pedals.join(" ").toLowerCase();
        let ampId = 12; // BRIT 800 default
        let cabId = 10; // GREEN 412
        let genre = "Rock";
        let gain = 62;
        let bass = 54;
        let mid = 58;
        let treble = 58;
        let useNg = false;
        let bstId = 4;
        let useBst = false;
        let useDly = false;
        let useRvb = true;
        let rvbId = 4;
        let useMod = false;
        let modId = 2;

        if (/dual rect|mesa|rectifier|mark iv|mark v/.test(ampText)) {
          ampId = 16; cabId = 16; genre = "Metal"; gain = 76; bass = 58; mid = 46; treble = 62; useNg = true; useBst = true;
        } else if (/5150|6505|evh|peavey/.test(ampText)) {
          ampId = 26; cabId = 26; genre = "Metal"; gain = 78; bass = 54; mid = 52; treble = 62; useNg = true; useBst = true;
        } else if (/diezel|vh4/.test(ampText)) {
          ampId = 17; cabId = 25; genre = "Metal"; gain = 76; bass = 54; mid = 54; treble = 60; useNg = true; useBst = true;
        } else if (/soldano|slo/.test(ampText)) {
          ampId = 14; cabId = 14; genre = "Rock"; gain = 72; bass = 52; mid = 64; treble = 62; useNg = true; useBst = true; useDly = true;
        } else if (/bogner|uberschall/.test(ampText)) {
          ampId = 25; cabId = 25; genre = "Metal"; gain = 78; bass = 58; mid = 50; treble = 60; useNg = true;
        } else if (/hiwatt|dr103/.test(ampText)) {
          ampId = 6; cabId = 10; genre = "Rock"; gain = 48; bass = 56; mid = 58; treble = 58; useDly = true; rvbId = 5;
        } else if (/twin/.test(ampText)) {
          ampId = 5; cabId = 5; genre = "Clean / Jazz"; gain = 32; bass = 54; mid = 50; treble = 66; rvbId = 1;
        } else if (/deluxe|princeton|bassman|super reverb|fender/.test(ampText)) {
          ampId = 2; cabId = 2; genre = "Blues"; gain = 44; bass = 56; mid = 56; treble = 60; useBst = /screamer|overdrive|blues/.test(pedalText); bstId = 5; rvbId = 1;
        } else if (/vox|ac30|ac15/.test(ampText)) {
          ampId = 9; cabId = 9; genre = "Pop / Indie"; gain = 46; bass = 50; mid = 56; treble = 64; useDly = true; rvbId = 2;
        } else if (/jc-?120|jazz chorus|roland/.test(ampText)) {
          ampId = 1; cabId = 1; genre = "Clean / Jazz"; gain = 24; bass = 56; mid = 54; treble = 58; useMod = true; rvbId = 4;
        } else if (/plexi|1959|super lead|1987/.test(ampText)) {
          ampId = 10; cabId = 10; genre = "Rock"; gain = 60; bass = 54; mid = 60; treble = 60; useBst = true;
        } else if (/dumble|two-?rock|matchless/.test(ampText)) {
          ampId = 23; cabId = 20; genre = "Blues"; gain = 48; bass = 58; mid = 62; treble = 56; rvbId = 2;
        } else if (/friedman/.test(ampText)) {
          ampId = 15; cabId = 15; genre = "Rock"; gain = 70; bass = 56; mid = 58; treble = 60; useNg = true;
        }

        if (/metal|slayer|slipknot|meshuggah|pantera|gojira|death|anthrax|cannibal|kreator|megadeth|sepultura|lamb-of-god|machine-head|opeth|arch-enemy|children-of-bodom|exodus|bullet-for-my-valentine|disturbed/.test(file.toLowerCase())) {
          genre = "Metal";
          useNg = true;
          gain = Math.max(gain, 74);
        }
        if (/chorus|ce-?1|ce-?2/.test(pedalText)) { useMod = true; modId = 2; }
        if (/phaser|phase 90/.test(pedalText)) { useMod = true; modId = 11; }
        if (/flanger/.test(pedalText)) { useMod = true; modId = 3; }
        if (/delay|echo|memory man|dd-/.test(pedalText)) { useDly = true; }
        if (/big muff|fuzz/.test(pedalText)) { useBst = true; bstId = 7; }
        else if (/tube screamer|ts-?9|ts-?808/.test(pedalText)) { useBst = true; bstId = 4; }

        const primaryGuitar = guitars[0] || "Electric Guitar";
        const primaryAmp = amps[0] || "Classic Tube Amp";
        const pickupGuess = /strat|tele|single|jaguar|jazzmaster/i.test(primaryGuitar)
          ? "Single-Coil (Neck / Position 4)"
          : /les paul|sg|explorer|flying v|prs|ibanez|schecter|esp|jackson|hb|humbucker/i.test(primaryGuitar)
            ? "Bridge Humbucker"
            : "Bridge / Neck Pickup";
        const kwSet = new Set([
          band.toLowerCase(),
          ...guitarists.map((n) => n.toLowerCase()),
          ...guitarists.map((n) => n.toLowerCase().split(/\s+/).pop()).filter((w) => w && w.length >= 4),
          ...songs.map((s) => s.toLowerCase()),
        ]);

        const rigSummary = [
          primaryAmp,
          primaryGuitar,
          pedals.length ? pedals.slice(0, 2).join(", ") : null,
        ].filter(Boolean).join(" · ");

        upsertEntry({
          id: slug,
          category: "artist_ref",
          keywords: Array.from(kwSet),
          delta: {
            genre,
            meta: {
              guitar: primaryGuitar,
              pickup: pickupGuess,
              songs: songs.length > 0 ? songs : [`${band} signature tone`],
            },
            blocks: {
              NG: { enabled: useNg, modelId: 1, setParams: { knob1: useNg ? 54 : 24, knob2: 34 } },
              BST: { enabled: useBst, modelId: bstId, setParams: { knob1: bstId === 7 ? 62 : 24, knob2: 72, knob3: 56 } },
              AMP: { enabled: true, modelId: ampId, setParams: { knob2: gain, knob3: bass, knob4: mid, knob5: treble, knob6: 56 } },
              CAB: { enabled: true, modelId: cabId, setParams: { knob1: 0, knob2: 1, knob3: 52, knob4: genre === "Metal" ? 30 : 20, knob5: genre === "Metal" ? 70 : 74 } },
              MOD: { enabled: useMod, modelId: modId, setParams: { knob1: 36, knob2: 44, knob3: 42 } },
              DLY: { enabled: useDly, modelId: 3, setParams: { knob1: 42, knob2: 38, knob3: 32 } },
              RVB: { enabled: useRvb, modelId: rvbId, setParams: { knob1: 34, knob2: 42 } },
            },
          },
          explanation_en: `${band}${guitarists.length ? ` (${guitarists[0]})` : ""} rig: ${rigSummary}.`,
          explanation_id: `Rig ${band}${guitarists.length ? ` (${guitarists[0]})` : ""}: ${rigSummary}.`,
        });
      } catch {
        // Skip malformed seed file gracefully
      }
    }
  }

  const skippedUrls = [];
  const harvestedMentions = new Set();
  const offlineMode = process.argv.includes("--offline");

  if (!offlineMode) {
    for (const src of cfg.sources || []) {
      try {
        console.log(`Fetching ${src.url} ...`);
        const html = await fetchWithRetry(src.url, cfg.timeoutMs || 10000, cfg.maxRetries ?? 2);
        const text = stripHtml(html);
        for (const gear of BOUTIQUE_WATCHLIST) {
          if (text.includes(gear)) harvestedMentions.add(gear);
        }
        await sleep(cfg.rateLimitMs || 1200);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn(`Skipped ${src.url}: ${msg}`);
        skippedUrls.push({ url: src.url, reason: msg });
      }
    }
  } else {
    console.log("Running in --offline mode (using built-in curated dictionary only).");
  }

  // Enrich boutique workaround keywords with any newly observed unlisted brands
  const boutiqueWa = entriesById.get("wa-boutique-amp");
  if (boutiqueWa && harvestedMentions.size > 0) {
    const unlisted = ["bad cat", "trainwreck", "two-rock", "dumble", "matchless", "dr. z"];
    for (const brand of unlisted) {
      if (harvestedMentions.has(brand) && !boutiqueWa.keywords.includes(brand)) {
        boutiqueWa.keywords.push(brand);
      }
    }
  }

  const allEntries = Array.from(entriesById.values());
  const countsByCategory = {};
  for (const e of allEntries) {
    countsByCategory[e.category] = (countsByCategory[e.category] || 0) + 1;
  }

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const seedOutPath = path.join(OUTPUT_DIR, "kb-seed-full.json");
  const reportOutPath = path.join(OUTPUT_DIR, "harvest-report.md");

  fs.writeFileSync(
    seedOutPath,
    JSON.stringify({ version: cfg.version || "1.0", generatedAt: new Date().toISOString(), entries: allEntries }, null, 2),
    "utf8",
  );

  const reportLines = [
    "# Tone KB Harvest Report",
    "",
    `- **Generated:** ${new Date().toISOString()}`,
    `- **KB Version:** ${cfg.version || "1.0"}`,
    `- **Total Entries:** ${allEntries.length}`,
    `- **Duplicates Merged:** ${mergedDuplicates}`,
    `- **Gear Mentions Detected:** ${harvestedMentions.size ? Array.from(harvestedMentions).sort().join(", ") : "none (offline or skipped)"}`,
    "",
    "## Entries by Category",
    "",
    ...Object.entries(countsByCategory).map(([cat, n]) => `- \`${cat}\`: **${n}**`),
    "",
    "## Skipped URLs",
    "",
    ...(skippedUrls.length === 0
      ? ["- None"]
      : skippedUrls.map((s) => `- ${s.url} — \`${s.reason}\``)),
    "",
  ];
  fs.writeFileSync(reportOutPath, reportLines.join("\n"), "utf8");

  console.log(`Saved ${allEntries.length} entries to ${seedOutPath}`);
  console.log(`Saved report to ${reportOutPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
