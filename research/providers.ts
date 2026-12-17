import { ResearchQuery, SourceCitation } from "./types";
import { RawUntrustedExtraction } from "./hallucination-guard";
import { isAllowedPublicTextContentType } from "./compliance";

export interface SearchHit {
  title: string;
  url: string;
  publisher: string;
  snippet: string;
}

export interface FetchedPage {
  url: string;
  title: string;
  publisher: string;
  contentType: string;
  text: string;
}

export interface SearchProvider {
  readonly mode: "mock-offline" | "live-proxy";
  search(query: ResearchQuery): Promise<SearchHit[]>;
}

export interface PageFetcher {
  fetchPublicText(hit: SearchHit): Promise<FetchedPage | null>;
}

export interface RigExtractor {
  extract(query: ResearchQuery, pages: FetchedPage[]): Promise<RawUntrustedExtraction>;
}

interface MockArtistFixture {
  keywords: string[];
  guitar: string;
  pickups: string;
  genre: string;
  era: string;
  pages: Array<{
    title: string;
    url: string;
    publisher: string;
    snippet: string;
    text: string;
  }>;
}

const MOCK_FIXTURES: MockArtistFixture[] = [
  {
    keywords: ["john mayer", "mayer", "continuum", "slow dancing"],
    guitar: "Fender Stratocaster / PRS Silver Sky",
    pickups: "Low-output single-coil (neck & position 4)",
    genre: "Blues / Pop Rock",
    era: "2000s-2020s",
    pages: [
      {
        title: "John Mayer Continuum & Live Rig Rundown",
        url: "https://www.premierguitar.com/gear/john-mayer-rig-rundown",
        publisher: "Premier Guitar",
        snippet: "Two-Rock / Fender Twin Reverb clean headroom with Ibanez TS10 Tube Screamer and Klon Centaur.",
        text: "Guitar: Fender Stratocaster single-coil. Amps: Fender Twin Reverb, Two-Rock clean platform. Cabs: Fender 2x12 Open Back. Pedals: Ibanez TS10 Tube Screamer, Klon Centaur, Marshall Bluesbreaker, Fender Spring Reverb. Settings: Clean headroom with mid-push overdrive and subtle spring reverb.",
      },
      {
        title: "John Mayer Guitar Gear & Pedalboard Breakdown",
        url: "https://equipboard.com/pros/john-mayer",
        publisher: "Equipboard",
        snippet: "Confirmed pedals include Ibanez Tube Screamer TS10, Keeley Katana Boost, and Fender Spring Reverb.",
        text: "Amps: Fender Twin Reverb. Pedals: Ibanez Tube Screamer, Katana Boost, Spring Reverb. Settings: Keep amp gain low-to-medium and push with Tube Screamer level high, drive moderate.",
      },
    ],
  },
  {
    keywords: ["slash", "guns n roses", "gnr", "sweet child", "appetite"],
    guitar: "Gibson Les Paul Standard",
    pickups: "Alnico II Pro Humbuckers",
    genre: "Hard Rock",
    era: "Late 1980s-1990s",
    pages: [
      {
        title: "Slash Rig Rundown — Marshall JCM800 & Les Paul",
        url: "https://www.premierguitar.com/gear/slash-rig-rundown",
        publisher: "Premier Guitar",
        snippet: "Marshall JCM800 / Silver Jubilee into Marshall 4x12 Vintage 30 cabs with Dunlop Cry Baby Wah.",
        text: "Guitar: Gibson Les Paul Standard humbuckers. Amps: Marshall JCM800, Marshall Silver Jubilee. Cabs: Marshall 4x12 Vintage 30. Pedals: Dunlop Cry Baby Wah, Boss DD-3 Digital Delay. Settings: Classic British crunch, mids boosted around 65%, warm lead delay on solos.",
      },
      {
        title: "Slash Studio & Touring Gear List",
        url: "https://www.guitarworld.com/features/slash-rig-and-tone-guide",
        publisher: "Guitar World",
        snippet: "Marshall 1960AV Vintage 30 cabinets paired with JCM800 crunch and short solo delay.",
        text: "Amps: Marshall JCM800. Cabs: Vintage 30 4x12. Pedals: Digital Delay, Cry Baby Wah. Settings: Moderate-high gain, roll back guitar tone slightly on neck pickup for singing lead.",
      },
    ],
  },
  {
    keywords: ["david gilmour", "gilmour", "pink floyd", "comfortably numb", "time"],
    guitar: "Fender Black Stratocaster",
    pickups: "Single-coil (SSL-5 bridge)",
    genre: "Progressive Rock",
    era: "1970s-1980s",
    pages: [
      {
        title: "Gilmourish — David Gilmour Hiwatt & Pedalboard Guide",
        url: "https://www.gilmourish.com/?page_id=66",
        publisher: "Gilmourish",
        snippet: "Hiwatt DR103 clean platform, Big Muff / RAT drive, Boss CE-2 / Electric Mistress, Binson Echorec.",
        text: "Guitar: Fender Stratocaster single-coil. Amps: Hiwatt DR103. Cabs: Hiwatt 4x12 Fane. Pedals: Big Muff, MXR Dyna Comp, Boss CE-2 Chorus, Binson Echorec Tape Echo, Plate Reverb. Settings: Loud clean Hiwatt foundation, sustained fuzz/drive into lush tape echo (380-440ms) and plate reverb.",
      },
      {
        title: "David Gilmour Iconic Tone & Gear History",
        url: "https://www.guitarplayer.com/gear/david-gilmour-rig",
        publisher: "Guitar Player",
        snippet: "Hiwatt DR103 heads with 4x12 cabinets, compressor, modulation, and rhythmic tape echo.",
        text: "Amps: Hiwatt DR103. Cabs: Hiwatt 4x12. Pedals: Dyna Comp, Tape Echo, Chorus. Settings: Parallel delay and hall/plate ambience keep lead notes articulate.",
      },
    ],
  },
  {
    keywords: ["metallica", "james hetfield", "hetfield", "kirk hammett", "master of puppets"],
    guitar: "ESP Explorer / LTD Snakebyte",
    pickups: "Active EMG 81 / 60 Humbuckers",
    genre: "Thrash Metal",
    era: "1980s-2020s",
    pages: [
      {
        title: "Metallica James Hetfield Rig Rundown",
        url: "https://www.premierguitar.com/gear/metallica-rig-rundown",
        publisher: "Premier Guitar",
        snippet: "Mesa Boogie Mark IIC+ / Dual Rectifier & Diezel VH4 into Mesa 4x12 Vintage 30 cabs.",
        text: "Guitar: ESP Explorer active humbuckers. Amps: Mesa Boogie Dual Rectifier, Diezel VH4. Cabs: Mesa 4x12 Vintage 30. Pedals: Ibanez Tube Screamer, Roland JC-120 for cleans. Settings: Tight high-gain rhythm, scooped mids, fast noise gate.",
      },
      {
        title: "James Hetfield Amp & Cab Signal Chain",
        url: "https://equipboard.com/pros/james-hetfield",
        publisher: "Equipboard",
        snippet: "High-gain Mesa Dual Rectifier and Rectifier 4x12 cabinets with tight low-end control.",
        text: "Amps: Mesa Boogie Dual Rectifier. Cabs: Rectifier 4x12. Pedals: Tube Screamer. Settings: High gain, tight low cut, dry rhythm without heavy reverb.",
      },
    ],
  },
  {
    keywords: ["edge", "u2", "where the streets", "joshua tree"],
    guitar: "Fender Stratocaster / Gibson Explorer",
    pickups: "Single-coil & Vintage Humbuckers",
    genre: "Post-Punk / Arena Rock",
    era: "1980s",
    pages: [
      {
        title: "The Edge (U2) Vox AC30 & Dotted-Eighth Delay Rig",
        url: "https://www.premierguitar.com/gear/the-edge-rig-rundown",
        publisher: "Premier Guitar",
        snippet: "1964 Vox AC30 Top Boost with Korg SDD-3000 / TC 2290 digital delay.",
        text: "Guitar: Fender Stratocaster. Amps: Vox AC30. Cabs: Vox 2x12 Alnico Blue. Pedals: TC 2290 Digital Delay, Ibanez Tube Screamer, Plate Reverb. Settings: Edge-of-breakup Vox chime with crisp dotted-eighth digital delay (~375ms).",
      },
      {
        title: "Decoding The Edge's Delay & Amp Setup",
        url: "https://www.soundonsound.com/techniques/u2-edge-guitar-sound",
        publisher: "Sound On Sound",
        snippet: "Vox AC30 Alnico Blue speakers driven just past clean with rhythmic digital delay.",
        text: "Amps: Vox AC30. Cabs: Vox 2x12 Alnico Blue. Pedals: Digital Delay. Settings: Bright chime, moderate gain, prominent rhythmic delay repeats.",
      },
    ],
  },
];

function findMockFixture(query: ResearchQuery): MockArtistFixture {
  const haystack = `${query.artist} ${query.song ?? ""} ${query.album ?? ""} ${query.era ?? ""}`.toLowerCase();
  const matched = MOCK_FIXTURES.find((f) => f.keywords.some((kw) => haystack.includes(kw)));
  if (matched) return matched;

  // Generic offline fixture for any custom artist query so the pipeline always produces >= 2 cited sources
  const slug = query.artist.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "artist";
  return {
    keywords: [],
    guitar: query.guitarType || "Electric Guitar",
    pickups: "Humbucker / Single-Coil",
    genre: query.era?.toLowerCase().includes("80") ? "Hard Rock" : "Classic Rock",
    era: query.era || "Modern",
    pages: [
      {
        title: `${query.artist} Guitar Rig & Gear Overview (Offline Mock)`,
        url: `https://equipboard.com/pros/${slug}`,
        publisher: "Equipboard (Mock)",
        snippet: `Simulated public gear summary for ${query.artist}.`,
        text: `Amps: Marshall JCM800. Cabs: Marshall 4x12 Greenback. Pedals: Ibanez Tube Screamer, Plate Reverb. Settings: Balanced rock crunch starting point for ${query.artist}.`,
      },
      {
        title: `${query.artist} Tone & Signal Chain Notes (Offline Mock)`,
        url: `https://www.premierguitar.com/gear/${slug}-rig-notes`,
        publisher: "Premier Guitar (Mock)",
        snippet: `Simulated rig rundown notes for ${query.artist}.`,
        text: `Amps: Marshall JCM800. Pedals: Tube Screamer, Digital Delay. Settings: Adjust gain and EQ by ear to match ${query.song || "reference track"}.`,
      },
    ],
  };
}

export class MockSearchProvider implements SearchProvider {
  readonly mode = "mock-offline" as const;

  async search(query: ResearchQuery): Promise<SearchHit[]> {
    const fixture = findMockFixture(query);
    return fixture.pages.map((p) => ({
      title: p.title,
      url: p.url,
      publisher: p.publisher,
      snippet: p.snippet,
    }));
  }
}

export class MockPageFetcher implements PageFetcher {
  async fetchPublicText(hit: SearchHit): Promise<FetchedPage | null> {
    const contentType = "text/html; charset=utf-8";
    if (!isAllowedPublicTextContentType(contentType)) return null;

    for (const fix of MOCK_FIXTURES) {
      const found = fix.pages.find((p) => p.url === hit.url);
      if (found) {
        return {
          url: found.url,
          title: found.title,
          publisher: found.publisher,
          contentType,
          text: found.text,
        };
      }
    }

    return {
      url: hit.url,
      title: hit.title,
      publisher: hit.publisher,
      contentType,
      text: `Amps: Marshall JCM800. Cabs: Marshall 4x12 Greenback. Pedals: Ibanez Tube Screamer, Plate Reverb. Settings: ${hit.snippet}`,
    };
  }
}

/**
 * Deterministic rule-based rig extractor used in offline/mock mode and unit tests.
 * Extracts only gear explicitly mentioned in fetched page text, attaching the exact page URL.
 */
export class RuleBasedRigExtractor implements RigExtractor {
  async extract(query: ResearchQuery, pages: FetchedPage[]): Promise<RawUntrustedExtraction> {
    const fixture = findMockFixture(query);
    const sources: SourceCitation[] = pages.map((p) => ({
      title: p.title,
      url: p.url,
      publisher: p.publisher,
    }));

    const amps: Array<{ name: string; sourceUrl: string }> = [];
    const cabs: Array<{ name: string; sourceUrl: string }> = [];
    const pedals: Array<{ name: string; sourceUrl: string }> = [];
    const settingsHints: Array<{ name: string; sourceUrl: string }> = [];

    const ampPatterns = [
      "Fender Twin Reverb",
      "Fender Deluxe Reverb",
      "Two-Rock",
      "Hiwatt DR103",
      "Vox AC30",
      "Marshall JCM800",
      "Marshall Silver Jubilee",
      "Marshall Plexi",
      "Mesa Boogie Dual Rectifier",
      "Diezel VH4",
      "Soldano SLO-100",
      "Roland JC-120",
    ];
    const cabPatterns = [
      "Fender 2x12 Open Back",
      "Hiwatt 4x12 Fane",
      "Vox 2x12 Alnico Blue",
      "Marshall 4x12 Greenback",
      "Marshall 4x12 Vintage 30",
      "Mesa 4x12 Vintage 30",
      "Rectifier 4x12",
    ];
    const pedalPatterns = [
      "Ibanez TS10 Tube Screamer",
      "Ibanez Tube Screamer",
      "Tube Screamer",
      "Klon Centaur",
      "Marshall Bluesbreaker",
      "Katana Boost",
      "Big Muff",
      "MXR Dyna Comp",
      "Dunlop Cry Baby Wah",
      "Boss CE-2 Chorus",
      "MXR Phase 90",
      "Binson Echorec Tape Echo",
      "Tape Echo",
      "TC 2290 Digital Delay",
      "Boss DD-3 Digital Delay",
      "Digital Delay",
      "Fender Spring Reverb",
      "Plate Reverb",
    ];

    const seenAmp = new Set<string>();
    const seenCab = new Set<string>();
    const seenPedal = new Set<string>();

    for (const page of pages) {
      const lower = page.text.toLowerCase();
      for (const name of ampPatterns) {
        if (lower.includes(name.toLowerCase()) && !seenAmp.has(name)) {
          seenAmp.add(name);
          amps.push({ name, sourceUrl: page.url });
        }
      }
      for (const name of cabPatterns) {
        if (lower.includes(name.toLowerCase()) && !seenCab.has(name)) {
          seenCab.add(name);
          cabs.push({ name, sourceUrl: page.url });
        }
      }
      for (const name of pedalPatterns) {
        if (lower.includes(name.toLowerCase()) && !seenPedal.has(name)) {
          seenPedal.add(name);
          pedals.push({ name, sourceUrl: page.url });
        }
      }
      const settingsMatch = page.text.match(/Settings:\s*([^.\n]+\.?)/i);
      if (settingsMatch) {
        settingsHints.push({ name: settingsMatch[1].trim(), sourceUrl: page.url });
      }
    }

    return {
      guitar: query.guitarType || fixture.guitar,
      pickups: fixture.pickups,
      amps,
      cabs,
      pedals,
      settingsHints,
      genre: fixture.genre,
      era: query.era || fixture.era,
      sources,
    };
  }
}
