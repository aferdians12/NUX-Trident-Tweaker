import React, { useEffect, useState } from "react";
import { Download, Loader2, Sparkles, X } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useEditorStore } from "@ui/store/useEditorStore";
import { skipUpdateVersion, type AppUpdateInfo } from "../../src/lib/appUpdater";

interface AppUpdateModalProps {
  updateInfo: AppUpdateInfo | null;
  onClose: () => void;
}

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({ updateInfo, onClose }) => {
  const isId = useEditorStore((s) => s.language === "id");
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
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300">
              <Sparkles className="w-4 h-4" />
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
          <div className="max-h-36 overflow-y-auto rounded-lg bg-[#0F1319] border border-[#252D3D] p-3 text-xs text-[#CBD5E1] whitespace-pre-wrap leading-relaxed">
            {updateInfo.releaseNotes}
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
