import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, Disc, Loader2, Upload, X } from "lucide-react";
import type { Preset } from "@core/index";
import { base64ToUint8, loadLocalIrLibrary } from "@data/irLibrary";
import { useEditorStore } from "@ui/store/useEditorStore";
import { checkIrExists, createPreset, removeUploadedIr, uploadIrToSupabase } from "../../../src/lib/communityApi";
import { processIrWavFile, type ProcessedIrResult } from "../../../src/lib/irProcessor";

export const COMMUNITY_GENRES = [
  "Rock",
  "Metal",
  "Blues",
  "Clean / Jazz",
  "Pop / Indie",
  "Ambient",
  "Bass / Acoustic",
  "Other",
] as const;

interface ShareCommunityModalProps {
  open: boolean;
  preset: Preset | null;
  defaultAuthorName?: string;
  onClose: () => void;
  onPublished: () => void;
}

export const ShareCommunityModal: React.FC<ShareCommunityModalProps> = ({
  open,
  preset,
  defaultAuthorName = "",
  onClose,
  onPublished,
}) => {
  const isId = useEditorStore((s) => s.language === "id");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [genre, setGenre] = useState<string>("Rock");
  const [authorName, setAuthorName] = useState(defaultAuthorName);

  const [irName, setIrName] = useState<string | null>(null);
  const [processedIr, setProcessedIr] = useState<ProcessedIrResult | null>(null);
  const [copyrightConfirmed, setCopyrightConfirmed] = useState(false);
  const [processingIr, setProcessingIr] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [irAgreementModalOpen, setIrAgreementModalOpen] = useState(false);
  const [irAgreementChecked, setIrAgreementChecked] = useState(false);
  const [publishAfterAgreement, setPublishAfterAgreement] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onBack = (e: Event) => {
      e.preventDefault();
      if (irAgreementModalOpen) {
        if (!publishing) setIrAgreementModalOpen(false);
      } else {
        onClose();
      }
    };
    window.addEventListener("trident-android-back", onBack);
    return () => window.removeEventListener("trident-android-back", onBack);
  }, [open, irAgreementModalOpen, publishing, onClose]);

  useEffect(() => {
    if (!open || !preset) return;
    setTitle(preset.name || "Untitled Preset");
    setDescription("");
    setAuthorName(defaultAuthorName || "Guitarist");
    setErrorMsg(null);
    setCopyrightConfirmed(false);
    setIrAgreementChecked(false);
    setProcessedIr(null);
    setIrName(null);

    const hasPresetCustomIr =
      preset.blocks.CAB.modelId === 29 || Boolean(preset.irName?.trim());

    // Auto-attach linked local IR if this preset uses a User IR (CAB model 29)
    if (preset.blocks.CAB.modelId === 29 && preset.irName?.trim()) {
      const targetName = preset.irName.trim().toLowerCase();
      const localMatch = loadLocalIrLibrary().find(
        (item) => item.name.trim().toLowerCase() === targetName,
      );
      if (localMatch) {
        const wavBytes = base64ToUint8(localMatch.preparedWavBase64);
        const wavFile = new File([wavBytes.buffer as ArrayBuffer], `${localMatch.name}.wav`, {
          type: "audio/wav",
        });
        void handleIrFile(wavFile);
      } else {
        setIrName(preset.irName.trim());
        setIrAgreementModalOpen(true);
      }
    } else if (hasPresetCustomIr) {
      setIrAgreementModalOpen(true);
    } else {
      setIrAgreementModalOpen(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, preset]);

  if (!open || !preset) return null;

  const handleIrFile = async (file: File) => {
    setErrorMsg(null);
    setProcessingIr(true);
    try {
      const res = await processIrWavFile(file);
      setProcessedIr(res);
      setIrName(file.name);
      setCopyrightConfirmed(false);
      setIrAgreementChecked(false);
      setIrAgreementModalOpen(true);
    } catch (err) {
      setProcessedIr(null);
      setIrName(null);
      setErrorMsg(err instanceof Error ? err.message : "Failed to process IR WAV file.");
    } finally {
      setProcessingIr(false);
    }
  };

  const hasCustomIr = Boolean(
    processedIr || irName || preset.blocks.CAB.modelId === 29 || preset.irName?.trim(),
  );

  const canPublish =
    Boolean(title.trim()) &&
    Boolean(authorName.trim()) &&
    !processingIr &&
    !publishing &&
    (!hasCustomIr || copyrightConfirmed || irAgreementChecked);

  const executePublish = async () => {
    setErrorMsg(null);
    setPublishing(true);
    let uploadedIrHash: string | null = null;
    try {
      let irUrl: string | null = null;
      let irHash: string | null = null;
      let irSizeBytes: number | null = null;

      if (processedIr) {
        irHash = processedIr.hash;
        irSizeBytes = processedIr.sizeBytes;
        const existingUrl = await checkIrExists(processedIr.hash);
        if (existingUrl) {
          irUrl = existingUrl;
        } else {
          irUrl = await uploadIrToSupabase(processedIr.buffer, processedIr.hash);
          uploadedIrHash = processedIr.hash;
        }
      }

      await createPreset({
        author_name: authorName,
        title,
        description,
        genre,
        preset_data: preset as unknown as Record<string, unknown>,
        ir_name: processedIr ? irName : null,
        ir_url: irUrl,
        ir_hash: irHash,
        ir_size_bytes: irSizeBytes,
      });

      setIrAgreementModalOpen(false);
      onPublished();
      onClose();
    } catch (err) {
      if (uploadedIrHash) {
        void removeUploadedIr(uploadedIrHash);
      }
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setPublishing(false);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPublish) return;
    if (hasCustomIr && !irAgreementChecked) {
      setPublishAfterAgreement(true);
      setIrAgreementModalOpen(true);
      return;
    }
    await executePublish();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share Preset to Community"
      data-testid="share-community-modal"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-[min(calc(100%-24px),520px)] max-h-[90dvh] flex flex-col rounded-2xl bg-[#141821] border border-white/[0.12] shadow-2xl overflow-hidden text-xs text-[#E2E8F0]">
        <div className="px-5 py-3.5 bg-[#1B202C] border-b border-white/[0.08] flex items-center justify-between shrink-0">
          <h2 className="text-sm font-semibold text-[#F8FAFC]">Share to Community</h2>
          <button
            type="button"
            aria-label="Close share modal"
            onClick={onClose}
            className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/[0.08]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handlePublish} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3.5">
          {errorMsg && (
            <div role="alert" className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-[#94A3B8] mb-1">Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={64}
                className="w-full min-h-[40px] px-3 py-1.5 rounded-lg bg-[#0D1016] border border-white/[0.1] text-xs text-[#F8FAFC]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#94A3B8] mb-1">Author Display Name</label>
              <input
                type="text"
                required
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                maxLength={40}
                className="w-full min-h-[40px] px-3 py-1.5 rounded-lg bg-[#0D1016] border border-white/[0.1] text-xs text-[#F8FAFC]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-[#94A3B8] mb-1">Genre</label>
            <select
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              className="w-full min-h-[40px] px-3 py-1.5 rounded-lg bg-[#0D1016] border border-white/[0.1] text-xs text-[#F8FAFC]"
            >
              {COMMUNITY_GENRES.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-[#94A3B8] mb-1">Description (guitar, pickups, notes)</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={400}
              placeholder="e.g. Dialed in with humbuckers on bridge pickup..."
              className="w-full px-3 py-2 rounded-lg bg-[#0D1016] border border-white/[0.1] text-xs text-[#F8FAFC]"
            />
          </div>

          {/* Optional Custom IR (.wav) */}
          <div className="p-3 rounded-xl bg-[#0D1016] border border-white/[0.08] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-[#F1F5F9]">
                <Disc className="w-4 h-4 text-amber-400" />
                <span>Attach Custom IR (.wav, optional)</span>
              </div>
              <button
                type="button"
                disabled={processingIr}
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 rounded-lg bg-[#1B2230] hover:bg-[#252E40] border border-white/[0.12] text-[11px] text-[#E2E8F0] flex items-center gap-1.5"
              >
                {processingIr ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                <span>{processedIr ? "Replace WAV" : "Choose .wav"}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".wav,audio/wav"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void handleIrFile(f);
                }}
              />
            </div>

            {hasCustomIr && !processedIr && !processingIr && (
              <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-500/15 border border-amber-500/35 text-[11px] text-amber-200 leading-relaxed">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  {isId
                    ? `Custom IR terdeteksi (${preset.irName?.trim() || "User IR"}), tetapi file .wav-nya masih ada di memori device NUX Trident dan belum ada di aplikasi. Pilih/upload file .wav-nya dulu di atas agar ikut terbagikan bersama preset.`
                    : `Custom IR detected (${preset.irName?.trim() || "User IR"}), but its .wav file is stored on your NUX Trident device and not in the app yet. Please choose/upload the .wav file above so it is included with your shared preset.`}
                </span>
              </div>
            )}

            {processedIr && irName && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-200">
                  <span className="truncate font-medium">
                    {irName}: {(processedIr.originalSizeBytes / 1024).toFixed(1)} KB →{" "}
                    {(processedIr.sizeBytes / 1024).toFixed(1)} KB mono ({Math.round(processedIr.sampleRate / 1000)} kHz)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setProcessedIr(null);
                      setIrName(null);
                      setCopyrightConfirmed(false);
                    }}
                    className="text-rose-300 underline shrink-0"
                  >
                    Remove
                  </button>
                </div>

                <label className="flex items-start gap-2 text-[11px] text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="ir-copyright-checkbox"
                    checked={copyrightConfirmed}
                    onChange={(e) => setCopyrightConfirmed(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    I confirm this IR is free to share or created by me (no paid/commercial IRs).
                  </span>
                </label>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[#1F2633] border border-white/[0.1] text-[#CBD5E1]"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="share-publish-btn"
              disabled={!canPublish}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0B0F14] font-bold flex items-center gap-1.5 disabled:opacity-40"
            >
              {publishing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Publish</span>
            </button>
          </div>
        </form>
      </div>

      {/* Custom IR Agreement / Disclaimer Popup */}
      {irAgreementModalOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4"
          onClick={() => !publishing && setIrAgreementModalOpen(false)}
        >
          <div
            className="w-[min(calc(100%-24px),460px)] max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#141820] border border-amber-500/35 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-sm font-bold text-[#F8FAFC]">
                  {isId ? "Persetujuan & Disclaimer Custom IR" : "Custom IR Agreement & Disclaimer"}
                </h4>
                <p className="text-[11px] text-[#94A3B8] mt-1 leading-relaxed">
                  {isId
                    ? "Dengan mengunggah file Custom IR (.wav) ke Community, Anda menyatakan bahwa file tersebut adalah karya Anda sendiri atau berlisensi gratis/open-source untuk dibagikan. Dilarang mengunggah IR komersial/berbayar atau file berhak cipta tanpa izin. File yang melanggar dapat dihapus sewaktu-waktu."
                    : "By uploading a Custom IR (.wav) to Community, you confirm that it is your own creation or explicitly free/open-source to share. Do not upload paid/commercial IR packs or copyrighted files without permission. Reported files may be removed."}
                </p>
              </div>
            </div>

            <label className="flex items-start gap-2.5 rounded-xl bg-[#0D1016] border border-white/[0.08] p-3 text-xs text-amber-200 cursor-pointer">
              <input
                type="checkbox"
                data-testid="ir-agreement-popup-checkbox"
                checked={irAgreementChecked}
                onChange={(e) => setIrAgreementChecked(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                {isId
                  ? "Saya setuju dan menjamin Custom IR ini gratis / bebas hak cipta untuk dibagikan (bukan IR komersial/berbayar)."
                  : "I agree and confirm this Custom IR is free to share or created by me (no paid/commercial IRs)."}
              </span>
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={publishing}
                onClick={() => setIrAgreementModalOpen(false)}
                className="px-3.5 py-2 rounded-xl bg-[#1F2633] border border-white/[0.1] text-xs text-[#CBD5E1]"
              >
                {isId ? "Batal" : "Cancel"}
              </button>
              <button
                type="button"
                data-testid="ir-agreement-confirm-btn"
                disabled={!irAgreementChecked || publishing}
                onClick={() => {
                  setCopyrightConfirmed(true);
                  if (publishAfterAgreement) {
                    setPublishAfterAgreement(false);
                    void executePublish();
                  } else {
                    setIrAgreementModalOpen(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0B0F14] text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
              >
                {publishing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {publishAfterAgreement
                    ? isId
                      ? "Setuju & Publish"
                      : "Agree & Publish"
                    : isId
                      ? "Setuju & Lanjutkan"
                      : "Agree & Continue"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
