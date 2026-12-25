import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { FastifyReply, FastifyRequest } from "fastify";
import { agora, correr, lote, um } from "./db.ts";

const derivar = promisify(scrypt) as (s: string, sal: Buffer, n: number) => Promise<Buffer>;
export async function cifrarSenha(senha: string) {
  const sal = randomBytes(16);
  return `${sal.toString("hex")}:${(await derivar(senha, sal, 64)).toString("hex")}`;
}
export async function conferirSenha(senha: string, guardada: string) {
  const [sal, h] = guardada.split(":");
  if (!sal || !h) return false;
  return timingSafeEqual(await derivar(senha, Buffer.from(sal, "hex"), 64), Buffer.from(h, "hex"));
}

const COOKIE = "aduaneiro_sessao";
const DIAS = 14;
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const seguro = () => (process.env.COOKIE_SEGURO === "true" || process.env.VERCEL ? "; Secure" : "");
const lerCookie = (r: FastifyRequest) => r.headers.cookie?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);

export async function abrirSessao(resposta: FastifyReply, utilizadorId: string) {
  const token = randomBytes(32).toString("base64url");
  await lote([
    ["DELETE FROM sessoes WHERE expira_em < ?", agora()],
    ["INSERT INTO sessoes VALUES (?, ?, ?)", hash(token), utilizadorId, new Date(Date.now() + DIAS * 864e5).toISOString()],
  ]);
  resposta.header("set-cookie", `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DIAS * 86400}${seguro()}`);
}
export async function fecharSessao(pedido: FastifyRequest, resposta: FastifyReply) {
  const t = lerCookie(pedido);
  if (t) await correr("DELETE FROM sessoes WHERE hash = ?", hash(t));
  resposta.header("set-cookie", `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${seguro()}`);
}

export type Utilizador = { id: string; nome: string; email: string; org_id: string; org_nome: string; nif: string; endereco: string; cedula: string; demo: number; licoes: string; visita: number; equipa: number | null };
export async function utilizadorAtual(pedido: FastifyRequest): Promise<Utilizador | undefined> {
  const t = lerCookie(pedido);
  if (!t) return undefined;
  return um<Utilizador>(
    `SELECT u.id, u.nome, u.email, u.org_id, u.licoes, u.visita, o.nome AS org_nome, o.nif, o.endereco, o.cedula, o.demo, (SELECT 1 FROM equipa e WHERE e.utilizador_id = u.id) AS equipa
     FROM sessoes s JOIN utilizadores u ON u.id = s.utilizador_id JOIN organizacoes o ON o.id = u.org_id WHERE s.hash = ? AND s.expira_em > ?`, hash(t), agora());
}

/** Limite simples por chave, em memória. Chega para uma instância. */
const janelas = new Map<string, { n: number; fim: number }>();
export function limitar(chave: string, maximo: number, segundos: number) {
  const t = Date.now();
  if (janelas.size > 5000) for (const [k, j] of janelas) if (j.fim < t) janelas.delete(k);
  const j = janelas.get(chave);
  if (!j || j.fim < t) { janelas.set(chave, { n: 1, fim: t + segundos * 1000 }); return true; }
  return ++j.n <= maximo;
}
