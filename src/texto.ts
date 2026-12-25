export const normalizar = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9.\s-]/g, " ").replace(/\s+/g, " ").trim();

const vazias = new Set(
  "a o as os de da do das dos e em para por com sem um uma uns umas no na nos nas que ao aos ou marca tipo novo nova novos novas quero preciso importar importacao outros outras outro outra mesmo".split(" "),
);

/** Reduz plurais portugueses frequentes, para "geradores" e "gerador" coincidirem. */
export function singular(p: string) {
  if (p.length < 4) return p;
  if (/oes$|aes$|aos$/.test(p)) return p.slice(0, -3) + "ao";
  // «-eis» tanto vem de «-el» (móveis) como de «-il» (portáteis): sem acentos não se distinguem, por isso ficam iguais.
  if (/[aeou]is$/.test(p)) return p.slice(0, -2) + "l";
  if (/[^aeou]il$/.test(p)) return p.slice(0, -2) + "el";
  if (/(r|z)es$/.test(p)) return p.slice(0, -2);
  if (/ns$/.test(p)) return p.slice(0, -2) + "m";
  if (/s$/.test(p) && !/(ss|[^e]us|is)$/.test(p)) return p.slice(0, -1);
  return p;
}

export const termos = (s: string) =>
  normalizar(s).split(/[\s.-]+/).filter((t) => t.length > 1 && !vazias.has(t)).map(singular);

export const arredondar = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const kz = (n: number) =>
  n.toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " Kz";
export const numero = (n: number, casas = 2) =>
  n.toFixed(casas).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
