import { useEffect, useState } from "react";
import { getUpdateStatus, onUpdateStatus, runDataUpdate, type UpdateStatus } from "../dataUpdate";

const AUTO_CLOSE_MS = 5000;

/**
 * Notification de la mise à jour des données, en bas à droite de l'écran.
 * Se ferme au clic, ou toute seule 5 secondes après la fin (à jour, mis à jour ou erreur).
 * Pendant la vérification / la mise à jour, elle reste affichée (un clic la ferme quand même).
 */
export default function DataUpdateBadge() {
  const [status, setStatus] = useState<UpdateStatus>(getUpdateStatus);
  const [closed, setClosed] = useState(false);
  useEffect(
    () =>
      onUpdateStatus((s) => {
        setStatus(s);
        setClosed(false); // nouvel état : la notification réapparaît
      }),
    [],
  );
  useEffect(() => {
    if (status.phase !== "done" && status.phase !== "error") return;
    const timer = setTimeout(() => setClosed(true), AUTO_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [status]);

  if (status.phase === "idle" || closed) return null;

  let text: string;
  let detail: string | null = null;
  let tone = "";
  if (status.phase === "error") {
    text = "⚠ Données non mises à jour";
    detail = status.message;
    tone = "error";
  } else if (status.phase === "done") {
    text = status.changed ? "✓ Données mises à jour" : "✓ Données à jour";
    detail = status.changed ? status.summary : null;
    tone = status.changed ? "changed" : "";
  } else {
    text = status.phase === "checking" ? "Vérification des données…" : status.message;
    tone = "busy";
  }

  return (
    <div className={`data-toast ${tone}`} role="status" title="Cliquer pour fermer" onClick={() => setClosed(true)}>
      {tone === "busy" && <span className="data-spinner" aria-hidden="true" />}
      <div className="data-toast-body">
        <strong>{text}</strong>
        {detail && <span>{detail}</span>}
        {status.phase === "error" && (
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation(); // ne ferme pas : relance la mise à jour
              void runDataUpdate();
            }}
          >
            Réessayer
          </button>
        )}
      </div>
    </div>
  );
}
