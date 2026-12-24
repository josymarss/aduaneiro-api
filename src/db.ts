import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { randomUUID } from "node:crypto";

export const db = new DatabaseSync(process.env.BASE_DADOS || "./aduaneiro.db");
db.exec(`
PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;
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
CREATE INDEX IF NOT EXISTS i_processos ON processos(org_id, atualizado_em);
CREATE INDEX IF NOT EXISTS i_documentos ON documentos(org_id, criado_em);
CREATE INDEX IF NOT EXISTS i_eventos ON eventos(processo_id);
`);

export const id = () => randomUUID();
export const agora = () => new Date().toISOString();
export const um = <T>(sql: string, ...p: SQLInputValue[]) => db.prepare(sql).get(...p) as T | undefined;
export const varios = <T>(sql: string, ...p: SQLInputValue[]) => db.prepare(sql).all(...p) as T[];
export const correr = (sql: string, ...p: SQLInputValue[]) => db.prepare(sql).run(...p);
export function transacao<T>(f: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try { const r = f(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; }
}
