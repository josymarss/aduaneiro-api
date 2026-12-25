import { agora, correr, um } from "./db.ts";

/** Validação do telefone por SMS, com o Twilio Verify. O código nunca passa pela nossa base de dados. */
const credenciais = () => { const { TWILIO_ACCOUNT_SID: conta, TWILIO_AUTH_TOKEN: token, TWILIO_VERIFY_SERVICE_SID: servico } = process.env; return conta && token && servico ? { conta, token, servico } : null; };
export const telefoneDisponivel = () => !!credenciais();

/** Só telemóveis de Angola: evita SMS caros para outros países. */
export function normalizarTelefone(bruto: string) {
  const n = bruto.replace(/[\s().-]/g, "").replace(/^(\+|00)?244/, "");
  return /^9\d{8}$/.test(n) ? `+244${n}` : null;
}

async function twilio(caminho: string, dados: Record<string, string>) {
  const c = credenciais()!;
  const r = await fetch(`https://verify.twilio.com/v2/Services/${c.servico}/${caminho}`, {
    method: "POST", body: new URLSearchParams(dados), signal: AbortSignal.timeout(15_000),
    headers: { authorization: `Basic ${Buffer.from(`${c.conta}:${c.token}`).toString("base64")}` },
  });
  const j = (await r.json().catch(() => ({}))) as { status?: string; code?: number };
  // 404 na confirmação: o código já foi usado, caducou ou esgotou as tentativas.
  if (!r.ok && r.status !== 404) { console.error("Twilio respondeu", r.status, j.code ?? ""); throw new Error("twilio"); }
  return j.status ?? "";
}

type Linha = { numero: string; verificado_em: string | null };
export const telefoneDe = (utilizador: string) => um<Linha>("SELECT numero, verificado_em FROM telefones WHERE utilizador_id = ?", utilizador);
const deOutro = (numero: string, utilizador: string) => um("SELECT 1 AS x FROM telefones WHERE numero = ? AND utilizador_id <> ? AND verificado_em IS NOT NULL", numero, utilizador);

export type Envio = "enviado" | "usado" | "limite" | "falhou";
export async function enviarCodigo(utilizador: string, numero: string): Promise<Envio> {
  if (await deOutro(numero, utilizador)) return "usado";
  const dia = agora().slice(0, 10);
  // Tecto diário para toda a aplicação: cada SMS custa dinheiro, mesmo sem confirmação.
  const total = await um<{ n: number | null }>("SELECT SUM(envios) AS n FROM telefones WHERE dia = ?", dia);
  if (Number(total?.n ?? 0) >= Number(process.env.TWILIO_MAX_DIA || 50)) return "limite";
  const reservado = await correr(
    `INSERT INTO telefones (utilizador_id, numero, verificado_em, dia, envios) VALUES (?,?,NULL,?,1) ON CONFLICT (utilizador_id) DO UPDATE SET
     numero = excluded.numero, verificado_em = NULL, envios = CASE WHEN telefones.dia = excluded.dia THEN telefones.envios + 1 ELSE 1 END, dia = excluded.dia
     WHERE telefones.dia <> excluded.dia OR telefones.envios < 3`, utilizador, numero, dia);
  if (!reservado) return "limite";
  try { await twilio("Verifications", { To: numero, Channel: "sms", Locale: "pt" }); return "enviado"; } catch { return "falhou"; }
}
export async function confirmarCodigo(utilizador: string, codigo: string): Promise<"certo" | "errado" | "usado" | "falhou"> {
  const t = await telefoneDe(utilizador);
  if (!t) return "errado";
  let estado: string;
  try { estado = await twilio("VerificationCheck", { To: t.numero, Code: codigo }); } catch { return "falhou"; }
  if (estado !== "approved") return "errado";
  if (await deOutro(t.numero, utilizador)) return "usado";
  // O número tem de ser ainda o mesmo que recebeu o código.
  return await correr("UPDATE telefones SET verificado_em = ? WHERE utilizador_id = ? AND numero = ?", agora(), utilizador, t.numero) ? "certo" : "errado";
}
