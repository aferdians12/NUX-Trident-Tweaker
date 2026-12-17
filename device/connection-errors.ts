export type ConnectionErrorKind =
  | "in_use"
  | "permission_denied"
  | "unsupported_browser"
  | "cable_or_power"
  | "firmware_mismatch"
  | "unknown";

export interface ClassifiedConnectionError {
  kind: ConnectionErrorKind;
  title: string;
  message: string;
  hint: string;
}

export function classifyConnectionError(raw: unknown): ClassifiedConnectionError {
  const msg = raw instanceof Error ? raw.message : String(raw ?? "");
  const lower = msg.toLowerCase();

  if (
    lower.includes("not available") ||
    lower.includes("requestmidiaccess") ||
    lower.includes("not supported") ||
    lower.includes("secure context")
  ) {
    return {
      kind: "unsupported_browser",
      title: "Browser does not support Web MIDI",
      message: msg || "Web MIDI API is unavailable in this browser.",
      hint: "Open the app in Google Chrome over HTTPS or localhost.",
    };
  }

  if (
    lower.includes("notallowederror") ||
    lower.includes("securityerror") ||
    lower.includes("permission") ||
    lower.includes("denied") ||
    lower.includes("sysex")
  ) {
    return {
      kind: "permission_denied",
      title: "MIDI / SysEx permission denied",
      message: msg || "Chrome denied MIDI or SysEx access.",
      hint: "Allow MIDI devices and SysEx in Chrome site settings, then tap Reconnect.",
    };
  }

  if (
    lower.includes("in use") ||
    lower.includes("busy") ||
    lower.includes("exclusive") ||
    lower.includes("invalidstateerror") ||
    lower.includes("could not open") ||
    lower.includes("accessdenied")
  ) {
    return {
      kind: "in_use",
      title: "Device is in use by another app",
      message: msg || "Another app holds exclusive access to the NUX Trident MIDI port.",
      hint: "Close NUX Trident Editor, DAWs, or other MIDI apps, then replug the USB cable.",
    };
  }

  if (
    lower.includes("firmware") ||
    lower.includes("version mismatch") ||
    lower.includes("unsupported protocol")
  ) {
    return {
      kind: "firmware_mismatch",
      title: "Firmware or protocol mismatch",
      message: msg || "The Trident firmware version did not match the expected NME-5 v2.0.1 protocol.",
      hint: "Update NUX Trident firmware or switch to Read-Only mode.",
    };
  }

  if (
    lower.includes("not found") ||
    lower.includes("disconnected") ||
    lower.includes("timeout") ||
    lower.includes("timed out") ||
    lower.includes("no sysex") ||
    lower.includes("port")
  ) {
    return {
      kind: "cable_or_power",
      title: "USB cable or power issue",
      message: msg || "NUX Trident did not respond over USB MIDI.",
      hint: "Check that the Trident is powered on and connected via a data-capable USB OTG cable.",
    };
  }

  return {
    kind: "unknown",
    title: "Connection failed",
    message: msg || "Could not connect to NUX Trident.",
    hint: "Unplug and replug the USB OTG cable, then tap Reconnect.",
  };
}
