// Mise à jour des données du jeu au lancement, dans l'app (en arrière-plan, l'app reste utilisable).
//
// 1. Vérification rapide : pour chaque collection de l'API, une seule requête donne sa dernière date de
//    modification. Rien de nouveau depuis la dernière fois -> terminé (quelques dixièmes de seconde).
// 2. Sinon, on ne récupère que les lignes modifiées depuis (updatedAt > date connue) et on refait seulement :
//    - les objets / panoplies / runes modifiés (fusionnés dans items.json) ;
//    - les fichiers de sorts des classes touchées (même code d'import que les scripts : scripts/core/).
// 3. Les fichiers mis à jour vont dans le dossier de données de l'app ; l'instantané livré reste intact.
//
// Les icônes ne sont pas téléchargées : l'app les affiche depuis l'API si elles manquent (AssetIcon).

import { createApi, type Api } from "../scripts/core/api.mjs";
import { convertCharacteristics, createItemConverter, FUTURE_RUNE_TYPES, TRANS_RUNE_TYPE, TYPE_IDS } from "../scripts/core/items-core.mjs";
import { COMMON_BREED, createSpellImporter, spellFileName } from "../scripts/core/spells-core.mjs";
import { canWriteData, currentSyncBase, notifyDataChanged, readDataText, writeDataText, writeSyncState, type SyncState } from "./dataStore";
import { BREEDS, loadCatalog } from "./spells";

// --- État affiché dans l'app ------------------------------------------------------------------
export type UpdateStatus =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "updating"; message: string }
  | { phase: "done"; changed: boolean; summary: string }
  | { phase: "error"; message: string };

let status: UpdateStatus = { phase: "idle" };
const listeners = new Set<(s: UpdateStatus) => void>();
function setStatus(next: UpdateStatus) {
  status = next;
  for (const listener of listeners) listener(next);
}
export const getUpdateStatus = () => status;
export function onUpdateStatus(listener: (s: UpdateStatus) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// --- Collections suivies --------------------------------------------------------------------
const SPELL_COLLECTIONS = ["spell-levels", "spells", "spell-variants"] as const;
const ITEM_COLLECTIONS = ["items", "item-sets", "characteristics"] as const;
const COLLECTIONS = [...SPELL_COLLECTIONS, ...ITEM_COLLECTIONS, "breeds", "effects"] as const;
type Collection = (typeof COLLECTIONS)[number];
const ITEM_TYPES = new Set([...TYPE_IDS, TRANS_RUNE_TYPE, ...FUTURE_RUNE_TYPES]);

const io = {
  readText: readDataText,
  writeText: writeDataText,
};

/** Date la plus récente parmi des lignes de l'API (pour avancer la date connue même si l'horloge du PC diffère). */
const maxUpdated = (rows: { updatedAt?: string }[], fallback: string) =>
  rows.reduce((max, r) => (r.updatedAt && r.updatedAt > max ? r.updatedAt : max), fallback);

// --- Objets -----------------------------------------------------------------------------------
async function updateItems(api: Api, since: Record<Collection, string>, changed: Set<Collection>): Promise<string | null> {
  const text = await readDataText("items.json");
  if (!text) return null; // pas d'objets dans l'instantané : seul l'import complet (npm run import:items) peut les créer
  const file = JSON.parse(text);
  if (changed.has("characteristics")) {
    file.characteristics = convertCharacteristics(await api.fetchAll("/characteristics?lang=fr"));
  }
  const converter = createItemConverter({ api, characteristics: file.characteristics, runeWeights: file.runeWeights ?? {} });
  let itemCount = 0;
  let setCount = 0;

  if (changed.has("items")) {
    // Le filtre par type ($in) n'est pas reconnu par l'API : on filtre ici.
    const rows = (await api.updatedSince("items", since.items, "lang=fr")).filter((r) => ITEM_TYPES.has(r.typeId));
    const itemsById = new Map<number, number>(file.items.map((it: { id: number }, i: number) => [it.id, i]));
    const runesById = new Map<number, number>((file.transRunes ?? []).map((r: { id: number }, i: number) => [r.id, i]));
    const futureById = new Map<number, number>((file.futureRunes ?? []).map((r: { id: number }, i: number) => [r.id, i]));
    for (const raw of rows) {
      setStatus({ phase: "updating", message: `Objets : ${raw.name?.fr ?? raw.id}` });
      if (raw.typeId === TRANS_RUNE_TYPE) {
        const { rune } = await converter.convertTransRune(raw);
        if (!rune) continue;
        file.transRunes ??= [];
        const index = runesById.get(rune.id);
        if (index === undefined) file.transRunes.push(rune);
        else file.transRunes[index] = rune;
      } else if (FUTURE_RUNE_TYPES.includes(raw.typeId)) {
        const rune = converter.convertFutureRune(raw, raw.typeId);
        file.futureRunes ??= [];
        const index = futureById.get(rune.id);
        if (index === undefined) file.futureRunes.push(rune);
        else file.futureRunes[index] = rune;
      } else {
        const { item, passive } = await converter.convertItem(raw, raw.typeId);
        const index = itemsById.get(item.id);
        if (index === undefined) file.items.push(item);
        else file.items[index] = item;
        file.passives ??= {};
        if (passive) file.passives[item.id] = passive;
        else delete file.passives[item.id];
      }
      itemCount++;
    }
  }

  if (changed.has("item-sets")) {
    const usedSetIds = new Set(file.items.map((i: { setId: number | null }) => i.setId).filter(Boolean));
    const setsById = new Map<number, number>(file.sets.map((s: { id: number }, i: number) => [s.id, i]));
    for (const raw of await api.updatedSince("item-sets", since["item-sets"], "lang=fr")) {
      if (!usedSetIds.has(raw.id)) continue;
      const set = await converter.convertSet(raw);
      const index = setsById.get(set.id);
      if (index === undefined) file.sets.push(set);
      else file.sets[index] = set;
      setCount++;
    }
  }

  file.runeWeights = converter.runeWeights;
  file.usedCharacteristics = [...new Set([...(file.usedCharacteristics ?? []), ...converter.usedCharacteristics])].sort((a, b) => a - b);
  file.importedAt = new Date().toISOString();
  await writeDataText("items.json", JSON.stringify(file));
  return `${itemCount} objets, ${setCount} panoplies`;
}

// --- Sorts ------------------------------------------------------------------------------------
async function updateSpells(api: Api, since: Record<Collection, string>, changed: Set<Collection>): Promise<string | null> {
  const breedIds = new Set<number>(); // fichiers de sorts à refaire (COMMON_BREED = sorts communs)
  const spellIds = new Set<number>();
  if (changed.has("spell-variants")) {
    for (const v of await api.updatedSince("spell-variants", since["spell-variants"])) {
      if (typeof v.breedId === "number") breedIds.add(v.breedId);
      for (const s of v.spells ?? []) spellIds.add(s.id);
    }
  }
  if (changed.has("spells")) for (const s of await api.updatedSince("spells", since.spells)) spellIds.add(s.id);
  if (changed.has("spell-levels")) for (const l of await api.updatedSince("spell-levels", since["spell-levels"])) spellIds.add(l.spellId);

  // Classe de chaque sort, d'après les fichiers déjà présents (un sort inconnu arrive avec sa variante, déjà comptée)
  if (spellIds.size) {
    const files = [...BREEDS.map((b) => b.id), COMMON_BREED];
    for (const breedId of files) {
      if (breedIds.has(breedId)) continue;
      const text = await readDataText(`spells/${spellFileName(breedId)}.json`);
      if (!text) continue;
      const spells: { id: number }[] = JSON.parse(text).spells ?? [];
      if (spells.some((s) => spellIds.has(s.id))) breedIds.add(breedId);
    }
  }
  // Seulement les classes connues de l'app (et les sorts communs)
  const known = new Set([...BREEDS.map((b) => b.id), COMMON_BREED]);
  const jobs = [...breedIds].filter((id) => known.has(id));
  if (!jobs.length) return null;

  const importer = createSpellImporter({
    api,
    io,
    iconOf: (spell) => (spell.iconId ? `spells/sort_${spell.iconId}.png` : null), // affichée depuis l'API si absente
  });
  const labels: string[] = [];
  let patched = 0;
  for (const breedId of jobs) {
    const label = breedId === COMMON_BREED ? "Sorts communs" : (BREEDS.find((b) => b.id === breedId)?.name ?? `Classe ${breedId}`);
    setStatus({ phase: "updating", message: `Sorts : ${label}` });
    const result = await importer.importSpellFile({ breedId, group: breedId === COMMON_BREED ? "commun" : "classe", label });
    if (!result.skipped) labels.push(label);
    if (result.newPatch) patched++;
  }
  return `sorts de ${labels.join(", ")}${patched ? ` (${patched} avec un vrai changement)` : ""}`;
}

// --- Classes ----------------------------------------------------------------------------------
async function updateBreeds(api: Api): Promise<string | null> {
  const text = await readDataText("breeds.json");
  if (!text) return null;
  const catalog = JSON.parse(text);
  const icons = new Map<number, string | null>(catalog.breeds.map((b: { id: number; icon: string | null }) => [b.id, b.icon]));
  const importer = createSpellImporter({ api, io, iconOf: () => null, breedIconOf: (breed) => icons.get(breed.id) ?? `breeds/symbol_${breed.id}.png` });
  catalog.breeds = await importer.fetchBreeds();
  catalog.importedAt = new Date().toISOString();
  await writeDataText("breeds.json", JSON.stringify(catalog));
  return `${catalog.breeds.length} classes`;
}

// --- Lancement --------------------------------------------------------------------------------
let running: Promise<void> | null = null;

/** Lance la mise à jour (une seule à la fois). Sans effet hors de l'application Tauri. */
export function runDataUpdate(): Promise<void> {
  if (!canWriteData) return Promise.resolve();
  running ??= update().finally(() => (running = null));
  return running;
}

async function update() {
  setStatus({ phase: "checking" });
  try {
    const api = createApi({ delayMs: 30, fetchImpl: (...args) => window.fetch(...args) });
    const { sync } = await currentSyncBase();
    const since = Object.fromEntries(COLLECTIONS.map((c) => [c, sync.collections[c] ?? sync.baseSnapshotAt])) as Record<Collection, string>;
    const latest = Object.fromEntries(await Promise.all(COLLECTIONS.map(async (c) => [c, await api.latestUpdate(c)] as const))) as Record<Collection, string | null>;
    const changed = new Set(COLLECTIONS.filter((c) => latest[c] && latest[c]! > since[c]));
    const next: SyncState = { ...sync, checkedAt: new Date().toISOString(), collections: { ...sync.collections } };
    const advance = (cols: readonly Collection[]) => {
      for (const c of cols) if (latest[c]) next.collections[c] = latest[c]!;
    };

    const summary: string[] = [];
    const errors: string[] = [];
    if (changed.size) {
      setStatus({ phase: "updating", message: "Recherche des changements…" });
      const steps: [readonly Collection[], () => Promise<string | null>][] = [
        [["breeds"], () => updateBreeds(api)],
        [ITEM_COLLECTIONS, () => updateItems(api, since, changed)],
        [SPELL_COLLECTIONS, () => updateSpells(api, since, changed)],
      ];
      for (const [cols, run] of steps) {
        if (!cols.some((c) => changed.has(c))) continue;
        try {
          const result = await run();
          if (result) summary.push(result);
          advance(cols); // seulement si l'étape a réussi : sinon elle sera retentée au prochain lancement
        } catch (error) {
          errors.push(error instanceof Error ? error.message : String(error));
        }
      }
      // Fiches d'effets : leur texte sert à tous les sorts et objets, mais l'API ne dit pas lesquels les utilisent.
      // On ne refait pas tout : un import complet (npm run import) les prendra en compte.
      if (changed.has("effects")) {
        console.info("Fiches d'effets modifiées depuis le dernier import complet : relancer npm run import pour les intégrer.");
        advance(["effects"]);
      }
    }
    await writeSyncState(next);
    if (summary.length) {
      if (changed.has("breeds")) await loadCatalog();
      notifyDataChanged();
    }
    if (errors.length) setStatus({ phase: "error", message: errors.join(" · ") });
    else setStatus({ phase: "done", changed: summary.length > 0, summary: summary.join(" · ") || "Données à jour" });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // Hors ligne ou API indisponible : l'app continue avec les données déjà là
    setStatus({ phase: "error", message: /fetch/i.test(message) ? "API DofusDB injoignable (hors ligne ?)" : message });
  }
}
