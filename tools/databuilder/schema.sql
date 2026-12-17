PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS dataset_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT NOT NULL,
  domain TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  license TEXT NOT NULL,
  extraction_method TEXT NOT NULL,
  evidence_snippet TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS artists (
  id TEXT PRIMARY KEY,
  canonical_name TEXT NOT NULL,
  wikidata_qid TEXT UNIQUE,
  mbid TEXT UNIQUE,
  active_years TEXT NOT NULL DEFAULT '',
  active_start_year INTEGER,
  active_end_year INTEGER,
  primary_genre TEXT NOT NULL DEFAULT '',
  review_status TEXT NOT NULL DEFAULT 'approved' CHECK (review_status IN ('approved', 'pending', 'rejected'))
);

CREATE TABLE IF NOT EXISTS artist_aliases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
  alias TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'alias' CHECK (kind IN ('alias', 'misspelling', 'band_ref')),
  UNIQUE(artist_id, alias)
);

CREATE TABLE IF NOT EXISTS genres (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS artist_genres (
  artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
  genre_id INTEGER NOT NULL REFERENCES genres(id) ON DELETE CASCADE,
  PRIMARY KEY (artist_id, genre_id)
);

CREATE TABLE IF NOT EXISTS gear_items (
  id TEXT PRIMARY KEY,
  brand TEXT NOT NULL,
  model TEXT NOT NULL,
  canonical_name TEXT NOT NULL UNIQUE,
  gear_type TEXT NOT NULL CHECK (gear_type IN ('guitar', 'pickup', 'amp', 'cab', 'pedal')),
  release_year INTEGER NOT NULL DEFAULT 1950
);

CREATE TABLE IF NOT EXISTS gear_aliases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gear_item_id TEXT NOT NULL REFERENCES gear_items(id) ON DELETE CASCADE,
  alias TEXT NOT NULL,
  UNIQUE(gear_item_id, alias)
);

CREATE TABLE IF NOT EXISTS artist_gear (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
  gear_item_id TEXT NOT NULL REFERENCES gear_items(id) ON DELETE CASCADE,
  era TEXT NOT NULL DEFAULT 'General',
  role TEXT NOT NULL DEFAULT 'primary',
  confidence TEXT NOT NULL CHECK (confidence IN ('CONFIRMED', 'INFERRED', 'UNVERIFIED')),
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE RESTRICT,
  review_status TEXT NOT NULL DEFAULT 'approved' CHECK (review_status IN ('approved', 'pending', 'rejected')),
  UNIQUE(artist_id, gear_item_id, era, source_id)
);

CREATE TABLE IF NOT EXISTS tone_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
  era TEXT NOT NULL DEFAULT 'General',
  song TEXT NOT NULL DEFAULT '',
  settings_hints_json TEXT NOT NULL,
  confidence TEXT NOT NULL CHECK (confidence IN ('CONFIRMED', 'INFERRED', 'UNVERIFIED')),
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS descriptor_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  descriptor_en TEXT NOT NULL,
  descriptor_id TEXT NOT NULL,
  target_block TEXT NOT NULL,
  param_hint TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('up', 'down', 'set')),
  default_delta INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS gear_map (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gear_item_id TEXT NOT NULL UNIQUE REFERENCES gear_items(id) ON DELETE CASCADE,
  trident_block TEXT NOT NULL,
  trident_model_id INTEGER NOT NULL,
  trident_model_name TEXT NOT NULL,
  confidence TEXT NOT NULL CHECK (confidence IN ('HIGH', 'MEDIUM', 'LOW')),
  reason TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nam_catalog (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  author TEXT NOT NULL,
  gear_type TEXT NOT NULL,
  tags_json TEXT NOT NULL,
  license TEXT NOT NULL,
  license_status TEXT NOT NULL,
  page_url TEXT NOT NULL,
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS review_status (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,
  entity_key TEXT NOT NULL,
  issue TEXT NOT NULL,
  candidates_json TEXT NOT NULL,
  decision TEXT NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending', 'accepted', 'edited', 'rejected')),
  updated_at TEXT NOT NULL
);

-- Bands table (linked to primary guitarists)
CREATE TABLE IF NOT EXISTS bands (
  id TEXT PRIMARY KEY,
  canonical_name TEXT NOT NULL UNIQUE,
  primary_genre TEXT NOT NULL DEFAULT '',
  active_years TEXT NOT NULL DEFAULT '',
  primary_guitarist_id TEXT REFERENCES artists(id) ON DELETE SET NULL,
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS band_aliases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  band_id TEXT NOT NULL REFERENCES bands(id) ON DELETE CASCADE,
  alias TEXT NOT NULL,
  UNIQUE(band_id, alias)
);

-- Songs table (guitar-focused tracks linked to artist & band, with tuning & tone character)
CREATE TABLE IF NOT EXISTS songs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  artist_id TEXT NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
  band_id TEXT REFERENCES bands(id) ON DELETE SET NULL,
  album TEXT NOT NULL DEFAULT '',
  release_year INTEGER,
  genre TEXT NOT NULL DEFAULT '',
  tuning TEXT NOT NULL DEFAULT 'E Standard',
  tone_character TEXT NOT NULL DEFAULT '',
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE RESTRICT,
  UNIQUE(title, artist_id)
);

CREATE TABLE IF NOT EXISTS song_aliases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
  alias TEXT NOT NULL,
  UNIQUE(song_id, alias)
);

-- FTS5 index for fast (<50ms) typo-tolerant search over artists, aliases, and genres
CREATE VIRTUAL TABLE IF NOT EXISTS artists_fts USING fts5(
  artist_id UNINDEXED,
  canonical_name,
  aliases,
  primary_genre
);

CREATE VIRTUAL TABLE IF NOT EXISTS songs_fts USING fts5(
  song_id UNINDEXED,
  artist_id UNINDEXED,
  title,
  aliases,
  band_name,
  artist_name
);
