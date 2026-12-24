import { glossario } from "../academia.ts";
import { calcular, ErroNegocio, type Operacao, type Simulacao, type TaxasConfirmadas } from "../calculo.ts";
import { obterCambio } from "../cambio.ts";
import { formatarCodigo, pesquisar, resolverCodigo, type Resultado } from "../pauta.ts";
import { estancias, paises } from "../regras.ts";
import { kz, numero, termos } from "../texto.ts";
import { extrairPorRegras, type Extraccao } from "./extraccao.ts";
import { extrairComIa, iaDisponivel } from "./openai.ts";

export type Alternativa = Pick<Resultado, "codigo" | "descricao" | "direitos" | "confianca">;
export type Resposta = {
  motor: "openai" | "regras";
  texto: string;
  extraccao: Extraccao | null;
  simulacao: Simulacao | null;
  classificacao: Array<{ descricao: string; codigo: string | null; confianca: number; alternativas: Alternativa[] }>;
  faltam: string[];
};

const alternativa = ({ codigo, descricao, direitos, confianca }: Resultado): Alternativa => ({ codigo, descricao, direitos, confianca });

function explicar(mensagem: string): string | null {
  const q = termos(mensagem);
  const pergunta = /\?|^(o que|que|qual|quais|como|quanto|quando|explica|significa|define)/i.test(mensagem.trim());
  if (!pergunta || /\d{3,}/.test(mensagem)) return null;
  const achados = glossario
    .map((g) => ({ g, n: Math.max(0, ...g.chaves.map((c) => termos(c)).map((c) => (c.length && c.every((t) => q.includes(t)) ? c.length : 0))) }))
    .filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  return achados.length ? achados.slice(0, 2).map(({ g }) => `${g.termo}: ${g.texto}`).join("\n\n") : null;
}

const juntar = (novo: Extraccao, antes: Extraccao | null): Extraccao => {
  if (!antes) return novo;
  // Num seguimento ("muda para o Lobito"), palavras que não são mercadoria não substituem os itens.
  const semMercadoria = novo.itens.every((i) => !i.descricao || (i.valor === null && i.quantidade === 1 && (pesquisar(i.descricao, 1)[0]?.confianca ?? 0) < 0.6));
  const itens = semMercadoria ? antes.itens.map((i) => ({ ...i })) : novo.itens;
  const valor = novo.itens.find((i) => !i.descricao)?.valor;
  if (semMercadoria && valor && itens.length === 1) itens[0].valor = valor;
  const r: Extraccao = { ...antes, itens, valorRepartido: semMercadoria ? antes.valorRepartido : novo.valorRepartido };
  for (const k of ["via", "incoterm", "moeda", "cambio", "frete", "seguro", "origem", "estancia", "regime"] as const) if (novo[k] !== null) Object.assign(r, { [k]: novo[k] });
  return r;
};

export async function responder(p: { mensagem: string; anexo: string | null; anterior: Extraccao | null; confirmadas: TaxasConfirmadas }): Promise<Resposta> {
  const vazia = { extraccao: p.anterior, simulacao: null, classificacao: [], faltam: [] };
  let motor: Resposta["motor"] = "regras";
  if (!p.anexo) {
    const texto = explicar(p.mensagem);
    if (texto) return { motor, texto, ...vazia };
  }

  let ex: Extraccao | null = null;
  let falhaIa = false;
  if (iaDisponivel()) {
    try { ex = await extrairComIa(p.mensagem, p.anexo, p.anterior); motor = "openai"; }
    catch (erro) { falhaIa = true; console.error("IA indisponível, a usar o motor de regras:", erro instanceof Error ? erro.message : erro); }
  }
  ex ??= juntar(extrairPorRegras([p.mensagem, p.anexo].filter(Boolean).join("\n")), p.anterior);
  ex.itens = ex.itens.filter((i) => i.descricao).slice(0, 60);
  if (!ex.itens.length) {
    return { motor, ...vazia, texto: "Não identifiquei nenhuma mercadoria. Diga o que vai importar, a quantidade e o valor. Por exemplo: «500 sacos de 25 kg de arroz da Tailândia, 9.000 USD FOB, frete 1.200, para Luanda»." };
  }

  let classificacao = ex.itens.map((i) => {
    const alternativas = pesquisar(i.descricao, 5).map(alternativa);
    const escrito = i.codigo ?? i.descricao.match(/\b\d{4}\.?\d{2}(?:\.?\d{2})?\b/)?.[0] ?? null;
    const proposto = escrito && formatarCodigo(escrito) ? resolverCodigo(escrito) : undefined;
    const melhor = alternativas[0];
    // Uma escolha já feita ou a proposta da IA prevalece; senão, a melhor pesquisa acima do limiar.
    const codigo = proposto?.codigo ?? (melhor && melhor.confianca >= 0.35 ? melhor.codigo : null);
    const confianca = proposto ? Math.max(0.75, alternativas.find((a) => a.codigo === proposto.codigo)?.confianca ?? 0) : (melhor?.confianca ?? 0);
    return { descricao: i.descricao, codigo, confianca, alternativas };
  });
  ex.itens.forEach((i, n) => { i.codigo = classificacao[n].codigo; });
  // Numa factura há linhas que não são mercadoria (número, cidade): saem se não tiverem código, preço nem quantidade.
  if (p.anexo && classificacao.some((c) => c.codigo)) {
    const fica = ex.itens.map((i) => !!i.codigo || i.valor !== null || i.quantidade !== 1);
    ex.itens = ex.itens.filter((_, n) => fica[n]);
    classificacao = classificacao.filter((_, n) => fica[n]);
  }

  if (!p.anexo && classificacao.every((c) => !c.codigo) && ex.itens.every((i) => i.valor === null && i.quantidade === 1)) {
    return { motor, ...vazia, texto: `Não encontrei «${ex.itens[0].descricao}» na Pauta. Descreva a mercadoria pelo material e pela função, com quantidade, valor e origem. Também respondo a perguntas como «O que é o CNCA?».` };
  }
  const faltam: string[] = [];
  if (ex.valorRepartido) faltam.push("Valor de cada mercadoria. Dividi o total em partes iguais.");
  const semCodigo = classificacao.filter((c) => !c.codigo).map((c) => c.descricao);
  if (semCodigo.length) faltam.push(`Não encontrei código para: ${semCodigo.join(", ")}. Descreva o material e a função, ou escolha na Pauta.`);
  const moeda = ex.moeda ?? "USD";
  let cambio = ex.cambio;
  let notaCambio = "";
  if (moeda !== "AOA" && !cambio) {
    const ref = await obterCambio(moeda);
    if (ref) { cambio = ref.taxa; ex.cambio = ref.taxa; notaCambio = `Usei o câmbio de referência de mercado de ${numero(ref.taxa, 2)} (${ref.data.split("-").reverse().join("/")}). Substitua-o pela taxa de venda do BNA antes de submeter.`; }
  }
  if (ex.itens.some((i) => i.valor === null)) faltam.push("Valor da mercadoria, para calcular as imposições.");
  if (!ex.origem) faltam.push("País de origem.");
  if (!ex.incoterm) faltam.push("Incoterm. Assumi FOB.");
  if (!ex.estancia) faltam.push("Estância de entrada. Assumi Luanda.");

  const operacao: Operacao = {
    regime: ex.regime ?? "IM4", via: ex.via ?? "maritima", incoterm: ex.incoterm ?? "FOB", moeda, cambio,
    frete: ex.frete ?? 0, seguro: ex.seguro ?? 0, outrasDespesas: 0,
    origem: ex.origem && paises[ex.origem] ? ex.origem : undefined, estancia: ex.estancia ?? "AOLAD",
    itens: ex.itens.filter((i) => i.codigo).map((i) => ({ descricao: i.descricao, codigo: i.codigo!, quantidade: i.quantidade, unidade: i.unidade, valor: i.valor ?? 0, pesoLiquido: i.pesoLiquido ?? undefined })),
  };
  let simulacao: Simulacao | null = null;
  if (operacao.itens.length) {
    try { simulacao = calcular(operacao, p.confirmadas); }
    catch (erro) { if (!(erro instanceof ErroNegocio)) throw erro; faltam.push(erro.message); }
  }

  const partes: string[] = [];
  if (falhaIa) partes.push("O serviço de IA não respondeu. Usei o motor de regras local.");
  if (simulacao) {
    const n = simulacao.linhas.length;
    const local = estancias.find((x) => x.codigo === operacao.estancia)!.nome;
    partes.push(`Classifiquei ${n} ${n === 1 ? "mercadoria" : "mercadorias"} no regime ${operacao.regime}, com entrada por ${local}.`);
    if (simulacao.totais.aPagar > 0) partes.push(`${simulacao.completo ? "Imposições estimadas" : "Imposições já apuradas, ainda sem as taxas por confirmar"}: ${kz(simulacao.totais.aPagar)}, sobre um valor aduaneiro de ${kz(simulacao.totais.valorAduaneiro)}.`);
    partes.push(`São precisos ${simulacao.documentos.filter((d) => d.obrigatorio).length} documentos.`);
  }
  if (notaCambio) partes.push(notaCambio);
  if (classificacao.some((c) => c.codigo && c.confianca < 0.6)) partes.push("Há classificações com confiança baixa. Confirme-as nas alternativas.");
  return { motor, texto: partes.join(" ") || "Preciso de mais dados para classificar.", extraccao: ex, simulacao, classificacao, faltam };
}
