import { paises, type Incoterm, type Moeda, type Regime, type Via } from "../regras.ts";
import { normalizar } from "../texto.ts";

export type ItemExtraido = { descricao: string; quantidade: number; unidade: string; valor: number | null; pesoLiquido: number | null; codigo: string | null };
export type Extraccao = {
  itens: ItemExtraido[];
  regime: Regime | null; via: Via | null; incoterm: Incoterm | null; moeda: Moeda | null;
  cambio: number | null; frete: number | null; seguro: number | null;
  origem: string | null; estancia: string | null;
  /** O valor total foi dividido em partes iguais por não haver preço por linha. */
  valorRepartido?: boolean;
};

export const extraccaoVazia = (): Extraccao => ({ itens: [], regime: null, via: null, incoterm: null, moeda: null, cambio: null, frete: null, seguro: null, origem: null, estancia: null });

/** Lê números escritos à portuguesa (8.000,50) ou à inglesa (8,000.50). */
export function lerNumero(bruto: string): number {
  let s = bruto.replace(/\s/g, "");
  const v = s.lastIndexOf(","), p = s.lastIndexOf(".");
  if (v >= 0 && p >= 0) s = v > p ? s.replaceAll(".", "").replace(",", ".") : s.replaceAll(",", "");
  else if (v >= 0) s = /^\d{1,3}(,\d{3})+$/.test(s) && !/^0/.test(s) ? s.replaceAll(",", "") : s.replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replaceAll(".", "");
  return Number(s);
}

const N = String.raw`\d+(?:[.,\s]\d{3})*(?:[.,]\d+)?`;
const MOEDA = String.raw`(?:usd|us\$|\$|dolares|dolar|eur|€|euros?|aoa|akz|kz|kwanzas?|cny|rmb|yuans?|zar|rands?|gbp|£|libras?|brl|reais|aed|dirhams?|nad)`;
const mapaMoeda: Array<[RegExp, Moeda]> = [
  [/^(usd|us\$|\$|dolar)/, "USD"], [/^(eur|€)/, "EUR"], [/^(aoa|akz|kz|kwanza)/, "AOA"], [/^(cny|rmb|yuan)/, "CNY"], [/^(zar|rand)/, "ZAR"],
  [/^(gbp|£|libra)/, "GBP"], [/^(brl|reais)/, "BRL"], [/^(aed|dirham)/, "AED"], [/^nad/, "NAD"],
];
const lerMoeda = (s: string | undefined) => mapaMoeda.find(([r]) => s && r.test(s))?.[1] ?? null;

const aliasPais: Record<string, string> = { eua: "US", usa: "US", "estados unidos": "US", dubai: "AE", emirados: "AE", holanda: "NL", inglaterra: "GB", egito: "EG", polonia: "PL", korea: "KR", coreia: "KR", vietna: "VN", rdc: "CD" };
const nomesPais = [...Object.entries(paises).map(([c, n]) => [normalizar(n), c] as const), ...Object.entries(aliasPais)].sort((a, b) => b[0].length - a[0].length);
const nomesEstancia: Record<string, string> = { luanda: "AOLAD", lobito: "AOLOB", namibe: "AOMSZ", mocamedes: "AOMSZ", cabinda: "AOCAB", soyo: "AOSZA" };

const UNIDADES = "unidades?|un|sacos?|caixas?|toneladas?|ton|kgs?|quilos?|litros?|pares?|contentores|contentor|paletes?|metros?|m2|m3|pecas?|garrafas?|fardos?|rolos?|resmas?";
const unidadeCurta = (u: string) => (/^ton|^t$/.test(u) ? "t" : /^(kg|quilo)/.test(u) ? "Kg" : /^litro/.test(u) ? "L" : /^(un|peca)/.test(u) || !u ? "U" : u.replace(/(or)es$/, "$1").replace(/s$/, ""));

/** Interpretação determinística de um pedido em português, sem serviços externos. */
export function extrairPorRegras(mensagem: string): Extraccao {
  const e = extraccaoVazia();
  // Mantém $, €, £, vírgulas e quebras de linha, que normalizar() removeria.
  let t = " " + mensagem.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[ \t]+/g, " ") + " ";
  const tirar = (r: RegExp) => { const m = t.match(r); if (m) t = t.replace(m[0], " "); return m; };

  const inc = tirar(/\b(exw|fca|fas|fob|cfr|cpt|cif|cip|dap|ddp)\b/);
  if (inc) e.incoterm = inc[1].toUpperCase() as Incoterm;
  const cam = tirar(new RegExp(String.raw`\bcambio\s*(?:de|a|=|:)?\s*(${N})(?:\s*${MOEDA})?`));
  if (cam) e.cambio = lerNumero(cam[1]);
  for (const campo of ["frete", "seguro"] as const) {
    const m = tirar(new RegExp(String.raw`(?:,|\be|\bcom|\bmais)?\s*(?:o\s+)?\b${campo}\s*(?:de|para|=|:|e)?\s*(${MOEDA})?\s*(${N})\s*(${MOEDA})?`));
    if (m) { e[campo] = lerNumero(m[2]); e.moeda ??= lerMoeda(m[1] ?? m[3]); }
  }

  if (/\breexport/.test(t)) e.regime = "EX3";
  else if (/\breimport/.test(t)) e.regime = "IM6";
  else if (/\bexport\w*\s+temporari/.test(t)) e.regime = "EX2";
  else if (/\bexport/.test(t)) e.regime = "EX1";
  else if (/temporari/.test(t)) e.regime = "IM5";
  else if (/\barmazenagem|entreposto/.test(t)) e.regime = "IM7";
  else if (/\btransito\b/.test(t)) e.regime = "IM8";
  else if (/\bimport/.test(t)) e.regime = "IM4";

  if (/\b(aviao|aerea?|aeroporto)\b/.test(t)) e.via = "aerea";
  else if (/(via rodoviaria|por estrada|por camiao)/.test(t)) e.via = "rodoviaria";
  else if (/(via ferroviaria|por comboio)/.test(t)) e.via = "ferroviaria";
  else if (/\b(maritim[ao]|navio|contentor(es)?|porto)\b/.test(t)) e.via = "maritima";
  t = t.replace(/\b(por|via|de|em)\s+(aviao|aerea|navio|maritima|rodoviaria|ferroviaria|estrada|mar)\b|\bpor\s+(camiao|comboio)\b/g, " ");

  for (const [nome, codigo] of Object.entries(nomesEstancia)) {
    const m = t.match(new RegExp(String.raw`(?:\b(?:para|em|no|ate|pelo|via|de|do)\s+)?(?:o\s+)?(?:porto\s+(?:de|do)\s+|aeroporto\s+(?:de|do)\s+)?\b${nome}\b`));
    if (m) { e.estancia = codigo; t = t.replace(m[0], " "); break; }
  }
  for (const [nome, codigo] of nomesPais) {
    const m = t.match(new RegExp(String.raw`(?:\b(?:vind[ao]s?|provenientes?|originari[ao]s?|origem|fabricad[ao]s?)\s*)?(?:\b(?:da|do|de|dos|das|na|no|:)\s*)?\b${nome}\b`));
    if (m && codigo !== "AO") { e.origem = codigo; t = t.replace(m[0], " , "); break; }
  }
  t = t.replace(/\bangola\b/g, " ").replace(/\b(analisa(r)?( est[ae]| [ao])?( factura| documento)?|muda(r|-se)?|altera(r)?|troca(r)?|corrige|corrigir|actualiza(r)?|atualiza(r)?|quero|preciso( de)?|gostaria de|vou|pretendo|importar|importacao( temporaria| definitiva)?( de)?|exportar|exportacao( de)?|reexportar|gerar?|gera|fazer|faz|o documento|documento unico|qual( e)?( o)? codigo( pautal)?( d[aeo]s?)?|codigos?( pautal| pautais)?( d[aeo]s?)?|com todos os|temporariamente|me|por favor)\b/g, " ");

  let valorSolto: number | null = null;
  const segmentos = t.split("\n").flatMap((linha, n) => linha.split(/;|,(?!\d)|(?<!\d),|\.\s|\bmais\b|\be\b(?=\s+\d)/).map((texto) => ({ texto, n })));
  let linhaActual = -1, inicioLinha = 0;
  for (const { texto, n } of segmentos) {
    if (n !== linhaActual) { linhaActual = n; inicioLinha = e.itens.length; }
    let s = texto.trim();
    let total = false;
    if (!s) continue;
    let valor: number | null = null;
    let unitario = false;
    const mv = s.match(new RegExp(String.raw`(?:\b(?:a|por|no valor(?: total)? de|valor(?: total)?(?: de)?|preco(?: de)?|custam?|total(?: de)?|de)\s*:?\s*)?(?:(${MOEDA})\s*(${N})|(${N})\s*(${MOEDA})(?![a-z]))\s*(cada(?: um[a]?)?|por unidade|a unidade|\/\s*un\w*|por saco|por caixa|por kg|por tonelada)?`));
    if (mv) {
      valor = lerNumero(mv[2] ?? mv[3]);
      // «10 portáteis a 800 USD» é o preço de cada um, salvo se a frase disser «total».
      unitario = !!mv[5] || (/^a\s/.test(mv[0]) && !/\btotal\b/.test(s));
      total = /\btotal\b/.test(mv[0]);
      e.moeda ??= lerMoeda(mv[1] ?? mv[4]);
      s = s.replace(mv[0], " ").trim();
    } else {
      const ms = s.match(new RegExp(String.raw`\b(?:no valor(?: total)? de|valor(?: total)?(?: de)?)\s*:?\s*(${N})`));
      if (ms) { valor = lerNumero(ms[1]); s = s.replace(ms[0], " ").trim(); }
    }
    const mq = s.match(new RegExp(String.raw`(?:^|\s)(${N})\s*(${UNIDADES})?(?![\w-])\s*(?:de\s+(${N})\s*(kg|l|litros?|g)\b\s*)?(?:de\s+)?(.*)$`));
    let quantidade = 1, unidade = "U", descricao = s;
    let peso: number | null = null;
    if (mq && mq[5].trim()) {
      quantidade = lerNumero(mq[1]);
      unidade = unidadeCurta(mq[2] ?? "");
      descricao = mq[5];
      if (unidade === "t") peso = quantidade * 1000;
      else if (unidade === "Kg") peso = quantidade;
      else if (mq[3] && mq[4] === "kg") peso = quantidade * lerNumero(mq[3]);
    }
    descricao = descricao.replace(/^[\s:,.-]+|[\s:,.?!-]+$/g, "").replace(/^(de|da|do|a|o|os|as|um|uma)\s+/, "").replace(/\s+(de|da|do|a|por|para|em|com|e)$/, "").replace(/\s+/g, " ").trim();
    if (!/[a-z]{3,}/.test(descricao) || /^(total|valor|para|com|sem|cada|via|chegada)$/.test(descricao)) {
      // «100 pneus, 18.000 USD»: o preço é da única mercadoria da linha ainda sem valor.
      const semValor = e.itens.slice(inicioLinha).filter((i) => i.valor === null);
      if (valor && semValor.length === 1 && !total) semValor[0].valor = unitario ? valor * semValor[0].quantidade : valor;
      else if (valor) valorSolto = valor;
      continue;
    }
    e.itens.push({ descricao, quantidade: quantidade || 1, unidade, valor: valor === null ? null : unitario ? valor * (quantidade || 1) : valor, pesoLiquido: peso, codigo: null });
  }
  if (valorSolto) {
    const sem = e.itens.filter((i) => i.valor === null);
    const resto = valorSolto - e.itens.reduce((x, i) => x + (i.valor ?? 0), 0);
    if (sem.length && resto > 0) {
      for (const i of sem) i.valor = resto / sem.length;
      e.valorRepartido = sem.length > 1;
    }
    else if (!e.itens.length) e.itens.push({ descricao: "", quantidade: 1, unidade: "U", valor: valorSolto, pesoLiquido: null, codigo: null });
  }
  // A leitura faz-se sem acentos; o nome da mercadoria volta a ficar como foi escrito.
  const original = new Map([...mensagem.normalize("NFC").toLowerCase().matchAll(/\p{L}+/gu)].map(([x]) => [x.normalize("NFD").replace(/[\u0300-\u036f]/g, ""), x]));
  for (const i of e.itens) i.descricao = i.descricao.replace(/[a-z]+/g, (x) => original.get(x) ?? x);
  return e;
}
