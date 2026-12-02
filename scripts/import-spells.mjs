// Import complet des classes et de leurs sorts (et des sorts communs) depuis l'API beta de DofusDB.
// Usage (Node 18+ requis pour fetch) :
//   npm run import:spells              -> toutes les classes + sorts communs
//   npm run import:spells -- 8 21      -> seulement les classes 8 et 21 (la liste des classes est toujours mise à jour)
//   npm run import:spells -- commun    -> seulement les sorts communs (19 marche aussi)
//
// La logique d'import est dans scripts/core/ (partagée avec la mise à jour dans l'app) ; ce script y ajoute
// l'écriture dans public/data/ et le téléchargement des icônes (public/spells, public/breeds, public/icons).

import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { API, createApi } from "./core/api.mjs";
import { unknownTemplateTokens } from "./core/effects.mjs";
import { COMMON_BREED, createSpellImporter } from "./core/spells-core.mjs";
import { stampSnapshot } from "./snapshot-stamp.mjs";

// Compatibilité : import-items et d'anciens tests importent ces fonctions depuis ce fichier.
export { classifyDescription, cleanDescription, renderEffectText } from "./core/effects.mjs";

// Fichiers produits (IMPORT_OUT_DIR permet de tester le script sans écraser les vrais fichiers) :
//   public/data/breeds.json             -> liste des classes + icônes du site
//   public/data/spells/breed-X.json     -> sorts de la classe X ; commun.json -> sorts communs
//   + leurs .previous.json              -> version d'avant le dernier patch
const DATA_DIR = process.env.IMPORT_OUT_DIR ? pathToFileURL(process.env.IMPORT_OUT_DIR + "/") : new URL("../public/data/", import.meta.url);
const BREED_ICON_DIR = process.env.IMPORT_BREED_ICON_DIR ? pathToFileURL(process.env.IMPORT_BREED_ICON_DIR + "/") : new URL("../public/breeds/", import.meta.url);
const ICON_DIR = process.env.IMPORT_ICON_DIR ? pathToFileURL(process.env.IMPORT_ICON_DIR + "/") : new URL("../public/spells/", import.meta.url);
const SITE_ICON_DIR = process.env.IMPORT_SITE_ICON_DIR ? pathToFileURL(process.env.IMPORT_SITE_ICON_DIR + "/") : new URL("../public/icons/", import.meta.url);
const DELAY_MS = Number(process.env.IMPORT_DELAY_MS ?? 150);

// Icônes d'effets et de caractéristiques (adresses exactes relevées sur les sites), nommées comme dans l'app.
const DOFUSDB_ICONS = "https://beta.dofusdb.fr/icons/effects/";
const DOFUSBOOK_ICONS = "https://www.dofusbook.net/assets/img/elements/";
const SITE_ICONS = [
  ...["neutre", "terre", "feu", "eau", "air", "multiElement", "puissance", "critique", "soin", "erosion",
      "dmgPoussee", "attirer", "bouclier", "po", "pa", "pm", "renvoi", "fuite", "resMultiElement",
      "teleporter", "piege", "dmgSort", "seuil", "invocation", "pv",
      "tacle", "retraitPA", "esquivePA", "retraitPM", "esquivePM", "initiative", "pp", "pod",
      "dmgArme", "dmgMelee", "dmgDistance",
      "resNeutre", "resTerre", "resFeu", "resEau", "resAir", "resCrit", "resPoussee",
      "resSort", "resArme", "resMelee", "resDistance"]
    .map((name) => ({ name, url: `${DOFUSDB_ICONS}${name}.png` })),
  { name: "dommagesCritiques", url: `${DOFUSBOOK_ICONS}dc.png` },
  { name: "dommages", url: `${DOFUSBOOK_ICONS}dmg.png` },
  { name: "puissancePiege", url: `${DOFUSBOOK_ICONS}pip.png` },
  { name: "dommagesFinaux", url: `${DOFUSBOOK_ICONS}deg.png` },
  { name: "resTous", url: `${DOFUSBOOK_ICONS}tank.png` },
  { name: "fmFeu", url: "https://www.dofusbook.net/desktop/assets/26001-C4RfBMZT.png" },
  { name: "fmEau", url: "https://www.dofusbook.net/desktop/assets/26002-Cp1MZo3T.png" },
  { name: "fmAir", url: "https://www.dofusbook.net/desktop/assets/26003-CRIcZqa9.png" },
  { name: "fmTerre", url: "https://www.dofusbook.net/desktop/assets/26004-D_WlPFtL.png" },
  { name: "sagesse", url: `${DOFUSBOOK_ICONS}sa.png` },
  { name: "tours", url: "https://beta.dofusdb.fr/icons/turn.png" },
  { name: "dmgPiege", url: "https://beta.dofusdb.fr/icons/characteristics/tx_trap.png" },
  ...["monocible", "cercle", "demiCercle", "lignePerpendiculaire", "croix", "croixDiag", "cone", "anneau", "fork", "carre", "plus", "etoile", "tShape", "tous"]
    .map((zone) => ({ name: `zone_${zone}`, url: `https://dofus-collection-img.pages.dev/icons/zones/${zone}.png` })),
];

if (typeof fetch !== "function") {
  console.error("Ce script a besoin de Node 18 ou plus récent (fetch intégré).");
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const api = createApi({ delayMs: DELAY_MS });

async function fileExists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

/** Télécharge une image vers `target`. Lève une erreur si la réponse n'est pas une image. */
async function downloadImage(url, target) {
  await sleep(DELAY_MS);
  api.stats.requests++;
  const res = await fetch(url);
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("image/")) throw new Error(`HTTP ${res.status} (${type || "type inconnu"})`);
  await writeFile(target, Buffer.from(await res.arrayBuffer()));
}

/** Télécharge une icône si elle manque ; renvoie son chemin relatif à public/, ou null en cas d'échec. */
function iconDownloader(dir, prefix) {
  const report = { downloaded: 0, cached: 0, failures: [] };
  async function download(fileName, url, label) {
    const target = new URL(fileName, dir);
    const relative = `${prefix}/${fileName}`;
    if (await fileExists(target)) {
      report.cached++;
      return relative;
    }
    try {
      await downloadImage(url, target);
      report.downloaded++;
      return relative;
    } catch (error) {
      report.failures.push(`${label} : ${error.message}`);
      return null;
    }
  }
  return { download, report };
}

const spellIcons = iconDownloader(ICON_DIR, "spells");
const breedIcons = iconDownloader(BREED_ICON_DIR, "breeds");
const siteIcons = iconDownloader(SITE_ICON_DIR, "icons");

const io = {
  async readText(name) {
    try {
      return await readFile(new URL(name, DATA_DIR), "utf8");
    } catch {
      return null;
    }
  },
  async writeText(name, text) {
    const target = new URL(name, DATA_DIR);
    await mkdir(new URL(".", target), { recursive: true });
    await writeFile(target, text, "utf8");
  },
};

const importer = createSpellImporter({
  api,
  io,
  iconOf: (spell) =>
    spell.iconId ? spellIcons.download(`sort_${spell.iconId}.png`, spell.img ?? `${API}/img/spells/sort_${spell.iconId}.png`, spell.name?.fr ?? spell.id) : null,
  breedIconOf: (breed) => breedIcons.download(`symbol_${breed.id}.png`, breed.img ?? `${API}/img/breeds/symbol_${breed.id}.png`, breed.shortName?.fr ?? breed.id),
});

/** Classes demandées en argument (rien = toutes). */
function parseTargets(args, breeds) {
  if (args.length === 0) return { breedIds: breeds.map((b) => b.id), common: true, unknown: [] };
  const breedIds = [];
  const unknown = [];
  let common = false;
  for (const arg of args) {
    if (arg === "commun" || arg === String(COMMON_BREED)) common = true;
    else if (breeds.some((b) => String(b.id) === arg)) breedIds.push(Number(arg));
    else unknown.push(arg);
  }
  return { breedIds, common, unknown };
}

export async function main() {
  console.log(`Import des classes et des sorts depuis ${API}...`);
  for (const dir of [ICON_DIR, BREED_ICON_DIR, SITE_ICON_DIR, DATA_DIR]) await mkdir(dir, { recursive: true });

  // 1. Classes (toujours mises à jour) + icônes du site
  const breeds = await importer.fetchBreeds();
  const icons = {};
  for (const { name, url } of SITE_ICONS) icons[name] = await siteIcons.download(`${name}.png`, url, `${name}.png`);
  await io.writeText("breeds.json", JSON.stringify({ source: API, importedAt: new Date().toISOString(), icons, breeds }, null, 2) + "\n");
  console.log(`${breeds.length} classes : ${breeds.map((b) => `${b.name} (${b.id})`).join(", ")}`);

  // 2. Sorts des classes demandées
  const targets = parseTargets(process.argv.slice(2), breeds);
  if (targets.unknown.length) console.log(`⚠ Classes inconnues ignorées : ${targets.unknown.join(", ")}`);
  const jobs = [
    ...targets.breedIds.map((id) => ({ breedId: id, group: "classe", label: breeds.find((b) => b.id === id)?.name ?? `Classe ${id}` })),
    ...(targets.common ? [{ breedId: COMMON_BREED, group: "commun", label: "Sorts communs" }] : []),
  ];
  const results = [];
  for (const job of jobs) {
    process.stdout.write(`\n${job.label} (breedId=${job.breedId}) `);
    results.push(await importer.importSpellFile({ ...job, onSpell: () => process.stdout.write(".") }));
  }
  await stampSnapshot(DATA_DIR); // l'instantané repasse devant les données mises à jour par l'app
  console.log("\n");

  // --- Rapport ---
  const hasDamage = (s) => s.levels.some((l) => l.normal.length > 0 || l.crit.length > 0);
  for (const r of results) {
    if (r.skipped) {
      console.log(`⚠ ${r.label} : aucun sort renvoyé par l'API, fichier existant conservé.`);
      continue;
    }
    const patch = r.firstVersion
      ? "première version avec empreintes (aucune pastille)"
      : !r.reference
      ? "aucun changement"
      : `${r.newPatch ? "nouveau patch, " : ""}${r.changes.spells.length} sorts / ${r.changes.levels.length} niveaux / ${r.changes.variants.size} variantes modifiés`;
    const boosted = r.spells.filter((s) => s.levels.some((l) => l.boosts?.length)).length;
    console.log(
      `${r.label} : ${r.spells.length} sorts (${r.spells.filter(hasDamage).length} avec dégâts, ${boosted} avec bonus)` +
        `${r.passives?.length ? `, ${r.passives.length} passifs (${r.passives.map((p) => p.name).join(", ")})` : ""}` +
        ` -> spells/${r.fileName}.json · ${patch}`,
    );
    if (r.passiveError) console.log(`  ⚠ ${r.label} : passifs de classe non importés (${r.passiveError})`);
  }
  if (results.length <= 2) {
    const fmt = (lines) =>
      lines
        .map((l) => `${l.kind === "steal" ? "vol " : l.kind === "heal" ? "soin " : ""}${l.element} ${l.min}-${l.max}${l.duration ? ` (${l.duration}t)` : ""}${l.chance ? ` [${l.chance}%]` : ""}`)
        .join(" + ") || "—";
    for (const r of results) {
      if (r.skipped) continue;
      console.log(`\n  [${r.label}]`);
      for (const s of r.spells.filter(hasDamage)) {
        const last = s.levels[s.levels.length - 1];
        console.log(`  - ${s.name} (niv. ${last.grade}) : ${fmt(last.normal)}  | crit : ${fmt(last.crit)}`);
      }
      const noDamage = r.spells.filter((s) => !hasDamage(s)).map((s) => s.name);
      if (noDamage.length) console.log(`  Sans dégâts (affichés, sans calcul) : ${noDamage.join(", ")}`);
    }
  }
  for (const [label, { report }] of [["Logos de classes", breedIcons], ["Icônes de sorts", spellIcons], ["Icônes d'effets", siteIcons]]) {
    console.log(`${label} : ${report.downloaded} téléchargées, ${report.cached} déjà présentes, ${report.failures.length} en échec`);
    for (const failure of report.failures) console.log(`  ⚠ ${failure}`);
  }
  const { report, nameCache } = importer;
  const resolved = [...nameCache.values()].filter(Boolean).length;
  console.log(`\nNoms d'états / invocations / sorts cités : ${resolved} trouvés, ${report.unresolvedRefs.size} introuvables`);
  if (report.unresolvedRefs.size) console.log(`  ⚠ introuvables (le numéro reste affiché) : ${[...report.unresolvedRefs].join(", ")}`);
  if (report.zoneShapes.size) {
    console.log("\nFormes de zone rencontrées (code -> lettre Dofus) :");
    for (const [shape, { count, example }] of [...report.zoneShapes].sort((a, b) => b[1].count - a[1].count)) {
      console.log(`  - ${shape} (« ${String.fromCharCode(shape)} ») : ${count} effets, ex. ${example}`);
    }
  }
  if (unknownTemplateTokens.size) {
    console.log("\n⚠ Balises de texte non gérées (retirées de l'affichage) :");
    for (const [token, example] of unknownTemplateTokens) console.log(`  - ${token}  ex. « ${example} »`);
  }
  if (report.unknownDamageEffects.size) {
    console.log("\n⚠ Effets qui parlent de dommages mais non reconnus (affichés en texte, non calculés) :");
    for (const [id, d] of report.unknownDamageEffects) console.log(`  - effectId ${id} : ${d}`);
  }
  console.log(`\n${api.stats.requests} requêtes effectuées.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error("\nÉchec de l'import :", error.message);
    process.exit(1);
  });
}
