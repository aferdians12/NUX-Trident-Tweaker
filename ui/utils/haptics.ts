type AndroidHapticBridge = {
  hapticPulse?: (durationMs: number) => void;
  hapticTick?: () => void;
};

/**
 * Triggers a short tactile haptic pulse across Android WebView (via native bridge)
 * and mobile browsers (via navigator.vibrate fallback).
 */
export function triggerHaptic(ms = 10): void {
  try {
    const bridge = (
      window as unknown as { __TRIDENT_ANDROID__?: AndroidHapticBridge }
    ).__TRIDENT_ANDROID__;
    if (bridge?.hapticPulse) {
      bridge.hapticPulse(ms);
      return;
    }
    if (bridge?.hapticTick) {
      bridge.hapticTick();
      return;
    }
    navigator.vibrate?.(Math.max(10, ms));
  } catch {
    // Ignore unsupported vibration environments
  }
}
