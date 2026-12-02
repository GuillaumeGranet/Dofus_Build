// Accès à l'API DofusDB, commun aux scripts d'import (Node) et à la mise à jour dans l'app (navigateur).
// Aucune dépendance à Node : seulement fetch.

export const API = "https://api.beta.dofusdb.fr";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * delayMs : petite pause entre deux requêtes pour ne pas surcharger le serveur.
 * Renvoie get (une ressource), fetchAll (toutes les pages d'une liste), getEffect (fiche d'effet, en cache).
 */
export function createApi({ delayMs = 150, fetchImpl = (...args) => fetch(...args) } = {}) {
  const stats = { requests: 0 };
  async function get(path) {
    if (delayMs > 0) await sleep(delayMs);
    stats.requests++;
    const res = await fetchImpl(API + path, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status} sur ${path}`);
    return res.json();
  }

  /** Toutes les pages d'une liste (`query` sans $skip, ex. "/breeds?lang=fr"). onPage : progression. */
  async function fetchAll(query, { limit = 50, onPage } = {}) {
    const rows = [];
    const sep = query.includes("?") ? "&" : "?";
    for (let skip = 0; ; ) {
      const page = await get(`${query}${sep}$limit=${limit}&$skip=${skip}`);
      const data = page.data ?? [];
      rows.push(...data);
      skip += data.length;
      onPage?.(skip, page.total);
      if (data.length === 0 || skip >= page.total) break;
    }
    return rows;
  }

  const effectCache = new Map();
  /** Fiche d'un effet (description, caractéristique, opérateur), en cache ; null si introuvable. */
  async function getEffect(effectId) {
    if (!effectCache.has(effectId)) {
      try {
        effectCache.set(effectId, await get(`/effects/${effectId}`));
      } catch {
        effectCache.set(effectId, null);
      }
    }
    return effectCache.get(effectId);
  }

  /**
   * Date de la dernière modification d'une collection (ex. "items"), ou null. Une seule petite requête.
   * (Pas de $select : l'API ne renvoie alors que l'id, sans updatedAt.)
   */
  async function latestUpdate(collection) {
    const page = await get(`/${collection}?$limit=1&$sort[updatedAt]=-1`);
    return page.data?.[0]?.updatedAt ?? null;
  }

  /** Lignes d'une collection modifiées après `since` (date ISO), toutes pages comprises. `query` : filtres en plus. */
  const updatedSince = (collection, since, query = "") =>
    fetchAll(`/${collection}?updatedAt[$gt]=${encodeURIComponent(since)}${query ? `&${query}` : ""}`);

  return { get, fetchAll, getEffect, latestUpdate, updatedSince, stats };
}
