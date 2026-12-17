import { describe, it, expect, afterEach } from "vitest";
import {
  ANDROID_FEATURE_FLAGS,
  DESKTOP_FEATURE_FLAGS,
  getPlatformFlags,
} from "@config/platform.android";
import {
  formatConnectionReportJson,
  parseEnvironmentInfo,
  runWebMidiConnectionCheck,
} from "@device/webmidi-diagnostics";

const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");

function mockNavigator(value: Record<string, unknown>) {
  Object.defineProperty(globalThis, "navigator", {
    value,
    configurable: true,
    writable: true,
  });
}

afterEach(() => {
  if (originalNavigatorDescriptor) {
    Object.defineProperty(globalThis, "navigator", originalNavigatorDescriptor);
  }
});

describe("Phase 1: Android Platform Flags & Web MIDI Diagnostics", () => {
  it("defines CORE, LIGHT, and OFF tiers cleanly in config/platform.android.ts", () => {
    const android = getPlatformFlags("android");
    expect(android).toEqual(ANDROID_FEATURE_FLAGS);
    expect(android.core.editor).toBe(true);
    expect(android.core.liveTwoWaySync).toBe(true);
    expect(android.core.mockMode).toBe(true);

    expect(android.light.toneTweaker).toBe(true);
    expect(android.light.toneTweakerCloudOrKeywordOnly).toBe(true);
    expect(android.light.guitarGateLite).toBe(true);
    expect(android.light.matchToneLite).toBe(true);
    expect(android.light.patchSharing).toBe(true);

    expect(android.off.closedLoop).toBe(false);
    expect(android.off.usbAudioCapture).toBe(false);
    expect(android.off.namRuntime).toBe(false);
    expect(android.off.webResearch).toBe(false);
    expect(android.off.fullDatabase).toBe(false);
    expect(android.off.localLlm).toBe(false);

    const desktop = getPlatformFlags("desktop");
    expect(desktop).toEqual(DESKTOP_FEATURE_FLAGS);
    expect(desktop.off.closedLoop).toBe(true);
  });

  it("parses Android and Chrome versions from userAgent", () => {
    const env = parseEnvironmentInfo(
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.135 Mobile Safari/537.36",
      true
    );
    expect(env.isAndroid).toBe(true);
    expect(env.androidVersion).toBe("14");
    expect(env.chromeVersion).toBe("131.0.6778.135");
    expect(env.isSecureContext).toBe(true);
  });

  it("reports unsupported Web MIDI with Chrome/OTG fix hints", async () => {
    mockNavigator({ userAgent: "Mozilla/5.0 (Linux; Android 14) Gecko/20100101 Firefox/130.0" });
    const report = await runWebMidiConnectionCheck();
    expect(report.webMidiSupported).toBe(false);
    expect(report.sysexPermission).toBe("unsupported");
    expect(report.tridentDetected).toBe(false);
    expect(report.errors.length).toBeGreaterThan(0);
    expect(report.fixHints.some((h) => /Chrome/i.test(h))).toBe(true);
    expect(report.fixHints.some((h) => /OTG/i.test(h))).toBe(true);
  });

  it("reports permission denied when requestMIDIAccess rejects", async () => {
    mockNavigator({
      userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/131.0.0.0 Mobile",
      requestMIDIAccess: async () => {
        throw new Error("NotAllowedError: SysEx permission denied");
      },
    });
    const report = await runWebMidiConnectionCheck();
    expect(report.webMidiSupported).toBe(true);
    expect(report.sysexPermission).toBe("denied");
    expect(report.errors[0]).toContain("denied");
    expect(report.fixHints.some((h) => /SysEx/i.test(h))).toBe(true);
  });

  it("enumerates Trident ports, probes SysEx handshake, and formats connection report JSON", async () => {
    const fakeInput = {
      id: "in-1",
      name: "NUX NME-5 MIDI IN",
      manufacturer: "NUX",
      state: "connected",
      connection: "closed",
      onmidimessage: null as ((ev: { data: Uint8Array | null }) => void) | null,
      open: async () => {},
      close: async () => {},
    };
    const fakeOutput = {
      id: "out-1",
      name: "NUX NME-5 MIDI OUT",
      manufacturer: "NUX",
      state: "connected",
      connection: "closed",
      open: async () => {},
      close: async () => {},
      send: () => {
        setTimeout(() => {
          fakeInput.onmidimessage?.({
            data: new Uint8Array([0xf0, 0x43, 0x58, 0x70, 0x62, 0x01, 0x02, 0x00, 0x01, 0x00, 0xf7]),
          });
        }, 5);
      },
    };

    mockNavigator({
      userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/131.0.0.0 Mobile",
      requestMIDIAccess: async () => ({
        sysexEnabled: true,
        inputs: new Map([["in-1", fakeInput]]),
        outputs: new Map([["out-1", fakeOutput]]),
      }),
    });

    const report = await runWebMidiConnectionCheck({ timeoutMs: 300 });
    expect(report.webMidiSupported).toBe(true);
    expect(report.sysexPermission).toBe("granted");
    expect(report.tridentDetected).toBe(true);
    expect(report.inputs[0]?.manufacturer).toBe("NUX");
    expect(report.identityReplyHex).toBe("F0 43 58 70 62 01 02 00 01 00 F7");

    const json = formatConnectionReportJson(report, {
      adapterConnected: false,
      adapterMode: "mock",
    });
    const parsed = JSON.parse(json);
    expect(parsed.identityReplyHex).toBe("F0 43 58 70 62 01 02 00 01 00 F7");
    expect(parsed.adapterState.adapterMode).toBe("mock");
  });
});
