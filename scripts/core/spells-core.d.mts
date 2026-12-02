import type { Api } from "./api.mjs";
export const COMMON_BREED: number;
export function spellFileName(breedId: number): string;
export type DataIo = { readText(name: string): Promise<string | null>; writeText(name: string, text: string): Promise<void> };
export type SpellImportResult = {
  label: string;
  fileName: string;
  spells: any[];
  skipped: boolean;
  newPatch?: boolean;
  firstVersion?: boolean;
  passiveError?: string | null;
  changes?: { spells: string[]; levels: string[]; variants: Set<number> };
};
export function createSpellImporter(options: {
  api: Api;
  io: DataIo;
  iconOf: (spell: any) => Promise<string | null> | string | null;
  breedIconOf?: (breed: any) => Promise<string | null> | string | null;
}): {
  importSpellFile(job: { breedId: number; group: "classe" | "commun"; label: string; onSpell?: (spell: any) => void }): Promise<SpellImportResult>;
  fetchBreeds(): Promise<{ id: number; name: string; sortIndex: number | null; icon: string | null }[]>;
  report: { zoneShapes: Map<number, unknown>; unknownDamageEffects: Map<number, string>; unresolvedRefs: Set<string> };
  nameCache: Map<string, string | null>;
};
