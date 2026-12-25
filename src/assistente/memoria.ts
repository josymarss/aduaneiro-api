/**
 * O que a API aprende e não volta a pagar.
 * - `leituras_ia`: o resultado de cada leitura, por empresa. O mesmo documento ou pedido não volta à IA.
 * - `memoria_codigos`: o código que o despachante confirmou para cada mercadoria, ao gravar um processo.
 * Taxas, prazos e câmbio mudam, por isso nunca ficam aqui: são sempre calculados com as regras em vigor.
 */
import { createHash } from "node:crypto";
import { agora, correr, lote, um, varios, type Comando } from "../db.ts";
import { termos } from "../texto.ts";
import type { Extraccao } from "./extraccao.ts";
import { extrairComIa, iaDisponivel, type Entrada } from "./openai.ts";

/** Mude quando as instruções ou o esquema da IA mudarem: as leituras antigas deixam de servir. */
const VERSAO = "1";
export type ContextoIa = { org: string; limite: number; /** Razão para não usar a IA nesta conta. */ bloqueio: { texto: string; avisar: boolean } | null };
/** A IA não foi chamada por decisão nossa, não por falha do serviço. */
export class SemIa extends Error { avisar: boolean; constructor(texto: string, avisar = true) { super(texto); this.avisar = avisar; } }

const mesActual = () => agora().slice(0, 7);
export const impressao = (...partes: Array<string | Uint8Array>) => { const h = createHash("sha256").update(VERSAO); for (const p of partes) h.update("\0").update(p); return h.digest("hex"); };
const somar = (org: string, campos: { analises?: number; entrada?: number; saida?: number; poupadas?: number }) => correr(
  `INSERT INTO consumo_ia (org_id, mes, analises, tokens_entrada, tokens_saida, poupadas) VALUES (?,?,0,?,?,?) ON CONFLICT (org_id, mes) DO UPDATE SET analises = consumo_ia.analises + ?,
   tokens_entrada = consumo_ia.tokens_entrada + excluded.tokens_entrada, tokens_saida = consumo_ia.tokens_saida + excluded.tokens_saida, poupadas = consumo_ia.poupadas + excluded.poupadas`,
  org, mesActual(), campos.entrada ?? 0, campos.saida ?? 0, campos.poupadas ?? 0, campos.analises ?? 0);

export async function leituraGuardada(org: string, chave: string) {
  const l = await um<{ extraccao: string }>("SELECT extraccao FROM leituras_ia WHERE org_id = ? AND chave = ?", org, chave);
  return l ? (JSON.parse(l.extraccao) as Extraccao) : null;
}
/** Devolve a leitura guardada ou, se for nova, pede-a à IA dentro do limite do plano e guarda-a. */
export async function ler(ctx: ContextoIa, chave: string, entrada: Entrada): Promise<Extraccao> {
  const antes = await leituraGuardada(ctx.org, chave);
  if (antes) { await somar(ctx.org, { poupadas: 1 }); return antes; }
  if (!iaDisponivel()) throw new SemIa("A leitura com IA ainda não está activa.", false);
  if (ctx.bloqueio) throw new SemIa(ctx.bloqueio.texto, ctx.bloqueio.avisar);
  // Reserva antes de chamar: dois pedidos ao mesmo tempo não passam o limite.
  const reservada = await correr("INSERT INTO consumo_ia (org_id, mes, analises) VALUES (?,?,1) ON CONFLICT (org_id, mes) DO UPDATE SET analises = consumo_ia.analises + 1 WHERE consumo_ia.analises < ?", ctx.org, mesActual(), ctx.limite);
  if (!reservada) throw new SemIa(`Já usou as ${ctx.limite} análises de IA deste mês. Respondi com o motor de regras.`);
  let r: Awaited<ReturnType<typeof extrairComIa>>;
  try { r = await extrairComIa(entrada); }
  catch (e) { await somar(ctx.org, { analises: -1 }); throw e; }
  await somar(ctx.org, { entrada: r.entrada, saida: r.saida });
  await correr("INSERT INTO leituras_ia (org_id, chave, extraccao, criado_em) VALUES (?,?,?,?) ON CONFLICT (org_id, chave) DO NOTHING", ctx.org, chave, JSON.stringify(r.extraccao), agora());
  return r.extraccao;
}

export const chaveMercadoria = (descricao: string) => [...new Set(termos(descricao))].sort().join(" ").slice(0, 200);
/** Comandos que guardam os códigos de um processo gravado. O último código confirmado substitui o anterior. */
export function comandosAprender(org: string, itens: Array<{ descricao: string; codigo: string }>): Comando[] {
  const vistos = new Map(itens.map((i) => [chaveMercadoria(i.descricao), i.codigo]));
  return [...vistos].filter(([d]) => d).map(([d, codigo]) => ["INSERT INTO memoria_codigos (org_id, descricao, codigo, atualizado_em) VALUES (?,?,?,?) ON CONFLICT (org_id, descricao) DO UPDATE SET codigo = excluded.codigo, atualizado_em = excluded.atualizado_em", org, d, codigo, agora()]);
}
export async function codigosConfirmados(org: string, descricoes: string[]): Promise<Map<string, string>> {
  const chaves = [...new Set(descricoes.map(chaveMercadoria).filter(Boolean))];
  if (!chaves.length) return new Map();
  const ls = await varios<{ descricao: string; codigo: string }>(`SELECT descricao, codigo FROM memoria_codigos WHERE org_id = ? AND descricao IN (${chaves.map(() => "?").join(",")})`, org, ...chaves);
  return new Map(ls.map((l) => [l.descricao, l.codigo]));
}

export async function consumo(org: string) {
  const c = await um<{ analises: number; poupadas: number; tokens_entrada: number; tokens_saida: number }>("SELECT analises, poupadas, tokens_entrada, tokens_saida FROM consumo_ia WHERE org_id = ? AND mes = ?", org, mesActual());
  const conta = async (t: "leituras_ia" | "memoria_codigos") => Number((await um<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t} WHERE org_id = ?`, org))?.n ?? 0);
  return { analises: Number(c?.analises ?? 0), poupadas: Number(c?.poupadas ?? 0), leituras: await conta("leituras_ia"), codigos: await conta("memoria_codigos") };
}
export const esquecer = (org: string) => lote([["DELETE FROM leituras_ia WHERE org_id = ?", org], ["DELETE FROM memoria_codigos WHERE org_id = ?", org]]);
