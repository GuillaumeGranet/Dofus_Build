import { useEffect, useState } from "react";
import { dismissAppUpdate, getAppUpdateStatus, installAppUpdate, onAppUpdateStatus, type AppUpdateStatus } from "../appUpdate";

/** Notification « nouvelle version » (en bas à droite, au-dessus de celle des données). Reste jusqu'à un choix. */
export default function AppUpdateToast() {
  const [status, setStatus] = useState<AppUpdateStatus>(getAppUpdateStatus);
  useEffect(() => onAppUpdateStatus(setStatus), []);
  if (status.phase === "idle") return null;

  if (status.phase === "downloading") {
    return (
      <div className="data-toast busy" role="status">
        <span className="data-spinner" aria-hidden="true" />
        <div className="data-toast-body">
          <strong>Installation de la version {status.version}…</strong>
          <span>{status.percent === null ? "Téléchargement" : `Téléchargement ${status.percent} %`} · l'app redémarrera toute seule</span>
        </div>
      </div>
    );
  }
  if (status.phase === "error") {
    return (
      <div className="data-toast error" role="status" title="Cliquer pour fermer" onClick={dismissAppUpdate}>
        <div className="data-toast-body">
          <strong>⚠ Mise à jour de l'app impossible</strong>
          <span>{status.message}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="data-toast changed app-update" role="status">
      <div className="data-toast-body">
        <strong>Nouvelle version {status.version} disponible</strong>
        {status.notes && <span className="app-update-notes">{status.notes}</span>}
        <div className="app-update-actions">
          <button type="button" className="primary" onClick={() => void installAppUpdate()}>Installer et redémarrer</button>
          <button type="button" onClick={dismissAppUpdate}>Plus tard</button>
        </div>
      </div>
    </div>
  );
}
