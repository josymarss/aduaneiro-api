import { readFileSync } from "node:fs";
import { join } from "node:path";
import { termos } from "./texto.ts";

const ler = (f: string) => JSON.parse(readFileSync(join(import.meta.dirname, "..", "data", f), "utf8"));

type LinhaOficial = { codigo: string; descricao: string; posicao: string; subposicao: string; unidade: string; direitos: number | null };
type LinhaIec = { codigo: string; descricao: string; taxa: number };
type LinhaCatalogo = { codigo: string; descricao: string; unidade: string; sinonimos: string[] };

export type FonteTaxa = "oficial" | "secundaria" | "utilizador" | "por_confirmar";
export type Artigo = {
  codigo: string;
  descricao: string;
  posicao: string;
  capitulo: string;
  unidade: string;
  /** Taxa da Pauta em %. `null` = por confirmar; nunca é estimada. */
  direitos: number | null;
  fonteDireitos: FonteTaxa;
  iec: number | null;
  /** 8 dígitos = linha nacional; 6 = só o código internacional. */
  nacional: boolean;
  sinonimos: string[];
};

const oficial: LinhaOficial[] = ler("pauta.json");
const iec: LinhaIec[] = ler("iec.json");
const catalogo: { itens: LinhaCatalogo[]; sinonimosPauta: Record<string, string> } = ler("catalogo.json");

/** Taxas publicadas por fontes secundárias (não lidas na Pauta oficial): exigem confirmação. */
const secundarias: Record<string, number> = { "7326.90": 40, "7308.90": 50, "8479.89": 0, "8517.13": 2 };

const mapaIec = new Map(iec.map((l) => [l.codigo, l.taxa]));

/** Bebidas espirituosas e tabaco: a Lei 14/25 (art. 34.º) substituiu as taxas da Lei 16/21. */
const iecSubstituido = (c: string) => c.startsWith("2208") || c.startsWith("24");

export function taxaIec(codigo: string): number | null {
  if (iecSubstituido(codigo)) return null;
  const exacta = mapaIec.get(codigo);
  if (exacta !== undefined) return exacta;
  if (codigo.length < 10 && iec.some((l) => l.codigo.startsWith(codigo))) return null;
  return 0;
}

const artigos = new Map<string, Artigo>();
for (const l of oficial) {
  const partes = [l.subposicao, l.descricao].filter(Boolean);
  const generica = /^(outr[oa]s?|outros)\b/i.test(l.descricao) || l.descricao.length < 14;
  artigos.set(l.codigo, {
    codigo: l.codigo,
    descricao: generica ? [l.posicao, ...partes].join(": ") : partes.join(": "),
    posicao: l.posicao,
    capitulo: l.codigo.slice(0, 2),
    unidade: l.unidade,
    direitos: l.direitos,
    fonteDireitos: l.direitos === null ? "por_confirmar" : "oficial",
    iec: taxaIec(l.codigo),
    nacional: true,
    sinonimos: catalogo.sinonimosPauta[l.codigo]?.split(",") ?? [],
  });
}
const acrescentar = (codigo: string, descricao: string, unidade: string, sinonimos: string[]) => {
  if (artigos.has(codigo)) return;
  const secundaria = secundarias[codigo];
  artigos.set(codigo, {
    codigo, descricao, posicao: "", capitulo: codigo.slice(0, 2), unidade,
    direitos: secundaria ?? null,
    fonteDireitos: secundaria === undefined ? "por_confirmar" : "secundaria",
    iec: taxaIec(codigo),
    nacional: codigo.length === 10,
    sinonimos,
  });
};
for (const i of catalogo.itens) acrescentar(i.codigo, i.descricao, i.unidade, i.sinonimos);
for (const l of iec) acrescentar(l.codigo, l.descricao, "U", []);

export const todos = [...artigos.values()].sort((a, b) => a.codigo.localeCompare(b.codigo));
export const obterArtigo = (codigo: string) => artigos.get(codigo);

/** Aceita "10063000", "1006.30.00" ou "8471.30" e devolve o formato da Pauta. */
export function formatarCodigo(bruto: string): string | null {
  const d = bruto.replace(/\D/g, "");
  if (d.length === 8) return `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6)}`;
  if (d.length === 6) return `${d.slice(0, 4)}.${d.slice(4)}`;
  return null;
}

/**
 * Resolve um código. Nos capítulos 1 a 17 a Pauta está completa: o que não consta é rejeitado.
 * Nos restantes aceita-se um código bem formado, sem taxa e marcado como não validado.
 */
export function resolverCodigo(bruto: string): Artigo | undefined {
  const c = formatarCodigo(bruto);
  if (!c) return undefined;
  const directo = artigos.get(c);
  if (directo) return directo;
  const cap = Number(c.slice(0, 2));
  if (cap < 18) {
    if (c.length === 10) return undefined;
    const filhos = todos.filter((a) => a.codigo.startsWith(c));
    return filhos.length === 1 ? filhos[0] : undefined;
  }
  if (cap > 97 || cap === 77) return undefined;
  const pai = artigos.get(c.slice(0, 7));
  return {
    codigo: c,
    descricao: pai?.descricao ?? "Código fora da base local: confirme a designação na Pauta oficial",
    posicao: "", capitulo: c.slice(0, 2), unidade: pai?.unidade ?? "U",
    direitos: null, fonteDireitos: "por_confirmar", iec: taxaIec(c), nacional: c.length === 10, sinonimos: [],
  };
}

const indice = todos.map((a) => ({
  artigo: a,
  sinonimos: a.sinonimos.map((s) => termos(s)),
  descricao: new Set(termos(a.descricao)),
  posicao: new Set(termos(a.posicao)),
}));
const frequencia = new Map<string, number>();
for (const e of indice) for (const t of new Set([...e.descricao, ...e.posicao, ...e.sinonimos.flat()])) frequencia.set(t, (frequencia.get(t) ?? 0) + 1);
const peso = (t: string) => Math.log(1 + indice.length / (frequencia.get(t) ?? indice.length));

export type Resultado = Artigo & { confianca: number };

export function pesquisar(consulta: string, limite = 10): Resultado[] {
  const digitos = consulta.replace(/[.\s]/g, "");
  if (/^\d{2,8}$/.test(digitos)) {
    return todos.filter((a) => a.codigo.replaceAll(".", "").startsWith(digitos)).slice(0, limite).map((a) => ({ ...a, confianca: 1 }));
  }
  const q = [...new Set(termos(consulta))];
  if (!q.length) return [];
  const total = q.reduce((s, t) => s + peso(t), 0);
  return indice
    .map((e) => {
      let melhor = 0;
      for (const s of e.sinonimos) {
        // Um sinónimo só conta quando todas as suas palavras aparecem no pedido.
        if (s.length && s.every((t) => q.includes(t))) {
          melhor = Math.max(melhor, 0.72 + 0.08 * (s.length - 1) + 0.18 * (s.length / q.length));
        }
      }
      const texto = q.reduce((s, t) => s + (e.descricao.has(t) ? peso(t) : e.posicao.has(t) ? peso(t) * 0.7 : 0), 0) / total;
      return { ...e.artigo, confianca: Math.min(0.98, Math.max(melhor, texto * 0.7)) };
    })
    .filter((r) => r.confianca > 0.2)
    .sort((a, b) => b.confianca - a.confianca || a.codigo.localeCompare(b.codigo))
    .slice(0, limite);
}

export const cobertura = {
  linhas: todos.length,
  oficiais: oficial.length,
  porConfirmar: todos.filter((a) => a.direitos === null).length,
};
