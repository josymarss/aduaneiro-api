import catalogoJson from "../data/catalogo.json" with { type: "json" };
import iecJson from "../data/iec.json" with { type: "json" };
import pauta18Json from "../data/pauta-18-97.json" with { type: "json" };
import pautaJson from "../data/pauta.json" with { type: "json" };
import { termos } from "./texto.ts";

type LinhaOficial = { codigo: string; descricao: string; posicao: string; subposicao: string; unidade: string; direitos: number | null };
type LinhaIec = { codigo: string; descricao: string; taxa: number };
type LinhaCatalogo = { codigo: string; descricao: string; unidade: string; sinonimos: string[] };

export type FonteTaxa = "oficial" | "digitalizada" | "secundaria" | "utilizador" | "por_confirmar";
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
  /** Página do Diário da República de onde a taxa foi lida (capítulos 18 a 97). */
  pagina?: number;
  sinonimos: string[];
};

const oficial: LinhaOficial[] = pautaJson;
/** Capítulos 18 a 97, lidos por OCR do Diário da República (ver README). `null` = ilegível: fica por confirmar. */
const digitalizada = pauta18Json as unknown as { posicoes: Record<string, string>; linhas: Array<[codigo: string, descricao: string, unidade: string, direitos: number | null, pagina: number]> };
const iec: LinhaIec[] = iecJson;
const catalogo: { itens: LinhaCatalogo[]; sinonimosPauta: Record<string, string> } = catalogoJson;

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
const filhosDe = new Map<string, string[]>();
for (const [codigo, descricao, unidade, direitos, pagina] of digitalizada.linhas) {
  const posicao = digitalizada.posicoes[codigo.slice(0, 4)] ?? "";
  const generica = /^outr[oa]s?\b/i.test(descricao) || descricao.length < 14;
  artigos.set(codigo, {
    codigo, descricao: generica && posicao ? `${posicao}: ${descricao}` : descricao, posicao, capitulo: codigo.slice(0, 2), unidade, direitos,
    fonteDireitos: direitos === null ? "por_confirmar" : "digitalizada", iec: taxaIec(codigo), nacional: true, pagina, sinonimos: [],
  });
  const sub = codigo.slice(0, 7);
  filhosDe.set(sub, [...(filhosDe.get(sub) ?? []), codigo]);
}
const acrescentar = (codigo: string, descricao: string, unidade: string, sinonimos: string[]) => {
  if (artigos.has(codigo)) return;
  const filhos = filhosDe.get(codigo) ?? [];
  // Uma só linha nacional: o código de 6 dígitos e os seus sinónimos passam para ela.
  if (filhos.length === 1) { artigos.get(filhos[0])!.sinonimos.push(...sinonimos); return; }
  // Várias linhas: o nome corrente leva a todas, para se escolher a que serve.
  for (const f of filhos) artigos.get(f)!.sinonimos.push(...sinonimos);
  const taxasFilhos = new Set(filhos.map((f) => artigos.get(f)!.direitos));
  // Todas as linhas nacionais com a mesma taxa: o desdobramento não muda o valor.
  const comum = taxasFilhos.size === 1 ? [...taxasFilhos][0] : null;
  const secundaria = secundarias[codigo];
  artigos.set(codigo, {
    codigo, descricao, posicao: "", capitulo: codigo.slice(0, 2), unidade,
    direitos: comum ?? secundaria ?? null,
    fonteDireitos: comum !== null ? "digitalizada" : secundaria === undefined ? "por_confirmar" : "secundaria",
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
 * Resolve um código. Nos capítulos 1 a 17 a Pauta está validada linha a linha: o que não consta é rejeitado.
 * Nos restantes a leitura é por OCR e pode faltar uma linha: aceita-se um código bem formado, sem taxa.
 */
export function resolverCodigo(bruto: string): Artigo | undefined {
  const c = formatarCodigo(bruto);
  if (!c) return undefined;
  const directo = artigos.get(c);
  if (directo) return directo;
  if (c.length === 7 && filhosDe.get(c)?.length === 1) return artigos.get(filhosDe.get(c)![0]);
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
  oficiais: todos.filter((a) => a.nacional && (a.fonteDireitos === "oficial" || a.fonteDireitos === "digitalizada")).length,
  porConfirmar: todos.filter((a) => a.direitos === null).length,
};
