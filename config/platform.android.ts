/**
 * Build-time feature tier flags for Android (PWA & optional native shell).
 * Desktop builds keep all features enabled by default; Android builds
 * (VITE_PLATFORM_TARGET=android) enforce CORE + LIGHT (lazy) + OFF.
 */

export type PlatformTarget = "desktop" | "android";

export interface PlatformFeatureFlags {
  target: PlatformTarget;
  core: {
    editor: true;
    connectReconnect: true;
    readPresets: true;
    presetListAndSwitch: true;
    liveTwoWaySync: true;
    saveRenameUndoRedo: true;
    backupAndRestore: true;
    mockMode: true;
  };
  light: {
    toneTweaker: boolean;
    toneTweakerCloudOrKeywordOnly: boolean;
    guitarGateLite: boolean;
    matchToneLite: boolean;
    patchSharing: boolean;
  };
  off: {
    closedLoop: boolean;
    usbAudioCapture: boolean;
    namRuntime: boolean;
    webResearch: boolean;
    fullDatabase: boolean;
    community: boolean;
    stemSeparation: boolean;
    heavyAudioAnalysis: boolean;
    localLlm: boolean;
  };
}

export const ANDROID_FEATURE_FLAGS: PlatformFeatureFlags = {
  target: "android",
  core: {
    editor: true,
    connectReconnect: true,
    readPresets: true,
    presetListAndSwitch: true,
    liveTwoWaySync: true,
    saveRenameUndoRedo: true,
    backupAndRestore: true,
    mockMode: true,
  },
  light: {
    toneTweaker: true,
    toneTweakerCloudOrKeywordOnly: true,
    guitarGateLite: true,
    matchToneLite: true,
    patchSharing: true,
  },
  off: {
    closedLoop: false,
    usbAudioCapture: false,
    namRuntime: false,
    webResearch: false,
    fullDatabase: false,
    community: false,
    stemSeparation: false,
    heavyAudioAnalysis: false,
    localLlm: false,
  },
};

export const DESKTOP_FEATURE_FLAGS: PlatformFeatureFlags = {
  target: "desktop",
  core: {
    editor: true,
    connectReconnect: true,
    readPresets: true,
    presetListAndSwitch: true,
    liveTwoWaySync: true,
    saveRenameUndoRedo: true,
    backupAndRestore: true,
    mockMode: true,
  },
  light: {
    toneTweaker: true,
    toneTweakerCloudOrKeywordOnly: false,
    guitarGateLite: true,
    matchToneLite: true,
    patchSharing: true,
  },
  off: {
    closedLoop: true,
    usbAudioCapture: true,
    namRuntime: true,
    webResearch: true,
    fullDatabase: true,
    community: true,
    stemSeparation: true,
    heavyAudioAnalysis: true,
    localLlm: true,
  },
};

declare const __PLATFORM_TARGET__: PlatformTarget | undefined;
declare const __CORE_ONLY__: boolean | undefined;
declare const __EXTRA_TONE_TWEAKER__: boolean | undefined;
declare const __EXTRA_GUITAR_GATE__: boolean | undefined;
declare const __EXTRA_MATCH_TONE__: boolean | undefined;
declare const __EXTRA_PATCH_SHARING__: boolean | undefined;

export function getBuildPlatformTarget(): PlatformTarget {
  if (typeof __PLATFORM_TARGET__ !== "undefined" && __PLATFORM_TARGET__ === "android") {
    return "android";
  }
  return "desktop";
}

export function getPlatformFlags(target: PlatformTarget = getBuildPlatformTarget()): PlatformFeatureFlags {
  const base = target === "android" ? ANDROID_FEATURE_FLAGS : DESKTOP_FEATURE_FLAGS;
  const coreOnly = typeof __CORE_ONLY__ !== "undefined" ? __CORE_ONLY__ : false;
  const allowToneTweaker = typeof __EXTRA_TONE_TWEAKER__ !== "undefined" ? __EXTRA_TONE_TWEAKER__ : true;
  const allowGuitarGate = typeof __EXTRA_GUITAR_GATE__ !== "undefined" ? __EXTRA_GUITAR_GATE__ : true;
  const allowMatchTone = typeof __EXTRA_MATCH_TONE__ !== "undefined" ? __EXTRA_MATCH_TONE__ : true;
  const allowPatchSharing = typeof __EXTRA_PATCH_SHARING__ !== "undefined" ? __EXTRA_PATCH_SHARING__ : true;

  return {
    ...base,
    light: {
      toneTweaker: coreOnly ? false : allowToneTweaker && base.light.toneTweaker,
      toneTweakerCloudOrKeywordOnly: base.light.toneTweakerCloudOrKeywordOnly,
      guitarGateLite: coreOnly ? false : allowGuitarGate && base.light.guitarGateLite,
      matchToneLite: coreOnly ? false : allowMatchTone && base.light.matchToneLite,
      patchSharing: coreOnly ? false : allowPatchSharing && base.light.patchSharing,
    },
  };
}
