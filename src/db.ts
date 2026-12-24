import { randomUUID } from "node:crypto";
import type { Client, InValue } from "@libsql/client";

export type Valor = InValue;
/** Comando SQL com os seus parâmetros, para executar em lote. */
export type Comando = [sql: string, ...parametros: Valor[]];
export class ErroBaseDados extends Error {}

const ESQUEMA = `
CREATE TABLE IF NOT EXISTS organizacoes (
  id TEXT PRIMARY KEY, nome TEXT NOT NULL, nif TEXT NOT NULL DEFAULT '', endereco TEXT NOT NULL DEFAULT '', cedula TEXT NOT NULL DEFAULT '',
  demo INTEGER NOT NULL DEFAULT 0, criado_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS utilizadores (
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizacoes(id) ON DELETE CASCADE, nome TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  senha TEXT NOT NULL, licoes TEXT NOT NULL DEFAULT '[]', visita INTEGER NOT NULL DEFAULT 0, criado_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessoes (hash TEXT PRIMARY KEY, utilizador_id TEXT NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE, expira_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS clientes (
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizacoes(id) ON DELETE CASCADE, nome TEXT NOT NULL, nif TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '', telefone TEXT NOT NULL DEFAULT '', endereco TEXT NOT NULL DEFAULT '', criado_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS processos (
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizacoes(id) ON DELETE CASCADE, referencia TEXT NOT NULL, titulo TEXT NOT NULL,
  cliente_id TEXT REFERENCES clientes(id) ON DELETE SET NULL, estado TEXT NOT NULL, canal TEXT, chegada TEXT, fornecedor TEXT NOT NULL DEFAULT '',
  transporte TEXT NOT NULL DEFAULT '{}', recebidos TEXT NOT NULL DEFAULT '[]', operacao TEXT NOT NULL, simulacao TEXT NOT NULL,
  criado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL, UNIQUE (org_id, referencia));
CREATE TABLE IF NOT EXISTS eventos (
  id INTEGER PRIMARY KEY AUTOINCREMENT, processo_id TEXT NOT NULL REFERENCES processos(id) ON DELETE CASCADE, texto TEXT NOT NULL, criado_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS documentos (
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizacoes(id) ON DELETE CASCADE, processo_id TEXT REFERENCES processos(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL, titulo TEXT NOT NULL, referencia TEXT NOT NULL, conteudo TEXT NOT NULL, criado_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS taxas (
  org_id TEXT NOT NULL REFERENCES organizacoes(id) ON DELETE CASCADE, codigo TEXT NOT NULL, direitos REAL, iec REAL, atualizado_em TEXT NOT NULL,
  PRIMARY KEY (org_id, codigo));
CREATE TABLE IF NOT EXISTS proformas (
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizacoes(id) ON DELETE CASCADE, processo_id TEXT REFERENCES processos(id) ON DELETE SET NULL,
  cliente_id TEXT REFERENCES clientes(id) ON DELETE SET NULL, numero TEXT NOT NULL, estado TEXT NOT NULL, linhas TEXT NOT NULL, notas TEXT NOT NULL DEFAULT '',
  total REAL NOT NULL, token TEXT NOT NULL UNIQUE, criado_em TEXT NOT NULL, enviada_em TEXT, vence_em TEXT, respondida_em TEXT, respondida_por TEXT, paga_em TEXT, UNIQUE (org_id, numero));
CREATE TABLE IF NOT EXISTS avisos_lidos (
  utilizador_id TEXT NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE, aviso_id TEXT NOT NULL, lido_em TEXT NOT NULL, PRIMARY KEY (utilizador_id, aviso_id));
CREATE INDEX IF NOT EXISTS i_proformas ON proformas(org_id, criado_em);
CREATE INDEX IF NOT EXISTS i_processos ON processos(org_id, atualizado_em);
CREATE INDEX IF NOT EXISTS i_documentos ON documentos(org_id, criado_em);
CREATE INDEX IF NOT EXISTS i_eventos ON eventos(processo_id);
`;

/** Turso (SQLite alojado) quando há `TURSO_DATABASE_URL`; senão, um ficheiro local. */
async function abrir(): Promise<Client> {
  const url = process.env.TURSO_DATABASE_URL;
  let cliente: Client;
  if (url) {
    const { createClient } = await import("@libsql/client/web");
    cliente = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
  } else {
    // No Vercel o disco é temporário: gravar lá perderia contas e processos sem aviso.
    if (process.env.VERCEL) throw new ErroBaseDados("Falta TURSO_DATABASE_URL: ligue uma base de dados Turso ao projecto no Vercel.");
    const { createClient } = await import("@libsql/client");
    const ficheiro = process.env.BASE_DADOS || "./aduaneiro.db";
    cliente = createClient({ url: ficheiro === ":memory:" ? ficheiro : `file:${ficheiro}`, timeout: 4000 });
    await cliente.execute("PRAGMA journal_mode = WAL");
  }
  await cliente.batch(ESQUEMA.split(";").map((c) => c.trim()).filter(Boolean), "write");
  return cliente;
}
let ligacao: Promise<Client> | undefined;
/** Liga no primeiro uso. Se falhar, o pedido seguinte volta a tentar. */
const bd = () => (ligacao ??= abrir().catch((e) => { ligacao = undefined; throw e; }));

export const id = () => randomUUID();
export const agora = () => new Date().toISOString();
export const varios = async <T>(sql: string, ...args: Valor[]) => (await (await bd()).execute({ sql, args })).rows as T[];
export const um = async <T>(sql: string, ...args: Valor[]) => (await varios<T>(sql, ...args))[0] as T | undefined;
/** Devolve o número de linhas alteradas. */
export const correr = async (sql: string, ...args: Valor[]) => (await (await bd()).execute({ sql, args })).rowsAffected;
/** Executa tudo numa só transacção: ou fica tudo gravado, ou nada. */
export const lote = async (comandos: Comando[]) => { await (await bd()).batch(comandos.map(([sql, ...args]) => ({ sql, args })), "write"); };
