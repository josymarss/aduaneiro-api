/** Planos, limites de IA e a conta que justifica o preço do despachante. */
export const planos = {
  iniciante: { nome: "Iniciante", preco: 0, analises: 3 },
  despachante: { nome: "Despachante", preco: 23_500, analises: 200 },
  empresa: { nome: "Empresa", preco: 98_000, analises: 1000 },
} as const;
export type Plano = keyof typeof planos;
export const ePlano = (p: string): p is Plano => p in planos;

/** Preços de lista em USD, vistos a 25/12/2026. Reveja-os quando um fornecedor mudar. */
export const custos = {
  /** Por mês, seja qual for o número de clientes. O domínio é uma estimativa. */
  fixos: { alojamento: 20, supabase: 25, dominio: 1.5 },
  /** Por análise, no caso caro: documento digitalizado de 3 páginas, cerca de 6.000 tokens lidos e 2.000 escritos no gpt-6.1-terra. */
  analise: (6_000 * 1 + 2_000 * 5) / 1e6,
  /** Twilio: 0,05 por verificação mais 0,3154 por SMS para Angola. Conta com duas por mês. */
  telefone: 2 * (0.05 + 0.3154),
  /** Kz por USD a que o banco vende, acima da referência do BNA (913). */
  cambio: 985,
  margem: 15_000,
  clientes: 10,
};
/** Custo mensal de um despachante que gasta todas as análises do plano, e o preço mínimo com a margem pretendida. */
export function contaDespachante(clientes = custos.clientes) {
  const fixos = Object.values(custos.fixos).reduce((s, v) => s + v, 0);
  const variavel = (custos.analise * planos.despachante.analises + custos.telefone) * custos.cambio;
  const custo = variavel + (fixos * custos.cambio) / clientes;
  return { custo: Math.round(custo), minimo: Math.round(custo + custos.margem), margem: Math.round(planos.despachante.preco - custo), clientesParaCobrirFixos: Math.ceil((fixos * custos.cambio) / (planos.despachante.preco - variavel)) };
}
