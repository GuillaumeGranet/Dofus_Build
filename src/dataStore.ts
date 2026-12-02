// Données du jeu (classes, sorts, objets) : lues au lancement, plus jamais compilées avec le code.
//
// Deux sources, dans l'ordre :
//  1. la version mise à jour par l'app, dans son dossier de données (commandes Rust read_data / write_data) ;
//  2. l'instantané livré avec l'app (public/data/, servi tel quel par Vite en dev et embarqué dans le build).
// Hors de Tauri (simple navigateur), seule la 2e source existe.

import { invoke } from "@tauri-apps/api/core";

const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/**
 * Tampon de l'instantané (public/data/manifest.json), écrit par les scripts d'import :
 * snapshotAt = import le plus ancien des fichiers (point de départ de la mise à jour) ;
 * generatedAt = identifiant de l'instantané, change à chaque import.
 */
type SnapshotManifest = { snapshotAt: string; generatedAt?: string };
/** État de la mise à jour dans le dossier de l'app (sync.json) : sur quel instantané elle s'appuie, jusqu'où elle va. */
export type SyncState = {
  baseSnapshotAt: string; // import le plus ancien de l'instantané de départ (point de départ des collections)
  baseGeneration: string; // instantané sur lequel les fichiers mis à jour ont été construits
  checkedAt: string | null; // dernière vérification auprès de l'API
  collections: Record<string, string>; // collection de l'API -> plus récent updatedAt déjà intégré
};

let snapshotAt: string | null = null;
let snapshotGeneration: string | null = null;
let useAppData = false; // false : les fichiers de l'app sont plus anciens que l'instantané (nouvel import par les scripts)

async function fetchSnapshot<T>(name: string): Promise<T | null> {
  try {
    const res = await fetch(`/data/${name}`);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null; // fichier absent de l'instantané (classe pas encore importée…)
  }
}

async function readAppText(name: string): Promise<string | null> {
  try {
    return await invoke<string | null>("read_data", { name });
  } catch (error) {
    console.warn(`Données mises à jour illisibles (${name}) :`, error);
    return null;
  }
}

/**
 * À appeler une fois avant d'afficher l'app : décide si les données mises à jour de l'app sont utilisables
 * (construites sur l'instantané actuel ou un plus récent) ou s'il faut repartir de l'instantané.
 */
export async function initDataStore(): Promise<void> {
  const manifest = await fetchSnapshot<SnapshotManifest>("manifest.json");
  snapshotAt = manifest?.snapshotAt ?? null;
  snapshotGeneration = manifest?.generatedAt ?? snapshotAt;
  if (!inTauri) return;
  const sync = await readSyncState();
  // Données de l'app construites sur un autre instantané (nouvel import ou nouvelle version de l'app) : ignorées
  useAppData = !!sync && sync.baseGeneration === snapshotGeneration;
}

export async function readSyncState(): Promise<SyncState | null> {
  if (!inTauri) return null;
  const text = await readAppText("sync.json");
  if (!text) return null;
  try {
    return JSON.parse(text) as SyncState;
  } catch {
    return null;
  }
}

/**
 * Point de départ d'une mise à jour : l'état enregistré s'il est valable ; sinon (premier lancement, ou instantané
 * plus récent livré entre-temps) on efface les anciens fichiers de l'app et on repart de l'instantané.
 */
export async function currentSyncBase(): Promise<{ sync: SyncState; fresh: boolean }> {
  const sync = useAppData ? await readSyncState() : null;
  if (sync) return { sync, fresh: false };
  if (inTauri) await invoke("clear_data");
  const base = snapshotAt ?? new Date(0).toISOString();
  return { sync: { baseSnapshotAt: base, baseGeneration: snapshotGeneration ?? base, checkedAt: null, collections: {} }, fresh: true };
}

export async function writeSyncState(sync: SyncState): Promise<void> {
  await writeDataFile("sync.json", sync);
  useAppData = true; // les fichiers écrits par la mise à jour sont désormais prioritaires
}

/** Texte brut d'un fichier de données (version de l'app, sinon instantané), ou null. Utilisé par la mise à jour. */
export async function readDataText(name: string): Promise<string | null> {
  if (inTauri && useAppData) {
    const text = await readAppText(name);
    if (text !== null) return text;
  }
  try {
    const res = await fetch(`/data/${name}`);
    if (!res.ok) return null;
    const text = await res.text();
    // Le serveur de dev renvoie la page de l'app pour un fichier absent : ce n'est pas du JSON
    return text.trimStart().startsWith("<") ? null : text;
  } catch {
    return null;
  }
}

/** Enregistre un texte déjà mis en forme (dans l'app seulement). */
export async function writeDataText(name: string, content: string): Promise<void> {
  if (!inTauri) throw new Error("Mise à jour des données disponible seulement dans l'application.");
  await invoke("write_data", { name, content });
}

/** Fichier de données (ex. "items.json", "spells/breed-21.json"), ou null s'il n'existe nulle part. */
export async function readDataFile<T>(name: string): Promise<T | null> {
  if (inTauri && useAppData) {
    const text = await readAppText(name);
    if (text !== null) {
      try {
        return JSON.parse(text) as T;
      } catch (error) {
        console.warn(`Données mises à jour illisibles (${name}), instantané utilisé à la place :`, error);
      }
    }
  }
  return fetchSnapshot<T>(name);
}

/** Enregistre un fichier de données mis à jour (dans l'app seulement). */
export async function writeDataFile(name: string, value: unknown): Promise<void> {
  if (!inTauri) throw new Error("Mise à jour des données disponible seulement dans l'application.");
  await invoke("write_data", { name, content: JSON.stringify(value) });
}

export const canWriteData = inTauri;

// Avertit l'app quand des données ont été mises à jour (rechargement à chaud, sans redémarrer).
const listeners = new Set<() => void>();
export function onDataChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function notifyDataChanged() {
  for (const listener of listeners) listener();
}
