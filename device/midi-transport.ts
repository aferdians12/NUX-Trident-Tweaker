/**
 * Transport abstraction for raw MIDI byte I/O.
 * Allows TridentMidiAdapter to run over browser Web MIDI API today and
 * a Tauri Rust (`midir`) IPC bridge without changing any protocol logic.
 */

export interface MidiPortInfo {
  id: string;
  name: string;
  manufacturer?: string;
  direction: "input" | "output";
}

export type RawMidiMessageHandler = (bytes: Uint8Array) => void;

export interface MidiPortStateEvent {
  portName: string;
  direction: "input" | "output";
  state: string;
  connection: string;
}

export interface MidiTransport {
  readonly kind: "web-midi" | "tauri-midi" | "virtual";
  isSupported(): boolean;
  listPorts(): Promise<{ inputs: MidiPortInfo[]; outputs: MidiPortInfo[] }>;
  open(inputId: string, outputId: string): Promise<void>;
  close(): Promise<void>;
  send(bytes: Uint8Array): Promise<void>;
  onMessage(handler: RawMidiMessageHandler): () => void;
  onStateChange?(handler: (event: MidiPortStateEvent) => void): () => void;
}

/**
 * Port name matcher per docs/protocol/PROTOCOL.md §1:
 * Trident.exe matches MIDI port names containing "Trident" or "NUX NME-5".
 */
export function isTridentPortName(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.includes("trident") || lower.includes("nme-5");
}

// Minimal Web MIDI ambient types so we don't depend on @types/webmidi
interface WebMidiPortLike {
  id: string;
  name?: string | null;
  manufacturer?: string | null;
  type?: "input" | "output";
  state?: string;
  connection?: string;
  open(): Promise<void>;
  close(): Promise<void>;
}

interface WebMidiInputLike extends WebMidiPortLike {
  onmidimessage: ((event: { data: Uint8Array | null }) => void) | null;
}

interface WebMidiOutputLike extends WebMidiPortLike {
  send(data: Uint8Array | number[]): void;
}

interface WebMidiAccessLike {
  inputs: Map<string, WebMidiInputLike>;
  outputs: Map<string, WebMidiOutputLike>;
  onstatechange?: ((event: { port?: WebMidiPortLike | null }) => void) | null;
}

let sharedWebMidiAccessPromise: Promise<WebMidiAccessLike> | null = null;

/**
 * Call synchronously inside a user tap/click handler before any `await` so
 * Android Chrome preserves user activation for the MIDI + SysEx permission prompt.
 */
export function primeWebMidiAccess(): Promise<WebMidiAccessLike> | null {
  if (
    typeof navigator === "undefined" ||
    typeof (navigator as unknown as { requestMIDIAccess?: unknown }).requestMIDIAccess !== "function"
  ) {
    return null;
  }
  if (!sharedWebMidiAccessPromise) {
    const nav = navigator as unknown as {
      requestMIDIAccess: (opts: { sysex: boolean }) => Promise<WebMidiAccessLike>;
    };
    sharedWebMidiAccessPromise = nav.requestMIDIAccess({ sysex: true }).catch((err) => {
      sharedWebMidiAccessPromise = null;
      throw err;
    });
  }
  return sharedWebMidiAccessPromise;
}

export class WebMidiTransport implements MidiTransport {
  readonly kind = "web-midi" as const;

  private access: WebMidiAccessLike | null = null;
  private activeInput: WebMidiInputLike | null = null;
  private activeOutput: WebMidiOutputLike | null = null;
  private handlers = new Set<RawMidiMessageHandler>();
  private stateHandlers = new Set<(event: MidiPortStateEvent) => void>();

  isSupported(): boolean {
    return (
      typeof navigator !== "undefined" &&
      typeof (navigator as unknown as { requestMIDIAccess?: unknown }).requestMIDIAccess === "function"
    );
  }

  private async ensureAccess(): Promise<WebMidiAccessLike> {
    if (this.access) return this.access;
    if (!this.isSupported()) {
      throw new Error(
        "Web MIDI API is not available in this browser/context. Use Chromium/Edge/Tauri with SysEx permission."
      );
    }
    const p = primeWebMidiAccess();
    if (!p) {
      throw new Error(
        "Web MIDI API is not available in this browser/context. Use Chromium/Edge/Tauri with SysEx permission."
      );
    }
    this.access = await p;
    this.access.onstatechange = (ev) => {
      const port = ev?.port;
      if (!port) return;
      const evt: MidiPortStateEvent = {
        portName: port.name ?? "Unknown MIDI Port",
        direction: port.type === "output" ? "output" : "input",
        state: port.state ?? "unknown",
        connection: port.connection ?? "unknown",
      };
      for (const h of this.stateHandlers) h(evt);
    };
    return this.access;
  }

  async listPorts(): Promise<{ inputs: MidiPortInfo[]; outputs: MidiPortInfo[] }> {
    const access = await this.ensureAccess();
    const inputs: MidiPortInfo[] = [];
    const outputs: MidiPortInfo[] = [];

    access.inputs.forEach((p) => {
      inputs.push({
        id: p.id,
        name: p.name ?? "Unknown MIDI Input",
        manufacturer: p.manufacturer ?? undefined,
        direction: "input",
      });
    });

    access.outputs.forEach((p) => {
      outputs.push({
        id: p.id,
        name: p.name ?? "Unknown MIDI Output",
        manufacturer: p.manufacturer ?? undefined,
        direction: "output",
      });
    });

    return { inputs, outputs };
  }

  async open(inputId: string, outputId: string): Promise<void> {
    const access = await this.ensureAccess();
    const input = access.inputs.get(inputId);
    const output = access.outputs.get(outputId);
    if (!input || !output) {
      throw new Error(`MIDI port not found (input=${inputId}, output=${outputId})`);
    }
    await this.close();
    await input.open();
    await output.open();
    this.activeInput = input;
    this.activeOutput = output;

    input.onmidimessage = (ev) => {
      if (!ev.data) return;
      const copy = new Uint8Array(ev.data);
      for (const h of this.handlers) h(copy);
    };
  }

  async close(): Promise<void> {
    if (this.activeInput) {
      this.activeInput.onmidimessage = null;
      await this.activeInput.close().catch(() => {});
      this.activeInput = null;
    }
    if (this.activeOutput) {
      await this.activeOutput.close().catch(() => {});
      this.activeOutput = null;
    }
  }

  async send(bytes: Uint8Array): Promise<void> {
    if (!this.activeOutput) {
      throw new Error("MIDI output port is not open.");
    }
    this.activeOutput.send(bytes);
  }

  onMessage(handler: RawMidiMessageHandler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  onStateChange(handler: (event: MidiPortStateEvent) => void): () => void {
    this.stateHandlers.add(handler);
    return () => this.stateHandlers.delete(handler);
  }
}
