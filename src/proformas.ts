import { randomBytes } from "node:crypto";
import { agora, correr, id, um, varios, type Valor } from "./db.ts";
import type { Documento } from "./documentos/modelo.ts";
import { calcularHonorarios } from "./honorarios.ts";
import type { Alerta, Processo } from "./processos.ts";
import { arredondar, kz, numero } from "./texto.ts";

export const tiposLinha = ["honorarios", "licenciamento", "imposicoes", "despesa", "servico"] as const;
export type LinhaProforma = { tipo: (typeof tiposLinha)[number]; descricao: string; quantidade: number; preco: number; iva: number };
export const estadosProforma = ["rascunho", "enviada", "aceite", "recusada", "paga", "anulada"] as const;
export type EstadoProforma = (typeof estadosProforma)[number];

/** Passagens permitidas. A aceitação e a recusa também podem vir do cliente, pela ligação pública. */
const passagens: Record<EstadoProforma, EstadoProforma[]> = {
  rascunho: ["enviada", "anulada"], enviada: ["aceite", "recusada", "paga", "anulada"], aceite: ["paga", "anulada"], recusada: ["anulada"], paga: [], anulada: [],
};
export const podePassar = (de: EstadoProforma, para: EstadoProforma) => passagens[de].includes(para);

type Registo = {
  id: string; org_id: string; processo_id: string | null; cliente_id: string | null; numero: string; estado: EstadoProforma; linhas: string; notas: string; total: number; token: string; criado_em: string;
  enviada_em: string | null; vence_em: string | null; respondida_em: string | null; respondida_por: string | null; paga_em: string | null; cliente_nome: string | null; cliente_nif: string | null; cliente_endereco: string | null; processo_ref: string | null; processo_titulo: string | null;
};
export type Proforma = Omit<Registo, "linhas" | "org_id"> & { linhas: LinhaProforma[]; totais: ReturnType<typeof somar>; emAtraso: boolean };

export function somar(linhas: LinhaProforma[]) {
  const base = arredondar(linhas.reduce((s, l) => s + l.quantidade * l.preco, 0));
  const iva = arredondar(linhas.reduce((s, l) => s + arredondar((l.quantidade * l.preco * l.iva) / 100), 0));
  return { base, iva, total: arredondar(base + iva) };
}

const SELECT = `SELECT f.*, c.nome AS cliente_nome, c.nif AS cliente_nif, c.endereco AS cliente_endereco, p.referencia AS processo_ref, p.titulo AS processo_titulo
  FROM proformas f LEFT JOIN clientes c ON c.id = f.cliente_id LEFT JOIN processos p ON p.id = f.processo_id`;
function montar({ org_id: _, ...r }: Registo): Proforma {
  const linhas = JSON.parse(r.linhas) as LinhaProforma[];
  return { ...r, linhas, totais: somar(linhas), emAtraso: (r.estado === "enviada" || r.estado === "aceite") && !!r.vence_em && r.vence_em < agora() };
}
export const listarProformas = async (org: string) => (await varios<Registo>(`${SELECT} WHERE f.org_id = ? ORDER BY f.criado_em DESC, f.numero DESC`, org)).map(montar);
export const obterProforma = async (org: string, pid: string) => { const r = await um<Registo>(`${SELECT} WHERE f.org_id = ? AND f.id = ?`, org, pid); return r && montar(r); };
/** Pela ligação enviada ao cliente. Rascunhos e anuladas não são públicos. */
export async function obterPublica(token: string) {
  const r = await um<Registo & { org_nome: string; org_nif: string; org_endereco: string; cedula: string }>(
    `SELECT x.*, o.nome AS org_nome, o.nif AS org_nif, o.endereco AS org_endereco, o.cedula FROM (${SELECT}) x JOIN organizacoes o ON o.id = x.org_id WHERE x.token = ? AND x.estado NOT IN ('rascunho','anulada')`, token);
  if (!r) return undefined;
  const { org_nome, org_nif, org_endereco, cedula, ...resto } = r;
  return { org: r.org_id, emissor: { nome: org_nome, nif: org_nif, endereco: org_endereco, cedula }, proforma: montar(resto) };
}

export type NovaProforma = { processo_id?: string | null; cliente_id?: string | null; linhas: LinhaProforma[]; notas?: string; vence_em?: string | null };
export function comandoCriar(org: string, d: NovaProforma, extra: Partial<Pick<Registo, "estado" | "criado_em" | "enviada_em" | "respondida_em" | "respondida_por" | "paga_em">> = {}): { id: string; comando: [string, ...Valor[]] } {
  const novo = id(), quando = extra.criado_em ?? agora(), prefixo = `PP ${quando.slice(0, 4)}/`;
  return { id: novo, comando: [
    `INSERT INTO proformas VALUES (?,?,?,?,(SELECT ? || printf('%04d', COALESCE(MAX(CAST(substr(numero, 9) AS INTEGER)), 0) + 1) FROM proformas WHERE org_id = ? AND numero LIKE ?),?,?,?,?,?,?,?,?,?,?,?)`,
    novo, org, d.processo_id ?? null, d.cliente_id ?? null, prefixo, org, `${prefixo}%`, extra.estado ?? "rascunho", JSON.stringify(d.linhas), d.notas ?? "", somar(d.linhas).total, randomBytes(24).toString("base64url"),
    quando, extra.enviada_em ?? null, d.vence_em ?? null, extra.respondida_em ?? null, extra.respondida_por ?? null, extra.paga_em ?? null] };
}
export const editarProforma = (org: string, pid: string, d: NovaProforma) =>
  correr("UPDATE proformas SET cliente_id = ?, linhas = ?, notas = ?, vence_em = ?, total = ? WHERE id = ? AND org_id = ? AND estado = 'rascunho'", d.cliente_id ?? null, JSON.stringify(d.linhas), d.notas ?? "", d.vence_em ?? null, somar(d.linhas).total, pid, org);

/** Muda o estado só se ninguém o tiver mudado entretanto. */
export function mudarEstado(org: string, pid: string, de: EstadoProforma, para: EstadoProforma, por = "") {
  const t = agora();
  const extra: Record<string, Valor> = para === "enviada" ? { enviada_em: t } : para === "aceite" || para === "recusada" ? { respondida_em: t, respondida_por: por } : para === "paga" ? { paga_em: t } : {};
  const nomes = Object.keys(extra);
  return correr(`UPDATE proformas SET estado = ?${nomes.map((n) => `, ${n} = ?`).join("")} WHERE id = ? AND org_id = ? AND estado = ?`, para, ...Object.values(extra), pid, org, de);
}

/** Linhas propostas para um processo: honorário mínimo da CDOA, licenciamento e imposições a reembolsar. */
export function sugerir(p: Processo): { linhas: LinhaProforma[]; honorarios: ReturnType<typeof calcularHonorarios> } {
  const h = calcularHonorarios(p.simulacao);
  const linhas: LinhaProforma[] = [{ tipo: "honorarios", descricao: `Honorários do despacho ${p.referencia}`, quantidade: 1, preco: h.minimo, iva: 14 }];
  if (p.simulacao.documentos.some((d) => d.chave === "licenca" && d.obrigatorio)) linhas.push({ tipo: "licenciamento", descricao: "Tratamento do licenciamento", quantidade: 1, preco: h.licenciamento, iva: 14 });
  if (p.simulacao.totais.aPagar > 0) linhas.push({ tipo: "imposicoes", descricao: "Direitos e demais imposições, pagos à AGT por conta do cliente", quantidade: 1, preco: p.simulacao.totais.aPagar, iva: 0 });
  return { linhas, honorarios: h };
}

export const AVISO_PROFORMA = "Factura proforma. Não serve de factura nem de recibo. A factura oficial é emitida em programa certificado pela AGT.";

export function documentoProforma(f: Proforma, emissor: { nome: string; nif: string; endereco: string; cedula: string }): Documento {
  const dia = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-PT", { timeZone: "Africa/Luanda" }) : "");
  const campo = (nome: string, valor?: string | null) => ({ nome, valor: valor || "Por preencher", falta: !valor });
  return {
    titulo: "Factura proforma", subtitulo: f.processo_ref ? `Processo ${f.processo_ref}` : "Serviços de despacho aduaneiro", referencia: f.numero, data: dia(f.criado_em), aviso: AVISO_PROFORMA,
    blocos: [
      { tipo: "campos", titulo: "Emissor", campos: [campo("Nome", emissor.nome), campo("NIF", emissor.nif), campo("Endereço", emissor.endereco), campo("Cédula de despachante", emissor.cedula)] },
      { tipo: "campos", titulo: "Cliente", campos: [campo("Nome", f.cliente_nome), campo("NIF", f.cliente_nif), campo("Endereço", f.cliente_endereco), campo("Válida até", dia(f.vence_em))] },
      { tipo: "tabela", titulo: "Serviços e encargos", colunas: ["Descrição", "Qtd.", "Preço (Kz)", "IVA", "Total (Kz)"], larguras: [46, 8, 18, 8, 20], numericas: [1, 2, 3, 4], linhas: f.linhas.map((l) => [l.descricao, numero(l.quantidade, l.quantidade % 1 ? 2 : 0), numero(l.preco), `${l.iva}%`, numero(l.quantidade * l.preco)]) },
      { tipo: "campos", titulo: "Totais", campos: [campo("Subtotal", kz(f.totais.base)), campo("IVA", kz(f.totais.iva)), campo("Total", kz(f.totais.total))] },
      ...(f.notas ? [{ tipo: "texto" as const, titulo: "Notas", paragrafos: [f.notas] }] : []),
      ...(f.respondida_em ? [{ tipo: "texto" as const, titulo: f.estado === "recusada" ? "Recusa" : "Aceitação", paragrafos: [`${f.estado === "recusada" ? "Recusada" : "Aceite"} por ${f.respondida_por || "cliente"} em ${dia(f.respondida_em)}.`] }] : []),
    ],
  };
}

export function alertasProformas(fs: Proforma[]): Alerta[] {
  const r: Alerta[] = [];
  for (const f of fs) {
    const base = { processo_id: f.processo_id ?? "", referencia: f.numero, ligacao: `/dashboard/facturacao/${f.id}` };
    const quem = f.cliente_nome ?? "Sem cliente";
    if (f.emAtraso) r.push({ ...base, id: `${f.id}-atraso`, nivel: "urgente", titulo: "Proforma fora de prazo", texto: `${quem}: ${kz(f.total)} por receber.` });
    else if (f.estado === "aceite") r.push({ ...base, id: `${f.id}-aceite`, nivel: "aviso", titulo: "Proforma aceite pelo cliente", texto: `${quem}: pode avançar e registar o pagamento de ${kz(f.total)}.` });
    else if (f.estado === "recusada") r.push({ ...base, id: `${f.id}-recusada`, nivel: "aviso", titulo: "Proforma recusada", texto: `${quem}: reveja os valores e envie outra.` });
  }
  return r;
}
export const resumoProformas = (fs: Proforma[]) => {
  const s = (f: (x: Proforma) => boolean) => arredondar(fs.filter(f).reduce((t, x) => t + x.total, 0));
  return { porReceber: s((f) => f.estado === "enviada" || f.estado === "aceite"), recebido: s((f) => f.estado === "paga"), emAtraso: s((f) => f.emAtraso), aguardam: fs.filter((f) => f.estado === "enviada").length, aceites: fs.filter((f) => f.estado === "aceite").length };
};
