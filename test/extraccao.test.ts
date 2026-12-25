import assert from "node:assert/strict";
import { test } from "node:test";
import { extrairPorRegras, lerNumero } from "../src/assistente/extraccao.ts";

test("números à portuguesa e à inglesa", () => {
  for (const [s, n] of [["8.000", 8000], ["8.000,50", 8000.5], ["8,000.50", 8000.5], ["12,5", 12.5], ["1 500", 1500], ["1500.5", 1500.5]] as const) assert.equal(lerNumero(s), n, s);
});
test("pedido completo", () => {
  const e = extrairPorRegras("500 sacos de 25 kg de arroz da Tailândia, 9.000 USD FOB, frete 1.200, seguro 90, para Luanda");
  assert.deepEqual([e.itens[0].descricao, e.itens[0].quantidade, e.itens[0].valor, e.itens[0].pesoLiquido], ["arroz", 500, 9000, 12500]);
  assert.deepEqual([e.origem, e.estancia, e.incoterm, e.moeda, e.frete, e.seguro], ["TH", "AOLAD", "FOB", "USD", 1200, 90]);
});
test("preço unitário multiplica pela quantidade", () => {
  const e = extrairPorRegras("10 laptops a 800 USD cada e 5 impressoras por 1.500 USD da China, CIF");
  assert.deepEqual(e.itens.map((i) => i.valor), [8000, 1500]);
});

test("factura: preço depois da vírgula pertence à mercadoria da mesma linha", () => {
  const e = extrairPorRegras("20 geradores a 2.250 USD cada\n100 pneus de camião, 18.000 USD\nFOB China frete 3.200 USD");
  assert.deepEqual(e.itens.map((i) => [i.descricao, i.valor]), [["geradores", 45000], ["pneus de camião", 18000]]);
  assert.equal(e.frete, 3200);
  const t = extrairPorRegras("10 laptops 5.000 USD, 4 impressoras, total 7.000 USD");
  assert.deepEqual(t.itens.map((i) => i.valor), [5000, 2000]);
});
test("preço com «a» é por unidade e o nome mantém os acentos", () => {
  const e = extrairPorRegras("10 portáteis a 800 USD, 20 telemóveis a 300 USD e 500 sacos de 25 kg de arroz a 18 USD, da China, FOB, para Luanda");
  assert.deepEqual(e.itens.map((i) => [i.descricao, i.valor]), [["portáteis", 8000], ["telemóveis", 6000], ["arroz", 9000]]);
  assert.deepEqual(extrairPorRegras("10 portáteis a 8.000 USD no total").itens.map((i) => i.valor), [8000]);
});
