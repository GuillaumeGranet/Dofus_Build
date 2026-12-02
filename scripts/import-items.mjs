// Import complet des équipements (armes comprises) et des panoplies depuis l'API beta de DofusDB.
// Usage : npm run import:items   (Node 18+ requis pour fetch)
//
// La conversion est dans scripts/core/items-core.mjs (partagée avec la mise à jour dans l'app) ; ce script y ajoute
// l'écriture de public/data/items.json et le téléchargement des icônes dans public/items/.
//
// Chaîne de données :
//   /characteristics           -> liste des caractéristiques (nom, catégorie, ordre d'affichage)
//   /items?typeId=X            -> objets d'un type d'emplacement (effets : from / to / characteristic)
//   /effects/{effectId}        -> fiche de l'effet : signe (+ / -) et modèle de texte
//   /item-sets                 -> panoplies (bonus rangés par nombre d'objets portés)
//   /img/items/{iconId}.png    -> icônes, téléchargées une fois dans public/items/

import { access, mkdir, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { API, createApi } from "./core/api.mjs";
import { convertCharacteristics, createItemConverter, FUTURE_RUNE_TYPES, SLOT_TYPES, TRANS_RUNE_TYPE, TYPE_IDS } from "./core/items-core.mjs";
import { stampSnapshot } from "./snapshot-stamp.mjs";

export { SLOT_TYPES } from "./core/items-core.mjs";

const OUT_DIR = new URL("../public/data/", import.meta.url);
// Variables d'environnement pour tester le script sans écraser les vrais fichiers.
const OUT_FILE = process.env.IMPORT_ITEMS_OUT ? pathToFileURL(process.env.IMPORT_ITEMS_OUT) : new URL("items.json", OUT_DIR);
const ICON_DIR = process.env.IMPORT_ITEM_ICON_DIR ? pathToFileURL(process.env.IMPORT_ITEM_ICON_DIR + "/") : new URL("../public/items/", import.meta.url);
const DELAY_MS = Number(process.env.IMPORT_DELAY_MS ?? 150); // pause entre deux requêtes (données)
const ICON_WORKERS = 4; // téléchargements d'icônes en parallèle (plusieurs milliers d'images)

if (typeof fetch !== "function") {
  console.error("Ce script a besoin de Node 18 ou plus récent (fetch intégré).");
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const api = createApi({ delayMs: DELAY_MS });
const progress = () => process.stdout.write(".");

async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

/** Télécharge les icônes manquantes avec quelques requêtes en parallèle. */
async function downloadIcons(iconIds) {
  await mkdir(ICON_DIR, { recursive: true });
  const queue = [...iconIds];
  const report = { downloaded: 0, cached: 0, failed: 0 };
  async function worker() {
    for (let iconId = queue.shift(); iconId !== undefined; iconId = queue.shift()) {
      const target = new URL(`${iconId}.png`, ICON_DIR);
      if (await exists(target)) {
        report.cached++;
        continue;
      }
      try {
        await sleep(DELAY_MS);
        api.stats.requests++;
        const res = await fetch(`${API}/img/items/${iconId}.png`);
        const type = res.headers.get("content-type") ?? "";
        if (!res.ok || !type.startsWith("image/")) throw new Error(`HTTP ${res.status}`);
        await writeFile(target, Buffer.from(await res.arrayBuffer()));
        report.downloaded++;
        if (report.downloaded % 100 === 0) process.stdout.write(` ${report.downloaded}`);
      } catch {
        report.failed++;
      }
    }
  }
  await Promise.all(Array.from({ length: ICON_WORKERS }, worker));
  return report;
}

export async function main() {
  console.log(`Import des équipements depuis ${API}...`);

  process.stdout.write("Caractéristiques ");
  const characteristics = convertCharacteristics(await api.fetchAll("/characteristics?lang=fr", { onPage: progress }));
  console.log(` ${Object.keys(characteristics).length}`);
  const converter = createItemConverter({ api, characteristics });

  const items = [];
  const iconIds = new Set();
  const passives = {}; // ex. Dofus Pourpre : sort « Pourpre Profond », +1 % de dommages finaux cumulable 10 fois
  for (const typeId of TYPE_IDS) {
    process.stdout.write(`Objets du type ${typeId} `);
    const raw = await api.fetchAll(`/items?typeId=${typeId}&lang=fr`, { onPage: progress });
    for (const rawItem of raw) {
      const { item, passive } = await converter.convertItem(rawItem, typeId);
      if (passive) passives[item.id] = passive;
      if (rawItem.iconId) iconIds.add(rawItem.iconId);
      items.push(item);
    }
    console.log(` ${raw.length}`);
  }

  process.stdout.write("Panoplies ");
  const usedSetIds = new Set(items.map((i) => i.setId).filter(Boolean));
  const sets = [];
  for (const set of await api.fetchAll("/item-sets?lang=fr", { onPage: progress })) {
    if (usedSetIds.has(set.id)) sets.push(await converter.convertSet(set));
  }
  console.log(` ${sets.length} utilisées`);

  process.stdout.write("Runes de transcendance ");
  const transRunes = [];
  const runeAnomalies = [];
  for (const raw of await api.fetchAll(`/items?typeId=${TRANS_RUNE_TYPE}&lang=fr`, { onPage: progress })) {
    const { rune, anomaly } = await converter.convertTransRune(raw);
    if (anomaly) runeAnomalies.push(anomaly);
    else {
      if (raw.iconId) iconIds.add(raw.iconId);
      transRunes.push(rune);
    }
  }
  console.log(` ${transRunes.length}`);

  process.stdout.write("Dracorunes, fragments et runes astrales ");
  const futureRunes = [];
  for (const typeId of FUTURE_RUNE_TYPES) {
    for (const rune of await api.fetchAll(`/items?typeId=${typeId}&lang=fr`, { onPage: progress })) futureRunes.push(converter.convertFutureRune(rune, typeId));
  }
  console.log(` ${futureRunes.length}`);

  process.stdout.write(`Icônes (${iconIds.size}) `);
  const icons = await downloadIcons(iconIds);
  console.log("");

  await mkdir(OUT_DIR, { recursive: true });
  const file = {
    source: API,
    importedAt: new Date().toISOString(),
    slotTypes: SLOT_TYPES,
    characteristics,
    usedCharacteristics: [...converter.usedCharacteristics].sort((a, b) => a - b),
    runeWeights: converter.runeWeights,
    transRunes,
    futureRunes,
    passives,
    items,
    sets,
  };
  await writeFile(OUT_FILE, JSON.stringify(file) + "\n", "utf8"); // sans indentation : fichier volumineux
  if (!process.env.IMPORT_ITEMS_OUT) await stampSnapshot(OUT_DIR); // l'instantané repasse devant les données de l'app

  // --- Rapport ---
  console.log(`\n${items.length} objets et ${sets.length} panoplies enregistrés dans public/data/items.json`);
  for (const [slot, types] of Object.entries(SLOT_TYPES)) console.log(`  - ${slot} : ${items.filter((i) => types.includes(i.typeId)).length}`);
  console.log(`Caractéristiques présentes sur les équipements : ${converter.usedCharacteristics.size}`);
  console.log(`Poids de forgemagie connus : ${Object.keys(converter.runeWeights).length} caractéristiques`);
  console.log(`Runes de transcendance : ${transRunes.length} importées`);
  if (runeAnomalies.length) console.log(`  ⚠ ignorées : ${runeAnomalies.join(", ")}`);
  console.log(`Dracorunes / fragments / runes astrales (pour plus tard) : ${futureRunes.length}`);
  const passiveList = Object.values(passives);
  console.log(`Passifs d'objets : ${passiveList.length} (${passiveList.filter((p) => p.boosts.length > 0).length} avec des bonus chiffrés, les autres en description seule)`);
  for (const failure of converter.stats.passiveFailures) console.log(`  ⚠ ${failure}`);
  console.log(`Armes : ${converter.stats.weapons} (dégâts de frappe, critique, coût et portée)`);
  console.log(`Icônes : ${icons.downloaded} téléchargées, ${icons.cached} déjà présentes, ${icons.failed} en échec`);
  console.log(`${api.stats.requests} requêtes effectuées.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error("\nÉchec de l'import :", error.message);
    process.exit(1);
  });
}
