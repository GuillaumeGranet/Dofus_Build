// Tampon de l'instantané des données (public/data/manifest.json).
// snapshotAt = date de l'import le plus ANCIEN parmi les fichiers de données (breeds.json, items.json, spells/*.json
// hors .previous) : tout ce que l'API a modifié après cette date est peut-être absent de l'instantané, la mise à jour
// de l'app repart donc de là (elle refait au pire un peu trop, jamais trop peu).
// generatedAt = date de ce tampon, change à chaque import par les scripts : les données mises à jour par l'app ne
// valent que pour l'instantané sur lequel elles ont été construites ; après un nouvel import, l'instantané repasse devant.
import { readdir, readFile, writeFile } from "node:fs/promises";

/** importedAt d'un fichier JSON : cherché dans le début du fichier (items.json fait plus de 20 Mo). */
async function importedAtOf(url) {
  try {
    const head = (await readFile(url, "utf8")).slice(0, 2000);
    return head.match(/"importedAt"\s*:\s*"([^"]+)"/)?.[1] ?? null;
  } catch {
    return null;
  }
}

export async function stampSnapshot(dataDirUrl) {
  const files = [new URL("breeds.json", dataDirUrl), new URL("items.json", dataDirUrl)];
  try {
    for (const name of await readdir(new URL("spells/", dataDirUrl))) {
      if (name.endsWith(".json") && !name.endsWith(".previous.json")) files.push(new URL(`spells/${name}`, dataDirUrl));
    }
  } catch {
    // pas encore de sorts importés
  }
  const dates = (await Promise.all(files.map(importedAtOf))).filter(Boolean).sort();
  const now = new Date().toISOString();
  const manifest = { snapshotAt: dates[0] ?? now, generatedAt: now };
  await writeFile(new URL("manifest.json", dataDirUrl), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  return manifest;
}
