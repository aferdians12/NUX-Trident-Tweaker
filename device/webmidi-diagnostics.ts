import { isTridentPortName } from "./midi-transport";
import { TridentReadRequests } from "./protocol-codec";
import { AndroidMidiTransport, isAndroidNativeBridgeAvailable } from "./android-midi-transport";

export interface DiagnosticPortInfo {
  id: string;
  name: string;
  manufacturer: string;
  direction: "input" | "output";
  state?: string;
  connection?: string;
  matchesTrident: boolean;
}

export type SysexPermissionStatus = "granted" | "denied" | "prompt" | "unsupported" | "error";

export interface EnvironmentInfo {
  userAgent: string;
  isSecureContext: boolean;
  isAndroid: boolean;
  androidVersion: string | null;
  chromeVersion: string | null;
}

export interface WebMidiDiagnosticReport {
  timestamp: string;
  environment: EnvironmentInfo;
  webMidiSupported: boolean;
  sysexPermission: SysexPermissionStatus;
  inputs: DiagnosticPortInfo[];
  outputs: DiagnosticPortInfo[];
  tridentDetected: boolean;
  identityReplyHex: string | null;
  errors: string[];
  fixHints: string[];
}

interface RawMidiPortLike {
  id: string;
  name?: string | null;
  manufacturer?: string | null;
  state?: string;
  connection?: string;
  open?: () => Promise<void>;
  close?: () => Promise<void>;
}

interface RawMidiInputLike extends RawMidiPortLike {
  onmidimessage: ((ev: { data: Uint8Array | null }) => void) | null;
}

interface RawMidiOutputLike extends RawMidiPortLike {
  send: (data: Uint8Array | number[]) => void;
}

interface RawMidiAccessLike {
  inputs: Map<string, RawMidiInputLike>;
  outputs: Map<string, RawMidiOutputLike>;
  sysexEnabled?: boolean;
}

export function parseEnvironmentInfo(
  userAgent = typeof navigator !== "undefined" ? navigator.userAgent : "",
  isSecureContext = typeof window !== "undefined" ? window.isSecureContext : false
): EnvironmentInfo {
  const androidMatch = userAgent.match(/Android\s+([0-9.]+)/i);
  const chromeMatch = userAgent.match(/(?:Chrome|CriOS)\/([0-9.]+)/i);
  return {
    userAgent,
    isSecureContext,
    isAndroid: /Android/i.test(userAgent),
    androidVersion: androidMatch?.[1] ?? null,
    chromeVersion: chromeMatch?.[1] ?? null,
  };
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
    .join(" ");
}

function buildFixHints(params: {
  env: EnvironmentInfo;
  webMidiSupported: boolean;
  sysexPermission: SysexPermissionStatus;
  tridentDetected: boolean;
  errors: string[];
}): string[] {
  const hints: string[] = [];
  if (!params.env.isSecureContext) {
    hints.push("Open the app over HTTPS (or localhost) — Web MIDI requires a secure context.");
  }
  if (!params.webMidiSupported) {
    hints.push("Use Google Chrome on Android (Firefox/Safari/in-app browsers do not support Web MIDI).");
  }
  if (params.sysexPermission === "denied" || params.sysexPermission === "error") {
    hints.push("Allow MIDI + SysEx device permission in Chrome site settings, then reload.");
  }
  if (!params.tridentDetected || params.errors.length > 0) {
    hints.push("Connect the NUX Trident using a data-capable USB OTG cable/adapter and power the unit on.");
    hints.push("Close other MIDI or DAW apps that may have exclusive access to the USB MIDI port.");
    hints.push("Unplug and replug the USB OTG cable, then tap Re-check.");
  }
  return hints;
}

export interface ConnectionCheckOptions {
  /** Skip active SysEx identity probe (e.g., if hardware adapter already holds the port open). */
  skipIdentityProbe?: boolean;
  timeoutMs?: number;
}

export async function runWebMidiConnectionCheck(
  options: ConnectionCheckOptions = {}
): Promise<WebMidiDiagnosticReport> {
  const env = parseEnvironmentInfo();
  const errors: string[] = [];
  const inputs: DiagnosticPortInfo[] = [];
  const outputs: DiagnosticPortInfo[] = [];

  if (isAndroidNativeBridgeAvailable()) {
    const androidTransport = new AndroidMidiTransport();
    const ports = await androidTransport.listPorts();
    for (const p of ports.inputs) {
      inputs.push({
        id: p.id,
        name: p.name,
        manufacturer: p.manufacturer || "Unknown",
        direction: "input",
        matchesTrident: isTridentPortName(p.name),
      });
    }
    for (const p of ports.outputs) {
      outputs.push({
        id: p.id,
        name: p.name,
        manufacturer: p.manufacturer || "Unknown",
        direction: "output",
        matchesTrident: isTridentPortName(p.name),
      });
    }
    const tridentDetected = Boolean(
      inputs.some((p) => p.matchesTrident) && outputs.some((p) => p.matchesTrident)
    );
    return {
      timestamp: new Date().toISOString(),
      environment: env,
      webMidiSupported: true,
      sysexPermission: "granted",
      inputs,
      outputs,
      tridentDetected,
      identityReplyHex: null,
      errors,
      fixHints: tridentDetected
        ? []
        : [
            "Connect the NUX Trident using a data-capable USB OTG cable/adapter and power the unit on.",
            "Close other MIDI apps and tap Re-check.",
          ],
    };
  }

  let sysexPermission: SysexPermissionStatus = "unsupported";
  let identityReplyHex: string | null = null;

  const nav =
    typeof navigator !== "undefined"
      ? (navigator as unknown as {
          requestMIDIAccess?: (opts: { sysex: boolean }) => Promise<RawMidiAccessLike>;
          permissions?: {
            query?: (desc: { name: string; sysex?: boolean }) => Promise<{ state: string }>;
          };
        })
      : undefined;

  const webMidiSupported = Boolean(nav && typeof nav.requestMIDIAccess === "function");

  if (!webMidiSupported) {
    errors.push("navigator.requestMIDIAccess is not available in this browser.");
    return {
      timestamp: new Date().toISOString(),
      environment: env,
      webMidiSupported: false,
      sysexPermission: "unsupported",
      inputs,
      outputs,
      tridentDetected: false,
      identityReplyHex: null,
      errors,
      fixHints: buildFixHints({
        env,
        webMidiSupported: false,
        sysexPermission: "unsupported",
        tridentDetected: false,
        errors,
      }),
    };
  }

  // Optional Permissions API pre-check
  if (nav?.permissions?.query) {
    try {
      const perm = await nav.permissions.query({ name: "midi", sysex: true });
      if (perm.state === "granted" || perm.state === "denied" || perm.state === "prompt") {
        sysexPermission = perm.state;
      }
    } catch {
      // Some browsers throw on { name: "midi", sysex: true } in permissions.query; requestMIDIAccess is authoritative.
    }
  }

  let access: RawMidiAccessLike | null = null;
  try {
    access = await nav!.requestMIDIAccess!({ sysex: true });
    sysexPermission = access.sysexEnabled === false ? "denied" : "granted";
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    sysexPermission = /denied|security|permission|notallowed/i.test(msg) ? "denied" : "error";
    errors.push(`requestMIDIAccess({ sysex: true }) failed: ${msg}`);
  }

  if (access) {
    access.inputs.forEach((p) => {
      const name = p.name ?? "Unknown MIDI Input";
      inputs.push({
        id: p.id,
        name,
        manufacturer: p.manufacturer || "Unknown",
        direction: "input",
        state: p.state,
        connection: p.connection,
        matchesTrident: isTridentPortName(name),
      });
    });

    access.outputs.forEach((p) => {
      const name = p.name ?? "Unknown MIDI Output";
      outputs.push({
        id: p.id,
        name,
        manufacturer: p.manufacturer || "Unknown",
        direction: "output",
        state: p.state,
        connection: p.connection,
        matchesTrident: isTridentPortName(name),
      });
    });
  }

  const tridentIn = inputs.find((p) => p.matchesTrident);
  const tridentOut = outputs.find((p) => p.matchesTrident);
  const tridentDetected = Boolean(tridentIn && tridentOut);

  if (access && tridentIn && tridentOut && !options.skipIdentityProbe) {
    const rawIn = access.inputs.get(tridentIn.id);
    const rawOut = access.outputs.get(tridentOut.id);
    if (rawIn && rawOut) {
      const timeoutMs = options.timeoutMs ?? 900;
      try {
        await rawIn.open?.();
        await rawOut.open?.();
        identityReplyHex = await new Promise<string | null>((resolve) => {
          const timer = setTimeout(() => {
            rawIn.onmidimessage = null;
            resolve(null);
          }, timeoutMs);
          rawIn.onmidimessage = (ev) => {
            if (!ev.data || ev.data.length === 0) return;
            if (ev.data[0] === 0xf0) {
              clearTimeout(timer);
              rawIn.onmidimessage = null;
              resolve(bytesToHex(new Uint8Array(ev.data)));
            }
          };
          // Read-only NUX handshake query (0x62) to verify bidirectional SysEx reply
          rawOut.send(TridentReadRequests.handshakeVersion(2, 0, 1, 0));
        });
        if (!identityReplyHex) {
          errors.push("Trident port opened, but no SysEx identity/handshake reply arrived within timeout.");
        }
      } catch (err) {
        errors.push(`Identity probe error: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        if (rawIn) rawIn.onmidimessage = null;
        await rawIn?.close?.().catch(() => {});
        await rawOut?.close?.().catch(() => {});
      }
    }
  }

  return {
    timestamp: new Date().toISOString(),
    environment: env,
    webMidiSupported,
    sysexPermission,
    inputs,
    outputs,
    tridentDetected,
    identityReplyHex,
    errors,
    fixHints: buildFixHints({
      env,
      webMidiSupported,
      sysexPermission,
      tridentDetected,
      errors,
    }),
  };
}

export function formatConnectionReportJson(
  report: WebMidiDiagnosticReport,
  extra?: {
    adapterConnected?: boolean;
    adapterMode?: string;
    readOnly?: boolean;
    lastError?: string | null;
    recentProtocolErrors?: string[];
  }
): string {
  return JSON.stringify(
    {
      ...report,
      adapterState: extra ?? null,
    },
    null,
    2
  );
}
