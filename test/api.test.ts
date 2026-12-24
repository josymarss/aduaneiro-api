import assert from "node:assert/strict";
import { test } from "node:test";
process.env.BASE_DADOS = ":memory:";
delete process.env.OPENAI_API_KEY;
const { criarApp } = await import("../src/rotas.ts");
const app = criarApp();
const conta = async (caminho: string, payload?: object) => { const r = await app.inject({ method: "POST", url: caminho, payload }); assert.ok(r.statusCode < 300, r.body); return String(r.headers["set-cookie"]).split(";")[0]; };
const pedir = async (cookie: string, method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, payload?: object) => { const r = await app.inject({ method, url, headers: { cookie }, payload }); return { r, j: r.headers["content-type"]?.toString().includes("json") ? r.json() : null }; };
const operacao = { regime: "IM4", via: "maritima", incoterm: "FOB", moeda: "USD", cambio: 920, frete: 100, seguro: 10, estancia: "AOLAD", origem: "TH", itens: [{ descricao: "Arroz", codigo: "1006.30.00", quantidade: 10, valor: 900 }] };

test("rotas privadas exigem sessão", async () => {
  for (const u of ["/v1/eu", "/v1/processos", "/v1/painel", "/v1/pauta?q=arroz", "/v1/documentos"]) assert.equal((await app.inject(u)).statusCode, 401, u);
});
test("conta: registo, email repetido, senha errada e sessão terminada", async () => {
  const d = { nome: "Ana Teste", email: "ana@exemplo.test", senha: "senha-de-teste-1" };
  const c = await conta("/v1/auth/registar", d);
  assert.equal((await pedir(c, "GET", "/v1/eu")).j.nome, "Ana Teste");
  assert.equal((await app.inject({ method: "POST", url: "/v1/auth/registar", payload: d })).statusCode, 409);
  assert.equal((await app.inject({ method: "POST", url: "/v1/auth/entrar", payload: { ...d, senha: "errada" } })).statusCode, 401);
  await pedir(c, "POST", "/v1/auth/sair");
  assert.equal((await pedir(c, "GET", "/v1/eu")).r.statusCode, 401);
});
test("processo completo: criar, documentar, gerar PDF e DOCX", async () => {
  const c = await conta("/v1/auth/registar", { nome: "Rui Teste", email: "rui@exemplo.test", senha: "senha-de-teste-2" });
  const { j: novo } = await pedir(c, "POST", "/v1/processos", { titulo: "Arroz", operacao });
  await pedir(c, "PATCH", `/v1/processos/${novo.id}`, { estado: "documentacao", recebidos: ["factura"] });
  const { j: p } = await pedir(c, "GET", `/v1/processos/${novo.id}`);
  assert.match(p.referencia, /^ADU-\d{4}-0001$/); assert.equal(p.estado, "documentacao"); assert.ok(p.eventos.length >= 3);
  for (const tipo of ["du", "simulacao", "licenca", "instrucoes", "checklist"]) {
    const { j: d } = await pedir(c, "POST", "/v1/documentos", { tipo, processo_id: novo.id });
    const pdf = await pedir(c, "GET", `/v1/documentos/${d.id}/pdf`); assert.equal(pdf.r.rawPayload.subarray(0, 5).toString(), "%PDF-");
    const docx = await pedir(c, "GET", `/v1/documentos/${d.id}/docx`); assert.equal(docx.r.rawPayload.subarray(0, 2).toString(), "PK");
  }
  const outro = await conta("/v1/auth/demo");
  assert.equal((await pedir(outro, "GET", `/v1/processos/${novo.id}`)).r.statusCode, 404, "isolamento entre organizações");
  assert.equal((await pedir(outro, "PATCH", `/v1/processos/${novo.id}`, { titulo: "x2" })).r.statusCode, 404);
});
test("demonstração traz dados e painel coerente", async () => {
  const c = await conta("/v1/auth/demo");
  const { j } = await pedir(c, "GET", "/v1/painel");
  assert.equal(j.meses.length, 12); assert.equal(j.indicadores.activos + j.indicadores.concluidos, 10); assert.ok(j.alertas.length > 0);
  const x = j.composicao; assert.ok(Math.abs(x.direitos + x.iva + x.iec + x.emolumentos - j.indicadores.imposicoes) < 1);
});
test("assistente: gera, continua a conversa e aprende a taxa confirmada", async () => {
  const c = await conta("/v1/auth/demo");
  const { j: a } = await pedir(c, "POST", "/v1/assistente", { mensagem: "10 laptops da China, 8.000 USD CIF, câmbio 920, para Luanda" });
  assert.equal(a.motor, "regras"); assert.equal(a.simulacao.linhas[0].codigo, "8471.30.00"); assert.equal(a.simulacao.completo, true); assert.equal(a.simulacao.linhas[0].taxas.fonteDireitos, "digitalizada");
  await pedir(c, "PUT", "/v1/pauta/8471.30.00/taxa", { direitos: 10 });
  const { j: b } = await pedir(c, "POST", "/v1/assistente", { mensagem: "muda para o Lobito", anterior: a.extraccao });
  assert.equal(b.simulacao.operacao.estancia, "AOLOB"); assert.equal(b.simulacao.completo, true); assert.equal(b.simulacao.totais.direitos, 736_000);
});
test("dados inválidos devolvem erros legíveis", async () => {
  const c = await conta("/v1/auth/demo");
  assert.equal((await pedir(c, "POST", "/v1/calculo", { ...operacao, itens: [] })).r.statusCode, 400);
  assert.equal((await pedir(c, "POST", "/v1/calculo", { ...operacao, itens: [{ ...operacao.itens[0], codigo: "1006.99.99" }] })).r.statusCode, 422);
});
test("processos criados ao mesmo tempo recebem referências diferentes", async () => {
  const c = await conta("/v1/auth/registar", { nome: "Eva Teste", email: "eva@exemplo.test", senha: "senha-de-teste-3" });
  await Promise.all(Array.from({ length: 5 }, () => pedir(c, "POST", "/v1/processos", { titulo: "Arroz", operacao })));
  const { j } = await pedir(c, "GET", "/v1/processos");
  assert.deepEqual(j.processos.map((p: { referencia: string }) => p.referencia.slice(-4)).sort(), ["0001", "0002", "0003", "0004", "0005"]);
});
test("eliminar cliente mantém o processo; eliminar processo leva os documentos", async () => {
  const c = await conta("/v1/auth/registar", { nome: "Ivo Teste", email: "ivo@exemplo.test", senha: "senha-de-teste-4" });
  const { j: cli } = await pedir(c, "POST", "/v1/clientes", { nome: "Cliente" });
  const { j: p } = await pedir(c, "POST", "/v1/processos", { titulo: "Arroz", operacao, cliente_id: cli.id });
  await pedir(c, "POST", "/v1/documentos", { tipo: "du", processo_id: p.id });
  await pedir(c, "DELETE", `/v1/clientes/${cli.id}`);
  assert.equal((await pedir(c, "GET", `/v1/processos/${p.id}`)).j.cliente_id, null);
  await pedir(c, "DELETE", `/v1/processos/${p.id}`);
  assert.equal((await pedir(c, "GET", `/v1/processos/${p.id}`)).r.statusCode, 404);
  assert.equal((await pedir(c, "GET", "/v1/documentos")).j.documentos.length, 0);
});

test("facturação: rascunho, envio, aceitação pelo cliente e pagamento", async () => {
  const c = await conta("/v1/auth/registar", { nome: "Lia Teste", email: "lia@exemplo.test", senha: "senha-de-teste-5" });
  const { j: cli } = await pedir(c, "POST", "/v1/clientes", { nome: "Cliente Um" });
  const { j: p } = await pedir(c, "POST", "/v1/processos", { titulo: "Arroz", operacao, cliente_id: cli.id });
  const { j: s } = await pedir(c, "GET", `/v1/processos/${p.id}/proforma`);
  assert.equal(s.linhas[0].preco, 45_000); assert.equal(s.linhas.at(-1).iva, 0, "as imposições pagas por conta do cliente não levam IVA");
  const { j: a } = await pedir(c, "POST", "/v1/proformas", { processo_id: p.id, linhas: s.linhas });
  const { j: f } = await pedir(c, "GET", `/v1/proformas/${a.id}`);
  assert.match(f.numero, /^PP \d{4}\/0001$/); assert.equal(f.cliente_nome, "Cliente Um"); assert.equal(f.totais.iva, 6300);
  const publico = `/v1/publico/proformas/${f.token}`;
  assert.equal((await app.inject(publico)).statusCode, 404, "um rascunho não é público");
  assert.equal((await pedir(c, "POST", `/v1/proformas/${a.id}/estado`, { estado: "paga" })).r.statusCode, 409);
  await pedir(c, "POST", `/v1/proformas/${a.id}/estado`, { estado: "enviada" });
  assert.equal((await pedir(c, "PUT", `/v1/proformas/${a.id}`, { linhas: s.linhas })).r.statusCode, 409, "depois de enviada não se edita");
  const visto = await app.inject(publico); assert.equal(visto.statusCode, 200); assert.ok(!visto.body.includes(f.token) && !visto.body.includes(p.id));
  assert.equal((await app.inject({ method: "POST", url: publico, payload: { aceita: true, nome: "Sr. Um" } })).statusCode, 200);
  assert.equal((await app.inject({ method: "POST", url: publico, payload: { aceita: false, nome: "Outro" } })).statusCode, 409);
  const { j: n } = await pedir(c, "GET", "/v1/notificacoes"); const aviso = n.alertas.find((x: { id: string }) => x.id === `${a.id}-aceite`); assert.equal(aviso.lido, false);
  await pedir(c, "POST", "/v1/notificacoes/lidas", { ids: [aviso.id] });
  assert.equal((await pedir(c, "GET", "/v1/notificacoes")).j.alertas.find((x: { id: string }) => x.id === aviso.id).lido, true);
  await pedir(c, "POST", `/v1/proformas/${a.id}/estado`, { estado: "paga" });
  assert.equal((await pedir(c, "GET", "/v1/painel")).j.facturacao.recebido, f.total);
  assert.equal((await pedir(c, "GET", `/v1/proformas/${a.id}/pdf`)).r.rawPayload.subarray(0, 5).toString(), "%PDF-");
  const outro = await conta("/v1/auth/demo");
  assert.equal((await pedir(outro, "GET", `/v1/proformas/${a.id}`)).r.statusCode, 404, "isolamento entre organizações");
  assert.equal((await pedir(outro, "POST", "/v1/proformas", { processo_id: p.id, linhas: s.linhas })).r.statusCode, 404);
});
