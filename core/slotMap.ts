/**
 * Single source of truth for NUX Trident slot <-> bank/label mapping.
 * Derived from docs/protocol/preset-format.md:
 *   - User slots: 0..95 (0x00..0x5F) = 32 banks x 3 slots (A/B/C) -> "01A".."32C"
 *   - Factory/Extended bank slots: 96..127 (0x60..0x7F) -> "F01A".."F11B"
 */

export const USER_SLOT_COUNT = 96;
export const TOTAL_SLOT_COUNT = 128;
export const SLOTS_PER_BANK = 3;
export const SLOT_LETTERS = ["A", "B", "C"] as const;
export type SlotLetter = (typeof SLOT_LETTERS)[number];
export type BankArea = "user" | "factory";

export interface SlotInfo {
  slot: number;
  bankArea: BankArea;
  bankNumber: number;
  slotLetter: SlotLetter;
  label: string;
  shortLabel: string;
}

export function slotToInfo(rawSlot: number): SlotInfo {
  if (!Number.isInteger(rawSlot) || rawSlot < 0 || rawSlot >= TOTAL_SLOT_COUNT) {
    throw new RangeError(
      `Invalid Trident slot index ${rawSlot}: expected integer 0..${TOTAL_SLOT_COUNT - 1}`
    );
  }
  const isFactory = rawSlot >= USER_SLOT_COUNT;
  const localIdx = isFactory ? rawSlot - USER_SLOT_COUNT : rawSlot;
  const bankNumber = Math.floor(localIdx / SLOTS_PER_BANK) + 1;
  const slotLetter = SLOT_LETTERS[localIdx % SLOTS_PER_BANK];
  const paddedBank = String(bankNumber).padStart(2, "0");
  const label = isFactory ? `F${paddedBank}${slotLetter}` : `${paddedBank}${slotLetter}`;
  const shortLabel = isFactory ? `F${bankNumber}${slotLetter}` : `${bankNumber}${slotLetter}`;
  return {
    slot: rawSlot,
    bankArea: isFactory ? "factory" : "user",
    bankNumber,
    slotLetter,
    label,
    shortLabel,
  };
}

export function labelToSlot(rawLabel: string): number {
  const trimmed = rawLabel.trim().toUpperCase();
  const match = /^(F)?0*(\d{1,2})([ABC])$/.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid Trident slot label: "${rawLabel}"`);
  }
  const isFactory = Boolean(match[1]);
  const bankNumber = Number(match[2]);
  const letter = match[3] as SlotLetter;
  const letterIdx = SLOT_LETTERS.indexOf(letter);
  if (bankNumber < 1 || letterIdx < 0) {
    throw new Error(`Invalid Trident slot label: "${rawLabel}"`);
  }
  const base = isFactory ? USER_SLOT_COUNT : 0;
  const slot = base + (bankNumber - 1) * SLOTS_PER_BANK + letterIdx;
  if (
    (!isFactory && slot >= USER_SLOT_COUNT) ||
    (isFactory && (slot < USER_SLOT_COUNT || slot >= TOTAL_SLOT_COUNT))
  ) {
    throw new RangeError(`Slot label "${rawLabel}" out of valid range`);
  }
  return slot;
}

export function formatSlotLabel(slot: number): string {
  if (!Number.isInteger(slot) || slot < 0 || slot >= TOTAL_SLOT_COUNT) {
    const clamped = Math.max(0, Math.min(TOTAL_SLOT_COUNT - 1, Math.round(slot || 0)));
    return slotToInfo(clamped).label;
  }
  return slotToInfo(slot).label;
}
