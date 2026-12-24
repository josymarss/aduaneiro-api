import { resolverCodigo, type FonteTaxa } from "./pauta.ts";
import { incoterms, prazoDeclaracao, restricoes, taxaIva, documentosExigidos, type Incoterm, type Moeda, type Regime, type Restricao, type Via } from "./regras.ts";
import { arredondar } from "./texto.ts";

export type ItemEntrada = {
  descricao: string;
  codigo: string;
  quantidade: number;
  unidade?: string;
  /** Valor total da linha, na moeda da factura. */
  valor: number;
  pesoBruto?: number;
  pesoLiquido?: number;
  /** Taxas confirmadas pelo utilizador na Pauta oficial (%). */
  taxaDireitos?: number | null;
  taxaIec?: number | null;
};
export type Operacao = {
  regime: Regime;
  via: Via;
  incoterm: Incoterm;
  moeda: Moeda;
  cambio: number | null;
  frete: number;
  seguro: number;
  /** Despesas até ao primeiro destino, em AOA: entram só na base do IVA. */
  outrasDespesas: number;
  origem?: string;
  estancia: string;
  itens: ItemEntrada[];
};
export type TaxasConfirmadas = Record<string, { direitos?: number | null; iec?: number | null }>;

export type LinhaCalculada = {
  descricao: string; codigo: string; descricaoPauta: string; nacional: boolean; quantidade: number; unidade: string;
  valor: number; pesoBruto: number; pesoLiquido: number; valorAduaneiro: number;
  taxas: { direitos: number | null; direitosPauta: number | null; fonteDireitos: FonteTaxa; iec: number | null; emolumentos: number; iva: number; motivoIva: string };
  direitos: number; iec: number; emolumentos: number; iva: number; total: number;
  restricoes: Restricao[];
};
export type Totais = { valorFactura: number; frete: number; seguro: number; valorAduaneiro: number; direitos: number; iec: number; emolumentos: number; iva: number; aPagar: number; garantia: number; custoTotal: number };
export type Simulacao = {
  operacao: Operacao; linhas: LinhaCalculada[]; totais: Totais;
  /** false quando falta uma taxa ou o câmbio: os totais são um mínimo. */
  completo: boolean;
  avisos: string[];
  documentos: ReturnType<typeof documentosExigidos>;
  prazo: ReturnType<typeof prazoDeclaracao>;
};

const ANO_TAXA_MINIMA = 2026;
const FIXO: Partial<Record<Regime, number>> = { IM6: 21_120, IM8: 56_200, EX2: 21_120, EX3: 21_120 };

/** Lei n.º 14/25, art. 31.º, n.º 3: mínimo de 5% em 2026, excepto mercadoria livre. */
export function aplicarMinimo(taxa: number, ano: number) {
  return ano === ANO_TAXA_MINIMA && taxa > 0 && taxa < 5 ? 5 : taxa;
}

export class ErroNegocio extends Error {}

export function calcular(op: Operacao, confirmadas: TaxasConfirmadas = {}, hoje = new Date()): Simulacao {
  const avisos: string[] = [];
  const termo = incoterms.find((i) => i.codigo === op.incoterm)!;
  const cambio = op.moeda === "AOA" ? 1 : op.cambio;
  if (!cambio) avisos.push(`Indique a taxa de câmbio ${op.moeda}/AOA (venda do BNA, IPP art. 38.º). Sem ela não há valores em kwanzas.`);
  const frete = termo.frete ? 0 : op.frete;
  const seguro = termo.seguro ? 0 : op.seguro;
  if (termo.frete && op.frete > 0) avisos.push(`${op.incoterm} já inclui o frete no preço: o valor indicado não foi somado outra vez.`);
  if (!termo.frete && !op.frete) avisos.push(`Em ${op.incoterm} falta somar o frete ao valor aduaneiro (CIF).`);
  if (!termo.seguro && !op.seguro) avisos.push("Falta o seguro no valor aduaneiro (CIF).");

  const factura = op.itens.reduce((s, i) => s + i.valor, 0);
  if (factura <= 0) avisos.push("Indique o valor da mercadoria para calcular as imposições.");
  const cabinda = op.estancia === "AOCAB";
  const importa = op.regime === "IM4";
  const ano = hoje.getFullYear();
  let faltaTaxa = false;

  const linhas = op.itens.map((item): LinhaCalculada => {
    const artigo = resolverCodigo(item.codigo);
    if (!artigo) throw new ErroNegocio(`O código ${item.codigo || "(vazio)"} não existe na base da Pauta. Pesquise a mercadoria e escolha um código.`);
    const parte = factura > 0 ? item.valor / factura : 1 / op.itens.length;
    const va = arredondar((item.valor + (frete + seguro) * parte) * (cambio ?? 0));

    const guardada = confirmadas[artigo.codigo];
    const doUtilizador = item.taxaDireitos ?? guardada?.direitos ?? null;
    const daPauta = doUtilizador ?? artigo.direitos;
    const fonte: FonteTaxa = doUtilizador !== null ? "utilizador" : artigo.fonteDireitos;
    const tDireitos = daPauta === null ? null : aplicarMinimo(daPauta, ano);
    const tIec = item.taxaIec ?? guardada?.iec ?? artigo.iec;
    const iva = taxaIva(artigo, cabinda);

    const direitos = arredondar((va * (tDireitos ?? 0)) / 100);
    const iec = arredondar((va * (tIec ?? 0)) / 100);
    const tEmol = op.regime === "IM4" || op.regime === "IM5" ? 2 : op.regime === "EX1" ? 0.5 : 0;
    const emolumentos = arredondar((va * tEmol) / 100);
    const baseIva = va + direitos + iec + emolumentos + op.outrasDespesas * parte;
    const vIva = op.regime.startsWith("EX") ? 0 : arredondar((baseIva * iva.taxa) / 100);

    const relevante = op.regime.startsWith("IM") && op.regime !== "IM6";
    if (relevante && tDireitos === null) { faltaTaxa = true; avisos.push(`${artigo.codigo}: taxa de direitos por confirmar na Pauta oficial. O total abaixo ainda não a inclui.`); }
    if (relevante && tIec === null) { faltaTaxa = true; avisos.push(`${artigo.codigo}: taxa de IEC por confirmar (a tabela legal mudou ou depende do desdobramento nacional).`); }
    if (relevante && fonte === "digitalizada") avisos.push(`${artigo.codigo}: taxa lida por digitalização${artigo.pagina ? ` na página ${artigo.pagina} do ficheiro da` : " da"} Pauta 2024. Confira-a antes de submeter.`);
    if (relevante && fonte === "secundaria") avisos.push(`${artigo.codigo}: a taxa vem de fonte secundária. Confirme-a na Pauta oficial.`);
    if (daPauta !== null && tDireitos !== daPauta) avisos.push(`${artigo.codigo}: a taxa da Pauta é ${daPauta}%, mas em ${ANO_TAXA_MINIMA} aplica-se o mínimo de 5% (Lei n.º 14/25, art. 31.º).`);
    if (!artigo.nacional) avisos.push(`${artigo.codigo} tem 6 dígitos (código internacional). Confirme o desdobramento nacional de 8 dígitos antes de submeter o DU.`);

    const r = restricoes(artigo);
    for (const x of r) if (x.nivel === "proibida") avisos.push(`${artigo.codigo}: importação proibida (${x.base}).`);
    return {
      descricao: item.descricao, codigo: artigo.codigo, descricaoPauta: artigo.descricao, nacional: artigo.nacional,
      quantidade: item.quantidade, unidade: item.unidade || artigo.unidade, valor: item.valor,
      pesoBruto: item.pesoBruto ?? 0, pesoLiquido: item.pesoLiquido ?? 0, valorAduaneiro: va,
      taxas: { direitos: tDireitos, direitosPauta: daPauta, fonteDireitos: fonte, iec: tIec, emolumentos: tEmol, iva: iva.taxa, motivoIva: iva.motivo },
      direitos, iec, emolumentos, iva: vIva, total: arredondar(direitos + iec + emolumentos + vIva), restricoes: r,
    };
  });

  const soma = (f: (l: LinhaCalculada) => number) => arredondar(linhas.reduce((s, l) => s + f(l), 0));
  const valorAduaneiro = soma((l) => l.valorAduaneiro);
  const suspensos = arredondar(soma((l) => l.direitos) + soma((l) => l.iec) + soma((l) => l.iva));
  const emolumentos = FIXO[op.regime] ?? soma((l) => l.emolumentos);
  const garantia = op.regime === "IM5" || op.regime === "IM8" || op.regime === "IM7" ? suspensos : 0;
  const direitos = importa ? soma((l) => l.direitos) : 0;
  const iec = importa ? soma((l) => l.iec) : 0;
  const iva = importa ? soma((l) => l.iva) : 0;
  if (!importa) {
    for (const l of linhas) { l.direitos = 0; l.iec = 0; l.iva = 0; l.total = l.emolumentos; }
    if (garantia) avisos.push("Direitos, IEC e IVA ficam suspensos. O valor é mostrado como garantia de referência.");
    if (op.regime === "EX1") avisos.push("Cálculo para mercadoria nacional. A mercadoria nacionalizada paga direitos de exportação (IPP, art. 73.º).");
  }
  if (ano !== ANO_TAXA_MINIMA) avisos.push(`Confirme as regras aduaneiras do Orçamento de ${ano}: a taxa mínima de 5% foi fixada só para ${ANO_TAXA_MINIMA}.`);
  const aPagar = arredondar(direitos + iec + emolumentos + iva);
  const artigos = linhas.map((l) => resolverCodigo(l.codigo)!);
  return {
    operacao: op, linhas,
    totais: { valorFactura: arredondar(factura), frete, seguro, valorAduaneiro, direitos, iec, emolumentos, iva, aPagar, garantia, custoTotal: arredondar(valorAduaneiro + aPagar + op.outrasDespesas) },
    completo: !!cambio && factura > 0 && !faltaTaxa,
    avisos: [...new Set(avisos)],
    documentos: documentosExigidos({ regime: op.regime, via: op.via, artigos, valorUsd: op.moeda === "USD" ? factura : null }),
    prazo: prazoDeclaracao(op.via, artigos),
  };
}
