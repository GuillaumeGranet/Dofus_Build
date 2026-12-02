// Change la version de l'app partout où elle est écrite, en une commande :
//   npm run set-version 0.2.0
//
// Fichiers mis à jour (la version doit être identique partout, sinon le build ou la mise à jour auto se trompent) :
//   src-tauri/tauri.conf.json  -> version de l'app (installateur, latest.json, comparaison par l'updater)
//   package.json / package-lock.json
//   src-tauri/Cargo.toml / Cargo.lock
// Ensuite : commit, puis tag « v<version> » poussé sur GitHub (lance le workflow de release).

import { readFile, writeFile } from "node:fs/promises";

const version = process.argv[2]?.replace(/^v/, "");
// Version SemVer simple : 1.2.3, éventuellement suivie d'un suffixe (1.2.3-beta.1)
if (!version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error("Usage : npm run set-version 1.2.3");
  process.exit(1);
}

const root = new URL("../", import.meta.url);
const file = (path) => new URL(path, root);

async function edit(path, change) {
  const before = await readFile(file(path), "utf8");
  const after = change(before);
  if (after === before) throw new Error(`${path} : version introuvable (ou déjà ${version})`);
  await writeFile(file(path), after, "utf8");
  console.log(`  ✓ ${path}`);
}

// Fichiers JSON : on garde la mise en forme d'origine en ne remplaçant que la valeur ciblée.
const jsonVersion = (text, pattern) => text.replace(pattern, (_, start) => `${start}"${version}"`);

const current = JSON.parse(await readFile(file("src-tauri/tauri.conf.json"), "utf8")).version;
if (current === version) {
  console.error(`La version est déjà ${version}.`);
  process.exit(1);
}
console.log(`Version ${current} -> ${version}`);

try {
  // Premier "version" de premier niveau (2 espaces d'indentation)
  await edit("src-tauri/tauri.conf.json", (t) => jsonVersion(t, /^(  "version":\s*)"[^"]*"/m));
  await edit("package.json", (t) => jsonVersion(t, /^(  "version":\s*)"[^"]*"/m));
  // package-lock.json : version racine et celle du paquet racine (packages[""])
  await edit("package-lock.json", (t) =>
    jsonVersion(jsonVersion(t, /^(  "version":\s*)"[^"]*"/m), /("":\s*\{\s*"name":\s*"[^"]*",\s*"version":\s*)"[^"]*"/),
  );
  // Cargo.toml : la version de la section [package] seulement (pas celles des dépendances)
  await edit("src-tauri/Cargo.toml", (t) => t.replace(/(\[package\][^[]*?\nversion\s*=\s*)"[^"]*"/, `$1"${version}"`));
  // Cargo.lock : l'entrée de notre crate
  await edit("src-tauri/Cargo.lock", (t) => t.replace(/(\[\[package\]\]\nname = "dofus_build"\nversion = )"[^"]*"/, `$1"${version}"`));
} catch (error) {
  console.error(`\n⚠ ${error.message}\nCertains fichiers ont peut-être déjà été modifiés : vérifie avec git diff.`);
  process.exit(1);
}

console.log(`\nEnsuite :\n  git add -A\n  git commit -m "Version ${version}"\n  git push\n  git tag v${version}\n  git push origin v${version}`);
