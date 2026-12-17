import { create } from "zustand";
import ownerProfile from "../../data/seed/owner-guitars.profile.json";
import { getGuitarCatalog, getPickupCatalog } from "../../matching/guitar/catalog";
import {
  buildGuitarProfileFromResolution,
  type GuitarCatalogEntry,
  type PickupCatalogEntry,
  type UserGuitarProfileHint,
} from "../../matching/guitar/resolveGuitar";
import { deriveGuitarTraits, type DerivedGuitarTraits, type GuitarProfileInput } from "../../matching/guitar/traits";

export interface ActiveGuitarState {
  profile: GuitarProfileInput;
  traits: DerivedGuitarTraits;
  isOwnerGuitar: boolean;
  variantLabel?: string;
}

interface GuitarStoreState {
  activeGuitar: ActiveGuitarState;
  applyCompensation: boolean;
  ownerHints: UserGuitarProfileHint[];
  ownerGuitarsImportedToDb: boolean;
  setApplyCompensation: (enabled: boolean) => void;
  selectCatalogGuitar: (
    guitar: GuitarCatalogEntry,
    options?: {
      selectedPosition?: string;
      modeName?: string;
      swappedPickup?: PickupCatalogEntry | null;
      tuning?: string;
      variantLabel?: string;
    }
  ) => void;
  setCustomProfile: (profile: GuitarProfileInput) => void;
  selectOwnerGuitarById: (ownerId: string) => void;
  markOwnerGuitarsImported: () => void;
}

function buildInitialOwnerState(): {
  initial: ActiveGuitarState;
  hints: UserGuitarProfileHint[];
} {
  const catalog = getGuitarCatalog();
  const entries = ownerProfile.ownerGuitars;
  const hints: UserGuitarProfileHint[] = entries.map((e) => ({
    guitarModelId: e.guitar_model_id,
    variantId: e.variant_id,
    defaultSelectorPosition: e.default_selector_position,
    tuning: e.tuning,
    pickupsStock: e.pickups_stock,
  }));

  const defaultEntry = entries.find((e) => e.is_default) ?? entries[0];
  const matchedGuitar = catalog.find((g) => g.id === defaultEntry.guitar_model_id);
  if (matchedGuitar) {
    const built = buildGuitarProfileFromResolution(matchedGuitar, {
      selectedPosition: defaultEntry.default_selector_position,
      tuning: defaultEntry.tuning,
    });
    return {
      initial: {
        profile: { ...built.profile, label: defaultEntry.name },
        traits: built.traits,
        isOwnerGuitar: true,
        variantLabel: defaultEntry.name,
      },
      hints,
    };
  }

  const fallbackProfile: GuitarProfileInput = {
    id: "owner-prs-se-mark-tremonti",
    label: "PRS SE Mark Tremonti Signature (2021 MIK)",
    bodyType: "solid",
    scaleLengthMm: 635,
    activeElectronics: false,
    selectedPosition: "bridge",
    tuning: "E Standard",
    strings: 6,
    pickups: [],
  };
  return {
    initial: {
      profile: fallbackProfile,
      traits: deriveGuitarTraits(fallbackProfile),
      isOwnerGuitar: true,
      variantLabel: fallbackProfile.label,
    },
    hints,
  };
}

const init = buildInitialOwnerState();

export const useGuitarStore = create<GuitarStoreState>((set) => ({
  activeGuitar: init.initial,
  applyCompensation: true,
  ownerHints: init.hints,
  ownerGuitarsImportedToDb: false,
  setApplyCompensation: (enabled) => set({ applyCompensation: enabled }),
  selectCatalogGuitar: (guitar, options) => {
    const built = buildGuitarProfileFromResolution(guitar, options);
    set({
      activeGuitar: {
        profile: built.profile,
        traits: built.traits,
        isOwnerGuitar: Boolean(guitar.owner),
        variantLabel: options?.variantLabel,
      },
    });
  },
  setCustomProfile: (profile) =>
    set({
      activeGuitar: {
        profile,
        traits: deriveGuitarTraits(profile),
        isOwnerGuitar: false,
        variantLabel: "Custom Questionnaire",
      },
    }),
  selectOwnerGuitarById: (ownerId) => {
    const entry = ownerProfile.ownerGuitars.find((e) => e.id === ownerId);
    if (!entry) return;
    const catalog = getGuitarCatalog();
    const matched = catalog.find((g) => g.id === entry.guitar_model_id);
    if (!matched) return;
    const built = buildGuitarProfileFromResolution(matched, {
      selectedPosition: entry.default_selector_position,
      tuning: entry.tuning,
    });
    set({
      activeGuitar: {
        profile: { ...built.profile, label: entry.name },
        traits: built.traits,
        isOwnerGuitar: true,
        variantLabel: entry.name,
      },
    });
  },
  markOwnerGuitarsImported: () => set({ ownerGuitarsImportedToDb: true }),
}));

export { getGuitarCatalog, getPickupCatalog };
