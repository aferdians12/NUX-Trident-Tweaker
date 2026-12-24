import React, { useEffect, useState } from "react";
import { ArrowUpCircle, Download, Loader2, X } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { skipUpdateVersion, type AppUpdateInfo } from "../../src/lib/appUpdater";

interface AppUpdateModalProps {
  updateInfo: AppUpdateInfo | null;
  onClose: () => void;
}

function renderInlineBold(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={idx} className="font-semibold text-[#F1F5F9]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 rounded bg-white/[0.06] text-[#93C5FD] text-[11px] font-mono"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderFormattedChangelog(raw: string): React.ReactNode {
  const lines = raw.split(/\r?\n/);
  const nodes: React.ReactNode[] = [];
  let bullets: string[] = [];

  const flushBullets = (keyPrefix: string) => {
    if (bullets.length === 0) return;
    nodes.push(
      <ul key={`${keyPrefix}-ul`} className="space-y-1 pl-3.5 list-disc marker:text-amber-400/80">
        {bullets.map((item, i) => (
          <li key={i} className="text-[11.5px] text-[#CBD5E1] leading-snug">
            {renderInlineBold(item)}
          </li>
        ))}
      </ul>,
    );
    bullets = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushBullets(`empty-${idx}`);
      return;
    }
    if (line === "---") {
      flushBullets(`hr-${idx}`);
      nodes.push(<hr key={`hr-${idx}`} className="border-white/[0.08] my-2" />);
      return;
    }
    if (/^#{1,3}\s+/.test(line)) {
      flushBullets(`h-${idx}`);
      const title = line.replace(/^#{1,3}\s+/, "");
      const isTop = line.startsWith("# ");
      nodes.push(
        <div
          key={`h-${idx}`}
          className={
            isTop
              ? "text-xs font-bold text-[#F8FAFC] pt-0.5 pb-0.5"
              : "text-[10.5px] font-bold uppercase tracking-wider text-amber-300/90 pt-2 first:pt-0"
          }
        >
          {renderInlineBold(title)}
        </div>,
      );
      return;
    }
    if (/^[-*•]\s+/.test(line)) {
      bullets.push(line.replace(/^[-*•]\s+/, ""));
      return;
    }
    flushBullets(`p-${idx}`);
    nodes.push(
      <p key={`p-${idx}`} className="text-[11.5px] text-[#94A3B8] leading-snug">
        {renderInlineBold(line)}
      </p>,
    );
  });

  flushBullets("end");
  return <div className="space-y-1.5">{nodes}</div>;
}

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({ updateInfo, onClose }) => {
  const isId = false;
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<number>(0);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!updateInfo) return;
    const win = window as unknown as {
      __onAndroidUpdateProgress?: (ev: { state: string; progress: number; message: string }) => void;
    };
    win.__onAndroidUpdateProgress = (ev) => {
      if (ev.state === "downloading") {
        setDownloading(true);
        if (ev.progress >= 0) setProgress(ev.progress);
        setStatusText(
          isId
            ? `Mengunduh update${ev.progress >= 0 ? ` (${ev.progress}%)` : "..."}`
            : `Downloading update${ev.progress >= 0 ? ` (${ev.progress}%)` : "..."}`,
        );
      } else if (ev.state === "installing") {
        setDownloading(false);
        setProgress(100);
        setStatusText(isId ? "Membuka installer Android..." : "Opening Android installer...");
      } else if (ev.state === "error") {
        setDownloading(false);
        setErrorMsg(ev.message || (isId ? "Gagal mengunduh update." : "Failed to download update."));
      }
    };
    return () => {
      delete win.__onAndroidUpdateProgress;
    };
  }, [updateInfo, isId]);

  useEffect(() => {
    if (!updateInfo) return;
    const onBack = (e: Event) => {
      e.preventDefault();
      if (!downloading) onClose();
    };
    window.addEventListener("trident-android-back", onBack);
    return () => window.removeEventListener("trident-android-back", onBack);
  }, [updateInfo, downloading, onClose]);

  if (!updateInfo) return null;

  const handleDownloadAndInstall = async () => {
    setErrorMsg(null);
    const bridge = (window as unknown as {
      __TRIDENT_ANDROID__?: { downloadAndInstallUpdate?: (url: string, name: string) => void };
    }).__TRIDENT_ANDROID__;

    if (updateInfo.apkUrl && updateInfo.apkName && bridge?.downloadAndInstallUpdate) {
      setDownloading(true);
      setProgress(0);
      setStatusText(isId ? "Memulai unduhan APK..." : "Starting APK download...");
      bridge.downloadAndInstallUpdate(updateInfo.apkUrl, updateInfo.apkName);
      return;
    }

    const targetUrl = updateInfo.apkUrl || updateInfo.releaseUrl;
    try {
      await openUrl(targetUrl);
    } catch {
      window.open(targetUrl, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/75 p-4"
      onClick={() => !downloading && onClose()}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#161B23] border border-amber-500/35 p-5 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#1C1F26] border border-white/[0.08] flex items-center justify-center text-[#F59E0B]">
              <ArrowUpCircle className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#F8FAFC]">
                {isId ? "Update Aplikasi Tersedia" : "App Update Available"}
              </h3>
              <p className="text-[11px] text-[#94A3B8]">
                v{updateInfo.currentVersion} →{" "}
                <span className="text-emerald-300 font-semibold">v{updateInfo.latestVersion}</span>
              </p>
            </div>
          </div>
          {!downloading && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-[#8D99AE] hover:text-white"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {updateInfo.releaseNotes && (
          <div className="max-h-48 overflow-y-auto rounded-xl bg-[#0F1319] border border-[#252D3D] p-3.5">
            {renderFormattedChangelog(updateInfo.releaseNotes)}
          </div>
        )}

        {statusText && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[#93C5FD]">
              <span>{statusText}</span>
              {downloading && progress > 0 && <span>{progress}%</span>}
            </div>
            {downloading && (
              <div className="w-full h-1.5 rounded-full bg-[#1F2633] overflow-hidden">
                <div
                  className="h-full bg-[#3B82F6] transition-all duration-200"
                  style={{ width: `${Math.max(8, progress)}%` }}
                />
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="rounded-lg bg-red-950/50 border border-red-800/70 px-3 py-2 text-xs text-red-200">
            {errorMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={downloading}
            onClick={() => {
              skipUpdateVersion(updateInfo.latestVersion);
              onClose();
            }}
            className="text-[11px] text-[#64748B] hover:text-[#94A3B8] disabled:opacity-40"
          >
            {isId ? "Lewati versi ini" : "Skip this version"}
          </button>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={downloading}
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-[#1F2633] border border-white/[0.1] text-xs text-[#CBD5E1] disabled:opacity-40"
            >
              {isId ? "Nanti" : "Later"}
            </button>
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownloadAndInstall()}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0B0F14] text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
            >
              {downloading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{isId ? "Download & Install" : "Download & Install"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
