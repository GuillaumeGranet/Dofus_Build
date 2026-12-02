import type { Api } from "./api.mjs";
export const SLOT_TYPES: Record<string, number[]>;
export const TYPE_IDS: number[];
export const TRANS_RUNE_TYPE: number;
export const FUTURE_RUNE_TYPES: number[];
export function convertCharacteristics(rows: any[]): Record<string, { name: string; keyword: string; categoryId: number; order: number }>;
export function createItemConverter(options: { api: Api; characteristics: Record<string, unknown>; runeWeights?: Record<string, number> }): {
  convertItem(item: any, fallbackTypeId?: number): Promise<{ item: any; passive: any | null }>;
  convertSet(set: any): Promise<any>;
  convertTransRune(rune: any): Promise<{ rune?: any; anomaly?: string }>;
  convertFutureRune(rune: any, typeId: number): any;
  runeWeights: Record<string, number>;
  usedCharacteristics: Set<number>;
  stats: { weapons: number; passiveFailures: string[] };
};
