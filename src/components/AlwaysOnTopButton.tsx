import { useEffect, useState } from "react";
import { LogicalSize, PhysicalSize, getCurrentWindow } from "@tauri-apps/api/window";

const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const STORAGE_KEY = "dofus-build.always-on-top";
// Taille de la fenêtre épinglée (à côté du jeu) : la largeur minimale de l'app, 500 px de haut. Redimensionnable ensuite.
const PINNED_SIZE = new LogicalSize(300, 500);

/** Épinglée par défaut ; « 0 » enregistré = l'utilisateur a désépinglé l'app. */
function savedChoice(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

let startupApplied = false; // le choix enregistré n'est appliqué qu'une fois par lancement (le bouton peut être remonté)
let sizeBeforePin: PhysicalSize | null = null; // taille d'avant l'épinglage, rendue au désépinglage

/**
 * Épingle : au premier plan + taille réduite ; désépingle : taille d'avant (ou plein écran).
 * Au lancement, seul le premier plan est rétabli : la taille et la position de la fenêtre sont celles de la dernière
 * fermeture (plugin window-state ; au tout premier lancement, 300 × 500 depuis tauri.conf.json).
 */
async function applyPin(onTop: boolean, atStartup = false) {
  const win = getCurrentWindow();
  await win.setAlwaysOnTop(onTop);
  if (atStartup) return;
  if (onTop) {
    sizeBeforePin = await win.innerSize();
    if (await win.isMaximized()) await win.unmaximize();
    await win.setSize(PINNED_SIZE);
  } else if (sizeBeforePin) {
    await win.setSize(sizeBeforePin);
  } else {
    await win.maximize();
  }
}

/**
 * Épingle : garde la fenêtre de l'app au-dessus des autres (pratique à côté du jeu) et la réduit à 300 × 500.
 * Activée par défaut ; le choix est retenu et réappliqué au lancement. Absente hors de l'application.
 */
export default function AlwaysOnTopButton() {
  const [onTop, setOnTop] = useState(savedChoice);

  useEffect(() => {
    if (!inTauri || startupApplied) return;
    startupApplied = true;
    void applyPin(onTop, true).catch((error) => console.warn("Épingle :", error));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!inTauri) return null;

  async function toggle() {
    const next = !onTop;
    try {
      await applyPin(next);
      setOnTop(next);
      try {
        localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        // stockage indisponible : le choix vaut pour cette session seulement
      }
    } catch (error) {
      console.warn("Impossible de changer l'épingle :", error);
    }
  }

  return (
    <button
      type="button"
      className={`bar-btn pin-btn${onTop ? " active" : ""}`}
      aria-pressed={onTop}
      title={onTop ? "Épinglée : au premier plan, fenêtre réduite (cliquer pour désépingler)" : "Épingler : au premier plan, fenêtre réduite à côté du jeu"}
      aria-label="Épingler l'app au premier plan"
      onClick={() => void toggle()}
    >
      {/* Punaise : droite quand c'est activé, penchée sinon */}
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" style={{ transform: onTop ? "none" : "rotate(45deg)" }}>
        <path d="M9 3h6l-1 2v5l3 3v2h-4v6l-1 1-1-1v-6H6v-2l3-3V5L8 3h1Z" fill="currentColor" />
      </svg>
    </button>
  );
}
