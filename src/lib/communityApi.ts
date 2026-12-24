import type { Session, User } from "@supabase/supabase-js";
import { onOpenUrl } from "@tauri-apps/plugin-deep-link";
import { openUrl } from "@tauri-apps/plugin-opener";
import { assertSupabaseConfigured, isSupabaseConfigured, supabase } from "./supabase";

export const OAUTH_REDIRECT_URL = "nuxtrident://auth/callback";

export interface CommunityPreset {
  id: string;
  user_id: string;
  author_name: string;
  author_avatar_url: string | null;
  title: string;
  description: string | null;
  genre: string;
  preset_data: Record<string, unknown>;
  ir_name: string | null;
  ir_url: string | null;
  ir_hash: string | null;
  ir_size_bytes: number | null;
  created_at: string;
  avg_rating: number;
  rating_count: number;
  comment_count: number;
}

export interface CommunityComment {
  id: string;
  preset_id: string;
  parent_id: string | null;
  user_id: string;
  author_name: string;
  author_avatar_url: string | null;
  body: string;
  created_at: string;
}

export const REACTION_EMOJIS = ["👍", "🔥", "🎸", "❤️"] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export interface CommunityReactionSummary {
  emoji: ReactionEmoji;
  count: number;
  reactedByMe: boolean;
}

export interface CommunityNotification {
  id: string;
  recipient_id: string;
  actor_id: string;
  actor_name: string;
  actor_avatar_url: string | null;
  preset_id: string;
  preset_title: string;
  kind: "comment" | "reply" | "reaction";
  preview: string | null;
  is_read: boolean;
  created_at: string;
}

export type PresetSortOrder = "newest" | "highest_rated";

function isTauriRuntime(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { __TAURI_INTERNALS__?: unknown };
  return Boolean(w.__TAURI_INTERNALS__);
}

export async function signInWithGoogle(): Promise<void> {
  assertSupabaseConfigured();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: OAUTH_REDIRECT_URL,
      skipBrowserRedirect: true,
    },
  });
  if (error) throw error;
  if (!data?.url) throw new Error("Failed to obtain Google OAuth URL.");

  if (isTauriRuntime()) {
    await openUrl(data.url);
  } else {
    window.open(data.url, "_blank", "noopener,noreferrer");
  }
}

export async function handleAuthCallbackUrl(rawUrl: string): Promise<Session | null> {
  if (!isSupabaseConfigured || !rawUrl.startsWith("nuxtrident://")) return null;

  const parsed = new URL(rawUrl);
  const code = parsed.searchParams.get("code");
  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) throw error;
    return data.session;
  }

  const tokenHash = parsed.searchParams.get("token_hash");
  const otpType = parsed.searchParams.get("type") as
    | "signup"
    | "email"
    | "recovery"
    | "invite"
    | "magiclink"
    | "email_change"
    | null;
  if (tokenHash && otpType) {
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: otpType,
    });
    if (error) throw error;
    return data.session;
  }

  const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ""));
  const accessToken = hashParams.get("access_token");
  const refreshToken = hashParams.get("refresh_token");
  if (accessToken && refreshToken) {
    const { data, error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error) throw error;
    return data.session;
  }

  return null;
}

export async function initAuthDeepLinkListener(
  onSession?: (session: Session | null) => void,
  onError?: (err: Error) => void,
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  const unlisten = await onOpenUrl(async (urls) => {
    for (const u of urls) {
      try {
        const session = await handleAuthCallbackUrl(u);
        if (session && onSession) onSession(session);
      } catch (err) {
        onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    }
  });
  return unlisten;
}

export async function signUpWithEmail(email: string, password: string): Promise<User | null> {
  assertSupabaseConfigured();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: OAUTH_REDIRECT_URL,
    },
  });
  if (error) throw error;
  return data.user;
}

export async function signInWithEmail(email: string, password: string): Promise<Session | null> {
  assertSupabaseConfigured();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.session;
}

export async function signOut(): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function getSession(): Promise<Session | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function fetchPresets(params: {
  search?: string;
  genre?: string;
  sort?: PresetSortOrder;
  limit?: number;
  offset?: number;
}): Promise<CommunityPreset[]> {
  assertSupabaseConfigured();
  let query = supabase.from("presets_with_stats").select("*");

  if (params.genre && params.genre !== "All") {
    query = query.eq("genre", params.genre);
  }
  if (params.search?.trim()) {
    const q = params.search.trim().replace(/[%_,()\\]/g, " ").trim();
    if (q) {
      query = query.or(`title.ilike.%${q}%,author_name.ilike.%${q}%,description.ilike.%${q}%`);
    }
  }
  if (params.sort === "highest_rated") {
    query = query.order("avg_rating", { ascending: false }).order("rating_count", { ascending: false });
  } else {
    query = query.order("created_at", { ascending: false });
  }

  const limit = Math.max(1, Math.min(500, params.limit ?? 200));
  const offset = Math.max(0, params.offset ?? 0);
  const { data, error } = await query.range(offset, offset + limit - 1);
  if (error) throw error;
  return (data ?? []) as CommunityPreset[];
}

export async function fetchPresetById(presetId: string): Promise<CommunityPreset | null> {
  assertSupabaseConfigured();
  const { data, error } = await supabase
    .from("presets_with_stats")
    .select("*")
    .eq("id", presetId)
    .maybeSingle();
  if (error) throw error;
  return (data as CommunityPreset | null) ?? null;
}

export async function checkIrExists(hash: string): Promise<string | null> {
  assertSupabaseConfigured();
  const { data, error } = await supabase
    .from("presets")
    .select("ir_url")
    .eq("ir_hash", hash)
    .not("ir_url", "is", null)
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data as { ir_url: string | null } | null)?.ir_url ?? null;
}

export async function uploadIrToSupabase(buffer: ArrayBuffer, hash: string): Promise<string> {
  assertSupabaseConfigured();
  const path = `${hash}.wav`;
  const { error } = await supabase.storage
    .from("ir-files")
    .upload(path, buffer, {
      contentType: "audio/wav",
      upsert: false,
    });
  // If object already exists in storage, reuse its public URL
  if (error && !/already exists|duplicate/i.test(error.message)) {
    throw error;
  }
  const { data } = supabase.storage.from("ir-files").getPublicUrl(path);
  return data.publicUrl;
}

export async function removeUploadedIr(hash: string): Promise<void> {
  if (!isSupabaseConfigured || !hash) return;
  try {
    await supabase.storage.from("ir-files").remove([`${hash}.wav`]);
  } catch {
    // Best-effort cleanup only
  }
}

export async function createPreset(payload: {
  author_name: string;
  title: string;
  description?: string;
  genre: string;
  preset_data: Record<string, unknown>;
  ir_name?: string | null;
  ir_url?: string | null;
  ir_hash?: string | null;
  ir_size_bytes?: number | null;
}): Promise<CommunityPreset> {
  assertSupabaseConfigured();
  const session = await getSession();
  if (!session?.user) throw new Error("Please sign in to publish presets.");

  const avatarUrl =
    (session.user.user_metadata?.avatar_url as string | undefined) ||
    (session.user.user_metadata?.picture as string | undefined) ||
    null;

  const { data, error } = await supabase
    .from("presets")
    .insert({
      user_id: session.user.id,
      author_name: payload.author_name.trim(),
      author_avatar_url: avatarUrl,
      title: payload.title.trim(),
      description: payload.description?.trim() || null,
      genre: payload.genre,
      preset_data: payload.preset_data,
      ir_name: payload.ir_name ?? null,
      ir_url: payload.ir_url ?? null,
      ir_hash: payload.ir_hash ?? null,
      ir_size_bytes: payload.ir_size_bytes ?? null,
    })
    .select("*")
    .single();
  if (error) throw error;

  const row = data as Omit<CommunityPreset, "avg_rating" | "rating_count" | "comment_count">;
  return { ...row, avg_rating: 0, rating_count: 0, comment_count: 0 };
}

export async function deletePreset(id: string): Promise<void> {
  assertSupabaseConfigured();
  const { error } = await supabase.from("presets").delete().eq("id", id);
  if (error) throw error;
}

export async function fetchComments(presetId: string): Promise<CommunityComment[]> {
  assertSupabaseConfigured();
  const { data, error } = await supabase
    .from("comments")
    .select("*")
    .eq("preset_id", presetId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as CommunityComment[];
}

async function createNotificationSafe(params: {
  recipientId: string;
  actorId: string;
  actorName: string;
  actorAvatarUrl: string | null;
  presetId: string;
  presetTitle: string;
  kind: "comment" | "reply" | "reaction";
  preview?: string | null;
}): Promise<void> {
  if (!params.recipientId || params.recipientId === params.actorId) return;
  try {
    await supabase.from("notifications").insert({
      recipient_id: params.recipientId,
      actor_id: params.actorId,
      actor_name: params.actorName,
      actor_avatar_url: params.actorAvatarUrl,
      preset_id: params.presetId,
      preset_title: params.presetTitle,
      kind: params.kind,
      preview: params.preview ? params.preview.slice(0, 120) : null,
    });
  } catch {
    // non-blocking notification insert
  }
}

export async function addComment(
  presetId: string,
  body: string,
  authorName?: string,
  parentId?: string | null,
  notifyMeta?: {
    presetOwnerId?: string;
    presetTitle?: string;
    parentAuthorId?: string;
  },
): Promise<CommunityComment> {
  assertSupabaseConfigured();
  const session = await getSession();
  if (!session?.user) throw new Error("Please sign in to comment.");

  const fallbackAuthor =
    authorName?.trim() ||
    (session.user.user_metadata?.full_name as string | undefined) ||
    session.user.email?.split("@")[0] ||
    "Guitarist";

  const avatarUrl =
    (session.user.user_metadata?.avatar_url as string | undefined) ||
    (session.user.user_metadata?.picture as string | undefined) ||
    null;

  const { data, error } = await supabase
    .from("comments")
    .insert({
      preset_id: presetId,
      parent_id: parentId ?? null,
      user_id: session.user.id,
      author_name: fallbackAuthor,
      author_avatar_url: avatarUrl,
      body: body.trim(),
    })
    .select("*")
    .single();
  if (error) throw error;

  const presetTitle = notifyMeta?.presetTitle || "Preset";
  if (parentId && notifyMeta?.parentAuthorId) {
    void createNotificationSafe({
      recipientId: notifyMeta.parentAuthorId,
      actorId: session.user.id,
      actorName: fallbackAuthor,
      actorAvatarUrl: avatarUrl,
      presetId,
      presetTitle,
      kind: "reply",
      preview: body.trim(),
    });
  }
  if (
    notifyMeta?.presetOwnerId &&
    notifyMeta.presetOwnerId !== notifyMeta?.parentAuthorId
  ) {
    void createNotificationSafe({
      recipientId: notifyMeta.presetOwnerId,
      actorId: session.user.id,
      actorName: fallbackAuthor,
      actorAvatarUrl: avatarUrl,
      presetId,
      presetTitle,
      kind: "comment",
      preview: body.trim(),
    });
  }

  return data as CommunityComment;
}

export async function fetchReactions(
  presetId: string,
  currentUserId?: string | null,
): Promise<CommunityReactionSummary[]> {
  assertSupabaseConfigured();
  const { data, error } = await supabase
    .from("reactions")
    .select("emoji, user_id")
    .eq("preset_id", presetId);
  if (error) throw error;

  const rows = (data ?? []) as Array<{ emoji: string; user_id: string }>;
  return REACTION_EMOJIS.map((emoji) => {
    const matching = rows.filter((r) => r.emoji === emoji);
    return {
      emoji,
      count: matching.length,
      reactedByMe: Boolean(currentUserId && matching.some((r) => r.user_id === currentUserId)),
    };
  });
}

export async function toggleReaction(
  presetId: string,
  emoji: ReactionEmoji,
  notifyMeta?: {
    presetOwnerId?: string;
    presetTitle?: string;
  },
): Promise<boolean> {
  assertSupabaseConfigured();
  const session = await getSession();
  if (!session?.user) throw new Error("Please sign in to react.");

  const { data: existing, error: selErr } = await supabase
    .from("reactions")
    .select("id")
    .eq("preset_id", presetId)
    .eq("user_id", session.user.id)
    .eq("emoji", emoji)
    .maybeSingle();
  if (selErr) throw selErr;

  if (existing?.id) {
    const { error: delErr } = await supabase.from("reactions").delete().eq("id", existing.id);
    if (delErr) throw delErr;
    return false;
  }

  const { error: insErr } = await supabase.from("reactions").insert({
    preset_id: presetId,
    user_id: session.user.id,
    emoji,
  });
  if (insErr) throw insErr;

  if (notifyMeta?.presetOwnerId) {
    const actorName =
      (session.user.user_metadata?.full_name as string | undefined) ||
      session.user.email?.split("@")[0] ||
      "Guitarist";
    const actorAvatarUrl =
      (session.user.user_metadata?.avatar_url as string | undefined) ||
      (session.user.user_metadata?.picture as string | undefined) ||
      null;
    void createNotificationSafe({
      recipientId: notifyMeta.presetOwnerId,
      actorId: session.user.id,
      actorName,
      actorAvatarUrl,
      presetId,
      presetTitle: notifyMeta.presetTitle || "Preset",
      kind: "reaction",
      preview: emoji,
    });
  }

  return true;
}

export async function fetchNotifications(): Promise<CommunityNotification[]> {
  if (!isSupabaseConfigured) return [];
  const session = await getSession();
  if (!session?.user) return [];
  const { data, error } = await supabase
    .from("notifications")
    .select("*")
    .eq("recipient_id", session.user.id)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw error;
  return (data ?? []) as CommunityNotification[];
}

export async function markNotificationRead(id: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  await supabase.from("notifications").update({ is_read: true }).eq("id", id);
}

export async function markAllNotificationsRead(): Promise<void> {
  if (!isSupabaseConfigured) return;
  const session = await getSession();
  if (!session?.user) return;
  await supabase
    .from("notifications")
    .update({ is_read: true })
    .eq("recipient_id", session.user.id)
    .eq("is_read", false);
}

export async function upsertRating(presetId: string, score: number): Promise<void> {
  assertSupabaseConfigured();
  const session = await getSession();
  if (!session?.user) throw new Error("Please sign in to rate presets.");

  const clamped = Math.max(1, Math.min(5, Math.round(score)));
  const { error } = await supabase.from("ratings").upsert(
    {
      preset_id: presetId,
      user_id: session.user.id,
      score: clamped,
    },
    { onConflict: "preset_id,user_id" },
  );
  if (error) throw error;
}

export async function reportPreset(
  presetId: string,
  reason: string,
  details?: string,
): Promise<void> {
  assertSupabaseConfigured();
  const session = await getSession();
  if (!session?.user) throw new Error("Please sign in to report content.");

  const { error } = await supabase.from("reports").insert({
    preset_id: presetId,
    reporter_id: session.user.id,
    reason,
    details: details?.trim() || null,
  });
  if (error) throw error;
}
