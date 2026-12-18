import React, { useEffect, useState } from "react";
import {
  Download,
  Flag,
  Loader2,
  MessageSquare,
  Save,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  BLOCK_CATALOG,
  Preset,
  SIGNAL_CHAIN_BLOCKS,
} from "@core/index";
import { useEditorStore } from "@ui/store/useEditorStore";
import { AvatarBadge } from "./AvatarBadge";
import {
  computeIrHash,
  parseWavBuffer,
  prepareIrForDevice,
  sanitizeIrName,
} from "@core/ir/irProcessor";
import { addLocalIrEntry, uint8ToBase64 } from "@data/irLibrary";
import {
  addComment,
  CommunityComment,
  CommunityPreset,
  CommunityReactionSummary,
  deletePreset,
  fetchComments,
  fetchReactions,
  REACTION_EMOJIS,
  ReactionEmoji,
  reportPreset,
  toggleReaction,
  upsertRating,
} from "../../../src/lib/communityApi";

interface CommunityPresetDetailModalProps {
  preset: CommunityPreset | null;
  currentUserId: string | null;
  onClose: () => void;
  onRequireAuth: () => void;
  onLoadPreset: (presetData: Preset, loadedIrName?: string) => void;
  onSaveCopy: (preset: CommunityPreset) => void;
  onRated: () => void;
  onDeleted: (presetId: string) => void;
}

const REPORT_REASONS = [
  "Copyrighted / Paid Commercial IR",
  "Spam or Misleading Content",
  "Broken / Corrupted Preset",
  "Inappropriate Language",
  "Other",
];

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export const CommunityPresetDetailModal: React.FC<CommunityPresetDetailModalProps> = ({
  preset,
  currentUserId,
  onClose,
  onRequireAuth,
  onLoadPreset,
  onSaveCopy,
  onRated,
  onDeleted,
}) => {
  const language = useEditorStore((s) => s.language);
  const isId = language === "id";
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [commentBody, setCommentBody] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [reactions, setReactions] = useState<CommunityReactionSummary[]>(() =>
    REACTION_EMOJIS.map((emoji) => ({ emoji, count: 0, reactedByMe: false })),
  );
  const [reactingEmoji, setReactingEmoji] = useState<ReactionEmoji | null>(null);

  const [hoveredStar, setHoveredStar] = useState<number | null>(null);
  const [userScore, setUserScore] = useState<number>(0);
  const [ratingLoading, setRatingLoading] = useState(false);

  const [loadingIr, setLoadingIr] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Report modal state
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);
  const [reportSuccess, setReportSuccess] = useState(false);

  useEffect(() => {
    if (!preset) return;
    setComments([]);
    setCommentBody("");
    setUserScore(0);
    setStatusMsg(null);
    setErrorMsg(null);
    setReportOpen(false);
    setReportSuccess(false);
    setReportDetails("");

    let cancelled = false;
    setReplyingToId(null);
    setReplyBody("");
    setLoadingComments(true);
    Promise.all([
      fetchComments(preset.id),
      fetchReactions(preset.id, currentUserId),
    ])
      .then(([list, rxns]) => {
        if (!cancelled) {
          setComments(list);
          setReactions(rxns);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : "Failed to load comments");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingComments(false);
      });

    return () => {
      cancelled = true;
    };
  }, [preset?.id, currentUserId]);

  useEffect(() => {
    if (!preset) return;
    const onBack = (e: Event) => {
      e.preventDefault();
      if (reportOpen) {
        setReportOpen(false);
      } else {
        onClose();
      }
    };
    window.addEventListener("trident-android-back", onBack);
    return () => window.removeEventListener("trident-android-back", onBack);
  }, [preset, reportOpen, onClose]);

  if (!preset) return null;

  const rawPresetData = preset.preset_data as unknown as Partial<Preset> | undefined;
  const cabBlock = rawPresetData?.blocks?.CAB;
  const hasCustomIr = Boolean(
    preset.ir_url ||
      preset.ir_name ||
      rawPresetData?.irName ||
      (cabBlock && cabBlock.modelId === 29),
  );

  const isOwner = Boolean(currentUserId && currentUserId === preset.user_id);

  const handleLoadWithOptionalIr = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    const rawPreset = preset.preset_data as unknown as Preset;

    if (!preset.ir_url) {
      onLoadPreset(rawPreset);
      setStatusMsg("Preset loaded to editor.");
      return;
    }

    setLoadingIr(true);
    try {
      const response = await fetch(preset.ir_url);
      if (!response.ok) {
        throw new Error(`Failed to download IR (${response.status})`);
      }
      const arrayBuf = await response.arrayBuffer();
      const rawBytes = new Uint8Array(arrayBuf);
      const parsed = parseWavBuffer(rawBytes);
      const prepared = prepareIrForDevice(parsed, { normalize: true });
      const irName = sanitizeIrName(preset.ir_name || preset.title || "Community IR");

      addLocalIrEntry({
        id: `community-${preset.id}-${Date.now()}`,
        name: irName,
        fileHash: computeIrHash(rawBytes),
        originalFormat: {
          sampleRate: parsed.sampleRate,
          bitDepth: parsed.bitDepth,
          channels: parsed.channels,
          samples: parsed.sampleCountPerChannel,
          durationMs: parsed.durationMs,
          peakDb: parsed.peakDb,
        },
        preparedFormat: {
          sampleRate: prepared.sampleRate,
          bitDepth: prepared.bitDepth,
          channels: prepared.channels,
          samples: prepared.samples.length,
          durationMs: prepared.durationMs,
          peakDb: prepared.peakDb,
          spectrumBins: prepared.spectrumBins,
          hash: prepared.hash,
        },
        preparedWavBase64: uint8ToBase64(prepared.wavBytes),
        tags: ["community"],
        notes: `Downloaded from community preset "${preset.title}"`,
        createdAt: new Date().toISOString(),
      });

      onLoadPreset(rawPreset, irName);
      setStatusMsg(`IR "${irName}" downloaded and preset loaded to Trident.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to download IR.");
    } finally {
      setLoadingIr(false);
    }
  };

  const handleRate = async (score: number) => {
    if (!currentUserId) {
      onRequireAuth();
      return;
    }
    setErrorMsg(null);
    setRatingLoading(true);
    try {
      await upsertRating(preset.id, score);
      setUserScore(score);
      setStatusMsg(`Rated ${score}/5 stars.`);
      onRated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to submit rating.");
    } finally {
      setRatingLoading(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUserId) {
      onRequireAuth();
      return;
    }
    const trimmed = commentBody.trim();
    if (!trimmed) return;
    setErrorMsg(null);
    setSubmittingComment(true);
    try {
      const created = await addComment(preset.id, trimmed, undefined, null, {
        presetOwnerId: preset.user_id,
        presetTitle: preset.title,
      });
      setComments((prev) => [...prev, created]);
      setCommentBody("");
      onRated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to post comment.");
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleAddReply = async (e: React.FormEvent, parentId: string) => {
    e.preventDefault();
    if (!currentUserId) {
      onRequireAuth();
      return;
    }
    const trimmed = replyBody.trim();
    if (!trimmed) return;
    setErrorMsg(null);
    setSubmittingComment(true);
    try {
      const parentComment = comments.find((c) => c.id === parentId);
      const created = await addComment(preset.id, trimmed, undefined, parentId, {
        presetOwnerId: preset.user_id,
        presetTitle: preset.title,
        parentAuthorId: parentComment?.user_id,
      });
      setComments((prev) => [...prev, created]);
      setReplyBody("");
      setReplyingToId(null);
      onRated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to post reply.");
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleToggleReaction = async (emoji: ReactionEmoji) => {
    if (!currentUserId) {
      onRequireAuth();
      return;
    }
    setErrorMsg(null);
    setReactingEmoji(emoji);
    try {
      const added = await toggleReaction(preset.id, emoji, {
        presetOwnerId: preset.user_id,
        presetTitle: preset.title,
      });
      setReactions((prev) =>
        prev.map((r) =>
          r.emoji === emoji
            ? {
                ...r,
                reactedByMe: added,
                count: Math.max(0, r.count + (added ? 1 : -1)),
              }
            : r,
        ),
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update reaction.");
    } finally {
      setReactingEmoji(null);
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUserId) {
      onRequireAuth();
      return;
    }
    setErrorMsg(null);
    setSubmittingReport(true);
    try {
      await reportPreset(preset.id, reportReason, reportDetails.trim() || undefined);
      setReportSuccess(true);
      setReportDetails("");
      setTimeout(() => setReportOpen(false), 1200);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to submit report.");
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleDelete = async () => {
    if (!isOwner) return;
    setDeleting(true);
    setErrorMsg(null);
    try {
      await deletePreset(preset.id);
      onDeleted(preset.id);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to delete preset.");
    } finally {
      setDeleting(false);
    }
  };

  const displayStars = hoveredStar ?? userScore;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3"
      onClick={onClose}
    >
      <div
        className="w-[min(calc(100%-24px),672px)] max-h-[90dvh] flex flex-col rounded-xl bg-[#161B23] border border-[#2B3342] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#262E3D]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-[#F1F5F9] truncate">{preset.title}</h3>
              <span className="text-[11px] px-2 py-0.5 rounded bg-[#1E293B] border border-[#334155] text-[#93C5FD]">
                {preset.genre}
              </span>
              {preset.ir_url && (
                <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/60 text-emerald-300 font-medium">
                  IR Included
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#8D99AE] mt-1 flex-wrap">
              <AvatarBadge src={preset.author_avatar_url} name={preset.author_name} sizeClass="w-5 h-5 text-[10px]" />
              <span className="text-[#CBD5E1] font-medium">{preset.author_name}</span>
              <span>• {new Date(preset.created_at).toLocaleDateString()} • ★{" "}
              {preset.avg_rating ? Number(preset.avg_rating).toFixed(1) : "—"} ({preset.rating_count})</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#8D99AE] hover:text-[#F1F5F9] hover:bg-[#1F2633] shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMsg && (
            <div className="rounded-lg bg-red-950/50 border border-red-800/70 px-3 py-2 text-xs text-red-200">
              {errorMsg}
            </div>
          )}
          {statusMsg && (
            <div className="rounded-lg bg-emerald-950/50 border border-emerald-800/70 px-3 py-2 text-xs text-emerald-200">
              {statusMsg}
            </div>
          )}

          {/* Description */}
          <div>
            <h4 className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold mb-1.5">
              {isId ? "Deskripsi & Catatan" : "Description & Notes"}
            </h4>
            <p className="text-sm text-[#CBD5E1] whitespace-pre-wrap leading-relaxed bg-[#11151C] border border-[#232B38] rounded-lg p-3">
              {preset.description?.trim() || (isId ? "Tidak ada deskripsi." : "No description provided.")}
            </p>
          </div>

          {/* Preset Signal Chain & Gear Used */}
          {rawPresetData?.blocks && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <h4 className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
                  {isId ? "Detail Signal Chain & Model Preset" : "Preset Signal Chain & Models Used"}
                </h4>
                <span className="text-[10px] text-[#94A3B8]">
                  {rawPresetData.name ? `Patch: ${rawPresetData.name}` : ""}
                  {rawPresetData.dlyRvbRouting ? ` • DLY/RVB: ${rawPresetData.dlyRvbRouting}` : ""}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {SIGNAL_CHAIN_BLOCKS.map((blockId) => {
                  const block = rawPresetData.blocks?.[blockId];
                  if (!block) return null;
                  const meta = BLOCK_CATALOG[blockId];
                  const modelName =
                    meta?.models.find((m) => m.id === block.modelId)?.name ??
                    `Model #${block.modelId}`;
                  return (
                    <div
                      key={blockId}
                      className={`rounded-lg border px-2.5 py-2 text-xs ${
                        block.enabled
                          ? "bg-[#11151C] border-[#2C3748] text-[#E2E8F0]"
                          : "bg-[#0D1016] border-[#1E2430] text-[#64748B]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 mb-0.5">
                        <span className="font-mono text-[10px] font-bold tracking-wider">
                          {blockId}
                        </span>
                        <span
                          className={`text-[9px] px-1.5 py-0.2 rounded font-semibold ${
                            block.enabled
                              ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                              : "bg-slate-800/80 text-slate-500"
                          }`}
                        >
                          {block.enabled ? "ON" : "Bypass"}
                        </span>
                      </div>
                      <div className="text-[11px] font-medium truncate" title={modelName}>
                        {blockId === "CAB" && block.modelId === 29
                          ? `User IR: ${preset.ir_name || rawPresetData.irName || "Custom IR"}`
                          : modelName}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Custom IR Cab Info */}
          {hasCustomIr && (
            <div className="rounded-lg bg-[#11151C] border border-emerald-800/40 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-emerald-300">
                    {isId ? "Detail Custom IR Cab (.wav)" : "Custom IR Cab Details (.wav)"}
                  </div>
                  <div className="text-xs text-[#E2E8F0] truncate mt-0.5">
                    {preset.ir_name || rawPresetData?.irName || "custom_ir.wav"}
                    {preset.ir_size_bytes ? ` • ${formatBytes(preset.ir_size_bytes)}` : ""}
                    {preset.ir_hash ? ` • SHA-256: ${preset.ir_hash.slice(0, 10)}…` : ""}
                  </div>
                  {cabBlock && (
                    <div className="text-[11px] text-[#94A3B8] mt-0.5">
                      CAB: {cabBlock.enabled ? "ON" : "Bypass"}
                      {typeof cabBlock.params?.knob1 === "number" ? ` • Level: ${cabBlock.params.knob1}` : ""}
                      {typeof cabBlock.params?.knob2 === "number" ? ` • Low Cut: ${cabBlock.params.knob2}` : ""}
                      {typeof cabBlock.params?.knob3 === "number" ? ` • High Cut: ${cabBlock.params.knob3}` : ""}
                    </div>
                  )}
                </div>
                {preset.ir_url && (
                  <button
                    type="button"
                    disabled={loadingIr}
                    onClick={handleLoadWithOptionalIr}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold"
                  >
                    {loadingIr ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    {isId ? "Download IR & Load ke Trident" : "Download IR & Load to Trident"}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {!preset.ir_url && (
              <button
                type="button"
                onClick={handleLoadWithOptionalIr}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-white text-xs font-semibold"
              >
                <Upload className="w-3.5 h-3.5" />
                Load to Trident
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onSaveCopy(preset);
                setStatusMsg("Saved a copy to your Saved Presets.");
              }}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-[#E2E8F0] text-xs font-medium"
            >
              <Save className="w-3.5 h-3.5" />
              Save Copy
            </button>

            <div className="ml-auto flex items-center gap-2">
              {isOwner && (
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDelete}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-950/50 hover:bg-red-900/60 border border-red-800/60 text-red-300 text-xs"
                >
                  {deleting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  Delete
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!currentUserId) {
                    onRequireAuth();
                    return;
                  }
                  setReportOpen(true);
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1A202B] hover:bg-[#232B38] border border-[#2D3646] text-[#94A3B8] hover:text-amber-300 text-xs"
              >
                <Flag className="w-3.5 h-3.5" />
                Report
              </button>
            </div>
          </div>

          {/* Rating */}
          <div className="rounded-lg bg-[#11151C] border border-[#232B38] p-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-[#E2E8F0]">Rate this preset</div>
              <div className="text-[11px] text-[#8D99AE]">
                {currentUserId ? "Tap a star to submit or update your rating" : "Sign in to rate"}
              </div>
            </div>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((star) => {
                const active = star <= displayStars;
                return (
                  <button
                    key={star}
                    type="button"
                    disabled={ratingLoading}
                    onMouseEnter={() => setHoveredStar(star)}
                    onMouseLeave={() => setHoveredStar(null)}
                    onClick={() => handleRate(star)}
                    className="p-1 rounded hover:bg-[#1E2633] transition-colors"
                    aria-label={`Rate ${star} stars`}
                  >
                    <Star
                      className={`w-5 h-5 ${
                        active ? "fill-amber-400 text-amber-400" : "text-[#475569]"
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Reactions */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-[#8D99AE] mr-1">
              {isId ? "Reaksi:" : "Reactions:"}
            </span>
            {reactions.map((r) => (
              <button
                key={r.emoji}
                type="button"
                disabled={reactingEmoji === r.emoji}
                onClick={() => void handleToggleReaction(r.emoji)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs border transition-colors ${
                  r.reactedByMe
                    ? "bg-[#3B82F6]/20 border-[#3B82F6]/60 text-[#93C5FD] font-semibold"
                    : "bg-[#11151C] border-[#262F3E] text-[#CBD5E1] hover:border-[#3A465C]"
                }`}
              >
                <span>{r.emoji}</span>
                <span className="text-[11px]">{r.count}</span>
              </button>
            ))}
          </div>

          {/* Comments */}
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#CBD5E1]">
              <MessageSquare className="w-4 h-4 text-[#93C5FD]" />
              {isId ? `Komentar (${comments.length})` : `Comments (${comments.length})`}
            </div>

            {loadingComments ? (
              <div className="flex items-center gap-2 text-xs text-[#8D99AE] py-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {isId ? "Memuat komentar..." : "Loading comments..."}
              </div>
            ) : comments.length === 0 ? (
              <p className="text-xs text-[#64748B]">
                {isId
                  ? "Belum ada komentar. Jadilah yang pertama memberi tanggapan!"
                  : "No comments yet. Be the first to share feedback!"}
              </p>
            ) : (
              <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                {comments
                  .filter((c) => !c.parent_id)
                  .map((c) => {
                    const replies = comments.filter((r) => r.parent_id === c.id);
                    return (
                      <div
                        key={c.id}
                        className="rounded-lg bg-[#11151C] border border-[#232B38] px-3 py-2 text-xs space-y-2"
                      >
                        <div>
                          <div className="flex items-center justify-between text-[11px] text-[#8D99AE] mb-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <AvatarBadge src={c.author_avatar_url} name={c.author_name} sizeClass="w-4 h-4 text-[9px]" />
                              <span className="font-medium text-[#CBD5E1] truncate">{c.author_name}</span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  if (!currentUserId) {
                                    onRequireAuth();
                                    return;
                                  }
                                  setReplyingToId((id) => (id === c.id ? null : c.id));
                                  setReplyBody("");
                                }}
                                className="text-[10px] text-[#93C5FD] hover:underline"
                              >
                                {isId ? "Balas" : "Reply"}
                              </button>
                              <span>{new Date(c.created_at).toLocaleDateString()}</span>
                            </div>
                          </div>
                          <p className="text-[#E2E8F0] whitespace-pre-wrap">{c.body}</p>
                        </div>

                        {replies.length > 0 && (
                          <div className="pl-3 border-l-2 border-[#2A3446] space-y-1.5">
                            {replies.map((rep) => (
                              <div key={rep.id} className="rounded bg-[#0B0E14] px-2.5 py-1.5">
                                <div className="flex items-center justify-between text-[10px] text-[#8D99AE] mb-0.5">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <AvatarBadge src={rep.author_avatar_url} name={rep.author_name} sizeClass="w-3.5 h-3.5 text-[8px]" />
                                    <span className="font-medium text-[#CBD5E1] truncate">{rep.author_name}</span>
                                  </div>
                                  <span className="shrink-0">{new Date(rep.created_at).toLocaleDateString()}</span>
                                </div>
                                <p className="text-[11px] text-[#E2E8F0] whitespace-pre-wrap">{rep.body}</p>
                              </div>
                            ))}
                          </div>
                        )}

                        {replyingToId === c.id && (
                          <form onSubmit={(e) => void handleAddReply(e, c.id)} className="flex gap-1.5 pt-1">
                            <input
                              type="text"
                              value={replyBody}
                              onChange={(e) => setReplyBody(e.target.value)}
                              placeholder={isId ? `Balas ${c.author_name}...` : `Reply to ${c.author_name}...`}
                              disabled={submittingComment}
                              className="flex-1 rounded bg-[#0A0D12] border border-[#2C3545] px-2.5 py-1 text-[11px] text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#3B82F6]"
                            />
                            <button
                              type="submit"
                              disabled={submittingComment || !replyBody.trim()}
                              className="px-2.5 py-1 rounded bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white text-[11px] font-medium"
                            >
                              {isId ? "Kirim" : "Send"}
                            </button>
                          </form>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}

            <form onSubmit={handleAddComment} className="flex gap-2">
              <input
                type="text"
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                placeholder={currentUserId ? "Add a comment..." : "Sign in to add a comment..."}
                disabled={!currentUserId || submittingComment}
                className="flex-1 rounded-lg bg-[#0F1319] border border-[#2C3545] px-3 py-2 text-xs text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#3B82F6] disabled:opacity-60"
              />
              {currentUserId ? (
                <button
                  type="submit"
                  disabled={submittingComment || !commentBody.trim()}
                  className="px-3.5 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white text-xs font-medium"
                >
                  {submittingComment ? "Posting..." : "Post"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="px-3.5 py-2 rounded-lg bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-[#CBD5E1] text-xs font-medium"
                >
                  Sign In
                </button>
              )}
            </form>
          </div>
        </div>

        {/* Report Sub-Modal */}
        {reportOpen && (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4"
            onClick={() => setReportOpen(false)}
          >
            <div
              className="w-[min(calc(100%-24px),460px)] max-h-[90dvh] overflow-y-auto rounded-xl bg-[#161B23] border border-[#2B3342] p-5 space-y-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-[#F1F5F9] flex items-center gap-2">
                  <Flag className="w-4 h-4 text-amber-400" />
                  Report Preset / IR
                </h4>
                <button
                  type="button"
                  onClick={() => setReportOpen(false)}
                  className="p-1 rounded text-[#8D99AE] hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {reportSuccess ? (
                <div className="rounded-lg bg-emerald-950/60 border border-emerald-700/60 p-3 text-xs text-emerald-200">
                  Thank you. Your report has been submitted for review.
                </div>
              ) : (
                <form onSubmit={handleReportSubmit} className="space-y-3">
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Reason</label>
                    <select
                      value={reportReason}
                      onChange={(e) => setReportReason(e.target.value)}
                      className="w-full rounded-lg bg-[#0F1319] border border-[#2C3545] px-3 py-2 text-xs text-[#F1F5F9] focus:outline-none focus:border-[#3B82F6]"
                    >
                      {REPORT_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">
                      Details (optional)
                    </label>
                    <textarea
                      rows={3}
                      value={reportDetails}
                      onChange={(e) => setReportDetails(e.target.value)}
                      placeholder="Provide any helpful context (e.g. commercial pack name)..."
                      className="w-full rounded-lg bg-[#0F1319] border border-[#2C3545] px-3 py-2 text-xs text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#3B82F6]"
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setReportOpen(false)}
                      className="px-3 py-1.5 rounded-lg bg-[#1F2633] text-xs text-[#CBD5E1]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submittingReport}
                      className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-60 text-white text-xs font-semibold"
                    >
                      {submittingReport ? "Submitting..." : "Submit Report"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
