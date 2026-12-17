import { TridentMidiAdapter, TridentMidiAdapterOptions } from "./trident-midi-adapter";
import { AndroidMidiTransport } from "./android-midi-transport";

/**
 * Native Android `MidiManager`-backed adapter behind `DeviceAdapter`.
 * Reuses 100% of `TridentMidiAdapter` protocol, rate limiting, echo suppression,
 * capability gating, and backup-before-write safety.
 */
export class AndroidMidiAdapter extends TridentMidiAdapter {
  constructor(options: Omit<TridentMidiAdapterOptions, "transport"> = {}) {
    super({
      ...options,
      transport: new AndroidMidiTransport(),
    });
  }
}
