import { glossario } from "../academia.ts";
import { calcular, ErroNegocio, type Operacao, type Simulacao, type TaxasConfirmadas } from "../calculo.ts";
import { obterCambio } from "../cambio.ts";
import { formatarCodigo, pesquisar, resolverCodigo, type Resultado } from "../pauta.ts";
import { estancias, paises } from "../regras.ts";
import { kz, numero, termos } from "../texto.ts";
import { extrairPorRegras, type Extraccao } from "./extraccao.ts";
import { chaveMercadoria, codigosConfirmados, impressao, ler, leituraGuardada, SemIa, type ContextoIa } from "./memoria.ts";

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

/** «muda para o Lobito», «frete 1.500»: uma correcção curta de um campo lê-se aqui, sem gastar IA. */
function correcaoSimples(mensagem: string, anterior: Extraccao | null): Extraccao | null {
  if (!anterior || mensagem.length > 60 || !/^\s*(muda|mude|altera|altere|troca|troque|frete|seguro|c[âa]mbio|incoterm|origem|porto|para|por|via)\b/i.test(mensagem) || /\b(e|item|itens|linha|mercadoria|c[óo]digo|quantidade|valor|pre[çc]o)\b|[,;]\s/i.test(mensagem)) return null;
  const novo = extrairPorRegras(mensagem);
  const mudou = (["via", "incoterm", "cambio", "frete", "seguro", "origem", "estancia"] as const).filter((k) => novo[k] !== null);
  const junto = juntar(novo, anterior);
  return mudou.length === 1 && JSON.stringify(junto.itens) === JSON.stringify(anterior.itens) ? junto : null;
}

/** `documento` é a chave de um ficheiro digitalizado já lido; `anexo` é o texto de uma factura. */
export async function responder(p: { mensagem: string; anexo: string | null; documento?: string | null; anterior: Extraccao | null; confirmadas: TaxasConfirmadas; ia: ContextoIa }): Promise<Resposta> {
  const vazia = { extraccao: p.anterior, simulacao: null, classificacao: [], faltam: [] };
  let motor: Resposta["motor"] = "regras";
  const comDocumento = !!(p.anexo || p.documento);
  if (!comDocumento) {
    const texto = explicar(p.mensagem);
    if (texto) return { motor, texto, ...vazia };
  }

  let ex: Extraccao | null = null;
  let avisoIa = "";
  let base = p.anterior;
  // O documento é lido uma só vez, sozinho. Depois, só segue para a IA o resumo em JSON, nunca o documento outra vez.
  let lido = p.documento ? await leituraGuardada(p.ia.org, p.documento) : null;
  if (p.documento && !lido) throw new ErroNegocio("Este documento já não está guardado. Junte-o outra vez.");
  try {
    if (p.anexo) lido = await ler(p.ia, impressao("texto", p.anexo), { texto: p.anexo });
    if (lido) { base = ex = juntar(lido, p.anterior); motor = "openai"; }
    if (!lido || !/^\s*(analis\w*|l[êe]|ler|v[êe])?\s*(est[ea]\s+)?(factura|fatura|documento|ficheiro)?\s*[.!]?\s*$/i.test(p.mensagem)) {
      const simples = correcaoSimples(p.mensagem, base);
      ex = simples ?? await ler(p.ia, impressao("mensagem", p.mensagem.trim(), JSON.stringify(base)), { mensagem: p.mensagem, anterior: base });
      if (!simples) motor = "openai";
    }
  } catch (erro) {
    if (erro instanceof SemIa) avisoIa = erro.avisar ? erro.message : "";
    else { avisoIa = "O serviço de IA não respondeu. Usei o motor de regras local."; console.error("IA indisponível, a usar o motor de regras:", erro instanceof Error ? erro.message : erro); }
    ex = juntar(extrairPorRegras([p.mensagem, lido ? null : p.anexo].filter(Boolean).join("\n")), base);
  }
  ex = { ...ex!, itens: ex!.itens.map((i) => ({ ...i })) };
  ex.itens = ex.itens.filter((i) => i.descricao).slice(0, 60);
  if (!ex.itens.length) {
    return { motor, ...vazia, texto: `${avisoIa ? `${avisoIa} ` : ""}Não identifiquei nenhuma mercadoria. Diga o que vai importar, a quantidade e o valor. Por exemplo: «500 sacos de 25 kg de arroz da Tailândia, 9.000 USD FOB, frete 1.200, para Luanda».` };
  }

  // O código que este despachante já confirmou para a mesma mercadoria vale mais do que uma nova proposta.
  const jaEscolhidos = new Set((p.anterior?.itens ?? []).filter((i) => i.codigo).map((i) => chaveMercadoria(i.descricao)));
  const confirmados = await codigosConfirmados(p.ia.org, ex.itens.map((i) => i.descricao));
  const codigoNaMensagem = /\b\d{4}\.\d{2}\b/.test(p.mensagem);
  let classificacao = ex.itens.map((i) => {
    const alternativas = pesquisar(i.descricao, 5).map(alternativa);
    const escrito = i.codigo ?? i.descricao.match(/\b\d{4}\.?\d{2}(?:\.?\d{2})?\b/)?.[0] ?? null;
    const chave = chaveMercadoria(i.descricao);
    const lembrado = !codigoNaMensagem && !jaEscolhidos.has(chave) && confirmados.has(chave) ? resolverCodigo(confirmados.get(chave)!) : undefined;
    if (lembrado) return { descricao: i.descricao, codigo: lembrado.codigo, confianca: 0.97, alternativas };
    const proposto = escrito && formatarCodigo(escrito) ? resolverCodigo(escrito) : undefined;
    const melhor = alternativas[0];
    // Uma escolha já feita ou a proposta da IA prevalece; senão, a melhor pesquisa acima do limiar.
    const codigo = proposto?.codigo ?? (melhor && melhor.confianca >= 0.35 ? melhor.codigo : null);
    const confianca = proposto ? Math.max(0.75, alternativas.find((a) => a.codigo === proposto.codigo)?.confianca ?? 0) : (melhor?.confianca ?? 0);
    return { descricao: i.descricao, codigo, confianca, alternativas };
  });
  ex.itens.forEach((i, n) => { i.codigo = classificacao[n].codigo; });
  // Numa factura há linhas que não são mercadoria (número, cidade): saem se não tiverem código, preço nem quantidade.
  if (comDocumento && classificacao.some((c) => c.codigo)) {
    const fica = ex.itens.map((i) => !!i.codigo || i.valor !== null || i.quantidade !== 1);
    ex.itens = ex.itens.filter((_, n) => fica[n]);
    classificacao = classificacao.filter((_, n) => fica[n]);
  }

  if (!comDocumento && classificacao.every((c) => !c.codigo) && ex.itens.every((i) => i.valor === null && i.quantidade === 1)) {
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
  if (avisoIa) partes.push(avisoIa);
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
