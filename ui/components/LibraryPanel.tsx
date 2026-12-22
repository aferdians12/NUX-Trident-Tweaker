import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark,
  Copy,
  Download,
  FolderOpen,
  Globe,
  History,
  Plus,
  Search,
  Share2,
  Star,
  Tag,
  Trash2,
  Upload,
} from "lucide-react";
import { LibraryEntry, Preset, PresetLibraryStore } from "@core/index";
import { useEditorStore } from "@ui/store/useEditorStore";
import { CommunityPreset, getSession } from "../../src/lib/communityApi";
import { supabase } from "../../src/lib/supabase";
import { CommunityAuthModal } from "./community/CommunityAuthModal";
import { CommunityPresetsTab } from "./community/CommunityPresetsTab";
import { ShareCommunityModal } from "./community/ShareCommunityModal";

export const LibraryPanel: React.FC = () => {
  const {
    activePreset,
    applyGeneratedPreset,
    requestExternalPresetApply,
    libraryTab: activeTab,
    setLibraryTab: setActiveTab,
  } = useEditorStore();
  const storeRef = useRef<PresetLibraryStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = new PresetLibraryStore({ persist: true });
  }
  const library = storeRef.current;
  const isId = useEditorStore((s) => s.language === "id");

  const [revision, setRevision] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  const [saveName, setSaveName] = useState(activePreset.name);
  const [saveTags, setSaveTags] = useState("clean, studio");
  const [saveNotes, setSaveNotes] = useState("");
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [sharePreset, setSharePreset] = useState<Preset | null>(null);
  const [pendingSharePreset, setPendingSharePreset] = useState<Preset | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [defaultAuthorName, setDefaultAuthorName] = useState<string>("");
  const [communityRefreshKey, setCommunityRefreshKey] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        setAuthModalOpen(false);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  const openShareForPreset = async (presetToShare: Preset) => {
    const session = await getSession();
    if (!session) {
      setPendingSharePreset(presetToShare);
      setAuthModalOpen(true);
      return;
    }
    const name =
      (session.user.user_metadata?.full_name as string | undefined) ||
      session.user.email?.split("@")[0] ||
      "";
    setDefaultAuthorName(name);
    setSharePreset(presetToShare);
  };

  const handleLoadCommunityPreset = (presetData: Preset, loadedIrName?: string) => {
    const nextPreset: Preset = loadedIrName
      ? {
          ...presetData,
          irName: loadedIrName,
          blocks: {
            ...presetData.blocks,
            CAB: {
              ...presetData.blocks.CAB,
              modelId: 29,
            },
          },
        }
      : presetData;
    requestExternalPresetApply({
      preset: nextPreset,
      sourceLabel: "Community",
      writeToDevice: true,
    });
    setNotice(
      loadedIrName
        ? `Ready to load community preset "${nextPreset.name}" with IR "${loadedIrName}".`
        : `Ready to load community preset "${nextPreset.name}".`
    );
  };

  const handleSaveCommunityCopy = (item: CommunityPreset) => {
    const presetData = item.preset_data as unknown as Preset;
    library.savePreset({
      name: item.title || presetData.name,
      preset: presetData,
      tags: [item.genre.toLowerCase(), "community"],
      notes: item.description || `Shared by ${item.author_name}`,
    });
    refresh();
    setNotice(`Saved a copy of "${item.title}" to Saved Presets.`);
  };

  const entries = useMemo(() => {
    void revision;
    return library.list({
      query: searchQuery,
      tag: selectedTag || undefined,
      favoritesOnly,
    });
  }, [library, revision, searchQuery, selectedTag, favoritesOnly]);

  const allTags = useMemo(() => {
    void revision;
    return library.getAllTags();
  }, [library, revision]);

  const refresh = () => setRevision((r) => r + 1);

  const handleSaveNew = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsedTags = saveTags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    const created = library.savePreset({
      preset: activePreset,
      name: saveName.trim() || activePreset.name,
      tags: parsedTags,
      notes: saveNotes,
    });
    setNotice(`Saved "${created.name}" to Library (v1).`);
    setSaveNotes("");
    refresh();
  };

  const handleSaveVersion = (entry: LibraryEntry) => {
    library.savePreset({
      preset: activePreset,
      existingEntryId: entry.id,
      versionNote: `Snapshot from ${activePreset.name}`,
    });
    setNotice(`Saved new version snapshot to "${entry.name}".`);
    refresh();
  };

  const handleLoadEntry = async (entry: LibraryEntry) => {
    await applyGeneratedPreset(entry.preset, false);
    setNotice(`Loaded "${entry.name}" into Editor (reversible via Undo).`);
  };

  const handleRestoreVersion = async (entry: LibraryEntry, versionId: string) => {
    const preset = library.getVersionPreset(entry.id, versionId);
    if (!preset) return;
    await applyGeneratedPreset(preset, false);
    setNotice(`Restored version snapshot of "${entry.name}" into Editor.`);
  };

  const handleExportAll = (entryIds?: string[]) => {
    const json = library.exportBundleJson(entryIds);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = entryIds ? "trident-tweaker-preset-share.json" : "trident-tweaker-library.json";
    a.click();
    URL.revokeObjectURL(url);
    setNotice("Exported validated JSON bundle.");
  };

  const handleCopyShareJson = async (entry: LibraryEntry) => {
    const json = library.exportBundleJson([entry.id]);
    try {
      await navigator.clipboard.writeText(json);
      setNotice(`Copied shareable JSON for "${entry.name}" to clipboard.`);
    } catch {
      handleExportAll([entry.id]);
    }
  };

  const handleImportJson = async (file: File) => {
    setErrorMsg(null);
    try {
      const text = await file.text();
      const res = library.importBundleJson(text);
      setNotice(`Imported ${res.importedCount} preset(s) into Library.`);
      refresh();
    } catch (err) {
      setErrorMsg(`Invalid library JSON: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <main className="flex-1 min-h-0 w-full max-w-full overflow-y-auto overflow-x-hidden bg-transparent">
      {/* Sticky Top Tab Bar */}
      <div className="sticky top-0 z-20 w-full bg-[#0B1020]/85 backdrop-blur-md border-b border-blue-500/20 px-3 sm:px-4 md:px-5 py-2.5">
        <div className="max-w-5xl w-full mx-auto flex items-center justify-center sm:justify-start">
          <div className="w-full sm:w-auto grid grid-cols-2 rounded-lg bg-[#161B23] border border-[#28303E] p-1 gap-1 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab("saved")}
              className={`min-w-0 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-center leading-tight transition-colors ${
                activeTab === "saved"
                  ? "bg-[#3B82F6] text-white shadow-sm"
                  : "text-[#94A3B8] hover:text-[#E2E8F0]"
              }`}
            >
              <Bookmark className="w-3.5 h-3.5 shrink-0" />
              <span className="break-words">{isId ? "Preset Tersimpan" : "Saved Presets"}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("community")}
              className={`min-w-0 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-center leading-tight transition-colors ${
                activeTab === "community"
                  ? "bg-[#3B82F6] text-white shadow-sm"
                  : "text-[#94A3B8] hover:text-[#E2E8F0]"
              }`}
            >
              <Globe className="w-3.5 h-3.5 shrink-0" />
              <span className="break-words">Community</span>
              <span className="px-1 py-0.2 rounded bg-amber-500/20 border border-amber-400/40 text-[9px] font-bold tracking-wider text-amber-200 shrink-0">
                BETA
              </span>
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-5xl w-full mx-auto p-3 sm:p-4 md:p-5 space-y-4">

        {activeTab === "community" ? (
          <CommunityPresetsTab
            key={communityRefreshKey}
            onLoadPreset={handleLoadCommunityPreset}
            onSaveCopy={handleSaveCommunityCopy}
            onShareActive={() => void openShareForPreset(activePreset)}
          />
        ) : (
          <>
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-[#F1F5F9] flex items-center gap-2 flex-wrap">
              <Bookmark className="w-5 h-5 text-amber-400 shrink-0" />
              <span className="break-words">{isId ? "Daftar Preset & Riwayat Versi" : "Preset Library & Version History"}</span>
            </h1>
            <p className="text-xs text-[#94A3B8] mt-0.5 break-words">
              {isId
                ? "Kelola favorit, tag, riwayat versi, dan bundle JSON untuk dibagikan."
                : "Organize favorites, tags, version snapshots, and shareable JSON bundles."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleExportAll()}
              disabled={entries.length === 0}
              className="px-3 py-1.5 rounded-md bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-xs text-[#E2E8F0] flex items-center gap-1.5 disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3 py-1.5 rounded-md bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-xs text-[#E2E8F0] flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import JSON</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportJson(file);
              }}
            />
          </div>
        </div>

        {notice && (
          <div className="px-3.5 py-2 rounded-lg bg-emerald-500/12 border border-emerald-500/30 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-words">{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="underline shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {errorMsg && (
          <div role="alert" className="px-3.5 py-2 rounded-lg bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {/* Save Active Preset Form */}
        <form
          onSubmit={handleSaveNew}
          className="p-4 rounded-xl bg-[#161B22] border border-[#262E3B] grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end"
        >
          <div className="md:col-span-3">
            <label className="block text-[11px] text-[#94A3B8] mb-1">Preset Name</label>
            <input
              type="text"
              aria-label="Library preset name"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder={activePreset.name}
              className="w-full px-2.5 py-1.5 rounded-md bg-[#101318] border border-[#2C3545] text-xs text-[#F1F5F9]"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-[11px] text-[#94A3B8] mb-1">Tags (comma-separated)</label>
            <input
              type="text"
              aria-label="Library preset tags"
              value={saveTags}
              onChange={(e) => setSaveTags(e.target.value)}
              placeholder="blues, strat, gig"
              className="w-full px-2.5 py-1.5 rounded-md bg-[#101318] border border-[#2C3545] text-xs text-[#F1F5F9]"
            />
          </div>
          <div className="md:col-span-4">
            <label className="block text-[11px] text-[#94A3B8] mb-1">Notes</label>
            <input
              type="text"
              aria-label="Library preset notes"
              value={saveNotes}
              onChange={(e) => setSaveNotes(e.target.value)}
              placeholder="Guitar, pickup position, song notes..."
              className="w-full px-2.5 py-1.5 rounded-md bg-[#101318] border border-[#2C3545] text-xs text-[#F1F5F9]"
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              className="w-full px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0B0F14] font-semibold text-xs flex items-center justify-center gap-1 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Save Active</span>
            </button>
          </div>
        </form>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[140px] w-full sm:w-auto">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2.5" />
            <input
              type="text"
              aria-label="Search library"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search presets, notes, tags..."
              className="w-full pl-8 pr-3 py-1.5 rounded-md bg-[#161B22] border border-[#262E3B] text-xs text-[#F1F5F9]"
            />
          </div>

          <button
            type="button"
            onClick={() => setFavoritesOnly((f) => !f)}
            className={`px-3 py-1.5 rounded-md border text-xs flex items-center gap-1.5 ${
              favoritesOnly
                ? "bg-amber-500/20 border-amber-500/40 text-amber-300 font-medium"
                : "bg-[#161B22] border-[#262E3B] text-[#94A3B8] hover:text-white"
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${favoritesOnly ? "fill-amber-400" : ""}`} />
            <span>Favorites</span>
          </button>

          {allTags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setSelectedTag((cur) => (cur === tag ? "" : tag))}
              className={`px-2.5 py-1 rounded-full border text-[11px] flex items-center gap-1 ${
                selectedTag === tag
                  ? "bg-sky-500/20 border-sky-500/40 text-sky-200"
                  : "bg-[#161B22] border-[#262E3B] text-[#94A3B8] hover:text-white"
              }`}
            >
              <Tag className="w-3 h-3" />
              {tag}
            </button>
          ))}
        </div>

        {/* Empty State or Entry List */}
        {entries.length === 0 ? (
          <div className="p-8 rounded-xl bg-[#161B22] border border-dashed border-[#2B3444] text-center space-y-1.5">
            <FolderOpen className="w-7 h-7 text-[#64748B] mx-auto" />
            <p className="text-sm font-medium text-[#CBD5E1]">Library is empty (or no filter matches)</p>
            <p className="text-xs text-[#8E98A8]">
              Click <strong>Save Active</strong> above to snapshot your current preset with tags and version history.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {entries.map((entry) => (
              <div
                key={entry.id}
                data-testid="library-entry-card"
                className="p-3.5 rounded-xl bg-[#161B22] border border-[#262E3B] space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                    <button
                      type="button"
                      aria-label={`Toggle favorite for ${entry.name}`}
                      onClick={() => {
                        library.toggleFavorite(entry.id);
                        refresh();
                      }}
                      className="text-[#64748B] hover:text-amber-400 shrink-0"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          entry.favorite ? "text-amber-400 fill-amber-400" : ""
                        }`}
                      />
                    </button>
                    <span className="text-sm font-semibold text-[#F1F5F9] break-words min-w-0">
                      {entry.name}
                    </span>
                    <span className="text-[11px] font-mono text-[#8E98A8] shrink-0">
                      v{entry.versions.length}
                    </span>
                    <div className="flex flex-wrap gap-1 min-w-0">
                      {entry.tags.map((t) => (
                        <span
                          key={t}
                          className="px-2 py-0.5 rounded-full bg-[#101318] border border-[#2A3240] text-[10px] text-sky-300"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => void handleLoadEntry(entry)}
                      className="px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 font-medium"
                    >
                      Load
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveVersion(entry)}
                      className="px-2.5 py-1 rounded bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-[#CBD5E1]"
                    >
                      + Version
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedHistoryId((id) => (id === entry.id ? null : entry.id))
                      }
                      className="px-2 py-1 rounded bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-[#CBD5E1] flex items-center gap-1"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>History</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void openShareForPreset(entry.preset)}
                      title="Share to Community"
                      className="px-2 py-1 rounded bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-[#93C5FD] flex items-center gap-1"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Share</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyShareJson(entry)}
                      title="Copy Share JSON"
                      className="px-2 py-1 rounded bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-[#CBD5E1]"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${entry.name}`}
                      onClick={() => {
                        library.deleteEntry(entry.id);
                        refresh();
                      }}
                      className="px-2 py-1 rounded bg-rose-500/10 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {entry.notes && (
                  <p className="text-xs text-[#94A3B8]">{entry.notes}</p>
                )}

                {entry.namSource && (
                  <div className="text-[11px] px-2.5 py-1.5 rounded bg-cyan-500/10 border border-cyan-500/25 text-cyan-200 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      NAM Source: <strong>{entry.namSource.name}</strong> by {entry.namSource.author} · License: <strong>{entry.namSource.license}</strong> ({entry.namSource.architecture})
                    </span>
                    {entry.namSource.sourceUrl && (
                      <a
                        href={entry.namSource.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="underline text-sky-300"
                      >
                        Source
                      </a>
                    )}
                  </div>
                )}

                {expandedHistoryId === entry.id && (
                  <div className="pt-2 border-t border-[#232A36] space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#8E98A8]">
                      Version Snapshots ({entry.versions.length})
                    </div>
                    {entry.versions.map((ver, idx) => (
                      <div
                        key={ver.versionId}
                        className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded bg-[#101318] border border-[#232A36]"
                      >
                        <div>
                          <span className="font-mono text-amber-300 mr-2">
                            v{entry.versions.length - idx}
                          </span>
                          <span className="text-[#CBD5E1]">{ver.note}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRestoreVersion(entry, ver.versionId)}
                          className="text-sky-300 hover:text-white underline text-[11px]"
                        >
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
          </>
        )}
      </div>

      <ShareCommunityModal
        open={Boolean(sharePreset)}
        preset={sharePreset}
        defaultAuthorName={defaultAuthorName}
        onClose={() => setSharePreset(null)}
        onPublished={() => {
          setSharePreset(null);
          setCommunityRefreshKey((k) => k + 1);
          setActiveTab("community");
          setNotice("Preset published to Community!");
        }}
      />

      <CommunityAuthModal
        open={authModalOpen}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingSharePreset(null);
        }}
        onAuthenticated={() => {
          if (pendingSharePreset) {
            const next = pendingSharePreset;
            setPendingSharePreset(null);
            void openShareForPreset(next);
          }
        }}
      />
    </main>
  );
};
