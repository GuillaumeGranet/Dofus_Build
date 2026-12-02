// Icônes du jeu : fichier local (public/, présent en dev après un import), sinon image de l'API DofusDB.
// Les icônes d'objets et de sorts ne sont pas livrées dans l'app compilée (plus de 70 Mo) : elles sont affichées
// depuis l'API à la demande, et le navigateur de l'app les garde en cache.

const API_IMG = "https://api.beta.dofusdb.fr/img/";
// Chemin local -> adresse sur l'API (mêmes noms de fichiers que ceux téléchargés par les scripts d'import)
const REMOTE: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^items\/(\d+)\.png$/, (m) => `${API_IMG}items/${m[1]}.png`],
  [/^spells\/(sort_\d+)\.png$/, (m) => `${API_IMG}spells/${m[1]}.png`],
  [/^breeds\/(symbol_\d+)\.png$/, (m) => `${API_IMG}breeds/${m[1]}.png`],
];

/** Adresses à essayer dans l'ordre pour une icône (chemin relatif à public/). */
export function iconSources(path: string | null | undefined): string[] {
  if (!path) return [];
  if (/^https?:\/\//.test(path)) return [path];
  const sources = [`/${path}`];
  for (const [pattern, toUrl] of REMOTE) {
    const match = path.match(pattern);
    if (match) {
      sources.push(toUrl(match));
      break;
    }
  }
  return sources;
}

/** Initiales d'un nom (repli quand aucune image n'est disponible). */
export function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter((word) => word.length > 2)
      .slice(0, 2)
      .map((word) => word[0])
      .join("")
      .toUpperCase() || name.slice(0, 1)
  );
}
