export interface SwRegistrationResult {
  supported: boolean;
  registered: boolean;
  scope?: string;
  error?: string;
}

/**
 * Registers the PWA app-shell service worker in browser contexts.
 * Safe no-op in SSR/Vitest/Node environments.
 */
export async function registerAppServiceWorker(): Promise<SwRegistrationResult> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return { supported: false, registered: false };
  }
  try {
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    return { supported: true, registered: true, scope: reg.scope };
  } catch (err) {
    return {
      supported: true,
      registered: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
