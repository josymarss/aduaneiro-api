// Corre os testes da API num Postgres verdadeiro (PGlite), como no Supabase.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite, types } from "@electric-sql/pglite";
import { basePostgres, usarBase } from "../src/db.ts";

const pg = new PGlite({ parsers: { [types.INT8]: Number } });
type Ligacao = { query(sql: string, args: unknown[]): Promise<{ rows: unknown[]; affectedRows?: number }> };
const com = (c: Ligacao) => async (sql: string, args: unknown[]) => { const r = await c.query(sql, args); return { rows: r.rows, alteradas: r.affectedRows ?? r.rows.length }; };
const abrir = () => basePostgres(com(pg as Ligacao), (f) => pg.transaction(async (t) => { await f(com(t as Ligacao)); }));
await abrir();
usarBase(await abrir()); // Abrir duas vezes: cada arranque no Vercel repete o esquema.
test("todas as tabelas ficam fechadas à API pública do Supabase", async () => {
  const r = await pg.query<{ relname: string }>("SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity");
  assert.deepEqual(r.rows, []);
});
await import("./api.test.ts");
await import("./ia.test.ts");
