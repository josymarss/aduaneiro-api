import PDFDocument from "pdfkit";
import type { Documento } from "./modelo.ts";

const PRETO = "#000", CINZA = "#5c5c5c", LINHA = "#cfcfcf";
/** As fontes base do PDF só têm WinAnsi: troca o que sair desse conjunto. */
const limpo = (s: string) => s.replace(/[\u2212\u2010\u2011]/g, "-").replace(/[^\x20-\x7e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac]/g, "?");

export function gerarPdf(d: Documento): Promise<Buffer> {
  return new Promise((resolver, rejeitar) => {
    const m = 42;
    const pdf = new PDFDocument({ size: "A4", margin: m, bufferPages: true, info: { Title: `${d.titulo} ${d.referencia}`, Creator: "Aduaneiro" } });
    const partes: Buffer[] = [];
    pdf.on("data", (b: Buffer) => partes.push(b)).on("end", () => resolver(Buffer.concat(partes))).on("error", rejeitar);
    const largura = pdf.page.width - 2 * m;
    const fundo = () => pdf.page.height - m - 22;
    let y = m;
    const caber = (h: number) => { if (y + h > fundo()) { pdf.addPage(); y = m; } };
    const altura = (t: string, w: number, tam: number, fonte = "Helvetica") => pdf.font(fonte).fontSize(tam).heightOfString(limpo(t), { width: w });
    const escrever = (t: string, x: number, yy: number, w: number, tam: number, op: { fonte?: string; cor?: string; align?: "left" | "right" } = {}) =>
      pdf.font(op.fonte ?? "Helvetica").fontSize(tam).fillColor(op.cor ?? PRETO).text(limpo(t), x, yy, { width: w, align: op.align ?? "left" });

    pdf.rect(m, y, largura, 64).fill(PRETO);
    escrever(d.titulo, m + 16, y + 14, largura * 0.6, 19, { fonte: "Helvetica-Bold", cor: "#fff" });
    escrever(d.subtitulo, m + 16, y + 40, largura * 0.6, 9.5, { cor: "#d6d6d6" });
    escrever(d.referencia, m + largura * 0.6, y + 17, largura * 0.4 - 16, 11, { fonte: "Courier-Bold", cor: "#fff", align: "right" });
    escrever(d.data, m + largura * 0.6, y + 40, largura * 0.4 - 16, 9.5, { cor: "#d6d6d6", align: "right" });
    y += 74;
    const hAviso = altura(d.aviso, largura, 8);
    escrever(d.aviso, m, y, largura, 8, { cor: CINZA });
    y += hAviso + 14;

    const titulo = (t: string, reserva: number) => {
      caber(reserva + 24);
      escrever(t, m, y, largura, 10.5, { fonte: "Helvetica-Bold" });
      y += altura(t, largura, 10.5, "Helvetica-Bold") + 5;
      pdf.moveTo(m, y).lineTo(m + largura, y).lineWidth(1).strokeColor(PRETO).stroke();
      y += 1;
    };

    for (const b of d.blocos) {
      if (b.tipo === "campos") {
        titulo(b.titulo, 32);
        const w = largura / 2;
        for (let i = 0; i < b.campos.length; i += 2) {
          const par = b.campos.slice(i, i + 2);
          const h = Math.max(...par.map((c) => altura(c.valor, w - 16, 9.5))) + 20;
          caber(h);
          par.forEach((c, j) => {
            const x = m + j * w + (j ? 8 : 0);
            escrever((c.casa ? `Casa ${c.casa} · ` : "") + c.nome, x, y + 5, w - 16, 7.5, { cor: CINZA });
            escrever(c.valor, x, y + 15, w - 16, 9.5, { fonte: c.falta ? "Helvetica-Oblique" : "Helvetica", cor: c.falta ? CINZA : PRETO });
          });
          y += h;
          pdf.moveTo(m, y).lineTo(m + largura, y).lineWidth(0.5).strokeColor(LINHA).stroke();
        }
      } else if (b.tipo === "tabela") {
        const soma = b.larguras.reduce((a, c) => a + c, 0);
        const ws = b.larguras.map((l) => (l / soma) * largura);
        const linha = (cs: string[], fonte: string, tam: number, cor: string) => {
          const h = Math.max(...cs.map((c, i) => altura(c, ws[i] - 8, tam, fonte))) + 9;
          caber(h);
          let x = m;
          cs.forEach((c, i) => { escrever(c, x + 4, y + 5, ws[i] - 8, tam, { fonte, cor, align: b.numericas?.includes(i) ? "right" : "left" }); x += ws[i]; });
          y += h;
          pdf.moveTo(m, y).lineTo(m + largura, y).lineWidth(0.5).strokeColor(LINHA).stroke();
        };
        titulo(b.titulo, 40);
        linha(b.colunas, "Helvetica-Bold", 7.5, CINZA);
        for (const l of b.linhas) linha(l, "Helvetica", 8.5, PRETO);
      } else if (b.tipo === "lista") {
        titulo(b.titulo, 26);
        for (const i of b.itens) {
          const h = altura(i.texto, largura - 24, 9.5) + (i.nota ? altura(i.nota, largura - 24, 8) + 2 : 0) + 9;
          caber(h);
          pdf.rect(m + 3, y + 6, 8, 8).lineWidth(0.8).strokeColor(PRETO);
          if (i.feito) pdf.fillAndStroke(PRETO, PRETO); else pdf.stroke();
          escrever(i.texto, m + 20, y + 5, largura - 24, 9.5);
          if (i.nota) escrever(i.nota, m + 20, y + 6 + altura(i.texto, largura - 24, 9.5), largura - 24, 8, { cor: CINZA });
          y += h;
        }
      } else if (b.tipo === "texto") {
        if (b.titulo) titulo(b.titulo, 20);
        for (const p of b.paragrafos) { const h = altura(p, largura, 10) + 10; caber(h); escrever(p, m, y + 4, largura, 10); y += h; }
      } else {
        caber(70);
        const w = largura / b.nomes.length;
        y += 42;
        b.nomes.forEach((n, i) => {
          pdf.moveTo(m + i * w, y).lineTo(m + i * w + w - 24, y).lineWidth(0.8).strokeColor(PRETO).stroke();
          escrever(`${n} (assinatura e data)`, m + i * w, y + 5, w - 24, 8, { cor: CINZA });
        });
        y += 20;
      }
      y += 16;
    }
    const { start, count } = pdf.bufferedPageRange();
    for (let i = start; i < start + count; i++) {
      pdf.switchToPage(i);
      pdf.page.margins.bottom = 0;
      escrever(`Aduaneiro · ${d.referencia}`, m, pdf.page.height - 32, largura / 2, 7.5, { cor: CINZA });
      escrever(`Página ${i + 1} de ${count}`, m + largura / 2, pdf.page.height - 32, largura / 2, 7.5, { cor: CINZA, align: "right" });
    }
    pdf.end();
  });
}
