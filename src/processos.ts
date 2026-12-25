import { comandosAprender } from "./assistente/memoria.ts";
import { calcular, type Operacao, type Simulacao, type TaxasConfirmadas } from "./calculo.ts";
import { agora, id, lote, um, varios, type Comando, type Valor } from "./db.ts";

export const estados = ["rascunho", "documentacao", "submetido", "verificacao", "pagamento", "concluido"] as const;
export type Estado = (typeof estados)[number];
export const nomeEstado: Record<Estado, string> = { rascunho: "Rascunho", documentacao: "Documentação", submetido: "Submetido", verificacao: "Verificação", pagamento: "Pagamento", concluido: "Desalfandegado" };
export const canais = ["verde", "amarelo", "vermelho", "azul"] as const;

type Linha = {
  id: string; org_id: string; referencia: string; titulo: string; cliente_id: string | null; cliente_nome: string | null; estado: Estado; canal: string | null;
  chegada: string | null; fornecedor: string; transporte: string; recebidos: string; operacao: string; simulacao: string; criado_em: string; atualizado_em: string;
};
export type Processo = Omit<Linha, "transporte" | "recebidos" | "operacao" | "simulacao" | "org_id"> & {
  transporte: Record<string, string>; recebidos: string[]; operacao: Operacao; simulacao: Simulacao; limite: string | null; documentosEmFalta: number;
};

const SELECT = "SELECT p.*, c.nome AS cliente_nome FROM processos p LEFT JOIN clientes c ON c.id = p.cliente_id";
function montar({ org_id: _, ...l }: Linha): Processo {
  const simulacao = JSON.parse(l.simulacao) as Simulacao;
  const recebidos = JSON.parse(l.recebidos) as string[];
  return {
    ...l, simulacao, recebidos, transporte: JSON.parse(l.transporte), operacao: JSON.parse(l.operacao),
    limite: l.chegada ? new Date(new Date(l.chegada).getTime() + simulacao.prazo.horas * 3600_000).toISOString() : null,
    documentosEmFalta: simulacao.documentos.filter((d) => d.obrigatorio && !recebidos.includes(d.chave)).length,
  };
}

export const taxasDaOrg = async (org: string): Promise<TaxasConfirmadas> =>
  Object.fromEntries((await varios<{ codigo: string; direitos: number | null; iec: number | null }>("SELECT codigo, direitos, iec FROM taxas WHERE org_id = ?", org)).map((t) => [t.codigo, { direitos: t.direitos, iec: t.iec }]));

export const listar = async (org: string) => (await varios<Linha>(`${SELECT} WHERE p.org_id = ? ORDER BY p.atualizado_em DESC`, org)).map(montar);
export const obter = async (org: string, pid: string) => { const l = await um<Linha>(`${SELECT} WHERE p.org_id = ? AND p.id = ?`, org, pid); return l && montar(l); };
export const eventosDe = (pid: string) => varios<{ id: number; texto: string; criado_em: string }>("SELECT id, texto, criado_em FROM eventos WHERE processo_id = ? ORDER BY id DESC", pid);
export const evento = (pid: string, texto: string, quando = agora()): Comando => ["INSERT INTO eventos (processo_id, texto, criado_em) VALUES (?, ?, ?)", pid, texto, quando];

export type NovoProcesso = { titulo: string; cliente_id?: string | null; chegada?: string | null; fornecedor?: string; transporte?: Record<string, string>; operacao: Operacao };
type Extra = { criado?: string; estado?: Estado; canal?: string | null; recebidos?: string[] };
/** Comandos que criam um processo. A referência sai do próprio INSERT, para dois pedidos simultâneos não receberem o mesmo número. */
export function comandosCriar(org: string, d: NovoProcesso, taxas: TaxasConfirmadas, extra: Extra = {}): { id: string; comandos: Comando[] } {
  const pid = id();
  const quando = extra.criado ?? agora();
  const prefixo = `ADU-${quando.slice(0, 4)}-`;
  return { id: pid, comandos: [
    [`INSERT INTO processos VALUES (?,?,(SELECT ? || quatro(COALESCE(MAX(CAST(substr(referencia, 10) AS INTEGER)), 0) + 1) FROM processos WHERE org_id = ? AND referencia LIKE ?),?,?,?,?,?,?,?,?,?,?,?,?)`,
      pid, org, prefixo, org, `${prefixo}%`, d.titulo, d.cliente_id ?? null, extra.estado ?? "rascunho", extra.canal ?? null, d.chegada ?? null, d.fornecedor ?? "",
      JSON.stringify(d.transporte ?? {}), JSON.stringify(extra.recebidos ?? []), JSON.stringify(d.operacao), JSON.stringify(calcular(d.operacao, taxas)), quando, quando],
    evento(pid, "Processo criado", quando),
  ] };
}
export async function criar(org: string, d: NovoProcesso) {
  const { id: pid, comandos } = comandosCriar(org, d, await taxasDaOrg(org));
  await lote([...comandos, ...comandosAprender(org, d.operacao.itens)]);
  return pid;
}

export async function atualizar(org: string, p: Processo, m: Partial<NovoProcesso> & { estado?: Estado; canal?: string | null; recebidos?: string[] }) {
  const campos: Array<[string, Valor]> = [];
  const notas: string[] = [];
  if (m.titulo !== undefined) campos.push(["titulo", m.titulo]);
  if (m.cliente_id !== undefined) campos.push(["cliente_id", m.cliente_id]);
  if (m.fornecedor !== undefined) campos.push(["fornecedor", m.fornecedor]);
  if (m.transporte) campos.push(["transporte", JSON.stringify({ ...p.transporte, ...m.transporte })]);
  if (m.chegada !== undefined && m.chegada !== p.chegada) { campos.push(["chegada", m.chegada]); notas.push(m.chegada ? `Chegada registada: ${new Date(m.chegada).toLocaleDateString("pt-PT", { timeZone: "Africa/Luanda" })}` : "Data de chegada removida"); }
  if (m.estado && m.estado !== p.estado) { campos.push(["estado", m.estado]); notas.push(`Estado: ${nomeEstado[m.estado]}`); }
  if (m.canal !== undefined && m.canal !== p.canal) { campos.push(["canal", m.canal]); if (m.canal) notas.push(`Canal ${m.canal} atribuído`); }
  if (m.recebidos) {
    campos.push(["recebidos", JSON.stringify(m.recebidos)]);
    const nome = (k: string) => p.simulacao.documentos.find((d) => d.chave === k)?.nome ?? k;
    for (const k of m.recebidos) if (!p.recebidos.includes(k)) notas.push(`Recebido: ${nome(k)}`);
    for (const k of p.recebidos) if (!m.recebidos.includes(k)) notas.push(`Marcado em falta: ${nome(k)}`);
  }
  if (m.operacao) {
    campos.push(["operacao", JSON.stringify(m.operacao)], ["simulacao", JSON.stringify(calcular(m.operacao, await taxasDaOrg(org)))]);
    notas.push("Cálculo actualizado");
  }
  campos.push(["atualizado_em", agora()]);
  await lote([
    [`UPDATE processos SET ${campos.map(([c]) => `${c} = ?`).join(", ")} WHERE id = ? AND org_id = ?`, ...campos.map(([, v]) => v), p.id, org],
    ...notas.map((n) => evento(p.id, n)),
    ...(m.operacao ? comandosAprender(org, m.operacao.itens) : []),
  ]);
}

export type Alerta = { id: string; nivel: "urgente" | "aviso" | "info"; titulo: string; texto: string; processo_id: string; referencia: string; ligacao: string; lido?: boolean };
/** Validade da licença até à cativação no banco (Decreto Presidencial n.º 126/20, art. 29.º). */
const DIAS_LICENCA = 120;
export function alertas(processos: Processo[], hoje = new Date()): Alerta[] {
  const r: Alerta[] = [];
  for (const p of processos) {
    if (p.estado === "concluido") continue;
    const junta = (tipo: string, nivel: Alerta["nivel"], titulo: string, texto: string) => r.push({ id: `${p.id}-${tipo}-${nivel}`, nivel, titulo, texto, processo_id: p.id, referencia: p.referencia, ligacao: `/dashboard/imports/${p.id}` });
    if (p.limite && ["rascunho", "documentacao"].includes(p.estado)) {
      const dias = Math.ceil((new Date(p.limite).getTime() - hoje.getTime()) / 864e5);
      if (dias < 0) junta("prazo", "urgente", "Prazo de declaração ultrapassado", `${p.titulo}: terminou há ${-dias} ${dias === -1 ? "dia" : "dias"}.`);
      else if (dias <= 10) junta("prazo", dias <= 3 ? "urgente" : "aviso", dias === 0 ? "O prazo termina hoje" : `Faltam ${dias} ${dias === 1 ? "dia" : "dias"} para declarar`, `${p.titulo}. ${p.simulacao.prazo.motivo}.`);
    }
    if (p.transporte.licencaEm && ["rascunho", "documentacao"].includes(p.estado)) {
      const dias = Math.ceil((new Date(p.transporte.licencaEm).getTime() + DIAS_LICENCA * 864e5 - hoje.getTime()) / 864e5);
      if (dias < 0) junta("licenca", "urgente", "Licença caducada", `${p.titulo}: passaram os ${DIAS_LICENCA} dias de validade.`);
      else if (dias <= 20) junta("licenca", "aviso", `Licença termina em ${dias} ${dias === 1 ? "dia" : "dias"}`, `${p.titulo}: confirme a cativação no banco.`);
    }
    if (p.simulacao.linhas.some((l) => l.restricoes.some((x) => x.nivel === "proibida"))) junta("proibida", "urgente", "Mercadoria de importação proibida", `${p.titulo}: reveja os códigos.`);
    if (p.documentosEmFalta && p.estado !== "rascunho") junta("docs", "aviso", `${p.documentosEmFalta} ${p.documentosEmFalta === 1 ? "documento em falta" : "documentos em falta"}`, p.titulo);
    if (!p.simulacao.completo) junta("taxas", "info", "Cálculo incompleto", `${p.titulo}: há taxas, câmbio ou valores por confirmar.`);
  }
  return ordenarAlertas(r);
}
const ordem = { urgente: 0, aviso: 1, info: 2 };
export const ordenarAlertas = (r: Alerta[]) => r.sort((a, b) => ordem[a.nivel] - ordem[b.nivel]);

export async function painel(org: string, extras: Alerta[] = [], hoje = new Date()) {
  const ps = await listar(org);
  const meses = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - 11 + i, 1)).toISOString().slice(0, 7))
    .map((mes) => { const d = ps.filter((p) => p.criado_em.startsWith(mes)); return { mes, valor: d.reduce((s, p) => s + p.simulacao.totais.valorAduaneiro, 0), imposicoes: d.reduce((s, p) => s + p.simulacao.totais.aPagar, 0), processos: d.length }; });
  const periodo = ps.filter((p) => p.criado_em.slice(0, 7) >= meses[0].mes);
  const soma = (f: (p: Processo) => number) => periodo.reduce((s, p) => s + f(p), 0);
  const agrupar = (f: (p: Processo) => Array<[string, number]>) => { const m = new Map<string, number>(); for (const p of periodo) for (const [k, v] of f(p)) m.set(k, (m.get(k) ?? 0) + v); return [...m].map(([chave, valor]) => ({ chave, valor })).sort((a, b) => b.valor - a.valor).slice(0, 6); };
  const avisos = ordenarAlertas([...alertas(ps, hoje), ...extras]);
  return {
    indicadores: {
      activos: ps.filter((p) => p.estado !== "concluido").length, concluidos: ps.filter((p) => p.estado === "concluido").length,
      valorAduaneiro: soma((p) => p.simulacao.totais.valorAduaneiro), imposicoes: soma((p) => p.simulacao.totais.aPagar),
      documentosEmFalta: ps.filter((p) => p.estado !== "concluido").reduce((s, p) => s + p.documentosEmFalta, 0), urgentes: avisos.filter((a) => a.nivel === "urgente").length,
    },
    meses,
    composicao: { direitos: soma((p) => p.simulacao.totais.direitos), iva: soma((p) => p.simulacao.totais.iva), iec: soma((p) => p.simulacao.totais.iec), emolumentos: soma((p) => p.simulacao.totais.emolumentos) },
    estados: estados.map((e) => ({ estado: e, nome: nomeEstado[e], total: ps.filter((p) => p.estado === e).length })),
    mercadorias: agrupar((p) => p.simulacao.linhas.map((l) => [l.codigo, l.valorAduaneiro])),
    origens: agrupar((p) => [[p.operacao.origem ?? "??", p.simulacao.totais.valorAduaneiro]]),
    alertas: avisos.slice(0, 5),
    /** Prazos para declarar que ainda contam, do mais próximo ao mais distante. */
    prazos: ps.filter((p) => p.limite && ["rascunho", "documentacao"].includes(p.estado)).sort((a, b) => a.limite!.localeCompare(b.limite!)).slice(0, 5).map((p) => ({ id: p.id, referencia: p.referencia, titulo: p.titulo, chegada: p.chegada!, limite: p.limite!, documentosEmFalta: p.documentosEmFalta })),
    recentes: ps.slice(0, 5).map((p) => ({ id: p.id, referencia: p.referencia, titulo: p.titulo, cliente: p.cliente_nome, estado: p.estado, aPagar: p.simulacao.totais.aPagar, completo: p.simulacao.completo, limite: p.limite })),
  };
}
