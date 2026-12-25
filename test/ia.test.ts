import assert from "node:assert/strict";
import { test } from "node:test";
process.env.BASE_DADOS = ":memory:";
const { criarApp } = await import("../src/rotas.ts");
const { correr } = await import("../src/db.ts");
const { contaDespachante, planos } = await import("../src/planos.ts");
const app = criarApp();

type Json = Record<string, any>;
const conta = async (email: string) => { const r = await app.inject({ method: "POST", url: "/v1/auth/registar", payload: { nome: "Teste", email, senha: "senha-de-teste-9" } }); assert.equal(r.statusCode, 201, r.body); return String(r.headers["set-cookie"]).split(";")[0]; };
const pedir = async (cookie: string, method: "GET" | "POST" | "DELETE", url: string, payload?: object) => { const r = await app.inject({ method, url, headers: { cookie }, payload }); return { s: r.statusCode, j: r.json() as Json }; };
const juntar = async (cookie: string, nome: string, dados: Buffer, url = "/v1/assistente/anexo") => {
  const f = new FormData(); f.set("ficheiro", new Blob([new Uint8Array(dados)]), nome);
  const q = new Request("http://x", { method: "POST", body: f });
  const r = await app.inject({ method: "POST", url, headers: { cookie, "content-type": q.headers.get("content-type")! }, payload: Buffer.from(await q.arrayBuffer()) });
  return { s: r.statusCode, j: r.json() as Json };
};
const vazio = { regime: null, via: null, incoterm: "CIF", moeda: "USD", cambio: 920, frete: null, seguro: null, origem: "CN", estancia: "AOLAD" };
const item = (descricao: string, codigo: string | null = null) => ({ descricao, quantidade: 10, unidade: "U", valor: 8000, pesoLiquido: null, codigo });

/** Substitui a rede: regista os pedidos à IA e ao Twilio, sem sair do computador. */
async function comRede(ia: (corpo: Json) => object, f: (r: { ia: Json[]; twilio: string[] }) => Promise<void>, sms: (caminho: string) => { s: number; j: object } = () => ({ s: 200, j: { status: "pending" } })) {
  const original = globalThis.fetch, r = { ia: [] as Json[], twilio: [] as string[] };
  process.env.OPENAI_API_KEY = "chave-de-teste";
  globalThis.fetch = async (url, opcoes) => {
    const u = String(url instanceof Request ? url.url : url);
    if (u.includes("api.openai.com")) {
      const corpo = JSON.parse(String(opcoes!.body)) as Json; r.ia.push(corpo);
      return Response.json({ id: "r", object: "response", status: "completed", model: corpo.model, output: [{ type: "message", id: "m", role: "assistant", status: "completed", content: [{ type: "output_text", annotations: [], text: JSON.stringify(ia(corpo)) }] }], usage: { input_tokens: 100, output_tokens: 50, total_tokens: 150 } });
    }
    if (u.includes("verify.twilio.com")) { r.twilio.push(u.split("/").pop()!); const x = sms(u); return Response.json(x.j, { status: x.s }); }
    throw new Error(`pedido inesperado: ${u}`);
  };
  try { await f(r); } finally { globalThis.fetch = original; delete process.env.OPENAI_API_KEY; }
}

test("o mesmo documento só é lido uma vez e o seguimento não o reenvia", async () => {
  const c = await conta("doc@exemplo.test");
  await comRede(() => ({ ...vazio, itens: [item("Computadores portáteis")] }), async (r) => {
    const anexo = "FACTURA 77\n10 laptops 8000 USD CIF Luanda";
    const { j: a } = await pedir(c, "POST", "/v1/assistente", { mensagem: "Analisa esta factura", anexo });
    assert.equal(a.motor, "openai"); assert.equal(a.simulacao.linhas[0].codigo, "8471.30.00");
    assert.equal(r.ia.length, 1); assert.equal(r.ia[0].model, "gpt-6-luna"); assert.equal(r.ia[0].store, false);
    await pedir(c, "POST", "/v1/assistente", { mensagem: "Analisa esta factura", anexo });
    assert.equal(r.ia.length, 1, "segunda leitura vem da memória");
    const { j: b } = await pedir(c, "POST", "/v1/assistente", { mensagem: "muda para o Lobito", anterior: a.extraccao });
    assert.equal(b.simulacao.operacao.estancia, "AOLOB"); assert.equal(r.ia.length, 1, "correcção simples não gasta IA");
    await pedir(c, "POST", "/v1/assistente", { mensagem: "são só para uso num hospital público", anexo });
    assert.equal(r.ia.length, 2); assert.ok(!JSON.stringify(r.ia[1].input).includes("FACTURA 77"), "o documento não volta a ser enviado");
  });
  const { j } = await pedir(c, "GET", "/v1/plano");
  assert.equal(j.analises, 2); assert.equal(j.poupadas, 2); assert.equal(j.limite, 3);
});
test("limite do plano: esgotado, responde o motor de regras; empresas não partilham leituras", async () => {
  const c = await conta("limite@exemplo.test"), outra = await conta("outra@exemplo.test");
  await comRede(() => ({ ...vazio, itens: [item("Arroz branqueado")] }), async (r) => {
    await Promise.all([1, 2, 3, 4, 5].map((n) => pedir(c, "POST", "/v1/assistente", { mensagem: `${n}00 sacos de arroz, 8.000 USD CIF, câmbio 920` })));
    assert.equal(r.ia.length, 3);
    const { j } = await pedir(c, "POST", "/v1/assistente", { mensagem: "900 sacos de arroz, 8.000 USD CIF, câmbio 920" });
    assert.equal(j.motor, "regras"); assert.match(j.texto, /análises de IA deste mês/); assert.equal(j.simulacao.linhas[0].codigo, "1006.30.00");
    await pedir(outra, "POST", "/v1/assistente", { mensagem: "100 sacos de arroz, 8.000 USD CIF, câmbio 920" });
    assert.equal(r.ia.length, 4);
  });
});
test("se a IA falhar, a análise não é descontada", async () => {
  const c = await conta("falha@exemplo.test");
  await comRede(() => { throw new Error("em baixo"); }, async () => {
    const { j } = await pedir(c, "POST", "/v1/assistente", { mensagem: "10 sacos de arroz, 100 USD CIF, câmbio 920" });
    assert.equal(j.motor, "regras"); assert.match(j.texto, /não respondeu/);
  });
  assert.equal((await pedir(c, "GET", "/v1/plano")).j.analises, 0);
});
test("fotografia de factura: lida uma vez pelo modelo de imagem, guardada por empresa", async () => {
  const c = await conta("foto@exemplo.test"), outra = await conta("foto2@exemplo.test");
  const png = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from("imagem de teste")]);
  await comRede(() => ({ ...vazio, itens: [item("Arroz branqueado")] }), async (r) => {
    const { s, j } = await juntar(c, "f.png", png); assert.equal(s, 200, JSON.stringify(j)); assert.equal(r.ia[0].model, "gpt-6.1-terra");
    await juntar(c, "outro-nome.png", png); assert.equal(r.ia.length, 1);
    const { j: a } = await pedir(c, "POST", "/v1/assistente", { mensagem: "Analisa esta factura", documento: j.documento });
    assert.equal(a.simulacao.linhas[0].codigo, "1006.30.00"); assert.equal(r.ia.length, 1);
    assert.equal((await pedir(outra, "POST", "/v1/assistente", { mensagem: "Analisa esta factura", documento: j.documento })).s, 422, "isolamento entre empresas");
  });
  assert.equal((await juntar(outra, "f.png", png)).s, 422, "sem IA explica o que fazer");
});
test("aprende o código confirmado num processo, e esquece quando se pede", async () => {
  const c = await conta("memoria@exemplo.test");
  const pergunta = { mensagem: "10 sacos de arroz, 1.000 USD CIF, câmbio 920" };
  const operacao = { regime: "IM4", via: "maritima", incoterm: "CIF", moeda: "USD", cambio: 920, estancia: "AOLAD", itens: [{ descricao: "Arroz", codigo: "1006.40.00", quantidade: 1, valor: 900 }] };
  const codigo = async () => (await pedir(c, "POST", "/v1/assistente", pergunta)).j.classificacao[0].codigo;
  assert.equal(await codigo(), "1006.30.00");
  assert.equal((await pedir(c, "POST", "/v1/processos", { titulo: "Arroz partido", operacao })).s, 201);
  assert.equal(await codigo(), "1006.40.00");
  await pedir(c, "DELETE", "/v1/ia/memoria");
  assert.equal(await codigo(), "1006.30.00");
});
test("telefone: só Angola, três envios por dia, um número por conta e IA só depois de validar", async () => {
  Object.assign(process.env, { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "x", TWILIO_VERIFY_SERVICE_SID: "VA1" });
  const c = await conta("tel@exemplo.test"), outra = await conta("tel2@exemplo.test");
  try {
    await comRede(() => ({ ...vazio, itens: [item("Arroz branqueado")] }), async (r) => {
      const frase = { mensagem: "10 sacos de arroz, 1.000 USD CIF, câmbio 920" };
      assert.match((await pedir(c, "POST", "/v1/assistente", frase)).j.texto, /valide o telefone/); assert.equal(r.ia.length, 0);
      assert.equal((await pedir(c, "POST", "/v1/telefone/enviar", { telefone: "+351 912 345 678" })).s, 422);
      for (const s of [200, 200, 200, 429]) assert.equal((await pedir(c, "POST", "/v1/telefone/enviar", { telefone: "923 000 001" })).s, s);
      assert.equal(r.twilio.length, 3);
      assert.equal((await pedir(c, "POST", "/v1/telefone/confirmar", { codigo: "123456" })).s, 200);
      assert.equal((await pedir(outra, "POST", "/v1/telefone/enviar", { telefone: "+244923000001" })).s, 409);
      assert.equal((await pedir(c, "POST", "/v1/assistente", frase)).j.motor, "openai");
    }, (u) => ({ s: 200, j: { status: u.endsWith("VerificationCheck") ? "approved" : "pending" } }));
    await comRede(() => ({}), async () => {
      await pedir(outra, "POST", "/v1/telefone/enviar", { telefone: "923000002" });
      assert.equal((await pedir(outra, "POST", "/v1/telefone/confirmar", { codigo: "000000" })).s, 422);
    }, (u) => (u.endsWith("VerificationCheck") ? { s: 404, j: { code: 20404 } } : { s: 201, j: { status: "pending" } }));
  } finally { for (const k of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_VERIFY_SERVICE_SID"]) delete process.env[k]; }
});
test("plano despachante: o preço cobre os custos com 10 clientes e deixa 15 mil Kz", async () => {
  const x = contaDespachante();
  assert.ok(planos.despachante.preco >= x.minimo && planos.despachante.preco - x.minimo < 500, JSON.stringify(x));
  const c = await conta("plano@exemplo.test");
  await correr("INSERT INTO planos_org (org_id, plano, desde) SELECT org_id, 'despachante', '2026-12-25' FROM utilizadores WHERE email = ?", "plano@exemplo.test");
  assert.equal((await pedir(c, "GET", "/v1/plano")).j.limite, 200);
});
test("subscrição: comprovativo, confirmação pela equipa e plano activo por um mês", async () => {
  const c = await conta("paga@exemplo.test"), outra = await conta("curiosa@exemplo.test"), equipa = await conta("equipa@exemplo.test");
  const pdf = Buffer.from("%PDF-1.4 comprovativo"), url = "/v1/subscricao?plano=despachante";
  assert.equal((await juntar(c, "c.pdf", pdf, url)).s, 503, "sem dados de pagamento não aceita");
  Object.assign(process.env, { PAGAMENTO_EXPRESS: "900 000 000", PAGAMENTO_TITULAR: "Titular de teste" });
  try {
    assert.equal((await juntar(c, "c.html", Buffer.from("<script>"), url)).s, 415);
    assert.equal((await juntar(c, "c.pdf", pdf, "/v1/subscricao?plano=iniciante")).s, 400);
    const envios = await Promise.all([juntar(c, "c.pdf", pdf, url), juntar(c, "c.pdf", pdf, url)]);
    assert.deepEqual(envios.map((e) => e.s).sort(), [201, 409], "um só pedido de cada vez");
    const pagamento = envios.find((e) => e.s === 201)!.j.id;
    assert.equal((await pedir(c, "GET", "/v1/plano")).j.plano, "iniciante", "enviar não activa nada");
    assert.equal((await pedir(c, "GET", "/v1/equipa/pagamentos")).s, 404);
    assert.equal((await pedir(c, "POST", `/v1/equipa/pagamentos/${pagamento}`, { aceitar: true })).s, 404, "o cliente não confirma o próprio pagamento");
    assert.equal((await pedir(outra, "GET", `/v1/pagamentos/${pagamento}/comprovativo`)).s, 404);
    await correr("INSERT INTO equipa (utilizador_id, desde) SELECT id, '2026-12-25' FROM utilizadores WHERE email = ?", "equipa@exemplo.test");
    assert.equal((await app.inject({ url: `/v1/pagamentos/${pagamento}/comprovativo`, headers: { cookie: equipa } })).body, pdf.toString());
    assert.equal((await pedir(equipa, "POST", `/v1/equipa/pagamentos/${pagamento}`, { aceitar: false })).s, 422, "recusar exige motivo");
    const decisoes = await Promise.all([1, 2].map(() => pedir(equipa, "POST", `/v1/equipa/pagamentos/${pagamento}`, { aceitar: true })));
    assert.deepEqual(decisoes.map((d) => d.s).sort(), [200, 409], "não soma dois meses");
    const { j } = await pedir(c, "GET", "/v1/subscricao");
    assert.equal(j.plano, "despachante"); const dias = (new Date(j.ate).getTime() - Date.now()) / 864e5; assert.ok(dias > 27 && dias < 32, String(dias));
    assert.ok((await pedir(c, "GET", "/v1/notificacoes")).j.alertas.some((a: Json) => a.titulo === "Pagamento confirmado"));
    await correr("UPDATE planos_org SET ate = '2026-01-01T00:00:00.000Z' WHERE org_id = (SELECT org_id FROM utilizadores WHERE email = ?)", "paga@exemplo.test");
    assert.equal((await pedir(c, "GET", "/v1/plano")).j.plano, "iniciante", "ao fim do mês volta ao plano gratuito");
  } finally { delete process.env.PAGAMENTO_EXPRESS; delete process.env.PAGAMENTO_TITULAR; }
});
