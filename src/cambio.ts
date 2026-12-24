import type { Moeda } from "./regras.ts";

type Cache = { obtido: number; data: string; taxas: Record<string, number> };
let cache: Cache | null = null;
let emCurso: Promise<Cache | null> | null = null;

/** Referência de mercado (open.er-api.com). Não é a taxa do BNA, que a lei manda aplicar. */
async function carregar(): Promise<Cache | null> {
  try {
    const r = await fetch("https://open.er-api.com/v6/latest/USD", { signal: AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    const j = (await r.json()) as { result: string; time_last_update_unix: number; rates: Record<string, number> };
    if (j.result !== "success" || !j.rates.AOA) return null;
    return { obtido: Date.now(), data: new Date(j.time_last_update_unix * 1000).toISOString().slice(0, 10), taxas: j.rates };
  } catch {
    return null;
  }
}

export async function obterCambio(moeda: Moeda): Promise<{ taxa: number; data: string; fonte: string } | null> {
  if (moeda === "AOA") return { taxa: 1, data: new Date().toISOString().slice(0, 10), fonte: "Moeda nacional" };
  if (!cache || Date.now() - cache.obtido > 12 * 3600_000) {
    emCurso ??= carregar().finally(() => { emCurso = null; });
    cache = (await emCurso) ?? cache;
  }
  const porUsd = cache?.taxas[moeda];
  if (!cache || !porUsd) return null;
  return { taxa: Math.round((cache.taxas.AOA / porUsd) * 1000) / 1000, data: cache.data, fonte: "Exchange Rate API (referência de mercado)" };
}
