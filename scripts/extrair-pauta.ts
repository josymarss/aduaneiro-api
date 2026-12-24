/**
 * Converte as tabelas legais (HTML guardado) em JSON para a API.
 * Uso: node scripts/extrair-pauta.ts <pauta.html> <iec.html>
 *
 * Fontes:
 *  - Pauta Aduaneira, Decreto Legislativo Presidencial n.º 1/24 (caps. 1 a 17 publicados no AngoLEX)
 *  - Lei n.º 16/21, Imposto Especial de Consumo, Anexos I e II
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [ficheiroPauta, ficheiroIec] = process.argv.slice(2);
if (!ficheiroPauta || !ficheiroIec) {
  console.error("Uso: node scripts/extrair-pauta.ts <pauta.html> <iec.html>");
  process.exit(1);
}

const entidades: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', ordm: "º", ordf: "ª", deg: "°" };
const limpar = (s: string) =>
  s
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&(\w+);/g, (m, n) => entidades[n] ?? m)
    .replace(/\s+/g, " ")
    .trim();

const linhas = (html: string) =>
  html
    .split(/<tr\b[^>]*>/i)
    .slice(1)
    .map((l) =>
      l
        .split(/<\/tr>|<\/table>/i)[0]
        .split(/<t[dh]\b[^>]*>/i)
        .slice(1)
        .map(limpar),
    );

const semTracos = (s: string) => s.replace(/^[-–—\s]+/, "").replace(/[\s.:]+$/, "").trim();

const pauta: Array<Record<string, unknown>> = [];
let posicao = "";
let subposicao = "";
let chaveSub = "";
const vistos = new Set<string>();
for (const c of linhas(readFileSync(ficheiroPauta, "utf8"))) {
  const cod = c[0] ?? "";
  if (/^\d{2}\.\d{2}$/.test(cod)) {
    posicao = semTracos(c[1] ?? "");
    subposicao = "";
    chaveSub = "";
  } else if (/^\d{4}\.\d{2}$/.test(cod)) {
    subposicao = semTracos(c[1] ?? "");
    chaveSub = cod;
  } else if (/^\d{4}\.\d{2}\.\d{2}$/.test(cod) && !vistos.has(cod)) {
    const bruto = c[3] ?? "";
    const direitos = /^livre$/i.test(bruto) ? 0 : /^\d+([.,]\d+)?$/.test(bruto) ? Number(bruto.replace(",", ".")) : null;
    vistos.add(cod);
    pauta.push({
      codigo: cod,
      descricao: semTracos(c[1] ?? ""),
      posicao,
      subposicao: chaveSub && cod.startsWith(chaveSub) ? subposicao : "",
      unidade: c[2] ?? "",
      direitos,
    });
  }
}

const iec: Array<{ codigo: string; descricao: string; taxa: number }> = [];
for (const c of linhas(readFileSync(ficheiroIec, "utf8"))) {
  if (/^\d{4}\.\d{2}\.\d{2}$/.test(c[0] ?? "") && /^\d+$/.test(c[2] ?? "")) {
    iec.push({ codigo: c[0], descricao: semTracos(c[1]), taxa: Number(c[2]) });
  }
}

const destino = join(import.meta.dirname, "..", "data");
writeFileSync(join(destino, "pauta.json"), JSON.stringify(pauta, null, 0).replaceAll("},{", "},\n{"));
writeFileSync(join(destino, "iec.json"), JSON.stringify(iec, null, 0).replaceAll("},{", "},\n{"));
console.log(`pauta: ${pauta.length} linhas (${pauta.filter((p) => p.direitos === null).length} sem taxa legível); IEC: ${iec.length} linhas`);
