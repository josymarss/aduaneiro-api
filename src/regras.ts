import type { Artigo } from "./pauta.ts";

/** Regimes do ASYCUDA World usados pela AGT. */
export const regimes = [
  { codigo: "IM4", nome: "Importação definitiva", base: "IPP, art. 58.º", nota: "Paga direitos, IEC, IVA e emolumentos de 2%." },
  { codigo: "IM5", nome: "Importação temporária", base: "IPP, arts. 63.º e 65.º", nota: "Paga emolumentos de 2% e presta garantia. Prazo de 12 meses, prorrogável uma vez." },
  { codigo: "IM6", nome: "Reimportação", base: "IPP, art. 71.º", nota: "Emolumento fixo de Kz 21.120 por despacho." },
  { codigo: "IM7", nome: "Armazenagem aduaneira", base: "IPP, arts. 97.º e 98.º", nota: "Direitos suspensos até 12 meses. Confirme os emolumentos com a AGT." },
  { codigo: "IM8", nome: "Trânsito aduaneiro", base: "Lei n.º 14/25, art. 29.º", nota: "Emolumento fixo de Kz 56.200 no trânsito internacional; exige garantia." },
  { codigo: "EX1", nome: "Exportação definitiva", base: "IPP, arts. 72.º e 73.º", nota: "Mercadoria nacional: isenta de direitos; emolumentos de 0,5%." },
  { codigo: "EX2", nome: "Exportação temporária", base: "IPP, art. 85.º", nota: "Emolumento fixo de Kz 21.120 por despacho; exige garantia." },
  { codigo: "EX3", nome: "Reexportação", base: "IPP, art. 89.º", nota: "Emolumento fixo de Kz 21.120 por declaração." },
] as const;
export type Regime = (typeof regimes)[number]["codigo"];
export const codigosRegime = regimes.map((r) => r.codigo) as [Regime, ...Regime[]];

/** Códigos UN/LOCODE. O código interno da estância no ASYCUDA é atribuído pela AGT. */
export const estancias = [
  { codigo: "AOLAD", nome: "Luanda", via: "maritima", cabinda: false },
  { codigo: "AOLOB", nome: "Lobito", via: "maritima", cabinda: false },
  { codigo: "AOMSZ", nome: "Namibe (Moçâmedes)", via: "maritima", cabinda: false },
  { codigo: "AOCAB", nome: "Cabinda", via: "maritima", cabinda: true },
  { codigo: "AOSZA", nome: "Soyo", via: "maritima", cabinda: false },
] as const;
export const codigosEstancia = estancias.map((e) => e.codigo) as [string, ...string[]];

/** UN/CEFACT Rec. 19 + prazos da AGT para declarar, contados da chegada. */
export const vias = [
  { codigo: "maritima", numero: "1", nome: "Marítima", documento: "Conhecimento de embarque (B/L)", prazoDias: 60 },
  { codigo: "aerea", numero: "4", nome: "Aérea", documento: "Carta de porte aéreo (AWB)", prazoDias: 30 },
  { codigo: "rodoviaria", numero: "3", nome: "Rodoviária", documento: "Carta de porte rodoviário (CRT)", prazoDias: 30 },
  { codigo: "ferroviaria", numero: "2", nome: "Ferroviária", documento: "Carta de porte ferroviária", prazoDias: 30 },
] as const;
export type Via = (typeof vias)[number]["codigo"];
export const codigosVia = vias.map((v) => v.codigo) as [Via, ...Via[]];

export const incoterms = [
  { codigo: "EXW", nome: "Na fábrica", frete: false, seguro: false },
  { codigo: "FCA", nome: "Franco transportador", frete: false, seguro: false },
  { codigo: "FAS", nome: "Franco ao longo do navio", frete: false, seguro: false },
  { codigo: "FOB", nome: "Franco a bordo", frete: false, seguro: false },
  { codigo: "CFR", nome: "Custo e frete", frete: true, seguro: false },
  { codigo: "CPT", nome: "Porte pago até", frete: true, seguro: false },
  { codigo: "CIF", nome: "Custo, seguro e frete", frete: true, seguro: true },
  { codigo: "CIP", nome: "Porte e seguro pagos até", frete: true, seguro: true },
  { codigo: "DAP", nome: "Entregue no local", frete: true, seguro: true },
  { codigo: "DDP", nome: "Entregue com direitos pagos", frete: true, seguro: true },
] as const;
export type Incoterm = (typeof incoterms)[number]["codigo"];
export const codigosIncoterm = incoterms.map((i) => i.codigo) as [Incoterm, ...Incoterm[]];

export const moedas = ["AOA", "USD", "EUR", "CNY", "GBP", "ZAR", "BRL", "AED", "NAD"] as const;
export type Moeda = (typeof moedas)[number];

export const paises: Record<string, string> = {
  AO: "Angola", ZA: "África do Sul", DE: "Alemanha", AR: "Argentina", BE: "Bélgica", BR: "Brasil", CV: "Cabo Verde", CA: "Canadá", CN: "China",
  CG: "Congo", CD: "RD Congo", KR: "Coreia do Sul", CI: "Costa do Marfim", EG: "Egipto", AE: "Emirados Árabes Unidos", ES: "Espanha", US: "Estados Unidos",
  FR: "França", GH: "Gana", NL: "Países Baixos", IN: "Índia", ID: "Indonésia", IT: "Itália", JP: "Japão", MY: "Malásia", MA: "Marrocos", MX: "México",
  MZ: "Moçambique", NA: "Namíbia", NG: "Nigéria", PK: "Paquistão", PL: "Polónia", PT: "Portugal", KE: "Quénia", GB: "Reino Unido", SG: "Singapura",
  CH: "Suíça", SE: "Suécia", TH: "Tailândia", TW: "Taiwan", TZ: "Tanzânia", TR: "Turquia", UY: "Uruguai", VN: "Vietname", ZM: "Zâmbia", ZW: "Zimbabwe",
};

const comeca = (c: string, ...p: string[]) => p.some((x) => c.startsWith(x));

export type TaxaIva = { taxa: number; motivo: string };

/** Código do IVA (Lei n.º 14/23), art. 19.º e Anexos I a V. A lei indica designações; o enquadramento por código é da aplicação. */
export function taxaIva(a: Pick<Artigo, "codigo" | "descricao">, cabinda: boolean): TaxaIva {
  const c = a.codigo;
  if (comeca(c, "27")) return { taxa: 0, motivo: "Isento: produtos petrolíferos (Código do IVA, Anexo V)" };
  if (comeca(c, "3001", "3002", "3003", "3004", "3005", "3006", "9018", "9019", "9021", "9022", "9402", "4014.10", "2207.10"))
    return { taxa: 0, motivo: "Isento: medicamentos e equipamento médico (Código do IVA, Anexo IV)" };
  if (cabinda) {
    const excluida = comeca(c, "2203", "2204", "2205", "2206", "2207", "2208", "2402", "7113", "7114", "7116", "8702", "8703", "8704", "9101", "9111", "9113", "9303", "9305", "9306");
    if (!excluida) return { taxa: 1, motivo: "Regime especial da Província de Cabinda (Código do IVA, art. 19.º, n.º 1, e))" };
    return { taxa: 14, motivo: "Taxa geral: mercadoria excluída do regime de Cabinda (Anexo III)" };
  }
  const reduzida5 = { taxa: 5, motivo: "Taxa reduzida: bens alimentares de amplo consumo (Código do IVA, Anexo I)" };
  const agricola5 = { taxa: 5, motivo: "Taxa reduzida: insumos agrícolas (Código do IVA, Anexo II)" };
  if (comeca(c, "0302", "0303", "0304", "0305", "0301")) return /tubar|caç[aã]o|salm[aã]o|salm[oõ]es|bacalhau/i.test(a.descricao) ? { taxa: 14, motivo: "Taxa geral: espécie excluída do Anexo I" } : reduzida5;
  if (comeca(c, "0207.2", "0207.5")) return { taxa: 14, motivo: "Taxa geral: peru e ganso excluídos do Anexo I" };
  if (comeca(c, "0401", "0402", "0403", "0404")) return /\bnatas?\b/i.test(a.descricao.replace(/^Leite e nata[^:]*:?/i, "")) ? { taxa: 14, motivo: "Taxa geral: natas excluídas do Anexo I" } : reduzida5;
  if (comeca(c, "1902.40")) return { taxa: 14, motivo: "Taxa geral: cuscuz excluído do Anexo I" };
  if (comeca(c, "0201", "0202", "0203", "0204", "0206", "0207", "0405", "0407", "07", "08", "0902", "10", "1101", "1102", "1103", "1507", "1508", "1511", "1512", "1513", "1514", "1515", "1516", "1517", "1701", "1702", "1902", "1904", "1905", "2201", "2501")) return reduzida5;
  if (comeca(c, "01", "0511.10", "0601", "0602", "1209", "2302", "2309", "31", "3808", "3917", "4011.70", "8201", "8432", "8433", "8435", "8436", "8701", "8902", "9507")) return agricola5;
  return { taxa: 14, motivo: "Taxa geral (Código do IVA, art. 19.º, n.º 1, a))" };
}

export type Restricao = { nivel: "proibida" | "restrita" | "atencao"; titulo: string; entidade: string; base: string };

const proibidas = new Set(
  "0206.21.00 0206.29.90 0206.49.00 0206.90.90 0207.13.40 0207.13.80 0207.13.90 0207.14.40 0207.14.80 0207.14.90 0207.26.40 0207.26.80 0207.26.90 0207.27.40 0207.27.80 0207.27.90 0207.44.40 0207.44.80 0207.44.90 0207.45.40 0207.45.80 0207.45.90 0207.54.40 0207.54.80 0207.54.90 0207.55.40 0207.55.80 0207.55.90 0207.60.17 0207.60.21 0207.60.23 0207.60.28 0207.60.91 0207.60.99 0303.91.00 0303.92.00 0303.99.00 0504.00.00 0505.90.00 0506.10.00 0506.90.00 0507.10.00 0507.90.00 0508.00.00 0510.00.00 0511.91.00 0511.99.00".split(" "),
);

export function restricoes(a: Pick<Artigo, "codigo" | "descricao">): Restricao[] {
  const c = a.codigo;
  const r: Restricao[] = [];
  const restrita = (titulo: string, entidade: string, ordem: string) => r.push({ nivel: "restrita", titulo, entidade, base: `IPP, art. 60.º, Quadro II, n.º ${ordem}` });
  if (proibidas.has(c)) r.push({ nivel: "proibida", titulo: "Importação proibida", entidade: "AGT", base: "IPP, art. 59.º, Quadro I" });
  if (comeca(c, "01", "02", "04", "05")) restrita("Autorização dos serviços de veterinária", "Serviços de veterinária (Agricultura)", "2");
  if (comeca(c, "03", "1604", "1605")) restrita("Autorização para peixe, crustáceos, moluscos e conservas", "Pescas e Recursos Marinhos", "4 e 29");
  if (comeca(c, "06", "07", "08", "1209")) restrita("Autorização fitossanitária para plantas, frutos e sementes", "Agricultura (serviços fitossanitários)", "5");
  if (comeca(c, "2523")) restrita("Autorização para cimentos hidráulicos", "Órgão competente da Indústria e Comércio", "8");
  if (comeca(c, "3002", "3003", "3004")) restrita("Autorização para medicamentos e especialidades farmacêuticas", "ARMED (Saúde)", "10 e 12");
  if (comeca(c, "36", "93")) restrita("Autorização para armas, munições e explosivos", "Ministério do Interior", "13, 19 e 20");
  if (comeca(c, "8806")) restrita("Autorização para drones", "Órgão de segurança competente", "22");
  if (comeca(c, "8544", "7614")) restrita("Autorização para cabos eléctricos", "IANORQ", "24");
  if (comeca(c, "3102.10", "3102.30", "2808", "2847", "2829")) restrita("Autorização para produtos tóxicos e inflamáveis", "Órgão competente de segurança", "23");
  if (comeca(c, "2710", "2711")) restrita("Autorização para produtos petrolíferos refinados", "Órgão regulador dos derivados do petróleo", "25");
  if (comeca(c, "8526", "8517.61", "8517.62", "8525.50", "8525.60")) restrita("Autorização para aparelhos radioeléctricos", "INACOM (Telecomunicações)", "32");
  if (comeca(c, "9504.30")) restrita("Autorização para equipamento de jogo", "Instituto de Supervisão de Jogos", "21");
  if (comeca(c, "8415", "8418")) r.push({ nivel: "atencao", titulo: "Confirme o gás refrigerante: HCFC e HFC carecem de autorização", entidade: "Ministério do Ambiente", base: "IPP, Quadro II (Protocolo de Montreal)" });
  if (comeca(c, "8702", "8703", "8704")) r.push({ nivel: "atencao", titulo: "Volante à direita é proibido; há limite de idade para usados", entidade: "AGT", base: "IPP, Quadro I, B, n.º 8, e legislação automóvel" });
  if (comeca(c, "8507")) r.push({ nivel: "atencao", titulo: "Pilhas e baterias usadas são de importação proibida", entidade: "AGT", base: "IPP, Quadro I, B, n.º 11" });
  if (comeca(c, "9018", "9402")) r.push({ nivel: "atencao", titulo: "Confirme a autorização para equipamento médico", entidade: "ARMED (Saúde)", base: "Regulamentação sanitária" });
  if (comeca(c, "4012.20")) r.push({ nivel: "atencao", titulo: "Pneus usados: confirme a proibição antes de embarcar", entidade: "AGT", base: "Legislação específica" });
  return r;
}

export type DocumentoExigido = { chave: string; nome: string; entidade: string; motivo: string; obrigatorio: boolean };

export function documentosExigidos(p: { regime: Regime; via: Via; artigos: Array<Pick<Artigo, "codigo" | "descricao">>; valorUsd?: number | null }): DocumentoExigido[] {
  const via = vias.find((v) => v.codigo === p.via)!;
  const importa = p.regime.startsWith("IM");
  const dispensada = p.valorUsd != null && p.valorUsd > 0 && p.valorUsd <= 5000;
  const docs: DocumentoExigido[] = [
    { chave: "factura", nome: "Factura comercial", entidade: "Fornecedor", motivo: "Sempre exigível (IPP, art. 18.º). A AGT pode pedir tradução para português.", obrigatorio: true },
    { chave: "transporte", nome: via.documento, entidade: "Transportador", motivo: "Comprova o transporte internacional.", obrigatorio: true },
    { chave: "packing", nome: "Lista de embalagem (packing list)", entidade: "Fornecedor", motivo: "Volumes, pesos e conteúdo de cada embalagem.", obrigatorio: true },
    { chave: "nif", nome: "NIF e registo de operador (REI/SICOEX)", entidade: "Ministério do Comércio", motivo: "Identificação do operador e acesso ao licenciamento.", obrigatorio: true },
    { chave: "licenca", nome: `Licença de ${importa ? "importação" : "exportação"}`, entidade: "Ministério do Comércio (SICOEX)", motivo: dispensada ? "Dispensada até USD 5.000 (Instrutivo n.º 8/2020 da AGT, n.º 4). Confirme se a mercadoria exige outra autorização." : "Número a indicar na casa 44 do DU. Válida 120 dias (Decreto Presidencial n.º 126/20, art. 29.º).", obrigatorio: (p.regime === "IM4" || p.regime === "EX1") && !dispensada },
  ];
  if (importa) docs.push({ chave: "origem", nome: "Certificado de origem", entidade: "Câmara de comércio do país de origem", motivo: "Prova da origem (IPP, art. 17.º).", obrigatorio: true });
  if (importa && p.via === "maritima") docs.push({ chave: "cnca", nome: "Certificado de embarque (CNCA/ARCCLA)", entidade: "Agente autorizado na origem", motivo: "Carga marítima para Angola. Obtém-se antes do embarque.", obrigatorio: true });
  if (["IM5", "IM8", "EX2"].includes(p.regime)) docs.push({ chave: "garantia", nome: "Garantia a favor da AGT", entidade: "Banco ou seguradora", motivo: "Cobre os direitos e imposições suspensos.", obrigatorio: true });
  const vistas = new Set<string>();
  for (const a of p.artigos) {
    for (const r of restricoes(a)) {
      if (r.nivel !== "restrita" || vistas.has(r.titulo)) continue;
      vistas.add(r.titulo);
      docs.push({ chave: `aut-${vistas.size}`, nome: r.titulo, entidade: r.entidade, motivo: r.base, obrigatorio: true });
    }
  }
  return docs;
}

/** Prazo da AGT para apresentar a declaração, em horas, contado da chegada. */
export function prazoDeclaracao(via: Via, artigos: Array<Pick<Artigo, "codigo">>): { horas: number; motivo: string } {
  if (artigos.some((a) => comeca(a.codigo, "01", "36", "93", "28", "29"))) return { horas: 48, motivo: "Animais vivos, químicos, explosivos ou armas: 48 horas" };
  if (artigos.some((a) => comeca(a.codigo, "02", "0302", "0303", "0304", "0401", "0406", "07", "08"))) return { horas: 13 * 24, motivo: "Mercadoria perecível: 13 dias" };
  const v = vias.find((x) => x.codigo === via)!;
  return { horas: v.prazoDias * 24, motivo: `Via ${v.nome.toLowerCase()}: ${v.prazoDias} dias` };
}
