import React, { useCallback, useEffect, useState } from "react";
import { Bell, CheckCheck, Loader2, X } from "lucide-react";
import { useEditorStore } from "@ui/store/useEditorStore";
import {
  CommunityNotification,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../../../src/lib/communityApi";
import { isSupabaseConfigured, supabase } from "../../../src/lib/supabase";
import { AvatarBadge } from "./AvatarBadge";

interface NotificationsBellProps {
  compact?: boolean;
}

export const NotificationsBell: React.FC<NotificationsBellProps> = ({ compact = false }) => {
  const isId = useEditorStore((s) => s.language === "id");
  const setActiveView = useEditorStore((s) => s.setActiveView);
  const setLibraryTab = useEditorStore((s) => s.setLibraryTab);
  const setPendingNotificationPresetId = useEditorStore(
    (s) => s.setPendingNotificationPresetId,
  );

  const [signedIn, setSignedIn] = useState(false);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<CommunityNotification[]>([]);

  const loadNotifications = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    setLoading(true);
    try {
      const list = await fetchNotifications();
      setItems(list);
    } catch {
      // ignore background fetch errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    void supabase.auth.getSession().then(({ data }) => {
      const ok = Boolean(data.session?.user);
      setSignedIn(ok);
      if (ok) void loadNotifications();
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const ok = Boolean(session?.user);
      setSignedIn(ok);
      if (ok) {
        void loadNotifications();
      } else {
        setItems([]);
      }
    });

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadNotifications();
      }
    }, 60000);

    return () => {
      subscription.unsubscribe();
      window.clearInterval(interval);
    };
  }, [loadNotifications]);

  useEffect(() => {
    if (!open) return;
    const onBack = (e: Event) => {
      e.preventDefault();
      setOpen(false);
    };
    window.addEventListener("trident-android-back", onBack);
    return () => window.removeEventListener("trident-android-back", onBack);
  }, [open]);

  if (!signedIn) return null;

  const unreadCount = items.filter((n) => !n.is_read).length;

  const handleOpen = () => {
    setOpen(true);
    void loadNotifications();
  };

  const handleClickItem = async (item: CommunityNotification) => {
    if (!item.is_read) {
      setItems((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n)),
      );
      void markNotificationRead(item.id);
    }
    setOpen(false);
    setLibraryTab("community");
    setActiveView("library");
    setPendingNotificationPresetId(item.preset_id);
  };

  const handleMarkAll = async () => {
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
    await markAllNotificationsRead();
  };

  const formatActionText = (n: CommunityNotification) => {
    if (n.kind === "reaction") {
      return isId
        ? `memberi reaksi ${n.preview || ""} pada "${n.preset_title}"`
        : `reacted ${n.preview || ""} to "${n.preset_title}"`;
    }
    if (n.kind === "reply") {
      return isId
        ? `membalas komentar Anda di "${n.preset_title}"`
        : `replied to your comment on "${n.preset_title}"`;
    }
    return isId
      ? `mengomentari preset "${n.preset_title}"`
      : `commented on "${n.preset_title}"`;
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        aria-label="Notifications"
        title={isId ? "Notifikasi Community" : "Community Notifications"}
        className={`relative rounded-lg bg-[#1B1F26] hover:bg-[#272D38] border border-white/[0.1] text-[#CBD5E1] hover:text-white transition-colors inline-flex items-center justify-center ${
          compact ? "min-w-[34px] min-h-[34px] p-1.5" : "p-1.5"
        }`}
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center shadow">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-[min(calc(100%-24px),460px)] max-h-[85dvh] flex flex-col rounded-xl bg-[#161B23] border border-[#2B3342] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#262E3D]">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-semibold text-[#F1F5F9]">
                  {isId ? "Notifikasi" : "Notifications"}
                </h3>
                {unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-semibold">
                    {unreadCount}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleMarkAll()}
                    className="flex items-center gap-1 text-[11px] text-[#93C5FD] hover:underline"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>{isId ? "Tandai dibaca" : "Mark all read"}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-1 rounded text-[#8D99AE] hover:text-white"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {loading && items.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#8D99AE]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isId ? "Memuat notifikasi..." : "Loading notifications..."}</span>
                </div>
              ) : items.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#64748B]">
                  {isId ? "Belum ada notifikasi." : "No notifications yet."}
                </div>
              ) : (
                items.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => void handleClickItem(n)}
                    className={`w-full text-left rounded-lg border px-3 py-2.5 flex items-start gap-2.5 transition-colors ${
                      n.is_read
                        ? "bg-[#11151C] border-[#222936] text-[#94A3B8] hover:border-[#323C4D]"
                        : "bg-[#182232] border-[#3B82F6]/45 text-[#E2E8F0] hover:border-[#3B82F6]"
                    }`}
                  >
                    <AvatarBadge
                      src={n.actor_avatar_url}
                      name={n.actor_name}
                      sizeClass="w-6 h-6 text-[10px]"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-xs leading-snug">
                        <span className="font-semibold text-[#F1F5F9]">{n.actor_name}</span>{" "}
                        {formatActionText(n)}
                      </p>
                      {n.kind !== "reaction" && n.preview && (
                        <p className="text-[11px] text-[#94A3B8] truncate">&ldquo;{n.preview}&rdquo;</p>
                      )}
                      <p className="text-[10px] text-[#64748B]">
                        {new Date(n.created_at).toLocaleString()}
                      </p>
                    </div>
                    {!n.is_read && (
                      <span className="w-2 h-2 rounded-full bg-[#3B82F6] shrink-0 mt-1.5" />
                    )}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
