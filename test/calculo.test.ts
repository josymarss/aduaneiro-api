import assert from "node:assert/strict";
import { test } from "node:test";
import { aplicarMinimo, calcular, ErroNegocio, type Operacao } from "../src/calculo.ts";
import { pesquisar, resolverCodigo } from "../src/pauta.ts";

const em2026 = new Date("2026-06-01");
const base: Operacao = { regime: "IM4", via: "maritima", incoterm: "FOB", moeda: "USD", cambio: 1000, frete: 100, seguro: 0, outrasDespesas: 0, origem: "TH", estancia: "AOLAD", itens: [{ descricao: "Arroz", codigo: "1006.30.00", quantidade: 1, valor: 900 }] };

test("importação definitiva: direitos 20%, emolumentos 2%, IVA 5% sobre a base alargada", () => {
  const { totais: t, completo } = calcular(base, {}, em2026);
  assert.equal(t.valorAduaneiro, 1_000_000);
  assert.equal(t.direitos, 200_000);
  assert.equal(t.emolumentos, 20_000);
  assert.equal(t.iva, 61_000);
  assert.equal(t.aPagar, 281_000);
  assert.equal(completo, true);
});
test("CIF não soma o frete outra vez", () => assert.equal(calcular({ ...base, incoterm: "CIF" }, {}, em2026).totais.valorAduaneiro, 900_000));
test("o mínimo de 5% só vale em 2026 e não atinge mercadoria livre", () => {
  assert.equal(aplicarMinimo(2, 2026), 5); assert.equal(aplicarMinimo(0, 2026), 0); assert.equal(aplicarMinimo(20, 2026), 20); assert.equal(aplicarMinimo(2, 2027), 2);
});
test("taxa desconhecida deixa o cálculo incompleto até ser confirmada", () => {
  const op = { ...base, itens: [{ descricao: "Portátil", codigo: "8471.30", quantidade: 1, valor: 900 }] };
  const s = calcular(op, {}, em2026);
  assert.equal(s.completo, false); assert.equal(s.linhas[0].taxas.direitos, null);
  const c = calcular(op, { "8471.30": { direitos: 10 } }, em2026);
  assert.equal(c.completo, true); assert.equal(c.totais.direitos, 100_000);
});
test("bebidas espirituosas não usam a taxa de IEC revogada", () => assert.equal(resolverCodigo("2208.30.00")!.iec, null));
test("importação temporária suspende os direitos e pede garantia", () => {
  const { totais: t } = calcular({ ...base, regime: "IM5" }, {}, em2026);
  assert.equal(t.direitos, 0); assert.equal(t.aPagar, 20_000); assert.equal(t.garantia, 261_000);
});
test("trânsito paga o emolumento fixo de 2026", () => assert.equal(calcular({ ...base, regime: "IM8" }, {}, em2026).totais.aPagar, 56_200));
test("Cabinda aplica IVA de 1%", () => assert.equal(calcular({ ...base, estancia: "AOCAB" }, {}, em2026).linhas[0].taxas.iva, 1));
test("sem câmbio não há totais e o cálculo fica incompleto", () => { const s = calcular({ ...base, cambio: null }, {}, em2026); assert.equal(s.completo, false); assert.equal(s.totais.aPagar, 0); });
test("código inexistente nos capítulos completos é rejeitado", () => assert.throws(() => calcular({ ...base, itens: [{ ...base.itens[0], codigo: "1006.99.99" }] }), ErroNegocio));
test("a soma das linhas bate com os totais", () => {
  const s = calcular({ ...base, itens: [{ descricao: "a", codigo: "1006.30.00", quantidade: 1, valor: 333.33 }, { descricao: "b", codigo: "1701.99.10", quantidade: 3, valor: 566.67 }] }, {}, em2026);
  assert.ok(Math.abs(s.linhas.reduce((x, l) => x + l.total, 0) - s.totais.aPagar) < 0.01);
});
test("pesquisa por palavras do dia-a-dia", () => {
  for (const [q, c] of [["arroz", "1006.30.00"], ["laptops", "8471.30"], ["geradores", "8502.11"], ["pneus de camião", "4011.20"], ["peças de automóvel", "8708.99"], ["telemóveis", "8517.13"], ["cabos eléctricos", "8544.49"]]) assert.equal(pesquisar(q, 1)[0]?.codigo, c, q);
});
