import { randomBytes } from "node:crypto";
import type { ItemEntrada, Operacao } from "./calculo.ts";
import { agora, correr, id } from "./db.ts";
import { construir } from "./documentos/modelo.ts";
import { criar, obter, registar, type Estado } from "./processos.ts";
import { cifrarSenha } from "./seguranca.ts";

/** Dados inventados, só para estudo. Cada visitante recebe a sua cópia. */
const CAMBIO_EXEMPLO = 920;
const clientes = [
  ["Mercearia Kianda (exemplo)", "5000000001"], ["Construções Muxima (exemplo)", "5000000002"], ["Tecno Ingombota (exemplo)", "5000000003"],
];
const linha = (descricao: string, codigo: string, quantidade: number, unidade: string, valor: number, pesoLiquido: number): ItemEntrada => ({ descricao, codigo, quantidade, unidade, valor, pesoLiquido, pesoBruto: Math.round(pesoLiquido * 1.04) });
type Caso = { titulo: string; cliente: number; mes: number; estado: Estado; canal?: string; chegadaHa?: number; origem: string; estancia?: string; via?: Operacao["via"]; frete: number; seguro: number; itens: ItemEntrada[]; docs: string[] };
const tudo = ["factura", "transporte", "packing", "nif", "licenca", "origem", "cnca", "aut-1", "aut-2"];
const casos: Caso[] = [
  { titulo: "Arroz agulha, 2 contentores", cliente: 0, mes: 11, estado: "concluido", canal: "verde", chegadaHa: 320, origem: "TH", frete: 4200, seguro: 310, itens: [linha("Arroz agulha branco", "1006.30.00", 2000, "saco", 31000, 50000)], docs: tudo },
  { titulo: "Óleo de soja refinado", cliente: 0, mes: 9, estado: "concluido", canal: "amarelo", chegadaHa: 250, origem: "BR", frete: 2600, seguro: 180, itens: [linha("Óleo de soja refinado", "1507.90.90", 18000, "L", 24500, 16500)], docs: tudo },
  { titulo: "Estruturas metálicas para armazém", cliente: 1, mes: 8, estado: "concluido", canal: "vermelho", chegadaHa: 215, origem: "PT", estancia: "AOLOB", frete: 5200, seguro: 420, itens: [linha("Estrutura metálica", "7308.90", 26000, "Kg", 39000, 26000)], docs: tudo },
  { titulo: "Coxas de frango congeladas", cliente: 0, mes: 6, estado: "concluido", canal: "verde", chegadaHa: 170, origem: "BR", frete: 5100, seguro: 390, itens: [linha("Coxas de frango", "0207.14.60", 27000, "Kg", 41500, 27000)], docs: tudo },
  { titulo: "Conservas de atum e sardinha", cliente: 0, mes: 5, estado: "concluido", canal: "verde", chegadaHa: 140, origem: "MA", frete: 1900, seguro: 160, itens: [linha("Atum em lata", "1604.14.00", 9000, "Kg", 21800, 9000), linha("Sardinha em lata", "1604.13.00", 7000, "Kg", 12600, 7000)], docs: tudo },
  { titulo: "Açúcar branco", cliente: 0, mes: 3, estado: "concluido", canal: "azul", chegadaHa: 80, origem: "BR", frete: 3900, seguro: 240, itens: [linha("Açúcar branco", "1701.99.10", 54000, "Kg", 33500, 54000)], docs: tudo },
  { titulo: "Leite em pó", cliente: 0, mes: 2, estado: "pagamento", canal: "verde", chegadaHa: 45, origem: "NL", frete: 2800, seguro: 260, itens: [linha("Leite em pó", "0402.21.10", 12000, "Kg", 44800, 12000)], docs: tudo },
  { titulo: "Peças e artigos de aço", cliente: 1, mes: 1, estado: "verificacao", canal: "vermelho", chegadaHa: 28, origem: "CN", frete: 3300, seguro: 280, itens: [linha("Obras de aço", "7326.90", 14000, "Kg", 28700, 14000)], docs: tudo.slice(0, 6) },
  { titulo: "Carapau congelado", cliente: 0, mes: 0, estado: "documentacao", chegadaHa: 10, origem: "NA", frete: 1700, seguro: 120, itens: [linha("Carapau congelado", "0303.55.00", 24000, "Kg", 26400, 24000)], docs: ["factura", "transporte", "packing", "nif"] },
  { titulo: "Computadores e impressoras", cliente: 2, mes: 0, estado: "rascunho", chegadaHa: 2, origem: "CN", via: "aerea", frete: 1450, seguro: 130, itens: [linha("Computadores portáteis", "8471.30", 40, "U", 27600, 96), linha("Impressoras multifunções", "8443.31", 12, "U", 3480, 140)], docs: ["factura"] },
];

export async function criarDemonstracao(): Promise<string> {
  correr("DELETE FROM organizacoes WHERE demo = 1 AND criado_em < ?", new Date(Date.now() - 7 * 864e5).toISOString());
  const org = id(), utilizador = id(), quando = agora();
  const senha = await cifrarSenha(randomBytes(24).toString("hex"));
  correr("INSERT INTO organizacoes VALUES (?,?,?,?,?,1,?)", org, "Despachos Exemplo (demonstração)", "5000000000", "Luanda", "EX-000", quando);
  correr("INSERT INTO utilizadores VALUES (?,?,?,?,?,'[]',0,?)", utilizador, org, "Visitante", `visitante-${utilizador.slice(0, 8)}@demonstracao.invalid`, senha, quando);
  const ids = clientes.map(([nome, nif]) => { const c = id(); correr("INSERT INTO clientes (id, org_id, nome, nif, endereco, criado_em) VALUES (?,?,?,?,?,?)", c, org, nome, nif, "Luanda", quando); return c; });
  const hoje = new Date();
  for (const c of casos) {
    const criado = c.mes === 0 ? new Date(hoje.getTime() - 3600_000 * (3 + casos.indexOf(c))) : new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - c.mes, 8, 9));
    const pid = criar(org, {
      titulo: c.titulo, cliente_id: ids[c.cliente], fornecedor: "Fornecedor de exemplo", chegada: c.chegadaHa === undefined ? null : new Date(hoje.getTime() - c.chegadaHa * 864e5).toISOString(),
      transporte: c.estado === "rascunho" ? {} : { documento: `BL-EXEMPLO-${c.mes}${c.cliente}`, meio: "Navio de exemplo", volumes: "1" },
      operacao: { regime: "IM4", via: c.via ?? "maritima", incoterm: "FOB", moeda: "USD", cambio: CAMBIO_EXEMPLO, frete: c.frete, seguro: c.seguro, outrasDespesas: 0, origem: c.origem, estancia: c.estancia ?? "AOLAD", itens: c.itens },
    }, { criado: criado.toISOString(), estado: c.estado, canal: c.canal ?? null, recebidos: c.docs });
    if (c.canal) registar(pid, `Canal ${c.canal} atribuído`, criado.toISOString());
    if (c.estado === "concluido") registar(pid, "Estado: Desalfandegado", criado.toISOString());
    if (["Leite em pó", "Carapau congelado"].includes(c.titulo)) {
      const p = obter(org, pid)!;
      const doc = construir("du", p.simulacao, { importador: { nome: clientes[c.cliente][0], nif: clientes[c.cliente][1] }, fornecedor: p.fornecedor, transporte: p.transporte, recebidos: p.recebidos, despachante: { nome: "Despachos Exemplo", cedula: "EX-000" } }, p.referencia, criado);
      correr("INSERT INTO documentos VALUES (?,?,?,?,?,?,?,?)", id(), org, pid, "du", `${doc.titulo}: ${c.titulo}`, p.referencia, JSON.stringify(doc), criado.toISOString());
    }
  }
  return utilizador;
}
