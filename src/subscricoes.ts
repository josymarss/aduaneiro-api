import { agora, id, lote, um, varios } from "./db.ts";
import { ePlano, planos, type Plano } from "./planos.ts";
import type { Alerta } from "./processos.ts";

/** Subscrição paga por Multicaixa Express: o cliente envia o comprovativo e a equipa confirma. Nada se cobra aqui. */
export const planosPagos = ["despachante", "empresa"] as const;
export type EstadoPagamento = "pendente" | "confirmado" | "recusado";
export type Pagamento = { id: string; plano: Plano; valor: number; estado: EstadoPagamento; motivo: string; ficheiro: string; criado_em: string; decidido_em: string | null };

/** Para onde se paga. Sem número definido, a página não aceita comprovativos. */
export const destinoPagamento = () => {
  const { PAGAMENTO_EXPRESS: numero, PAGAMENTO_TITULAR: titular, PAGAMENTO_IBAN: iban } = process.env;
  return numero && titular ? { numero, titular, iban: iban || null } : null;
};

export async function planoActivo(org: string): Promise<{ plano: Plano; ate: string | null }> {
  const l = await um<{ plano: string; ate: string | null }>("SELECT plano, ate FROM planos_org WHERE org_id = ?", org);
  return l && ePlano(l.plano) && (!l.ate || l.ate > agora()) ? { plano: l.plano, ate: l.ate } : { plano: "iniciante", ate: null };
}
const CAMPOS = "g.id, g.plano, g.valor, g.estado, g.motivo, g.ficheiro, g.criado_em, g.decidido_em";
export const pagamentosDe = (org: string) => varios<Pagamento>(`SELECT ${CAMPOS} FROM pagamentos g WHERE g.org_id = ? ORDER BY g.criado_em DESC LIMIT 24`, org);
export const paraEquipa = () => varios<Pagamento & { empresa: string; nome: string; email: string }>(
  `SELECT ${CAMPOS}, o.nome AS empresa, u.nome, u.email FROM pagamentos g JOIN organizacoes o ON o.id = g.org_id JOIN utilizadores u ON u.id = g.utilizador_id
   ORDER BY CASE WHEN g.estado = 'pendente' THEN 0 ELSE 1 END, g.criado_em DESC LIMIT 100`);
export const ficheiroDe = (pagamento: string) => um<{ org_id: string; tipo: string; dados: string }>("SELECT org_id, tipo, dados FROM pagamentos WHERE id = ?", pagamento);

/** Devolve `null` se já houver um comprovativo à espera de resposta. */
export async function pedir(org: string, utilizador: string, plano: (typeof planosPagos)[number], f: { nome: string; tipo: string; dados: Buffer }) {
  const novo = id();
  // A condição vai no próprio INSERT, para dois envios ao mesmo tempo não criarem dois pedidos.
  await lote([[`INSERT INTO pagamentos (id, org_id, utilizador_id, plano, valor, estado, motivo, ficheiro, tipo, dados, criado_em)
    SELECT id_novo, id, ?, ?, ?, 'pendente', '', ?, ?, ?, ? FROM (SELECT CAST(? AS TEXT) AS id_novo, id FROM organizacoes WHERE id = ?) o
    WHERE NOT EXISTS (SELECT 1 FROM pagamentos WHERE org_id = ? AND estado = 'pendente')`,
    utilizador, plano, planos[plano].preco, f.nome.slice(0, 160), f.tipo, f.dados.toString("base64"), agora(), novo, org, org]]);
  return (await um("SELECT id FROM pagamentos WHERE id = ?", novo)) ? novo : null;
}

const maisUmMes = (de: Date) => { const d = new Date(de), dia = d.getUTCDate(); d.setUTCMonth(d.getUTCMonth() + 1); if (d.getUTCDate() !== dia) d.setUTCDate(0); return d.toISOString(); };
/** Confirma ou recusa. Devolve `false` se outra pessoa já tiver decidido. */
export async function decidir(pagamento: string, por: string, aceitar: boolean, motivo: string): Promise<boolean> {
  const g = await um<{ org_id: string; plano: Plano; estado: string }>("SELECT org_id, plano, estado FROM pagamentos WHERE id = ?", pagamento);
  if (!g || g.estado !== "pendente") return false;
  const actual = await planoActivo(g.org_id), quando = agora();
  // Renovar o mesmo plano antes do fim acrescenta um mês; mudar de plano começa hoje.
  const ate = maisUmMes(new Date(actual.plano === g.plano && actual.ate ? actual.ate : quando));
  const decisao = id();
  await lote([
    ["UPDATE pagamentos SET estado = ?, motivo = ?, decidido_em = ?, decidido_por = ?, decisao = ? WHERE id = ? AND estado = 'pendente'", aceitar ? "confirmado" : "recusado", motivo, quando, por, decisao, pagamento],
    ...(aceitar ? [[`INSERT INTO planos_org (org_id, plano, desde, ate) SELECT org_id, plano, decidido_em, CAST(? AS TEXT) FROM pagamentos WHERE id = ? AND decisao = ?
      ON CONFLICT (org_id) DO UPDATE SET plano = excluded.plano, desde = excluded.desde, ate = excluded.ate`, ate, pagamento, decisao] as [string, ...string[]]] : []),
  ]);
  return !!(await um("SELECT id FROM pagamentos WHERE id = ? AND decisao = ?", pagamento, decisao));
}

export async function alertasSubscricao(org: string, equipa: boolean): Promise<Alerta[]> {
  const r: Alerta[] = [];
  const base = { processo_id: "", referencia: "", ligacao: "/dashboard/subscricao" };
  const g = (await pagamentosDe(org))[0];
  if (g?.decidido_em && Date.now() - new Date(g.decidido_em).getTime() < 15 * 864e5) r.push(g.estado === "confirmado"
    ? { ...base, id: `${g.id}-confirmado`, nivel: "info", titulo: "Pagamento confirmado", texto: `O plano ${planos[g.plano].nome} está activo.` }
    : { ...base, id: `${g.id}-recusado`, nivel: "aviso", titulo: "Comprovativo recusado", texto: g.motivo });
  const { plano, ate } = await planoActivo(org);
  if (ate) { const dias = Math.ceil((new Date(ate).getTime() - Date.now()) / 864e5); if (dias <= 5) r.push({ ...base, id: `plano-${ate.slice(0, 10)}`, nivel: "aviso", titulo: `O plano ${planos[plano].nome} termina em ${dias} ${dias === 1 ? "dia" : "dias"}`, texto: "Envie o comprovativo do próximo mês para continuar." }); }
  if (equipa) for (const p of (await paraEquipa()).filter((x) => x.estado === "pendente")) r.push({ ...base, id: `${p.id}-equipa`, nivel: "aviso", titulo: "Comprovativo por confirmar", texto: `${p.empresa}, plano ${planos[p.plano].nome}.`, ligacao: "/dashboard/equipa" });
  return r;
}
