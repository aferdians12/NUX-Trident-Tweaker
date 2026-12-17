import { describe, expect, it } from "vitest";
import {
  estimateLufs,
  generateNamDiTestSuite,
  namHeaderToCatalogModel,
  parseNamFile,
  renderNamOffline,
} from "@analysis/index";
import {
  evaluateNamLicense,
  ManualNamImportProvider,
  Tone3000CatalogProvider,
} from "@research/index";
import { PresetLibraryStore, PresetSchema } from "@core/index";
import { MockAudioSimulator, MockDeviceAdapter } from "@device/index";
import { matchNamModelToTrident } from "@matching/index";

const SAMPLE_WAVENET_NAM = JSON.stringify({
  version: "0.5.4",
  architecture: "WaveNet",
  sample_rate: 48000,
  config: {
    activation: "Tanh",
    head_scale: 0.55,
    layers_configs: [{ kernel_size: 3, dilations: [1, 2, 4] }],
  },
  metadata: {
    name: "Test Brit 800",
    modeled_by: "UnitTestAuthor",
    license: "CC-BY-4.0",
    gear_make: "Marshall",
    gear_model: "JCM800",
    gear_type: "full-rig",
    cab: "4x12 V30",
    tags: ["rock", "crunch"],
    loudness: -16.2,
  },
  weights: [0.35, -0.2, 0.4, 0.1, 0.25, 0.3, -0.15, 0.28, 0.12, 0.05, 0.2, 0.25],
});

const SAMPLE_LSTM_NAM = JSON.stringify({
  version: "0.5.2",
  architecture: "LSTM",
  sample_rate: 44100,
  config: { input_size: 1, hidden_size: 4, num_layers: 1 },
  metadata: {
    name: "Test LSTM Clean",
    modeled_by: "LstmTester",
    license: "CC-BY-NC-4.0",
    gear_type: "amp",
  },
  weights: Array.from({ length: 100 }, (_, i) => Math.sin(i * 0.3) * 0.25),
});

describe("NAM Parser, Offline Runtime & Determinism (/analysis/nam)", () => {
  it("parses valid WaveNet and LSTM .nam files and rejects corrupt ones", () => {
    const wn = parseNamFile(SAMPLE_WAVENET_NAM, "brit800.nam");
    expect(wn.architecture).toBe("WaveNet");
    expect(wn.sampleRate).toBe(48000);
    expect(wn.loudnessDb).toBe(-16.2);
    expect(wn.metadata.ampName).toBe("Marshall JCM800");
    expect(wn.gearType).toBe("full-rig");

    const lstm = parseNamFile(SAMPLE_LSTM_NAM, "lstm.nam");
    expect(lstm.architecture).toBe("LSTM");
    expect(lstm.gearType).toBe("amp");

    // Corrupt JSON
    expect(() => parseNamFile("{broken json", "bad.nam")).toThrow(/Corrupt \.nam/i);
    // Missing weights
    expect(() =>
      parseNamFile(JSON.stringify({ version: "0.5.4", architecture: "WaveNet", config: {}, weights: [] }))
    ).toThrow(/Invalid \.nam/i);
    // Unsupported architecture
    expect(() =>
      parseNamFile(JSON.stringify({ version: "0.5.4", architecture: "Transformer99", config: {}, weights: [0.1] }))
    ).toThrow(/Invalid \.nam/i);
  });

  it("renders deterministically (same input -> identical output hash) and normalizes to -18 LUFS", () => {
    const di = generateNamDiTestSuite(48000, 0.2).samples;
    const r1 = renderNamOffline(SAMPLE_WAVENET_NAM, { diSignal: di, sampleRate: 48000, targetLufs: -18 });
    const r2 = renderNamOffline(SAMPLE_WAVENET_NAM, { diSignal: di, sampleRate: 48000, targetLufs: -18 });

    expect(r1.outputHash).toBe(r2.outputHash);
    expect(r1.normalizedOutput.length).toBe(di.length);

    const measuredLufs = estimateLufs(r1.normalizedOutput, 48000);
    expect(measuredLufs).toBeGreaterThan(-19.5);
    expect(measuredLufs).toBeLessThan(-16.5);

    // LSTM also renders deterministically
    const l1 = renderNamOffline(SAMPLE_LSTM_NAM, { diSignal: di, sampleRate: 44100 });
    const l2 = renderNamOffline(SAMPLE_LSTM_NAM, { diSignal: di, sampleRate: 44100 });
    expect(l1.outputHash).toBe(l2.outputHash);
  });
});

describe("NAM Catalog Providers & License Flagging (/research/nam)", () => {
  it("flags permissive, restrictive, and missing licenses accurately", () => {
    expect(evaluateNamLicense("CC-BY-4.0").licenseStatus).toBe("permissive");
    expect(evaluateNamLicense("CC0-1.0").licenseStatus).toBe("permissive");

    const nc = evaluateNamLicense("CC-BY-NC-4.0");
    expect(nc.licenseStatus).toBe("restrictive");
    expect(nc.licenseWarning).toContain("Restrictive");

    const missing = evaluateNamLicense("");
    expect(missing.licenseStatus).toBe("missing");
    expect(missing.licenseWarning).toContain("No license");
  });

  it("queries Tone3000CatalogProvider with mocked API responses and preserves attribution", async () => {
    let calls = 0;
    const mockFetch: typeof fetch = async () => {
      calls++;
      return new Response(
        JSON.stringify({
          tones: [
            {
              id: "tone-101",
              title: "Mock Plexi 1959",
              creator: "ApiCreator",
              url: "https://www.tone3000.com/tones/tone-101",
              license: "CC-BY-NC-4.0",
              gearType: "full-rig",
              amp: "Marshall 1959SLP",
              genre: "Classic Rock",
              tags: ["plexi", "rock"],
              architecture: "WaveNet",
              sampleRate: 48000,
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const provider = new Tone3000CatalogProvider({
      apiBaseUrl: "https://api.tone3000.example",
      fetchImpl: mockFetch,
      minIntervalMs: 0,
    });

    const first = await provider.search({ query: "plexi" });
    expect(first.length).toBe(1);
    expect(first[0].author).toBe("ApiCreator");
    expect(first[0].licenseStatus).toBe("restrictive");
    expect(first[0].localNamJson).toBeUndefined(); // Never bundles/auto-downloads .nam weights

    // Second identical search hits TTL cache
    const second = await provider.search({ query: "plexi" });
    expect(second.length).toBe(1);
    expect(calls).toBe(1);
  });

  it("runs end-to-end NAM import -> offline render -> Trident preset match -> Library save with attribution", async () => {
    const manual = new ManualNamImportProvider();
    const header = parseNamFile(SAMPLE_WAVENET_NAM, "brit800.nam");
    const model = manual.addModel(namHeaderToCatalogModel(header, SAMPLE_WAVENET_NAM));

    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    await adapter.connect();
    const audioIO = new MockAudioSimulator(48000);

    const res = await matchNamModelToTrident({
      model,
      adapter,
      audioIO,
      targetSlot: 0,
      maxIterations: 6,
    });

    expect(() => PresetSchema.parse(res.preset)).not.toThrow();
    expect(res.matchPercent).toBeGreaterThan(0);
    expect(res.cabExplanation).toContain("amp+cab");
    expect(res.disclaimer.toLowerCase()).toContain("approximation");

    // Save to Library with NAM attribution
    const lib = new PresetLibraryStore({ persist: false });
    const saved = lib.savePreset({
      preset: res.preset,
      name: model.name,
      tags: ["nam-match"],
      namSource: {
        name: model.name,
        author: model.author,
        license: model.license,
        licenseStatus: model.licenseStatus,
        fileHash: model.fileHash,
        architecture: model.architecture,
      },
    });
    expect(saved.namSource?.author).toBe("UnitTestAuthor");
    expect(saved.namSource?.license).toBe("CC-BY-4.0");
  });
});
