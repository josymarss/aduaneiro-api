import { randomUUID } from "node:crypto";
import type { InValue } from "@libsql/client";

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
CREATE TABLE IF NOT EXISTS planos_org (org_id TEXT PRIMARY KEY REFERENCES organizacoes(id) ON DELETE CASCADE, plano TEXT NOT NULL, desde TEXT NOT NULL, ate TEXT);
CREATE TABLE IF NOT EXISTS equipa (utilizador_id TEXT PRIMARY KEY REFERENCES utilizadores(id) ON DELETE CASCADE, desde TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pagamentos (
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizacoes(id) ON DELETE CASCADE, utilizador_id TEXT NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
  plano TEXT NOT NULL, valor REAL NOT NULL, estado TEXT NOT NULL, motivo TEXT NOT NULL, ficheiro TEXT NOT NULL, tipo TEXT NOT NULL, dados TEXT NOT NULL,
  criado_em TEXT NOT NULL, decidido_em TEXT, decidido_por TEXT, decisao TEXT);
CREATE INDEX IF NOT EXISTS i_pagamentos ON pagamentos(org_id, criado_em);
CREATE TABLE IF NOT EXISTS telefones (
  utilizador_id TEXT PRIMARY KEY REFERENCES utilizadores(id) ON DELETE CASCADE, numero TEXT NOT NULL, verificado_em TEXT, dia TEXT NOT NULL, envios INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS leituras_ia (
  org_id TEXT NOT NULL REFERENCES organizacoes(id) ON DELETE CASCADE, chave TEXT NOT NULL, extraccao TEXT NOT NULL, criado_em TEXT NOT NULL, PRIMARY KEY (org_id, chave));
CREATE TABLE IF NOT EXISTS memoria_codigos (
  org_id TEXT NOT NULL REFERENCES organizacoes(id) ON DELETE CASCADE, descricao TEXT NOT NULL, codigo TEXT NOT NULL, atualizado_em TEXT NOT NULL, PRIMARY KEY (org_id, descricao));
CREATE TABLE IF NOT EXISTS consumo_ia (
  org_id TEXT NOT NULL REFERENCES organizacoes(id) ON DELETE CASCADE, mes TEXT NOT NULL, analises INTEGER NOT NULL DEFAULT 0,
  tokens_entrada INTEGER NOT NULL DEFAULT 0, tokens_saida INTEGER NOT NULL DEFAULT 0, poupadas INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (org_id, mes));
CREATE INDEX IF NOT EXISTS i_telefones ON telefones(numero);
CREATE INDEX IF NOT EXISTS i_proformas ON proformas(org_id, criado_em);
CREATE INDEX IF NOT EXISTS i_processos ON processos(org_id, atualizado_em);
CREATE INDEX IF NOT EXISTS i_documentos ON documentos(org_id, criado_em);
CREATE INDEX IF NOT EXISTS i_eventos ON eventos(processo_id);
`;

const comandosEsquema = (sql: string) => sql.split(";").map((c) => c.trim()).filter(Boolean);
type Resultado = { linhas: unknown[]; alteradas: number };
/** O que a API pede a uma base de dados. O SQL é escrito uma vez, com `?`, e serve SQLite e Postgres. */
export type Base = { executar(sql: string, args: Valor[]): Promise<Resultado>; lote(comandos: Comando[]): Promise<void> };

/** Supabase (Postgres): `DATABASE_URL`, ou `POSTGRES_URL`, que a integração do Vercel cria. */
const enderecoPostgres = () => process.env.DATABASE_URL || process.env.POSTGRES_URL;

type Consulta = (sql: string, args: unknown[]) => Promise<{ rows: unknown[]; alteradas: number }>;
/** Adapta uma ligação Postgres. `transaccao` tem de usar a mesma ligação do princípio ao fim. */
export async function basePostgres(consultar: Consulta, transaccao: (f: (c: Consulta) => Promise<void>) => Promise<void>): Promise<Base> {
  const traduzir = (sql: string) => { let n = 0; return sql.replace(/\?/g, () => `$${++n}`); };
  // Uma escrita em lote de cada vez, como no SQLite: a numeração dos processos e proformas depende disso.
  const emFila = (f: (c: Consulta) => Promise<void>) => transaccao(async (c) => { await c("SELECT pg_advisory_xact_lock(7411)", []); await f(c); });
  const tabelas = [...ESQUEMA.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]);
  await emFila(async (c) => {
    for (const sql of comandosEsquema(ESQUEMA)) await c(sql.replace("INTEGER PRIMARY KEY AUTOINCREMENT", "BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY").replace(/\bREAL\b/g, "DOUBLE PRECISION"), []);
    await c("CREATE OR REPLACE FUNCTION quatro(n BIGINT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS 'SELECT lpad(n::text, greatest(4, length(n::text)), ''0'')'", []);
    // O Supabase publica estas tabelas na sua própria API. Sem políticas, o RLS fecha-as a todos menos a esta ligação.
    for (const t of tabelas) await c(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`, []);
  });
  return {
    executar: async (sql, args) => { const r = await consultar(traduzir(sql), args); return { linhas: r.rows, alteradas: r.alteradas }; },
    lote: (comandos) => emFila(async (c) => { for (const [sql, ...args] of comandos) await c(traduzir(sql), args); }),
  };
}

async function abrirPostgres(endereco: string): Promise<Base> {
  const { default: pg } = await import("pg");
  pg.types.setTypeParser(20, Number); // COUNT e SUM chegam como texto.
  const url = new URL(endereco);
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  for (const p of ["sslmode", "supa", "pgbouncer"]) url.searchParams.delete(p);
  const ca = process.env.DATABASE_CA?.replace(/\\n/g, "\n");
  if (!local && !ca) console.warn("DATABASE_CA em falta: a ligação à base de dados vai cifrada, mas sem confirmar o certificado do servidor.");
  const grupo = new pg.Pool({ connectionString: url.toString(), max: process.env.VERCEL ? 2 : 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000, ssl: local ? false : ca ? { ca } : { rejectUnauthorized: false } });
  grupo.on("error", (e) => console.error("Ligação à base de dados perdida:", e.message));
  const com = (c: { query(sql: string, args: unknown[]): Promise<{ rows: unknown[]; rowCount: number | null }> }): Consulta => async (sql, args) => { const r = await c.query(sql, args); return { rows: r.rows, alteradas: r.rowCount ?? 0 }; };
  return basePostgres(com(grupo), async (f) => {
    const c = await grupo.connect();
    try { await c.query("BEGIN"); await f(com(c)); await c.query("COMMIT"); }
    catch (e) { await c.query("ROLLBACK").catch(() => {}); throw e; }
    finally { c.release(); }
  });
}

/** Turso (SQLite alojado) quando há `TURSO_DATABASE_URL`; senão, um ficheiro local. */
async function abrirSqlite(): Promise<Base> {
  const url = process.env.TURSO_DATABASE_URL;
  let cliente: import("@libsql/client").Client;
  if (url) {
    const { createClient } = await import("@libsql/client/web");
    cliente = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
  } else {
    // No Vercel o disco é temporário: gravar lá perderia contas e processos sem aviso.
    if (process.env.VERCEL) throw new ErroBaseDados("Falta DATABASE_URL: ligue uma base de dados Supabase ao projecto no Vercel.");
    const { createClient } = await import("@libsql/client");
    const ficheiro = process.env.BASE_DADOS || "./aduaneiro.db";
    cliente = createClient({ url: ficheiro === ":memory:" ? ficheiro : `file:${ficheiro}`, timeout: 4000 });
    await cliente.execute("PRAGMA journal_mode = WAL");
  }
  const traduzir = (sql: string) => sql.replaceAll("quatro(", "printf('%04d', ");
  await cliente.batch(comandosEsquema(ESQUEMA), "write");
  return {
    executar: async (sql, args) => { const r = await cliente.execute({ sql: traduzir(sql), args }); return { linhas: r.rows, alteradas: r.rowsAffected }; },
    lote: async (comandos) => { await cliente.batch(comandos.map(([sql, ...args]) => ({ sql: traduzir(sql), args })), "write"); },
  };
}

let ligacao: Promise<Base> | undefined;
/** Liga no primeiro uso. Se falhar, o pedido seguinte volta a tentar. */
const bd = () => (ligacao ??= (enderecoPostgres() ? abrirPostgres(enderecoPostgres()!) : abrirSqlite()).catch((e) => { ligacao = undefined; throw e; }));
/** Para os testes: usa uma base já aberta. */
export const usarBase = (b: Base) => { ligacao = Promise.resolve(b); };

export const id = () => randomUUID();
export const agora = () => new Date().toISOString();
export const varios = async <T>(sql: string, ...args: Valor[]) => (await (await bd()).executar(sql, args)).linhas as T[];
export const um = async <T>(sql: string, ...args: Valor[]) => (await varios<T>(sql, ...args))[0] as T | undefined;
/** Devolve o número de linhas alteradas. */
export const correr = async (sql: string, ...args: Valor[]) => (await (await bd()).executar(sql, args)).alteradas;
/** Executa tudo numa só transacção: ou fica tudo gravado, ou nada. */
export const lote = async (comandos: Comando[]) => { await (await bd()).lote(comandos); };
