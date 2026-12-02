import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import { initDataStore } from "./dataStore";
import { loadCatalog } from "./spells";

// Données lues au lancement (dossier de l'app si plus récent, sinon instantané livré), puis affichage.
// Le catalogue des classes est petit : on l'attend ; les objets et les sorts arrivent ensuite, à la demande.
initDataStore()
  .then(loadCatalog)
  .finally(() => {
    ReactDOM.createRoot(document.getElementById("root")!).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    );
  });
