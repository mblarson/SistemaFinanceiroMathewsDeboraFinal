// Tabelas do Simples Nacional: [limiteRBT12, aliquotaNominal, parcelaADeduzir]
export const T3: [number, number, number][] = [
  [180000, 0.06, 0],
  [360000, 0.112, 9360],
  [720000, 0.135, 17640],
  [1800000, 0.16, 35640],
  [3600000, 0.21, 125640],
  [4800000, 0.33, 648000],
];

export const T5: [number, number, number][] = [
  [180000, 0.155, 0],
  [360000, 0.18, 4500],
  [720000, 0.195, 9900],
  [1800000, 0.205, 17100],
  [3600000, 0.23, 62100],
  [4800000, 0.305, 540000],
];

// Constantes de fácil manutenção
export const TETO = 8475.55;
export const MENSALIDADE = 195;

export interface CenarioPJReforma {
  aliquotaEfetiva: number;
  das: number;
  inss: number;
  ir: number;
  proLaboreLiquido: number;
  lucroDisponivel: number;
  totalLiquido: number;
}

export interface PJReformaResult {
  faturamentoTotal: number;
  proLabore: number;
  despesas: number;
  mensalidade: number;
  fatorR: number;
  enquadradoAnexoIII: boolean;
  anexoIII: CenarioPJReforma;
  anexoV: CenarioPJReforma;
}

export function calcularAliquotaEfetiva(
  rbt: number,
  tabela: [number, number, number][]
): number {
  if (rbt <= 0) return tabela[0][1];
  const faixa = tabela.find((f) => rbt <= f[0]) || tabela[tabela.length - 1];
  return (rbt * faixa[1] - faixa[2]) / rbt;
}

export function calcularINSS(proLabore: number): number {
  return Math.min(proLabore, TETO) * 0.11;
}

export function calcularIRRF(proLabore: number): number {
  const base = proLabore - calcularINSS(proLabore);
  let ir = 0;
  if (base <= 2428.8) ir = 0;
  else if (base <= 2826.65) ir = base * 0.075 - 182.16;
  else if (base <= 3751.05) ir = base * 0.15 - 394.16;
  else if (base <= 4664.68) ir = base * 0.225 - 675.49;
  else ir = base * 0.275 - 908.73;

  if (proLabore <= 5000) return 0;
  if (proLabore <= 7350) ir -= 978.62 - 0.133145 * proLabore;
  return Math.max(0, ir);
}

export function calcularCenario(
  proLabore: number,
  faturamentoTotal: number,
  despesas: number,
  mensalidade: number,
  tabela: [number, number, number][]
): CenarioPJReforma {
  const aliquotaEfetiva = calcularAliquotaEfetiva(faturamentoTotal * 12, tabela);
  const das = faturamentoTotal * aliquotaEfetiva;
  const inss = calcularINSS(proLabore);
  const ir = calcularIRRF(proLabore);
  const proLaboreLiquido = proLabore - inss - ir;
  const lucroDisponivel = faturamentoTotal - proLabore - despesas - das - mensalidade;
  const totalLiquido = proLaboreLiquido + Math.max(0, lucroDisponivel);

  return {
    aliquotaEfetiva,
    das,
    inss,
    ir,
    proLaboreLiquido,
    lucroDisponivel,
    totalLiquido,
  };
}

export function calcularPJReforma(
  faturamentoTotal: number,
  proLabore: number,
  despesas: number,
  mensalidade: number = MENSALIDADE
): PJReformaResult | null {
  if (faturamentoTotal <= 0) return null;

  const fatorR = proLabore / faturamentoTotal;
  const enquadradoAnexoIII = fatorR >= 0.28;

  return {
    faturamentoTotal,
    proLabore,
    despesas,
    mensalidade,
    fatorR,
    enquadradoAnexoIII,
    anexoIII: calcularCenario(proLabore, faturamentoTotal, despesas, mensalidade, T3),
    anexoV: calcularCenario(proLabore, faturamentoTotal, despesas, mensalidade, T5),
  };
}
