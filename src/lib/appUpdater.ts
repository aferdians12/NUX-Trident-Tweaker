export const CURRENT_APP_VERSION = "0.1.2-beta";

const GITHUB_LATEST_RELEASE_URL =
  "https://api.github.com/repos/aferdians12/NUX-Trident-Tweaker/releases/latest";
const SKIPPED_VERSION_KEY = "trident.skippedAppVersion.v1";

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  releaseUrl: string;
  apkUrl: string | null;
  apkName: string | null;
  releaseNotes: string;
}

interface GitHubAsset {
  name: string;
  browser_download_url: string;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  html_url?: string;
  body?: string;
  assets?: GitHubAsset[];
}

function parseSemver(raw: string): { nums: [number, number, number]; pre: string } | null {
  const cleaned = raw.trim().replace(/^v/i, "");
  const [core, ...rest] = cleaned.split("-");
  const parts = core.split(".").map((n) => Number.parseInt(n, 10));
  if (parts.length < 2 || parts.some((n) => Number.isNaN(n))) return null;
  return {
    nums: [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0],
    pre: rest.join("-").toLowerCase(),
  };
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const a = parseSemver(candidate);
  const b = parseSemver(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a.nums[i] !== b.nums[i]) return a.nums[i] > b.nums[i];
  }
  // Same numeric version: stable (empty pre) is newer than pre-release
  if (!a.pre && b.pre) return true;
  if (a.pre && !b.pre) return false;
  return a.pre > b.pre;
}

export function getSkippedUpdateVersion(): string | null {
  try {
    return localStorage.getItem(SKIPPED_VERSION_KEY);
  } catch {
    return null;
  }
}

export function skipUpdateVersion(version: string): void {
  try {
    localStorage.setItem(SKIPPED_VERSION_KEY, version);
  } catch {
    // ignore storage errors
  }
}

function pickBestApkAsset(assets: GitHubAsset[]): GitHubAsset | null {
  const apks = assets.filter((a) => a.name.toLowerCase().endsWith(".apk"));
  if (apks.length === 0) return null;

  const bridge = (window as unknown as {
    __TRIDENT_ANDROID__?: { getDeviceAbi?: () => string };
  }).__TRIDENT_ANDROID__;
  const abi = bridge?.getDeviceAbi?.()?.toLowerCase() ?? "";

  if (abi) {
    const exact = apks.find((a) => a.name.toLowerCase().includes(abi));
    if (exact) return exact;
  }
  return apks.find((a) => a.name.toLowerCase().includes("universal")) ?? apks[0];
}

export async function checkForAppUpdate(): Promise<AppUpdateInfo | null> {
  try {
    const res = await fetch(GITHUB_LATEST_RELEASE_URL, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as GitHubReleaseResponse;
    const tag = data.tag_name?.trim();
    if (!tag) return null;

    const latestClean = tag.replace(/^v/i, "");
    if (!isNewerVersion(latestClean, CURRENT_APP_VERSION)) return null;
    if (getSkippedUpdateVersion() === latestClean) return null;

    const bestApk = pickBestApkAsset(data.assets ?? []);
    return {
      currentVersion: CURRENT_APP_VERSION,
      latestVersion: latestClean,
      releaseUrl:
        data.html_url || "https://github.com/aferdians12/NUX-Trident-Tweaker/releases/latest",
      apkUrl: bestApk?.browser_download_url ?? null,
      apkName: bestApk?.name ?? null,
      releaseNotes: (data.body ?? "").trim(),
    };
  } catch {
    return null;
  }
}
