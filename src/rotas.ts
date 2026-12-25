import multipart from "@fastify/multipart";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { extractText, getDocumentProxy } from "unpdf";
import { z } from "zod";
import { glossario, licoes } from "./academia.ts";
import { responder } from "./assistente/index.ts";
import { consumo, esquecer, impressao, ler, SemIa, type ContextoIa } from "./assistente/memoria.ts";
import { iaDisponivel } from "./assistente/openai.ts";
import { calcular, ErroNegocio } from "./calculo.ts";
import { obterCambio } from "./cambio.ts";
import { agora, correr, ErroBaseDados, id, lote, um, varios, type Comando } from "./db.ts";
import { criarDemonstracao } from "./demo.ts";
import { gerarDocx } from "./documentos/docx.ts";
import { construir, tiposDocumento, type Documento, type Partes, type TipoDocumento } from "./documentos/modelo.ts";
import { gerarPdf } from "./documentos/pdf.ts";
import { alertasProformas, comandoCriar, documentoProforma, editarProforma, estadosProforma, listarProformas, mudarEstado, obterProforma, obterPublica, podePassar, resumoProformas, sugerir, tiposLinha } from "./proformas.ts";
import { cobertura, formatarCodigo, pesquisar, resolverCodigo, todos, type Artigo } from "./pauta.ts";
import { planos } from "./planos.ts";
import { alertas, atualizar, canais, criar, estados, eventosDe, evento, listar, obter, ordenarAlertas, painel, taxasDaOrg } from "./processos.ts";
import { codigosEstancia, codigosIncoterm, codigosRegime, codigosVia, estancias, incoterms, moedas, paises, regimes, restricoes, taxaIva, vias } from "./regras.ts";
import { abrirSessao, cifrarSenha, conferirSenha, fecharSessao, limitar, utilizadorAtual, type Utilizador } from "./seguranca.ts";
import { alertasSubscricao, decidir, destinoPagamento, ficheiroDe, pagamentosDe, paraEquipa, pedir, planoActivo, planosPagos } from "./subscricoes.ts";
import { confirmarCodigo, enviarCodigo, normalizarTelefone, telefoneDe, telefoneDisponivel } from "./telefone.ts";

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
const transporte = z.object({ documento: texto(80), meio: texto(80), contentores: texto(200), volumes: texto(20), licenca: texto(60), licencaEm: z.union([z.literal(""), z.iso.datetime()]) }).partial();
const processo = z.object({
  titulo: texto(160, 2), cliente_id: z.string().nullable().optional(), chegada: z.iso.datetime().nullable().optional(), fornecedor: texto(160).optional(), transporte: transporte.optional(), operacao,
});
const extraccao = z.object({
  itens: z.array(z.object({ descricao: texto(300), quantidade: z.number(), unidade: texto(20), valor: z.number().nullable(), pesoLiquido: z.number().nullable(), codigo: z.string().nullable() })).max(60),
  regime: z.enum(codigosRegime).nullable(), via: z.enum(codigosVia).nullable(), incoterm: z.enum(codigosIncoterm).nullable(), moeda: z.enum(moedas).nullable(),
  cambio: z.number().nullable(), frete: z.number().nullable(), seguro: z.number().nullable(), origem: z.string().nullable(), estancia: z.string().nullable(), valorRepartido: z.boolean().optional(),
});
const cliente = z.object({ nome: texto(160, 2), nif: texto(20).default(""), email: z.union([z.literal(""), z.email()]).default(""), telefone: texto(30).default(""), endereco: texto(200).default("") });

const publico = (u: Utilizador) => ({ id: u.id, nome: u.nome, email: u.email, demo: !!u.demo, equipa: !!u.equipa, visita: !!u.visita, licoes: JSON.parse(u.licoes) as string[], organizacao: { nome: u.org_nome, nif: u.nif, endereco: u.endereco, cedula: u.cedula } });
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

  // --- Plano e telefone ------------------------------------------------------
  /** A demonstração é pública e sem conta: nunca gasta IA. Com o Twilio activo, a IA pede o telefone validado. */
  const contextoIa = async (u: Utilizador): Promise<ContextoIa> => ({
    org: u.org_id, limite: planos[(await planoActivo(u.org_id)).plano].analises,
    bloqueio: u.demo ? { texto: "A leitura com IA está disponível depois de criar conta.", avisar: false }
      : telefoneDisponivel() && !(await telefoneDe(u.id))?.verificado_em ? { texto: "Para usar a IA, valide o telefone em «Conta e empresa». Respondi com o motor de regras.", avisar: true } : null,
  });
  app.get("/v1/plano", async (p) => {
    const u = await exigir(p);
    const [{ plano, ate }, t, c] = await Promise.all([planoActivo(u.org_id), telefoneDe(u.id), consumo(u.org_id)]);
    return { plano, ate, nome: planos[plano].nome, preco: planos[plano].preco, limite: planos[plano].analises, ...c, telefone: { disponivel: telefoneDisponivel() && !u.demo, numero: t?.numero ?? null, verificado: !!t?.verificado_em } };
  });
  app.delete("/v1/ia/memoria", async (p) => { await esquecer((await exigir(p)).org_id); return { ok: true }; });
  const comTelefone = async (p: FastifyRequest) => {
    const u = await exigir(p);
    if (u.demo) throw new ErroHttp(403, "Crie uma conta para validar o telefone.");
    if (!telefoneDisponivel()) throw new ErroHttp(503, "A validação por telefone ainda não está activa.");
    return u;
  };
  app.post("/v1/telefone/enviar", async (p) => {
    const u = await comTelefone(p);
    const numero = normalizarTelefone(z.object({ telefone: texto(30, 9) }).parse(p.body).telefone);
    if (!numero) throw new ErroHttp(422, "Indique um telemóvel de Angola, com 9 algarismos a começar por 9.");
    const r = await enviarCodigo(u.id, numero);
    if (r === "usado") throw new ErroHttp(409, "Este número já está associado a outra conta.");
    if (r === "limite") throw new ErroHttp(429, "Já não pode pedir mais códigos hoje. Tente amanhã.");
    if (r === "falhou") throw new ErroHttp(502, "Não foi possível enviar o SMS. Tente mais tarde.");
    return { ok: true, numero };
  });
  app.post("/v1/telefone/confirmar", async (p) => {
    const u = await comTelefone(p);
    travar(`codigo:${u.id}`, 10, 600);
    const r = await confirmarCodigo(u.id, z.object({ codigo: z.string().trim().regex(/^\d{4,10}$/, "O código só tem algarismos") }).parse(p.body).codigo);
    if (r === "usado") throw new ErroHttp(409, "Este número já está associado a outra conta.");
    if (r === "falhou") throw new ErroHttp(502, "Não foi possível confirmar o código. Tente mais tarde.");
    if (r === "errado") throw new ErroHttp(422, "Código errado ou caducado.");
    return { ok: true };
  });

  // --- Subscrição ------------------------------------------------------------
  app.get("/v1/subscricao", async (p) => {
    const u = await exigir(p);
    const [activo, pagamentos] = await Promise.all([planoActivo(u.org_id), pagamentosDe(u.org_id)]);
    return { ...activo, destino: destinoPagamento(), planos: Object.entries(planos).map(([chave, x]) => ({ chave, ...x })), pagamentos };
  });
  const tipoFicheiro = (d: Buffer) => { const h = d.subarray(0, 4).toString("hex"); return h === "25504446" ? "application/pdf" : h === "89504e47" ? "image/png" : h.startsWith("ffd8ff") ? "image/jpeg" : null; };
  app.post("/v1/subscricao", async (p, r) => {
    const u = await exigir(p);
    if (u.demo) throw new ErroHttp(403, "Crie uma conta para subscrever um plano.");
    if (!destinoPagamento()) throw new ErroHttp(503, "Os pagamentos ainda não estão abertos.");
    travar(`pagamento:${u.org_id}`, 10, 3600);
    const { plano } = z.object({ plano: z.enum(planosPagos) }).parse(p.query);
    const f = await p.file();
    if (!f) throw new ErroHttp(400, "Junte o comprovativo.");
    const dados = await f.toBuffer();
    const tipo = tipoFicheiro(dados);
    if (!tipo) throw new ErroHttp(415, "Envie o comprovativo em PDF, JPG ou PNG.");
    if (dados.length > 3 * 1024 * 1024) throw new ErroHttp(413, "O comprovativo excede 3 MB.");
    const novo = await pedir(u.org_id, u.id, plano, { nome: f.filename, tipo, dados });
    if (!novo) throw new ErroHttp(409, "Já tem um comprovativo à espera de confirmação.");
    return r.code(201).send({ id: novo });
  });
  const exigirEquipa = async (p: FastifyRequest) => { const u = await exigir(p); if (!u.equipa) throw new ErroHttp(404, "Recurso inexistente."); return u; };
  app.get("/v1/pagamentos/:id/comprovativo", async (p, r) => {
    const u = await exigir(p);
    const f = await ficheiroDe(pid(p));
    if (!f || (f.org_id !== u.org_id && !u.equipa)) throw new ErroHttp(404, "Comprovativo inexistente.");
    return r.type(f.tipo).header("content-disposition", `inline; filename="comprovativo.${f.tipo.split("/")[1]}"`).header("x-content-type-options", "nosniff").header("content-security-policy", "default-src 'none'; sandbox").header("cache-control", "private, no-store").send(Buffer.from(f.dados, "base64"));
  });
  app.get("/v1/equipa/pagamentos", async (p) => { await exigirEquipa(p); return { pagamentos: await paraEquipa() }; });
  app.post("/v1/equipa/pagamentos/:id", async (p) => {
    const u = await exigirEquipa(p);
    const d = z.object({ aceitar: z.boolean(), motivo: texto(300).default("") }).parse(p.body);
    if (!d.aceitar && d.motivo.length < 3) throw new ErroHttp(422, "Diga ao cliente porque foi recusado.");
    if (!await decidir(pid(p), u.id, d.aceitar, d.motivo)) throw new ErroHttp(409, "Este comprovativo já foi tratado.");
    return { ok: true };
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
    else await correr("INSERT INTO taxas VALUES (?,?,?,?,?) ON CONFLICT (org_id, codigo) DO UPDATE SET direitos = excluded.direitos, iec = excluded.iec, atualizado_em = excluded.atualizado_em", u.org_id, a.codigo, novo.direitos, novo.iec, agora());
    return detalhe(a, await taxasDaOrg(u.org_id));
  });
  app.get("/v1/cambio/:id", async (p) => { await exigir(p); return { cambio: await obterCambio(z.enum(moedas).parse(pid(p))) }; });
  app.post("/v1/calculo", async (p) => calcular(operacao.parse(p.body), await taxasDaOrg((await exigir(p)).org_id)));

  // --- Assistente ------------------------------------------------------------
  app.post("/v1/assistente", async (p) => {
    const u = await exigir(p);
    travar(`assistente:${u.id}`, 40, 600);
    const d = z.object({ mensagem: texto(6000, 1), anexo: z.string().max(60_000).nullable().default(null), documento: z.string().regex(/^[0-9a-f]{64}$/).nullable().default(null), anterior: extraccao.nullable().default(null) }).parse(p.body);
    return responder({ ...d, confirmadas: await taxasDaOrg(u.org_id), ia: await contextoIa(u) });
  });
  /** Um ficheiro sem texto vai à IA uma vez. Fica guardado o que se leu, nunca o ficheiro. */
  const lerDigitalizado = async (u: Utilizador, nome: string, tipo: "application/pdf" | "image/jpeg" | "image/png", dados: Uint8Array) => {
    const documento = impressao("ficheiro", dados);
    try { await ler(await contextoIa(u), documento, { ficheiro: { nome, tipo, dados } }); }
    catch (e) {
      const motivo = e instanceof SemIa ? e.message.replace(" Respondi com o motor de regras.", "") : "A leitura não correu bem.";
      if (!(e instanceof SemIa)) console.error("Falhou a leitura do ficheiro:", e instanceof Error ? e.message : e);
      throw new ErroHttp(422, `Este ficheiro é uma imagem, sem texto. ${motivo} Também pode escrever os dados na mensagem.`);
    }
    return { nome, texto: "", documento };
  };
  /** Lê a factura e devolve o texto. O ficheiro não fica guardado. */
  app.post("/v1/assistente/anexo", async (p) => {
    const u = await exigir(p);
    travar(`anexo:${u.id}`, 20, 600);
    const f = await p.file();
    if (!f) throw new ErroHttp(400, "Escolha um ficheiro.");
    const dados = await f.toBuffer();
    let conteudo: string;
    if (dados.subarray(0, 3).toString("hex") === "ffd8ff") return lerDigitalizado(u, f.filename, "image/jpeg", dados);
    if (dados.subarray(0, 4).toString("hex") === "89504e47") return lerDigitalizado(u, f.filename, "image/png", dados);
    let paginas = 0;
    if (dados.subarray(0, 5).toString("latin1") === "%PDF-") {
      try { const pdf = await getDocumentProxy(new Uint8Array(dados)); paginas = pdf.numPages; conteudo = (await extractText(pdf, { mergePages: true })).text; }
      catch { throw new ErroHttp(422, "Não foi possível ler este PDF."); }
      if (conteudo.trim().length < 20) {
        if (paginas > 20) throw new ErroHttp(422, "Este PDF digitalizado tem mais de 20 páginas. Junte só as páginas da factura.");
        return lerDigitalizado(u, f.filename, "application/pdf", dados);
      }
    } else if (/\.(txt|csv)$/i.test(f.filename)) conteudo = dados.toString("utf8");
    else throw new ErroHttp(415, "Envie a factura em PDF, JPG, PNG, TXT ou CSV.");
    return { nome: f.filename, texto: conteudo.slice(0, 60_000), documento: null };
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
  app.delete("/v1/processos/:id", async (p) => { const u = await exigir(p); await obterProcesso(u, pid(p)); const i = pid(p); await lote([["DELETE FROM eventos WHERE processo_id = ?", i], ["DELETE FROM documentos WHERE processo_id = ?", i], ["UPDATE proformas SET processo_id = NULL WHERE processo_id = ?", i], ["DELETE FROM processos WHERE id = ? AND org_id = ?", i, u.org_id]]); return { ok: true }; });
  app.get("/v1/painel", async (p) => {
    const u = await exigir(p);
    const fs = await listarProformas(u.org_id);
    return { ...(await painel(u.org_id, alertasProformas(fs))), facturacao: resumoProformas(fs) };
  });
  app.get("/v1/notificacoes", async (p) => {
    const u = await exigir(p);
    const [subs, ps, fs, lidos] = await Promise.all([alertasSubscricao(u.org_id, !!u.equipa), listar(u.org_id), listarProformas(u.org_id), varios<{ aviso_id: string }>("SELECT aviso_id FROM avisos_lidos WHERE utilizador_id = ?", u.id)]);
    const vistos = new Set(lidos.map((l) => l.aviso_id));
    return { alertas: ordenarAlertas([...subs, ...alertas(ps), ...alertasProformas(fs)]).map((a) => ({ ...a, lido: vistos.has(a.id) })) };
  });
  app.post("/v1/notificacoes/lidas", async (p) => {
    const u = await exigir(p);
    const { ids } = z.object({ ids: z.array(z.string().max(80)).min(1).max(200) }).parse(p.body);
    await lote(ids.map((i): Comando => ["INSERT INTO avisos_lidos VALUES (?,?,?) ON CONFLICT DO NOTHING", u.id, i, agora()]));
    return { ok: true };
  });

  // --- Facturação ------------------------------------------------------------
  const novaProforma = z.object({
    processo_id: z.string().nullable().optional(), cliente_id: z.string().nullable().optional(), notas: texto(1000).default(""), vence_em: z.iso.datetime().nullable().optional(),
    linhas: z.array(z.object({ tipo: z.enum(tiposLinha), descricao: texto(200, 1), quantidade: z.number().positive().max(1e6), preco: quantia, iva: z.union([z.literal(0), z.literal(5), z.literal(7), z.literal(14)]) })).min(1, "Junte pelo menos uma linha").max(60),
  });
  const buscarProforma = async (u: Utilizador, i: string) => { const f = await obterProforma(u.org_id, i); if (!f) throw new ErroHttp(404, "Proforma inexistente."); return f; };
  app.get("/v1/proformas", async (p) => { const fs = await listarProformas((await exigir(p)).org_id); return { proformas: fs, resumo: resumoProformas(fs) }; });
  app.get("/v1/processos/:id/proforma", async (p) => sugerir(await obterProcesso(await exigir(p), pid(p))));
  app.post("/v1/proformas", async (p, r) => {
    const u = await exigir(p);
    const d = novaProforma.parse(p.body);
    await conferirCliente(u, d.cliente_id);
    const x = d.processo_id ? await obterProcesso(u, d.processo_id) : null;
    const { id: novo, comando } = comandoCriar(u.org_id, { ...d, cliente_id: d.cliente_id ?? x?.cliente_id });
    await lote(x ? [comando, evento(x.id, "Proforma criada")] : [comando]);
    return r.code(201).send({ id: novo });
  });
  app.get("/v1/proformas/:id", async (p) => buscarProforma(await exigir(p), pid(p)));
  app.put("/v1/proformas/:id", async (p) => {
    const u = await exigir(p);
    const d = novaProforma.parse(p.body);
    await conferirCliente(u, d.cliente_id);
    await buscarProforma(u, pid(p));
    if (!await editarProforma(u.org_id, pid(p), d)) throw new ErroHttp(409, "Só se editam rascunhos. Anule esta proforma e crie outra.");
    return { ok: true };
  });
  app.post("/v1/proformas/:id/estado", async (p) => {
    const u = await exigir(p);
    const { estado } = z.object({ estado: z.enum(estadosProforma) }).parse(p.body);
    const f = await buscarProforma(u, pid(p));
    if (estado === "enviada" && !f.cliente_id) throw new ErroHttp(422, "Escolha o cliente antes de enviar.");
    if (!podePassar(f.estado, estado) || !await mudarEstado(u.org_id, f.id, f.estado, estado, `${u.nome} (registo interno)`)) throw new ErroHttp(409, "Esta passagem de estado não é possível.");
    if (f.processo_id) await lote([evento(f.processo_id, `Proforma ${f.numero}: ${estado}`)]);
    return { ok: true };
  });
  app.delete("/v1/proformas/:id", async (p) => { const u = await exigir(p); await buscarProforma(u, pid(p)); if (!await correr("DELETE FROM proformas WHERE id = ? AND org_id = ? AND estado = 'rascunho'", pid(p), u.org_id)) throw new ErroHttp(409, "Só se apagam rascunhos. Pode anular a proforma."); return { ok: true }; });
  const enviarProforma = async (r: FastifyReply, ...a: Parameters<typeof documentoProforma>) => r.type("application/pdf").header("content-disposition", `attachment; filename="${a[0].numero.replace(/[ /]/g, "-")}.pdf"`).header("cache-control", "private, no-store").send(await gerarPdf(documentoProforma(...a)));
  app.get("/v1/proformas/:id/pdf", async (p, r) => { const u = await exigir(p); return enviarProforma(r, await buscarProforma(u, pid(p)), { nome: u.org_nome, nif: u.nif, endereco: u.endereco, cedula: u.cedula }); });

  // O limite é por proforma: atrás do site, todos os visitantes chegam com o mesmo IP.
  // Ligação pública: quem a tem vê esta proforma e pode aceitar ou recusar. Não dá acesso a mais nada.
  const publica = async (p: FastifyRequest) => { const chave = z.string().max(64).parse(pid(p)); travar(`publica:${chave}`, 60, 600); const x = await obterPublica(chave); if (!x) throw new ErroHttp(404, "Esta ligação já não é válida."); return x; };
  app.get("/v1/publico/proformas/:id", async (p, r) => {
    const { emissor, proforma: f } = await publica(p);
    return r.header("cache-control", "private, no-store").send({ emissor, numero: f.numero, estado: f.estado, criado_em: f.criado_em, vence_em: f.vence_em, emAtraso: f.emAtraso, cliente: f.cliente_nome, processo: f.processo_titulo, linhas: f.linhas, totais: f.totais, notas: f.notas, respondida_em: f.respondida_em, respondida_por: f.respondida_por });
  });
  app.get("/v1/publico/proformas/:id/pdf", async (p, r) => { const x = await publica(p); return enviarProforma(r, x.proforma, x.emissor); });
  app.post("/v1/publico/proformas/:id", async (p) => {
    const { org, proforma: f } = await publica(p);
    const d = z.object({ aceita: z.boolean(), nome: texto(120, 2) }).parse(p.body);
    if (f.estado !== "enviada") throw new ErroHttp(409, "Esta proforma já foi respondida.");
    if (d.aceita && f.emAtraso) throw new ErroHttp(409, "O prazo desta proforma terminou. Peça uma nova.");
    const para = d.aceita ? "aceite" : "recusada";
    if (!await mudarEstado(org, f.id, "enviada", para, d.nome)) throw new ErroHttp(409, "Esta proforma já foi respondida.");
    if (f.processo_id) await lote([evento(f.processo_id, `Proforma ${f.numero} ${para} por ${d.nome}`)]);
    return { ok: true, estado: para };
  });

  // --- Clientes --------------------------------------------------------------
  app.get("/v1/clientes", async (p) => ({ clientes: await varios("SELECT c.id, c.nome, c.nif, c.email, c.telefone, c.endereco, COUNT(p.id) AS processos FROM clientes c LEFT JOIN processos p ON p.cliente_id = c.id WHERE c.org_id = ? GROUP BY c.id ORDER BY c.nome", (await exigir(p)).org_id) }));
  app.post("/v1/clientes", async (p, r) => { const u = await exigir(p); const d = cliente.parse(p.body); const c = id(); await correr("INSERT INTO clientes VALUES (?,?,?,?,?,?,?,?)", c, u.org_id, d.nome, d.nif, d.email, d.telefone, d.endereco, agora()); return r.code(201).send({ id: c }); });
  app.put("/v1/clientes/:id", async (p) => { const u = await exigir(p); const d = cliente.parse(p.body); const n = await correr("UPDATE clientes SET nome=?, nif=?, email=?, telefone=?, endereco=? WHERE id=? AND org_id=?", d.nome, d.nif, d.email, d.telefone, d.endereco, pid(p), u.org_id); if (!n) throw new ErroHttp(404, "Cliente inexistente."); return { ok: true }; });
  app.delete("/v1/clientes/:id", async (p) => { const u = await exigir(p); await lote([["UPDATE processos SET cliente_id = NULL WHERE cliente_id = ? AND org_id = ?", pid(p), u.org_id], ["UPDATE proformas SET cliente_id = NULL WHERE cliente_id = ? AND org_id = ?", pid(p), u.org_id], ["DELETE FROM clientes WHERE id = ? AND org_id = ?", pid(p), u.org_id]]); return { ok: true }; });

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
