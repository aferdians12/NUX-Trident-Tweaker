import { z } from "zod";
import { Preset, PresetSchema } from "./schema";
import { clonePreset } from "./presets";

export const LibraryVersionSchema = z.object({
  versionId: z.string().min(1),
  timestamp: z.string().min(1),
  note: z.string().max(120),
  preset: PresetSchema,
});

export type LibraryVersion = z.infer<typeof LibraryVersionSchema>;

export const NamSourceAttributionSchema = z.object({
  name: z.string().min(1),
  author: z.string().min(1),
  license: z.string().min(1),
  licenseStatus: z.enum(["permissive", "restrictive", "missing"]),
  sourceUrl: z.string().url().optional(),
  fileHash: z.string().min(1),
  architecture: z.string().min(1),
});

export type NamSourceAttribution = z.infer<typeof NamSourceAttributionSchema>;

export const LibraryEntrySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(40),
  tags: z.array(z.string().min(1).max(24)).max(12),
  favorite: z.boolean(),
  notes: z.string().max(400).default(""),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  preset: PresetSchema,
  versions: z.array(LibraryVersionSchema).min(1),
  namSource: NamSourceAttributionSchema.optional(),
});

export type LibraryEntry = z.infer<typeof LibraryEntrySchema>;

export const LibraryExportBundleSchema = z.object({
  format: z.literal("tridentai-library-v1"),
  exportedAt: z.string().min(1),
  entries: z.array(LibraryEntrySchema),
});

export type LibraryExportBundle = z.infer<typeof LibraryExportBundleSchema>;

const STORAGE_KEY = "tridentai.preset-library.v1";

function safeReadStorage(): LibraryEntry[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const arr = z.array(LibraryEntrySchema).safeParse(parsed);
    return arr.success ? arr.data : [];
  } catch {
    return [];
  }
}

function safeWriteStorage(entries: LibraryEntry[]): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore quota or privacy-mode storage errors
  }
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Pure-TS Preset Library manager with history/versioning, favorites, tags,
 * and Zod-validated JSON import/export/share.
 */
export class PresetLibraryStore {
  private entries: LibraryEntry[];
  private persist: boolean;

  constructor(options?: { persist?: boolean; initialEntries?: LibraryEntry[] }) {
    this.persist = options?.persist ?? true;
    this.entries = options?.initialEntries
      ? options.initialEntries.map((e) => LibraryEntrySchema.parse(e))
      : this.persist
        ? safeReadStorage()
        : [];
  }

  private commit(): void {
    if (this.persist) safeWriteStorage(this.entries);
  }

  list(filter?: {
    query?: string;
    tag?: string;
    favoritesOnly?: boolean;
  }): LibraryEntry[] {
    const q = filter?.query?.trim().toLowerCase() ?? "";
    const tag = filter?.tag?.trim().toLowerCase() ?? "";
    return this.entries
      .filter((entry) => {
        if (filter?.favoritesOnly && !entry.favorite) return false;
        if (tag && !entry.tags.some((t) => t.toLowerCase() === tag)) return false;
        if (q) {
          const hay = `${entry.name} ${entry.notes} ${entry.tags.join(" ")} ${entry.preset.name}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getAllTags(): string[] {
    const set = new Set<string>();
    for (const e of this.entries) {
      for (const t of e.tags) set.add(t);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }

  savePreset(input: {
    preset: Preset;
    name?: string;
    tags?: string[];
    notes?: string;
    existingEntryId?: string;
    versionNote?: string;
    namSource?: NamSourceAttribution;
  }): LibraryEntry {
    const validatedPreset = PresetSchema.parse(clonePreset(input.preset));
    const now = new Date().toISOString();
    const cleanTags = Array.from(
      new Set(
        (input.tags ?? [])
          .map((t) => t.trim())
          .filter((t) => t.length > 0)
          .slice(0, 12)
      )
    );

    if (input.existingEntryId) {
      const idx = this.entries.findIndex((e) => e.id === input.existingEntryId);
      if (idx >= 0) {
        const prev = this.entries[idx];
        const nextVersion: LibraryVersion = {
          versionId: makeId("ver"),
          timestamp: now,
          note: input.versionNote?.trim() || `v${prev.versions.length + 1}`,
          preset: validatedPreset,
        };
        const updated: LibraryEntry = LibraryEntrySchema.parse({
          ...prev,
          name: input.name?.trim() || prev.name,
          tags: cleanTags.length > 0 ? cleanTags : prev.tags,
          notes: input.notes ?? prev.notes,
          updatedAt: now,
          preset: validatedPreset,
          versions: [nextVersion, ...prev.versions].slice(0, 20),
        });
        this.entries[idx] = updated;
        this.commit();
        return updated;
      }
    }

    const entry: LibraryEntry = LibraryEntrySchema.parse({
      id: makeId("lib"),
      name: (input.name?.trim() || validatedPreset.name).slice(0, 40),
      tags: cleanTags,
      favorite: false,
      notes: input.notes?.trim() ?? "",
      createdAt: now,
      updatedAt: now,
      preset: validatedPreset,
      namSource: input.namSource,
      versions: [
        {
          versionId: makeId("ver"),
          timestamp: now,
          note: input.versionNote?.trim() || "v1 (Initial save)",
          preset: validatedPreset,
        },
      ],
    });

    this.entries = [entry, ...this.entries];
    this.commit();
    return entry;
  }

  toggleFavorite(entryId: string): LibraryEntry | null {
    const idx = this.entries.findIndex((e) => e.id === entryId);
    if (idx < 0) return null;
    const updated: LibraryEntry = {
      ...this.entries[idx],
      favorite: !this.entries[idx].favorite,
      updatedAt: new Date().toISOString(),
    };
    this.entries[idx] = updated;
    this.commit();
    return updated;
  }

  updateTags(entryId: string, tags: string[]): LibraryEntry | null {
    const idx = this.entries.findIndex((e) => e.id === entryId);
    if (idx < 0) return null;
    const clean = Array.from(
      new Set(tags.map((t) => t.trim()).filter(Boolean).slice(0, 12))
    );
    const updated: LibraryEntry = LibraryEntrySchema.parse({
      ...this.entries[idx],
      tags: clean,
      updatedAt: new Date().toISOString(),
    });
    this.entries[idx] = updated;
    this.commit();
    return updated;
  }

  deleteEntry(entryId: string): boolean {
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => e.id !== entryId);
    if (this.entries.length !== before) {
      this.commit();
      return true;
    }
    return false;
  }

  getVersionPreset(entryId: string, versionId: string): Preset | null {
    const entry = this.entries.find((e) => e.id === entryId);
    if (!entry) return null;
    const ver = entry.versions.find((v) => v.versionId === versionId);
    return ver ? clonePreset(ver.preset) : null;
  }

  exportBundleJson(entryIds?: string[]): string {
    const selected = entryIds
      ? this.entries.filter((e) => entryIds.includes(e.id))
      : this.entries;
    const bundle: LibraryExportBundle = {
      format: "tridentai-library-v1",
      exportedAt: new Date().toISOString(),
      entries: selected,
    };
    return JSON.stringify(bundle, null, 2);
  }

  importBundleJson(jsonText: string): { importedCount: number; entries: LibraryEntry[] } {
    const parsed = JSON.parse(jsonText);
    const bundle = LibraryExportBundleSchema.parse(parsed);
    const imported: LibraryEntry[] = [];

    for (const incoming of bundle.entries) {
      const existingIdx = this.entries.findIndex((e) => e.id === incoming.id);
      if (existingIdx >= 0) {
        this.entries[existingIdx] = incoming;
      } else {
        this.entries = [incoming, ...this.entries];
      }
      imported.push(incoming);
    }
    this.commit();
    return { importedCount: imported.length, entries: imported };
  }
}
