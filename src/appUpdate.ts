// Nouvelles versions de l'app (plugin updater de Tauri) : au lancement, l'app lit latest.json dans la dernière
// release GitHub. Si la version est plus récente, l'utilisateur choisit d'installer ; l'installateur est vérifié
// avec la clé publique (tauri.conf.json), installé, puis l'app redémarre.
//
// Rien en développement (npm run tauri dev) : la version de dev serait remplacée par celle publiée.

import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";

const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export type AppUpdateStatus =
  | { phase: "idle" }
  | { phase: "available"; version: string; notes: string | null }
  | { phase: "downloading"; version: string; percent: number | null }
  | { phase: "error"; message: string };

let status: AppUpdateStatus = { phase: "idle" };
let pending: Update | null = null;
const listeners = new Set<(s: AppUpdateStatus) => void>();
function setStatus(next: AppUpdateStatus) {
  status = next;
  for (const listener of listeners) listener(next);
}
export const getAppUpdateStatus = () => status;
export function onAppUpdateStatus(listener: (s: AppUpdateStatus) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Cherche une nouvelle version (silencieux si aucune, ou si GitHub est injoignable : l'app reste utilisable). */
export async function checkAppUpdate(): Promise<void> {
  if (!inTauri || import.meta.env.DEV) return;
  try {
    const update = await check();
    if (!update) return;
    pending = update;
    setStatus({ phase: "available", version: update.version, notes: update.body?.trim() || null });
  } catch (error) {
    console.warn("Vérification des nouvelles versions impossible :", error);
  }
}

/** Télécharge et installe la version trouvée, puis relance l'app. */
export async function installAppUpdate(): Promise<void> {
  const update = pending;
  if (!update) return;
  let total = 0;
  let received = 0;
  setStatus({ phase: "downloading", version: update.version, percent: null });
  try {
    await update.downloadAndInstall((event) => {
      if (event.event === "Started") total = event.data.contentLength ?? 0;
      else if (event.event === "Progress") {
        received += event.data.chunkLength;
        setStatus({ phase: "downloading", version: update.version, percent: total ? Math.min(100, Math.round((received / total) * 100)) : null });
      }
    });
    await relaunch();
  } catch (error) {
    setStatus({ phase: "error", message: error instanceof Error ? error.message : String(error) });
  }
}

export function dismissAppUpdate() {
  setStatus({ phase: "idle" });
}
