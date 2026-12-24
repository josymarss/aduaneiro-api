import { AlignmentType, BorderStyle, Document, Footer, HeadingLevel, Packer, PageNumber, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import type { Documento } from "./modelo.ts";

const fina = { style: BorderStyle.SINGLE, size: 4, color: "CFCFCF" };
const nada = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const bordas = { top: fina, bottom: fina, left: nada, right: nada };
const margens = { top: 60, bottom: 60, left: 80, right: 80 };
const TOTAL = 9640;

export function gerarDocx(d: Documento): Promise<Buffer> {
  const corpo: Array<Paragraph | Table> = [
    new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: d.titulo, bold: true, size: 40, color: "000000" })] }),
    new Paragraph({ children: [new TextRun({ text: `${d.subtitulo}   |   ${d.referencia}   |   ${d.data}`, size: 20 })] }),
    new Paragraph({ spacing: { before: 120, after: 160 }, children: [new TextRun({ text: d.aviso, size: 17, italics: true, color: "5C5C5C" })] }),
  ];
  const titulo = (t: string) => corpo.push(new Paragraph({ heading: HeadingLevel.HEADING_2, keepNext: true, spacing: { before: 280, after: 100 }, children: [new TextRun({ text: t, bold: true, size: 23, color: "000000" })] }));
  const celula = (t: string, largura: number, op: { bold?: boolean; cor?: string; direita?: boolean; size?: number } = {}) =>
    new TableCell({ width: { size: largura, type: WidthType.DXA }, borders: bordas, margins: margens, children: [new Paragraph({ alignment: op.direita ? AlignmentType.RIGHT : AlignmentType.LEFT, children: [new TextRun({ text: t, bold: op.bold, color: op.cor ?? "000000", size: op.size ?? 18 })] })] });

  for (const b of d.blocos) {
    if (b.tipo === "campos") {
      titulo(b.titulo);
      const ws = [900, 3300, 5440];
      corpo.push(new Table({ width: { size: TOTAL, type: WidthType.DXA }, columnWidths: ws, rows: b.campos.map((c) => new TableRow({ cantSplit: true, children: [celula(c.casa ?? "", ws[0], { cor: "5C5C5C" }), celula(c.nome, ws[1], { cor: "5C5C5C" }), celula(c.valor, ws[2], { bold: !c.falta, cor: c.falta ? "5C5C5C" : "000000" })] })) }));
    } else if (b.tipo === "tabela") {
      titulo(b.titulo);
      const soma = b.larguras.reduce((a, c) => a + c, 0);
      const ws = b.larguras.map((l) => Math.floor((l / soma) * TOTAL));
      const linha = (cs: string[], cab = false) => new TableRow({ tableHeader: cab, cantSplit: true, children: cs.map((c, i) => celula(c, ws[i], { bold: cab, size: 16, direita: b.numericas?.includes(i) })) });
      corpo.push(new Table({ width: { size: TOTAL, type: WidthType.DXA }, columnWidths: ws, rows: [linha(b.colunas, true), ...b.linhas.map((l) => linha(l))] }));
    } else if (b.tipo === "lista") {
      titulo(b.titulo);
      for (const i of b.itens) corpo.push(new Paragraph({ spacing: { after: 80 }, children: [new TextRun({ text: `${i.feito ? "☒" : "☐"}  ${i.texto}`, size: 19 }), ...(i.nota ? [new TextRun({ text: i.nota, size: 16, color: "5C5C5C", break: 1 })] : [])] }));
    } else if (b.tipo === "texto") {
      if (b.titulo) titulo(b.titulo);
      for (const p of b.paragrafos) corpo.push(new Paragraph({ spacing: { after: 140 }, children: [new TextRun({ text: p, size: 21 })] }));
    } else {
      for (const n of b.nomes) corpo.push(new Paragraph({ spacing: { before: 700 }, children: [new TextRun({ text: "_".repeat(42), size: 18 }), new TextRun({ text: `${n} (assinatura e data)`, size: 16, color: "5C5C5C", break: 1 })] }));
    }
  }
  return Packer.toBuffer(new Document({
    creator: "Aduaneiro", title: `${d.titulo} ${d.referencia}`, styles: { default: { document: { run: { font: "Arial" } } } },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1000, bottom: 1000, left: 1133, right: 1133 } } }, footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ size: 15, color: "5C5C5C", children: [`Aduaneiro · ${d.referencia} · Página `, PageNumber.CURRENT] })] })] }) }, children: corpo }],
  }));
}
