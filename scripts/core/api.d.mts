// Types pour l'app (TypeScript) du module JavaScript api.mjs.
export const API: string;
export type ApiPage<T = any> = { total: number; limit: number; skip: number; data: T[] };
export type Api = {
  get<T = any>(path: string): Promise<T>;
  fetchAll<T = any>(query: string, options?: { limit?: number; onPage?: (done: number, total: number) => void }): Promise<T[]>;
  getEffect(effectId: number): Promise<any | null>;
  latestUpdate(collection: string): Promise<string | null>;
  updatedSince<T = any>(collection: string, since: string, query?: string): Promise<T[]>;
  stats: { requests: number };
};
export function createApi(options?: { delayMs?: number; fetchImpl?: typeof fetch }): Api;
