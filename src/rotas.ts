import multipart from "@fastify/multipart";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { extractText, getDocumentProxy } from "unpdf";
import { z } from "zod";
import { glossario, licoes } from "./academia.ts";
import { responder } from "./assistente/index.ts";
import { iaDisponivel } from "./assistente/openai.ts";
import { calcular, ErroNegocio } from "./calculo.ts";
import { obterCambio } from "./cambio.ts";
import { agora, correr, ErroBaseDados, id, lote, um, varios, type Comando } from "./db.ts";
import { criarDemonstracao } from "./demo.ts";
import { gerarDocx } from "./documentos/docx.ts";
import { construir, tiposDocumento, type Documento, type Partes, type TipoDocumento } from "./documentos/modelo.ts";
import { gerarPdf } from "./documentos/pdf.ts";
import { cobertura, formatarCodigo, pesquisar, resolverCodigo, todos, type Artigo } from "./pauta.ts";
import { alertas, atualizar, canais, criar, estados, eventosDe, evento, listar, obter, painel, taxasDaOrg } from "./processos.ts";
import { codigosEstancia, codigosIncoterm, codigosRegime, codigosVia, estancias, incoterms, moedas, paises, regimes, restricoes, taxaIva, vias } from "./regras.ts";
import { abrirSessao, cifrarSenha, conferirSenha, fecharSessao, limitar, utilizadorAtual, type Utilizador } from "./seguranca.ts";

class ErroHttp extends Error {
  estado: number;
  constructor(estado: number, mensagem: string) { super(mensagem); this.estado = estado; }
}
const texto = (max: number, min = 0) => z.string().trim().min(min).max(max);
const quantia = z.number().finite().min(0).max(1e13);
const pct = z.number().min(0).max(100).nullable();
const operacao = z.object({
  regime: z.enum(codigosRegime), via: z.enum(codigosVia), incoterm: z.enum(codigosIncoterm), moeda: z.enum(moedas),
  cambio: z.number().positive().max(1e6).nullable(), frete: quantia.default(0), seguro: quantia.default(0), outrasDespesas: quantia.default(0),
  origem: z.string().refine((c) => c in paises, "País desconhecido").optional(), estancia: z.enum(codigosEstancia),
  itens: z.array(z.object({
    descricao: texto(300, 1), codigo: texto(14, 6), quantidade: z.number().positive().max(1e9), unidade: texto(20).optional(), valor: quantia,
    pesoBruto: quantia.optional(), pesoLiquido: quantia.optional(), taxaDireitos: pct.optional(), taxaIec: pct.optional(),
  })).min(1, "Junte pelo menos uma mercadoria").max(100),
});
const transporte = z.object({ documento: texto(80), meio: texto(80), contentores: texto(200), volumes: texto(20) }).partial();
const processo = z.object({
  titulo: texto(160, 2), cliente_id: z.string().nullable().optional(), chegada: z.iso.datetime().nullable().optional(), fornecedor: texto(160).optional(), transporte: transporte.optional(), operacao,
});
const extraccao = z.object({
  itens: z.array(z.object({ descricao: texto(300), quantidade: z.number(), unidade: texto(20), valor: z.number().nullable(), pesoLiquido: z.number().nullable(), codigo: z.string().nullable() })).max(60),
  regime: z.enum(codigosRegime).nullable(), via: z.enum(codigosVia).nullable(), incoterm: z.enum(codigosIncoterm).nullable(), moeda: z.enum(moedas).nullable(),
  cambio: z.number().nullable(), frete: z.number().nullable(), seguro: z.number().nullable(), origem: z.string().nullable(), estancia: z.string().nullable(), valorRepartido: z.boolean().optional(),
});
const cliente = z.object({ nome: texto(160, 2), nif: texto(20).default(""), email: z.union([z.literal(""), z.email()]).default(""), telefone: texto(30).default(""), endereco: texto(200).default("") });

const publico = (u: Utilizador) => ({ id: u.id, nome: u.nome, email: u.email, demo: !!u.demo, visita: !!u.visita, licoes: JSON.parse(u.licoes) as string[], organizacao: { nome: u.org_nome, nif: u.nif, endereco: u.endereco, cedula: u.cedula } });
const detalhe = (a: Artigo, taxas: Awaited<ReturnType<typeof taxasDaOrg>>) => {
  const t = taxas[a.codigo];
  return { ...a, direitos: t?.direitos ?? a.direitos, fonteDireitos: t?.direitos != null ? "utilizador" : a.fonteDireitos, iec: t?.iec ?? a.iec, iva: taxaIva(a, false), restricoes: restricoes(a) };
};

export function criarApp(registo = false) {
  const app = Fastify({ logger: registo ? { level: "warn" } : false, bodyLimit: 1024 * 1024, trustProxy: "loopback" });
  app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

  app.setErrorHandler((erro: Error & { statusCode?: number; validation?: unknown }, pedido, resposta) => {
    if (erro instanceof z.ZodError) {
      const i = erro.issues[0];
      return resposta.code(400).send({ erro: `Dados inválidos em «${i.path.join(".") || "pedido"}»: ${i.message}` });
    }
    if (erro instanceof ErroNegocio) return resposta.code(422).send({ erro: erro.message });
    if (erro instanceof ErroBaseDados) { console.error(erro.message); return resposta.code(503).send({ erro: "Serviço ainda sem base de dados configurada." }); }
    if (erro instanceof ErroHttp) return resposta.code(erro.estado).send({ erro: erro.message });
    if (erro.statusCode && erro.statusCode < 500) return resposta.code(erro.statusCode).send({ erro: erro.statusCode === 413 ? "O ficheiro excede 10 MB." : "Pedido inválido." });
    console.error(pedido.method, pedido.url, erro);
    return resposta.code(500).send({ erro: "Erro interno. Tente novamente." });
  });
  app.setNotFoundHandler((_, r) => r.code(404).send({ erro: "Recurso inexistente." }));

  const exigir = async (p: FastifyRequest) => { const u = await utilizadorAtual(p); if (!u) throw new ErroHttp(401, "Inicie sessão para continuar."); return u; };
  const travar = (chave: string, n: number, s: number) => { if (!limitar(chave, n, s)) throw new ErroHttp(429, "Demasiados pedidos. Aguarde um pouco."); };
  const pid = (p: FastifyRequest) => (p.params as { id: string }).id;

  // --- Público ---------------------------------------------------------------
  app.get("/v1/saude", () => ({ ok: true, ia: iaDisponivel(), pauta: cobertura }));
  app.get("/v1/academia", () => ({ licoes, glossario: glossario.map(({ termo, texto }) => ({ termo, texto })) }));
  app.get("/v1/referencias", () => ({ regimes, estancias, vias, incoterms, moedas, paises: Object.entries(paises).map(([codigo, nome]) => ({ codigo, nome })).sort((a, b) => a.nome.localeCompare(b.nome, "pt")), documentos: tiposDocumento, estados, canais, ia: iaDisponivel(), pauta: cobertura }));

  // --- Conta -----------------------------------------------------------------
  app.post("/v1/auth/registar", async (p, r) => {
    travar(`registar:${p.ip}`, 20, 3600);
    const d = z.object({ nome: texto(120, 2), email: z.email().max(200), senha: z.string().min(8, "Use pelo menos 8 caracteres").max(200), empresa: texto(160).default("") }).parse(p.body);
    const email = d.email.toLowerCase();
    const senha = await cifrarSenha(d.senha);
    if (await um("SELECT 1 FROM utilizadores WHERE email = ?", email)) throw new ErroHttp(409, "Já existe uma conta com este email.");
    const org = id(), u = id();
    await lote([
      ["INSERT INTO organizacoes (id, nome, criado_em) VALUES (?,?,?)", org, d.empresa || d.nome, agora()],
      ["INSERT INTO utilizadores (id, org_id, nome, email, senha, criado_em) VALUES (?,?,?,?,?,?)", u, org, d.nome, email, senha, agora()],
    ]);
    await abrirSessao(r, u);
    return r.code(201).send({ ok: true });
  });
  app.post("/v1/auth/entrar", async (p, r) => {
    const d = z.object({ email: z.string().max(200), senha: z.string().max(200) }).parse(p.body);
    const email = d.email.trim().toLowerCase();
    travar(`entrar:${email}`, 10, 900);
    travar(`entrar:${p.ip}`, 100, 900);
    const u = await um<{ id: string; senha: string }>("SELECT id, senha FROM utilizadores WHERE email = ?", email);
    // Compara sempre, para o tempo de resposta não revelar se o email existe.
    const certo = await conferirSenha(d.senha, u?.senha ?? `${"00".repeat(16)}:${"00".repeat(64)}`);
    if (!u || !certo) throw new ErroHttp(401, "Email ou palavra-passe incorrectos.");
    await abrirSessao(r, u.id);
    return { ok: true };
  });
  app.post("/v1/auth/demo", async (p, r) => { travar(`demo:${p.ip}`, 30, 3600); await abrirSessao(r, await criarDemonstracao()); return { ok: true }; });
  app.post("/v1/auth/sair", async (p, r) => { await fecharSessao(p, r); return r.send({ ok: true }); });
  app.get("/v1/eu", async (p) => publico(await exigir(p)));
  app.patch("/v1/eu", async (p) => {
    const u = await exigir(p);
    const d = z.object({ nome: texto(120, 2), visita: z.boolean(), licao: z.enum(licoes.map((l) => l.id) as [string, ...string[]]), organizacao: z.object({ nome: texto(160, 2), nif: texto(20), endereco: texto(200), cedula: texto(40) }).partial() }).partial().parse(p.body);
    if (d.nome) await correr("UPDATE utilizadores SET nome = ? WHERE id = ?", d.nome, u.id);
    if (d.visita !== undefined) await correr("UPDATE utilizadores SET visita = ? WHERE id = ?", Number(d.visita), u.id);
    if (d.licao) await correr("UPDATE utilizadores SET licoes = ? WHERE id = ?", JSON.stringify([...new Set([...JSON.parse(u.licoes), d.licao])]), u.id);
    if (d.organizacao) {
      const o = { nome: u.org_nome, nif: u.nif, endereco: u.endereco, cedula: u.cedula, ...d.organizacao };
      await correr("UPDATE organizacoes SET nome = ?, nif = ?, endereco = ?, cedula = ? WHERE id = ?", o.nome, o.nif, o.endereco, o.cedula, u.org_id);
    }
    return publico(await exigir(p));
  });

  // --- Pauta e cálculo -------------------------------------------------------
  app.get("/v1/pauta", async (p) => {
    const u = await exigir(p);
    const { q, capitulo } = z.object({ q: texto(200).default(""), capitulo: z.string().regex(/^\d{2}$/).optional() }).parse(p.query);
    const taxas = await taxasDaOrg(u.org_id);
    const achados = q ? pesquisar(q, 40) : todos.filter((a) => !capitulo || a.capitulo === capitulo).slice(0, 60);
    return { cobertura, resultados: achados.filter((a) => !capitulo || a.capitulo === capitulo).map((a) => detalhe(a, taxas)) };
  });
  app.put("/v1/pauta/:id/taxa", async (p) => {
    const u = await exigir(p);
    const codigo = formatarCodigo(pid(p));
    const a = codigo ? resolverCodigo(codigo) : undefined;
    if (!a) throw new ErroHttp(404, "Código inexistente.");
    const d = z.object({ direitos: pct.optional(), iec: pct.optional() }).parse(p.body);
    const antes = await um<{ direitos: number | null; iec: number | null }>("SELECT direitos, iec FROM taxas WHERE org_id = ? AND codigo = ?", u.org_id, a.codigo);
    const novo = { direitos: d.direitos === undefined ? (antes?.direitos ?? null) : d.direitos, iec: d.iec === undefined ? (antes?.iec ?? null) : d.iec };
    if (novo.direitos === null && novo.iec === null) await correr("DELETE FROM taxas WHERE org_id = ? AND codigo = ?", u.org_id, a.codigo);
    else await correr("INSERT INTO taxas VALUES (?,?,?,?,?) ON CONFLICT DO UPDATE SET direitos = excluded.direitos, iec = excluded.iec, atualizado_em = excluded.atualizado_em", u.org_id, a.codigo, novo.direitos, novo.iec, agora());
    return detalhe(a, await taxasDaOrg(u.org_id));
  });
  app.get("/v1/cambio/:id", async (p) => { await exigir(p); return { cambio: await obterCambio(z.enum(moedas).parse(pid(p))) }; });
  app.post("/v1/calculo", async (p) => calcular(operacao.parse(p.body), await taxasDaOrg((await exigir(p)).org_id)));

  // --- Assistente ------------------------------------------------------------
  app.post("/v1/assistente", async (p) => {
    const u = await exigir(p);
    travar(`assistente:${u.id}`, 40, 600);
    const d = z.object({ mensagem: texto(6000, 1), anexo: z.string().max(60_000).nullable().default(null), anterior: extraccao.nullable().default(null) }).parse(p.body);
    return responder({ ...d, confirmadas: await taxasDaOrg(u.org_id) });
  });
  /** Lê o texto da factura e devolve-o. O ficheiro não fica guardado. */
  app.post("/v1/assistente/anexo", async (p) => {
    const u = await exigir(p);
    travar(`anexo:${u.id}`, 20, 600);
    const f = await p.file();
    if (!f) throw new ErroHttp(400, "Escolha um ficheiro.");
    const dados = await f.toBuffer();
    let conteudo: string;
    if (dados.subarray(0, 5).toString("latin1") === "%PDF-") {
      try { conteudo = (await extractText(await getDocumentProxy(new Uint8Array(dados)), { mergePages: true })).text; }
      catch { throw new ErroHttp(422, "Não foi possível ler este PDF."); }
      if (conteudo.trim().length < 20) throw new ErroHttp(422, "Este PDF é uma imagem digitalizada, sem texto. Escreva os dados na mensagem.");
    } else if (/\.(txt|csv)$/i.test(f.filename)) conteudo = dados.toString("utf8");
    else throw new ErroHttp(415, "Envie a factura em PDF, TXT ou CSV.");
    return { nome: f.filename, texto: conteudo.slice(0, 60_000) };
  });

  // --- Processos -------------------------------------------------------------
  const obterProcesso = async (u: Utilizador, i: string) => { const x = await obter(u.org_id, i); if (!x) throw new ErroHttp(404, "Processo inexistente."); return x; };
  const conferirCliente = async (u: Utilizador, c?: string | null) => { if (c && !await um("SELECT 1 FROM clientes WHERE id = ? AND org_id = ?", c, u.org_id)) throw new ErroHttp(422, "Cliente inexistente."); };
  app.get("/v1/processos", async (p) => ({ processos: (await listar((await exigir(p)).org_id)).map(({ operacao: o, simulacao: s, transporte: _t, recebidos: _r, ...x }) => ({ ...x, regime: o.regime, estancia: o.estancia, origem: o.origem ?? null, codigos: s.linhas.map((l) => l.codigo), valorAduaneiro: s.totais.valorAduaneiro, aPagar: s.totais.aPagar, completo: s.completo })) }));
  app.post("/v1/processos", async (p, r) => { const u = await exigir(p); const d = processo.parse(p.body); await conferirCliente(u, d.cliente_id); return r.code(201).send({ id: await criar(u.org_id, d) }); });
  app.get("/v1/processos/:id", async (p) => { const x = await obterProcesso(await exigir(p), pid(p)); return { ...x, eventos: await eventosDe(x.id), documentos: await varios("SELECT id, tipo, titulo, referencia, criado_em FROM documentos WHERE processo_id = ? ORDER BY criado_em DESC", x.id) }; });
  app.patch("/v1/processos/:id", async (p) => {
    const u = await exigir(p);
    const d = processo.partial().extend({ estado: z.enum(estados).optional(), canal: z.enum(canais).nullable().optional(), recebidos: z.array(z.string().max(20)).max(60).optional() }).parse(p.body);
    await conferirCliente(u, d.cliente_id);
    await atualizar(u.org_id, await obterProcesso(u, pid(p)), d);
    return { ok: true };
  });
  app.delete("/v1/processos/:id", async (p) => { const u = await exigir(p); await obterProcesso(u, pid(p)); const i = pid(p); await lote([["DELETE FROM eventos WHERE processo_id = ?", i], ["DELETE FROM documentos WHERE processo_id = ?", i], ["DELETE FROM processos WHERE id = ? AND org_id = ?", i, u.org_id]]); return { ok: true }; });
  app.get("/v1/painel", async (p) => painel((await exigir(p)).org_id));
  app.get("/v1/notificacoes", async (p) => ({ alertas: alertas(await listar((await exigir(p)).org_id)) }));

  // --- Clientes --------------------------------------------------------------
  app.get("/v1/clientes", async (p) => ({ clientes: await varios("SELECT c.id, c.nome, c.nif, c.email, c.telefone, c.endereco, COUNT(p.id) AS processos FROM clientes c LEFT JOIN processos p ON p.cliente_id = c.id WHERE c.org_id = ? GROUP BY c.id ORDER BY c.nome", (await exigir(p)).org_id) }));
  app.post("/v1/clientes", async (p, r) => { const u = await exigir(p); const d = cliente.parse(p.body); const c = id(); await correr("INSERT INTO clientes VALUES (?,?,?,?,?,?,?,?)", c, u.org_id, d.nome, d.nif, d.email, d.telefone, d.endereco, agora()); return r.code(201).send({ id: c }); });
  app.put("/v1/clientes/:id", async (p) => { const u = await exigir(p); const d = cliente.parse(p.body); const n = await correr("UPDATE clientes SET nome=?, nif=?, email=?, telefone=?, endereco=? WHERE id=? AND org_id=?", d.nome, d.nif, d.email, d.telefone, d.endereco, pid(p), u.org_id); if (!n) throw new ErroHttp(404, "Cliente inexistente."); return { ok: true }; });
  app.delete("/v1/clientes/:id", async (p) => { const u = await exigir(p); await lote([["UPDATE processos SET cliente_id = NULL WHERE cliente_id = ? AND org_id = ?", pid(p), u.org_id], ["DELETE FROM clientes WHERE id = ? AND org_id = ?", pid(p), u.org_id]]); return { ok: true }; });

  // --- Documentos ------------------------------------------------------------
  type LinhaDoc = { id: string; tipo: string; titulo: string; referencia: string; conteudo: string; criado_em: string; processo_id: string | null };
  app.get("/v1/documentos", async (p) => ({ documentos: await varios("SELECT id, tipo, titulo, referencia, processo_id, criado_em FROM documentos WHERE org_id = ? ORDER BY criado_em DESC LIMIT 300", (await exigir(p)).org_id) }));
  const pedidoDoc = z.object({ tipo: z.enum(Object.keys(tiposDocumento) as [TipoDocumento, ...TipoDocumento[]]), processo_id: z.string().optional(), operacao: operacao.optional(), titulo: texto(160).optional() });
  const preparar = async (u: Utilizador, d: z.infer<typeof pedidoDoc>, referenciaLivre: string) => {
    const x = d.processo_id ? await obterProcesso(u, d.processo_id) : null;
    if (!x && !d.operacao) throw new ErroHttp(400, "Indique o processo ou a operação.");
    const c = x?.cliente_id ? await um<{ nome: string; nif: string; endereco: string }>("SELECT nome, nif, endereco FROM clientes WHERE id = ? AND org_id = ?", x.cliente_id, u.org_id) : undefined;
    const partes: Partes = { importador: c, despachante: u.cedula ? { nome: u.org_nome, cedula: u.cedula } : undefined, fornecedor: x?.fornecedor, transporte: x?.transporte, recebidos: x?.recebidos };
    const s = x ? x.simulacao : calcular(d.operacao!, await taxasDaOrg(u.org_id));
    const referencia = x?.referencia ?? referenciaLivre;
    const doc = construir(d.tipo, s, partes, referencia, new Date());
    return { x, doc, referencia, titulo: `${doc.titulo}: ${x?.titulo ?? (d.titulo || s.linhas.map((l) => l.descricao).join(", ").slice(0, 100))}` };
  };
  /** Mostra o documento sem o guardar. */
  app.post("/v1/documentos/previa", async (p) => (await preparar(await exigir(p), pedidoDoc.parse(p.body), "MINUTA")).doc);
  app.post("/v1/documentos", async (p, r) => {
    const u = await exigir(p);
    const d = pedidoDoc.parse(p.body);
    const novo = id();
    const { x, doc, referencia, titulo } = await preparar(u, d, `SIM-${novo.slice(0, 8).toUpperCase()}`);
    const comandos: Comando[] = [["INSERT INTO documentos VALUES (?,?,?,?,?,?,?,?)", novo, u.org_id, x?.id ?? null, d.tipo, titulo, referencia, JSON.stringify(doc), agora()]];
    if (x) comandos.push(evento(x.id, `Documento gerado: ${tiposDocumento[d.tipo]}`));
    await lote(comandos);
    return r.code(201).send({ id: novo });
  });
  const obterDoc = async (p: FastifyRequest) => { const l = await um<LinhaDoc>("SELECT * FROM documentos WHERE id = ? AND org_id = ?", pid(p), (await exigir(p)).org_id); if (!l) throw new ErroHttp(404, "Documento inexistente."); return { ...l, doc: JSON.parse(l.conteudo) as Documento }; };
  app.get("/v1/documentos/:id", async (p) => { const { conteudo: _, ...x } = await obterDoc(p); return x; });
  const enviar = async (p: FastifyRequest, r: FastifyReply, ext: "pdf" | "docx") => {
    const x = await obterDoc(p);
    const b = ext === "pdf" ? await gerarPdf(x.doc) : await gerarDocx(x.doc);
    return r.type(ext === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document").header("content-disposition", `attachment; filename="${x.tipo}-${x.referencia}.${ext}"`).header("cache-control", "private, no-store").send(b);
  };
  app.get("/v1/documentos/:id/pdf", async (p, r) => enviar(p, r, "pdf"));
  app.get("/v1/documentos/:id/docx", async (p, r) => enviar(p, r, "docx"));
  app.delete("/v1/documentos/:id", async (p) => { await correr("DELETE FROM documentos WHERE id = ? AND org_id = ?", pid(p), (await exigir(p)).org_id); return { ok: true }; });
  return app;
}
