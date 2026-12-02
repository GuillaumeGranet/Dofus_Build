import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Icônes d'objets et de sorts (public/items, public/spells : plus de 70 Mo) : utiles en dev, mais retirées de l'app
// compilée. L'app les affiche depuis l'API DofusDB quand le fichier local manque (src/assets.ts).
const ICONS_NOT_SHIPPED = ["items", "spells"];

function dropHeavyIcons(): Plugin {
  let outDir = "dist";
  return {
    name: "drop-heavy-icons",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      for (const dir of ICONS_NOT_SHIPPED) await rm(resolve(outDir, dir), { recursive: true, force: true });
    },
  };
}

export default defineConfig({
  plugins: [react(), dropHeavyIcons()],
  clearScreen: false,
  server: {
    strictPort: true,
    port: 1420,
    watch: {
      // Données et icônes (public/data, public/items, public/spells) : des milliers de fichiers lus à l'exécution,
      // jamais compilés ; inutile de les surveiller (un import complet par les scripts demande juste de relancer).
      ignored: ["**/src-tauri/**", "**/public/data/**", "**/public/items/**", "**/public/spells/**"],
    },
  },
});
