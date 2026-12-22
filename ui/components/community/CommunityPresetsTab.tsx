import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUp,
  Globe,
  LayoutGrid,
  List,
  Loader2,
  LogIn,
  LogOut,
  MessageSquare,
  RefreshCw,
  Search,
  Share2,
  Star,
  Upload,
  X,
} from "lucide-react";
import { Preset } from "@core/index";
import {
  computeIrHash,
  parseWavBuffer,
  prepareIrForDevice,
  sanitizeIrName,
} from "@core/ir/irProcessor";
import { addLocalIrEntry, uint8ToBase64 } from "@data/irLibrary";
import {
  CommunityPreset,
  fetchPresetById,
  fetchPresets,
  getSession,
  PresetSortOrder,
  signOut,
} from "../../../src/lib/communityApi";
import { isSupabaseConfigured, supabase } from "../../../src/lib/supabase";
import { useEditorStore } from "@ui/store/useEditorStore";
import { AvatarBadge } from "./AvatarBadge";
import { NotificationsBell } from "./NotificationsBell";
import { CommunityAuthModal } from "./CommunityAuthModal";
import { CommunityPresetDetailModal } from "./CommunityPresetDetailModal";
import { COMMUNITY_GENRES } from "./ShareCommunityModal";

const GENRE_FILTERS = ["All", ...COMMUNITY_GENRES];

const DISCLAIMER_STORAGE_KEY = "trident.community.disclaimerDismissed";
const VIEW_MODE_STORAGE_KEY = "trident.community.viewMode";
const PAGE_SIZE = 12;

type CommunitySortOption = "newest" | "alpha" | "highest_rated";
type CommunityViewMode = "grid" | "list";

interface CommunityPresetsTabProps {
  onLoadPreset: (preset: Preset, loadedIrName?: string) => void;
  onSaveCopy: (preset: CommunityPreset) => void;
  onShareActive: () => void;
}

export const CommunityPresetsTab: React.FC<CommunityPresetsTabProps> = ({
  onLoadPreset,
  onSaveCopy,
  onShareActive,
}) => {
  const language = useEditorStore((s) => s.language);
  const isId = language === "id";
  const [search, setSearch] = useState("");
  const [genre, setGenre] = useState("All");
  const [sort, setSort] = useState<CommunitySortOption>("newest");
  const [viewMode, setViewMode] = useState<CommunityViewMode>(() => {
    try {
      return localStorage.getItem(VIEW_MODE_STORAGE_KEY) === "list" ? "list" : "grid";
    } catch {
      return "grid";
    }
  });
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const topRef = useRef<HTMLDivElement | null>(null);

  const [presets, setPresets] = useState<CommunityPreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [userId, setUserId] = useState<string | null>(null);
  const [userLabel, setUserLabel] = useState<string | null>(null);
  const [userAvatarUrl, setUserAvatarUrl] = useState<string | null>(null);

  const [authOpen, setAuthOpen] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<CommunityPreset | null>(null);
  const pendingNotificationPresetId = useEditorStore(
    (s) => s.pendingNotificationPresetId,
  );
  const setPendingNotificationPresetId = useEditorStore(
    (s) => s.setPendingNotificationPresetId,
  );

  useEffect(() => {
    if (!pendingNotificationPresetId) return;
    const targetId = pendingNotificationPresetId;
    setPendingNotificationPresetId(null);
    const localMatch = presets.find((p) => p.id === targetId);
    if (localMatch) {
      setSelectedPreset(localMatch);
      return;
    }
    void fetchPresetById(targetId).then((fetched) => {
      if (fetched) setSelectedPreset(fetched);
    });
  }, [pendingNotificationPresetId, setPendingNotificationPresetId, presets]);

  const [disclaimerDismissed, setDisclaimerDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(DISCLAIMER_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  const syncSession = useCallback(async () => {
    const session = await getSession();
    setUserId(session?.user?.id ?? null);
    setUserLabel(
      (session?.user?.user_metadata?.full_name as string | undefined) ||
        session?.user?.email ||
        null
    );
    setUserAvatarUrl(
      (session?.user?.user_metadata?.avatar_url as string | undefined) ||
        (session?.user?.user_metadata?.picture as string | undefined) ||
        null
    );
  }, []);

  useEffect(() => {
    void syncSession();
    if (!supabase) return;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user?.id ?? null);
      if (session?.user?.id) {
        setAuthOpen(false);
      }
      setUserLabel(
        (session?.user?.user_metadata?.full_name as string | undefined) ||
          session?.user?.email ||
          null
      );
      setUserAvatarUrl(
        (session?.user?.user_metadata?.avatar_url as string | undefined) ||
          (session?.user?.user_metadata?.picture as string | undefined) ||
          null
      );
    });
    return () => subscription.unsubscribe();
  }, [syncSession]);

  const loadPresets = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      setErrorMsg(
        "Supabase is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env to enable Community Presets."
      );
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const apiSort: PresetSortOrder = sort === "highest_rated" ? "highest_rated" : "newest";
      const rows = await fetchPresets({
        search: search.trim() || undefined,
        genre: genre === "All" ? undefined : genre,
        sort: apiSort,
      });
      setPresets(rows);
      setVisibleCount(PAGE_SIZE);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load community presets.");
    } finally {
      setLoading(false);
    }
  }, [search, genre, sort]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPresets();
    }, 200);
    return () => window.clearTimeout(timer);
  }, [loadPresets]);

  const handleLoadCardPreset = async (item: CommunityPreset) => {
    setErrorMsg(null);
    setStatusMsg(null);
    const rawPreset = item.preset_data as unknown as Preset;

    if (!item.ir_url) {
      onLoadPreset(rawPreset);
      setStatusMsg(`Loaded "${item.title}" to Trident.`);
      return;
    }

    setLoadingId(item.id);
    try {
      const response = await fetch(item.ir_url);
      if (!response.ok) {
        throw new Error(`Failed to download IR (${response.status})`);
      }
      const rawBytes = new Uint8Array(await response.arrayBuffer());
      const parsed = parseWavBuffer(rawBytes);
      const prepared = prepareIrForDevice(parsed, { normalize: true });
      const irName = sanitizeIrName(item.ir_name || item.title || "Community IR");

      addLocalIrEntry({
        id: `community-${item.id}-${Date.now()}`,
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
        notes: `Downloaded from community preset "${item.title}"`,
        createdAt: new Date().toISOString(),
      });

      onLoadPreset(rawPreset, irName);
      setStatusMsg(`Loaded "${item.title}" + IR "${irName}" to Trident.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to download IR.");
    } finally {
      setLoadingId(null);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    setUserId(null);
    setUserLabel(null);
  };

  const dismissDisclaimer = () => {
    setDisclaimerDismissed(true);
    try {
      localStorage.setItem(DISCLAIMER_STORAGE_KEY, "1");
    } catch {
      // ignore storage errors
    }
  };

  const sortedPresets = useMemo(() => {
    if (sort === "alpha") {
      return [...presets].sort((a, b) => a.title.localeCompare(b.title));
    }
    return presets;
  }, [presets, sort]);

  const visiblePresets = useMemo(
    () => sortedPresets.slice(0, visibleCount),
    [sortedPresets, visibleCount],
  );

  const toggleViewMode = (next: CommunityViewMode) => {
    setViewMode(next);
    try {
      localStorage.setItem(VIEW_MODE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div ref={topRef} className="space-y-3 w-full max-w-full min-w-0">
      {/* Disclaimer Banner */}
      {!disclaimerDismissed && (
        <div className="flex items-start justify-between gap-3 rounded-lg bg-[#18202C] border border-[#2C3748] px-3.5 py-2.5 text-xs text-[#94A3B8]">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              {isId
                ? "Preset Community dan custom IR berasal dari kiriman pengguna. Aplikasi ini tidak resmi dan tidak berafiliasi dengan NUX atau Cherub Technology."
                : "Community presets and custom IRs are user-submitted. This project is unofficial and not affiliated with NUX or Cherub Technology."}
            </span>
          </div>
          <button
            type="button"
            onClick={dismissDisclaimer}
            className="p-1 rounded text-[#64748B] hover:text-[#E2E8F0] shrink-0"
            aria-label="Dismiss disclaimer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Top Controls Bar */}
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <div className="relative w-full sm:flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isId ? "Cari preset community..." : "Search community presets..."}
            className="w-full rounded-lg bg-[#161B23] border border-[#2B3342] pl-8 pr-3 py-1.5 text-xs text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#3B82F6]"
          />
        </div>

        <select
          value={genre}
          onChange={(e) => setGenre(e.target.value)}
          aria-label="Genre filter"
          className="min-w-0 flex-1 sm:flex-none rounded-lg bg-[#161B23] border border-[#2B3342] px-2.5 py-1.5 text-xs text-[#E2E8F0] focus:outline-none focus:border-[#3B82F6]"
        >
          {GENRE_FILTERS.map((g) => (
            <option key={g} value={g}>
              {g === "All" ? "All Genres" : g}
            </option>
          ))}
        </select>

        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as CommunitySortOption)}
          aria-label="Sort presets"
          className="min-w-0 flex-1 sm:flex-none rounded-lg bg-[#161B23] border border-[#2B3342] px-2.5 py-1.5 text-xs text-[#E2E8F0] focus:outline-none focus:border-[#3B82F6]"
        >
          <option value="newest">Recent</option>
          <option value="alpha">A–Z</option>
          <option value="highest_rated">Rating</option>
        </select>

        {/* Grid | List view toggle */}
        <div
          role="group"
          aria-label="View mode"
          className="flex items-center rounded-lg border border-[#2B3342] bg-[#161B23] overflow-hidden shrink-0"
        >
          <button
            type="button"
            aria-pressed={viewMode === "grid"}
            onClick={() => toggleViewMode("grid")}
            title="Grid view"
            className={`p-1.5 transition-colors ${
              viewMode === "grid" ? "bg-[#3B82F6] text-white" : "text-[#94A3B8] hover:text-white"
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-pressed={viewMode === "list"}
            onClick={() => toggleViewMode("list")}
            title="List view"
            className={`p-1.5 transition-colors border-l border-[#2B3342] ${
              viewMode === "list" ? "bg-[#3B82F6] text-white" : "text-[#94A3B8] hover:text-white"
            }`}
          >
            <List className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadPresets()}
          title="Refresh"
          className="p-1.5 rounded-lg bg-[#161B23] hover:bg-[#1F2633] border border-[#2B3342] text-[#CBD5E1]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
        </button>

        <button
          type="button"
          onClick={() => {
            if (!userId) {
              setAuthOpen(true);
              return;
            }
            onShareActive();
          }}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-white text-xs font-medium"
        >
          <Share2 className="w-3.5 h-3.5" />
          {isId ? "Bagikan Preset" : "Share Active"}
        </button>

        {userId ? (
          <div className="flex items-center gap-1.5 min-w-0 max-w-full">
            <NotificationsBell />
            <div className="flex items-center gap-1.5 rounded-lg bg-[#161B23] border border-[#2B3342] px-2 py-1 text-xs text-[#CBD5E1] min-w-0">
              <AvatarBadge src={userAvatarUrl} name={userLabel} sizeClass="w-5 h-5 text-[10px]" />
              <span className="max-w-[110px] truncate">{userLabel || "Signed in"}</span>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                title="Sign Out"
                className="p-0.5 text-[#8D99AE] hover:text-red-300 shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAuthOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-[#E2E8F0] text-xs font-medium"
          >
          <LogIn className="w-3.5 h-3.5" />
          {isId ? "Masuk" : "Sign In"}
          </button>
        )}
      </div>

      {/* Feedback banners */}
      {statusMsg && (
        <div className="rounded-lg bg-emerald-950/50 border border-emerald-800/70 px-3 py-2 text-xs text-emerald-200">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg bg-red-950/50 border border-red-800/70 px-3 py-2 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#8D99AE]">
          <Loader2 className="w-4 h-4 animate-spin" />
          {isId ? "Memuat preset community..." : "Loading community presets..."}
        </div>
      ) : presets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#2C3545] bg-[#141820] p-8 text-center space-y-2">
          <Globe className="w-6 h-6 text-[#64748B] mx-auto" />
          <div className="text-sm font-medium text-[#CBD5E1]">
            {isId ? "Preset community tidak ditemukan" : "No community presets found"}
          </div>
          <p className="text-xs text-[#64748B]">
            {isId
              ? "Coba hapus pencarian atau filter genre, atau jadilah yang pertama membagikan preset!"
              : "Try clearing your search or genre filter, or be the first to share a preset!"}
          </p>
        </div>
      ) : (
        <>
          {viewMode === "grid" ? (
            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-2.5 w-full min-w-0">
              {visiblePresets.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedPreset(item)}
                  className="min-w-0 text-left rounded-xl bg-[#161B23] border border-[#28303E] hover:border-[#3B82F6]/60 p-3 flex flex-col justify-between gap-2 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0 w-full">
                    <h3 className="text-xs sm:text-sm font-semibold text-[#F1F5F9] line-clamp-2 break-words leading-snug">
                      {item.title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-[#1E293B] border border-[#334155] text-[#93C5FD] truncate max-w-full">
                        {item.genre}
                      </span>
                      {item.ir_url && (
                        <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-emerald-950/70 border border-emerald-700/60 text-emerald-300 font-semibold shrink-0">
                          IR
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 w-full min-w-0 pt-1.5 border-t border-[#222936] text-[10.5px] text-[#64748B]">
                    <div className="flex items-center gap-1 min-w-0 flex-1">
                      <AvatarBadge src={item.author_avatar_url} name={item.author_name} sizeClass="w-3.5 h-3.5 text-[8px]" />
                      <span className="truncate">{item.author_name}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="flex items-center gap-0.5 text-amber-300">
                        <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                        {item.avg_rating ? Number(item.avg_rating).toFixed(1) : "—"}
                        <span className="text-[#64748B]">({item.rating_count})</span>
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-1.5 w-full min-w-0">
              {visiblePresets.map((item) => {
                const isLoadingThis = loadingId === item.id;
                return (
                  <div
                    key={item.id}
                    className="min-w-0 rounded-lg bg-[#161B23] border border-[#28303E] hover:border-[#3A465C] px-3 py-2 flex flex-wrap items-center justify-between gap-2 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedPreset(item)}
                      className="flex-1 min-w-[160px] text-left flex items-center gap-2"
                    >
                      <AvatarBadge src={item.author_avatar_url} name={item.author_name} sizeClass="w-5 h-5 text-[9px]" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-semibold text-[#F1F5F9] truncate">
                            {item.title}
                          </span>
                          {item.ir_url && (
                            <span className="text-[9px] px-1 py-0.5 rounded bg-emerald-950/70 border border-emerald-700/60 text-emerald-300 font-semibold shrink-0">
                              IR
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[10.5px] text-[#64748B] min-w-0">
                          <span className="truncate">{item.author_name}</span>
                          <span className="shrink-0 text-[#93C5FD]/90">{item.genre}</span>
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="flex items-center gap-0.5 text-[10.5px] text-amber-300">
                        <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                        {item.avg_rating ? Number(item.avg_rating).toFixed(1) : "—"}
                      </span>
                      <span className="flex items-center gap-0.5 text-[10.5px] text-[#94A3B8]">
                        <MessageSquare className="w-3 h-3" />
                        {item.comment_count}
                      </span>
                      <button
                        type="button"
                        disabled={isLoadingThis}
                        onClick={() => void handleLoadCardPreset(item)}
                        className="px-2 py-1 rounded bg-[#3B82F6] hover:bg-[#2563EB] text-white text-[10.5px] font-medium flex items-center gap-1 disabled:opacity-60"
                      >
                        {isLoadingThis ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Upload className="w-3 h-3" />
                        )}
                        <span>Load</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination Footer */}
          <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
            <span>
              Showing {visiblePresets.length} of {sortedPresets.length} presets
            </span>
            <div className="flex items-center gap-2">
              {visibleCount < sortedPresets.length && (
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                  className="px-3 py-1.5 rounded-lg bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-[#E2E8F0] text-xs font-medium"
                >
                  Load More
                </button>
              )}
              {sortedPresets.length > 6 && (
                <button
                  type="button"
                  onClick={() => topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
                  className="px-2.5 py-1.5 rounded-lg bg-[#161B23] hover:bg-[#1F2633] border border-[#2B3342] text-[#CBD5E1] text-xs flex items-center gap-1"
                >
                  <ArrowUp className="w-3 h-3" />
                  <span>Back to Top</span>
                </button>
              )}
            </div>
          </div>
        </>
      )}

      <CommunityAuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={() => {
          void syncSession().then(async () => {
            const session = await getSession();
            const label =
              (session?.user?.user_metadata?.full_name as string | undefined) ||
              session?.user?.email ||
              "Guitarist";
            const store = useEditorStore.getState();
            store.setLibraryTab("community");
            store.setActiveView("library");
            store.setCommunityLoginNotice(`Signed in as ${label}`);
          });
        }}
      />

      <CommunityPresetDetailModal
        preset={selectedPreset}
        currentUserId={userId}
        onClose={() => setSelectedPreset(null)}
        onRequireAuth={() => setAuthOpen(true)}
        onLoadPreset={onLoadPreset}
        onSaveCopy={onSaveCopy}
        onRated={() => void loadPresets()}
        onDeleted={(id) => {
          setPresets((prev) => prev.filter((p) => p.id !== id));
          setSelectedPreset(null);
        }}
      />
    </div>
  );
};
