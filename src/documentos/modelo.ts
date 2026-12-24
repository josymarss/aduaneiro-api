import type { Simulacao } from "../calculo.ts";
import { estancias, incoterms, paises, regimes, vias } from "../regras.ts";
import { kz, numero } from "../texto.ts";

export const tiposDocumento = {
  du: "Minuta do Documento Único (DU)",
  simulacao: "Simulação de custos aduaneiros",
  licenca: "Pedido de licenciamento",
  instrucoes: "Carta de instruções ao despachante",
  checklist: "Lista de documentos do processo",
} as const;
export type TipoDocumento = keyof typeof tiposDocumento;

export type Bloco =
  | { tipo: "campos"; titulo: string; campos: Array<{ casa?: string; nome: string; valor: string; falta?: boolean }> }
  | { tipo: "tabela"; titulo: string; colunas: string[]; larguras: number[]; linhas: string[][]; numericas?: number[] }
  | { tipo: "texto"; titulo?: string; paragrafos: string[] }
  | { tipo: "lista"; titulo: string; itens: Array<{ texto: string; nota?: string; feito?: boolean }> }
  | { tipo: "assinaturas"; nomes: string[] };
export type Documento = { titulo: string; subtitulo: string; referencia: string; data: string; aviso: string; blocos: Bloco[] };

export type Partes = {
  importador?: { nome?: string; nif?: string; endereco?: string };
  despachante?: { nome?: string; cedula?: string };
  fornecedor?: string;
  transporte?: { documento?: string; meio?: string; contentores?: string; volumes?: string; licenca?: string };
  recebidos?: string[];
};

const pct = (n: number | null) => (n === null ? "Por confirmar" : n === 0 ? "Livre" : `${numero(n, n % 1 ? 1 : 0)}%`);
const pctIva = (n: number) => (n === 0 ? "Isento" : `${n}%`);

export function construir(tipo: TipoDocumento, s: Simulacao, p: Partes, referencia: string, data: Date): Documento {
  const op = s.operacao;
  const regime = regimes.find((r) => r.codigo === op.regime)!;
  const via = vias.find((v) => v.codigo === op.via)!;
  const estancia = estancias.find((e) => e.codigo === op.estancia);
  const termo = incoterms.find((i) => i.codigo === op.incoterm)!;
  const campo = (nome: string, valor: string | undefined | null, casa?: string) => ({ casa, nome, valor: valor || "Por preencher", falta: !valor });
  const dinheiro = (n: number) => `${numero(n)} ${op.moeda}`;
  const pesoB = s.linhas.reduce((x, l) => x + l.pesoBruto, 0);
  const pesoL = s.linhas.reduce((x, l) => x + l.pesoLiquido, 0);
  const origem = op.origem ? `${op.origem} · ${paises[op.origem]}` : "";
  const base = { referencia, data: data.toLocaleDateString("pt-PT", { timeZone: "Africa/Luanda" }) };

  const imposicoes: Bloco = {
    tipo: "tabela", titulo: "Imposições por mercadoria",
    colunas: ["Código", "Valor aduaneiro (Kz)", "Direitos", "IEC", "Emol.", "IVA", "Total (Kz)"], larguras: [17, 21, 14, 14, 9, 9, 16], numericas: [1, 6],
    linhas: s.linhas.map((l) => [l.codigo, numero(l.valorAduaneiro), pct(l.taxas.direitos), l.taxas.iec === 0 ? "Não sujeito" : pct(l.taxas.iec), `${numero(l.taxas.emolumentos, l.taxas.emolumentos % 1 ? 1 : 0)}%`, pctIva(l.taxas.iva), numero(l.total)]),
  };
  const totais: Bloco = {
    tipo: "campos", titulo: "Totais em kwanzas",
    campos: [
      campo("Valor aduaneiro (CIF)", kz(s.totais.valorAduaneiro)), campo("Direitos de importação", kz(s.totais.direitos)), campo("Imposto Especial de Consumo", kz(s.totais.iec)),
      campo("Emolumentos gerais aduaneiros", kz(s.totais.emolumentos)), campo("IVA", kz(s.totais.iva)), campo("Total a pagar", kz(s.totais.aPagar)),
      ...(s.totais.garantia ? [campo("Garantia de referência", kz(s.totais.garantia))] : []),
    ],
  };
  const notas: Bloco[] = s.avisos.length ? [{ tipo: "lista", titulo: "A confirmar antes de submeter", itens: s.avisos.map((texto) => ({ texto })) }] : [];
  const mercadorias: Bloco = {
    tipo: "tabela", titulo: "Mercadorias", colunas: ["N.º", "Descrição", "Código pautal", "Quantidade", `Valor (${op.moeda})`], larguras: [6, 44, 17, 16, 17], numericas: [4],
    linhas: s.linhas.map((l, i) => [String(i + 1), l.descricao, l.codigo, `${numero(l.quantidade, l.quantidade % 1 ? 2 : 0)} ${l.unidade}`, numero(l.valor)]),
  };

  if (tipo === "du") {
    return {
      ...base, titulo: "Documento Único", subtitulo: `Minuta · ${regime.codigo} · ${regime.nome}`,
      aviso: "Minuta de trabalho. Não substitui a declaração oficial. Segue a numeração internacional das casas; confirme-a com o modelo do Decreto Executivo n.º 67/17 ao submeter no ASYCUDA World.",
      blocos: [
        { tipo: "campos", titulo: "Identificação", campos: [
          campo("Declaração / regime", `${regime.codigo} · ${regime.nome}`, "1"), campo("Expedidor / exportador", p.fornecedor, "2"),
          campo("Total de adições", String(s.linhas.length), "5"), campo("Total de volumes", p.transporte?.volumes, "6"),
          campo("Destinatário / importador", p.importador?.nome, "8"), campo("NIF do importador", p.importador?.nif, "8"),
          campo("Declarante / despachante", [p.despachante?.nome, p.despachante?.cedula && `cédula ${p.despachante.cedula}`].filter(Boolean).join(", "), "14"),
          campo("País de origem", origem, "16"), campo("País de destino", "AO · Angola", "17"),
        ] },
        { tipo: "campos", titulo: "Transporte e condições", campos: [
          campo("Identificação do meio de transporte", p.transporte?.meio, "18"), campo("Contentores", p.transporte?.contentores, "19"),
          campo("Condições de entrega", `${op.incoterm} · ${termo.nome}`, "20"), campo("Moeda e valor da factura", dinheiro(s.totais.valorFactura), "22"),
          campo("Taxa de câmbio", op.moeda === "AOA" ? "1" : op.cambio ? numero(op.cambio, 3) : "", "23"), campo("Modo de transporte", `${via.numero} · ${via.nome}`, "25"),
          campo("Estância aduaneira", estancia ? `${estancia.nome} (UN/LOCODE ${estancia.codigo})` : "", "29"), campo("Documento de transporte", p.transporte?.documento, "40"),
          campo("Número do licenciamento", p.transporte?.licenca || (s.documentos.some((d) => d.chave === "licenca" && !d.obrigatorio) ? "Dispensado: confirmar" : ""), "44"),
        ] },
        ...s.linhas.map((l, i): Bloco => ({ tipo: "campos", titulo: `Adição ${i + 1}: ${l.descricao}`, campos: [
          campo("Designação da mercadoria", l.descricaoPauta, "31"), campo("Código pautal", l.codigo + (l.nacional ? "" : " (confirmar 8 dígitos)"), "33"),
          campo("Massa bruta (kg)", l.pesoBruto ? numero(l.pesoBruto) : "", "35"), campo("Regime", regime.codigo, "37"), campo("Massa líquida (kg)", l.pesoLiquido ? numero(l.pesoLiquido) : "", "38"),
          campo("Unidades suplementares", `${numero(l.quantidade, l.quantidade % 1 ? 2 : 0)} ${l.unidade}`, "41"), campo("Preço do artigo", dinheiro(l.valor), "42"), campo("Valor estatístico (Kz)", numero(l.valorAduaneiro), "46"),
        ] })),
        { ...imposicoes, titulo: "Casa 47 · Cálculo das imposições" } as Bloco, totais,
        { tipo: "lista", titulo: "Casa 44 · Documentos juntos", itens: s.documentos.map((d) => ({ texto: d.nome, nota: d.entidade, feito: p.recebidos?.includes(d.chave) ?? false })) },
        ...notas, { tipo: "assinaturas", nomes: ["Declarante", "Importador"] },
      ],
    };
  }
  if (tipo === "licenca") {
    return {
      ...base, titulo: "Pedido de licenciamento", subtitulo: op.regime.startsWith("EX") ? "Exportação" : "Importação",
      aviso: "Minuta para preparar o pedido. O pedido oficial é submetido na plataforma SICOEX do Ministério do Comércio.",
      blocos: [
        { tipo: "campos", titulo: "Requerente", campos: [campo("Operador", p.importador?.nome), campo("NIF", p.importador?.nif), campo("Endereço", p.importador?.endereco)] },
        { tipo: "campos", titulo: "Operação", campos: [campo("Fornecedor", p.fornecedor), campo("País de origem", origem), campo("Estância", estancia?.nome), campo("Via", via.nome), campo("Incoterm", op.incoterm), campo("Valor", dinheiro(s.totais.valorFactura))] },
        mercadorias,
        { tipo: "lista", titulo: "Autorizações por obter", itens: s.documentos.filter((d) => d.chave.startsWith("aut-")).map((d) => ({ texto: d.nome, nota: `${d.entidade} · ${d.motivo}` })).concat(s.documentos.some((d) => d.chave.startsWith("aut-")) ? [] : [{ texto: "Nenhuma identificada para estes códigos.", nota: "Confirme com a entidade competente." }]) },
        { tipo: "assinaturas", nomes: ["Requerente"] },
      ],
    };
  }
  if (tipo === "instrucoes") {
    return {
      ...base, titulo: "Carta de instruções", subtitulo: "Ao despachante oficial", aviso: "Reveja os dados antes de assinar.",
      blocos: [
        { tipo: "texto", paragrafos: [
          `${p.importador?.nome || "O importador"}, NIF ${p.importador?.nif || "por preencher"}, encarrega ${p.despachante?.nome || "o despachante oficial"} de promover o despacho das mercadorias abaixo, no regime ${regime.codigo} (${regime.nome}), pela estância de ${estancia?.nome}.`,
          `Prazo para declarar: ${s.prazo.motivo}, a contar da chegada do meio de transporte.`,
        ] },
        mercadorias, totais,
        { tipo: "lista", titulo: "Documentos a entregar", itens: s.documentos.map((d) => ({ texto: d.nome, nota: d.entidade, feito: p.recebidos?.includes(d.chave) ?? false })) },
        { tipo: "assinaturas", nomes: ["Importador", "Despachante oficial"] },
      ],
    };
  }
  if (tipo === "checklist") {
    return {
      ...base, titulo: "Lista de documentos", subtitulo: `${regime.codigo} · ${via.nome} · ${estancia?.nome}`, aviso: "As exigências podem variar com a mercadoria. Confirme com o despachante.",
      blocos: [
        { tipo: "lista", titulo: "Documentos do processo", itens: s.documentos.map((d) => ({ texto: `${d.nome}${d.obrigatorio ? "" : " (se aplicável)"}`, nota: `${d.entidade}. ${d.motivo}`, feito: p.recebidos?.includes(d.chave) ?? false })) },
        { tipo: "texto", titulo: "Prazo", paragrafos: [`${s.prazo.motivo}, a contar da chegada.`] }, mercadorias,
      ],
    };
  }
  return {
    ...base, titulo: "Simulação de custos", subtitulo: `${regime.codigo} · ${regime.nome}`,
    aviso: "Estimativa sem valor oficial. A liquidação é feita pela AGT com as taxas e o câmbio em vigor.",
    blocos: [
      { tipo: "campos", titulo: "Operação", campos: [campo("Cliente", p.importador?.nome), campo("Origem", origem), campo("Estância", estancia?.nome), campo("Incoterm", `${op.incoterm} · ${termo.nome}`), campo("Câmbio", op.moeda === "AOA" ? "Factura em kwanzas" : op.cambio ? `1 ${op.moeda} = ${numero(op.cambio, 3)} Kz` : ""), campo("Factura", dinheiro(s.totais.valorFactura)), campo("Frete somado", dinheiro(s.totais.frete)), campo("Seguro somado", dinheiro(s.totais.seguro))] },
      mercadorias, imposicoes, totais, { tipo: "campos", titulo: "Custo total da importação", campos: [campo("Mercadoria, frete, seguro, imposições e despesas", kz(s.totais.custoTotal))] }, ...notas,
    ],
  };
}
