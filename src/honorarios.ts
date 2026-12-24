import type { Simulacao } from "./calculo.ts";
import { arredondar } from "./texto.ts";

/** Tabela mínima da Câmara dos Despachantes Oficiais de Angola (Diário da República, III Série, n.º 116, de 26 de Junho de 2023). */
export const tabelaHonorarios = {
  base: "Tabela de Honorários da CDOA, DR III Série n.º 116, de 26/06/2023",
  minimo: 45_000,
  licenciamento: 35_000,
  urgenciaMaxima: 50,
} as const;

const comeca = (c: string, ...p: string[]) => p.some((x) => c.startsWith(x));

/** Percentagem mínima por mercadoria. A tabela usa designações; a ligação ao código pautal é da aplicação. */
export function taxaHonorarios(codigo: string): { taxa: number; categoria: string } {
  const c = codigo, cap = Number(c.slice(0, 2));
  if (cap === 1) return { taxa: 0.5, categoria: "Animais vivos" };
  if (cap === 31 || comeca(c, "1209", "0601", "0602")) return { taxa: 0.5, categoria: "Sementes e fertilizantes" };
  if (comeca(c, "2203", "2204", "2205", "2206", "2207", "2208")) return { taxa: 2, categoria: "Bebidas alcoólicas" };
  if (cap === 22) return { taxa: 1, categoria: "Outras bebidas" };
  if (cap === 24) return { taxa: 2, categoria: "Tabaco e cigarro" };
  if (cap <= 21) return { taxa: 1, categoria: "Alimentos" };
  if (cap === 30 || comeca(c, "9018", "9019", "9021", "9022", "9402")) return { taxa: 0.4, categoria: "Medicamentos e equipamento médico" };
  if (cap >= 61 && cap <= 64) return { taxa: 1, categoria: "Vestuário e calçado" };
  if (cap === 25 || (cap >= 68 && cap <= 70) || comeca(c, "7214", "7308")) return { taxa: 1, categoria: "Materiais de construção" };
  if (cap === 26 || cap === 28 || cap === 29 || cap === 47) return { taxa: 0.5, categoria: "Matérias-primas" };
  if (comeca(c, "8711", "8712")) return { taxa: 1, categoria: "Ciclos" };
  if (comeca(c, "8703")) return { taxa: 1, categoria: "Veículos ligeiros" };
  if (comeca(c, "8701", "8702", "8704", "8705")) return { taxa: 0.5, categoria: "Veículos pesados" };
  if (cap === 86 || (cap === 84 && !comeca(c, "8414.51", "8415", "8418", "8422.11", "8443", "8450", "8471")) || comeca(c, "8501", "8502", "8504")) return { taxa: 0.5, categoria: "Bens de equipamento" };
  return { taxa: 1, categoria: "Outros bens" };
}

export type SugestaoHonorarios = { linhas: Array<{ codigo: string; categoria: string; taxa: number; valor: number }>; minimo: number; licenciamento: number; urgenciaMaxima: number; base: string; nota: string };

/** Honorário mínimo de um processo, sobre o valor aduaneiro. */
export function calcularHonorarios(s: Simulacao): SugestaoHonorarios {
  const r = s.operacao.regime;
  // Capítulos II a V: taxa única por tipo de despacho. Entrada em armazém: menos 25% sobre a tabela de importação.
  const unica = r === "EX1" || r === "EX2" ? "Exportação" : r === "EX3" || r === "IM6" ? "Reimportação e reexportação" : r === "IM8" ? "Trânsito" : null;
  const factor = r === "IM7" ? 0.75 : 1;
  const linhas = s.linhas.map((l) => {
    const t = unica ? { taxa: 0.5, categoria: unica } : taxaHonorarios(l.codigo);
    return { codigo: l.codigo, ...t, valor: arredondar((l.valorAduaneiro * t.taxa * factor) / 100) };
  });
  const soma = arredondar(linhas.reduce((x, l) => x + l.valor, 0));
  return {
    linhas, minimo: Math.max(soma, tabelaHonorarios.minimo), licenciamento: tabelaHonorarios.licenciamento, urgenciaMaxima: tabelaHonorarios.urgenciaMaxima, base: tabelaHonorarios.base,
    nota: soma < tabelaHonorarios.minimo ? "Aplicado o mínimo de Kz 45.000 por despacho." : r === "IM7" ? "Com o desagravamento de 25% para entrada em armazém." : "",
  };
}
