import { directSupabaseClient } from '../services/supabase';

// Constantes obrigatórias — Estudo Fator R (2026)
export const PISO_PRO_LABORE = 1621.0; // Salário mínimo obrigatório
export const META_FATOR_R = 0.28; // 28%

// Base histórica inicial acumulada (12 meses anteriores a dezembro/2026)
export const INITIAL_FAT_ACUMULADO_BASE = 74016.6;
export const INITIAL_FOLHA_ACUMULADA_BASE = 22540.6;
export const MES_INICIO_BASE = '2026-12';
export const BASE_CODIGO_PADRAO = 'inicial_12m';

export interface PJFatorRMensalRecord {
  id?: string | number;
  mes_referencia: string; // 'YYYY-MM'
  faturamento_bruto: number;
  pro_labore: number;
  fator_r_resultante?: number;
  calculado_em?: string;
  updated_at?: string;
}

export interface PJFatorRBaseRecord {
  id?: string | number;
  codigo: string;
  mes_inicio: string;
  faturamento_acumulado: number;
  pro_labore_acumulado: number;
  observacao?: string;
}

export interface FatorRBaseResolvida {
  fatAcumuladoBase: number;
  folhaAcumuladaBase: number;
  fatorRBase: number;
  origem: 'inicial_dezembro' | 'base_mais_historico' | 'janela_12_meses';
  mesesHistoricoConsiderados: number;
}

export type ModoProLabore = 'automatico' | 'manual';

export interface CalculoFatorRResult {
  modoProLabore: ModoProLabore;
  mesReferencia: string;
  faturamentoMes: number;
  despesas: number;
  fatAcumuladoBase: number;
  folhaAcumuladaBase: number;
  novoFatAcumulado: number;
  folhaNecessaria: number;
  proLaboreCalculado: number;
  proLaboreFinal: number;
  pisoAplicado: boolean;
  novaFolhaAcumulada: number;
  fatorRResultante: number;
  origemBase: FatorRBaseResolvida['origem'];
  mesesHistoricoConsiderados: number;
  // Tributos derivados com o Pró-labore final
  dasSimples: number;
  darf: number;
  totalImpostos: number;
  faturamentoLiquido: number;
  percentualImpostos: number;
  proLaborePercentual: number;
  lucroIsento: number;
}

const MESES_NOMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

export const round2 = (n: number): number =>
  Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

export const round4 = (n: number): number =>
  Math.round((Number(n || 0) + Number.EPSILON) * 10000) / 10000;

export function getCurrentMesReferencia(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function formatCompetenciaLabel(mesReferencia: string): string {
  const parts = (mesReferencia || '').split('-');
  if (parts.length !== 2) return mesReferencia;
  const year = parts[0];
  const monthIndex = parseInt(parts[1], 10) - 1;
  if (monthIndex < 0 || monthIndex > 11) return mesReferencia;
  return `${MESES_NOMES[monthIndex]}/${year}`;
}

export function formatDataHoraBR(isoOrDate: string | Date): string {
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) return '';
  const data = date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const hora = date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${data} às ${hora}`;
}

/**
 * Resolve a base acumulada dos últimos 12 meses para o mês de referência atual:
 * - Em dezembro/2026 (`2026-12`): usa obrigatoriamente a base inicial de partida
 *   (R$ 74.016,60 / R$ 22.540,60), evitando somar o próprio registro sobrescrito.
 * - Nos meses seguintes (ex: `2027-01` em diante):
 *   - Com < 12 meses consolidados anteriores: base inicial + todos os meses anteriores salvos (>= `mesInicioBase`).
 *   - Com >= 12 meses consolidados anteriores: soma exata dos últimos 12 meses fechados (janela móvel).
 */
export function resolverBaseAcumulada12Meses(
  mesReferenciaAtual: string,
  historicoMensal: PJFatorRMensalRecord[],
  baseConfig?: Partial<PJFatorRBaseRecord> | null
): FatorRBaseResolvida {
  const mesInicio = baseConfig?.mes_inicio || MES_INICIO_BASE;
  const fatInicial = round2(
    baseConfig?.faturamento_acumulado !== undefined &&
      Number.isFinite(Number(baseConfig.faturamento_acumulado))
      ? Number(baseConfig.faturamento_acumulado)
      : INITIAL_FAT_ACUMULADO_BASE
  );
  const folhaInicial = round2(
    baseConfig?.pro_labore_acumulado !== undefined &&
      Number.isFinite(Number(baseConfig.pro_labore_acumulado))
      ? Number(baseConfig.pro_labore_acumulado)
      : INITIAL_FOLHA_ACUMULADA_BASE
  );

  // Regra de Dezembro/2026 (mês atual de partida)
  if (mesReferenciaAtual <= mesInicio) {
    return {
      fatAcumuladoBase: fatInicial,
      folhaAcumuladaBase: folhaInicial,
      fatorRBase: fatInicial > 0 ? folhaInicial / fatInicial : 0,
      origem: 'inicial_dezembro',
      mesesHistoricoConsiderados: 0,
    };
  }

  // Filtra apenas meses anteriores ao mês atual e a partir do mês de partida, sem duplicidade
  const porMes = new Map<string, PJFatorRMensalRecord>();
  for (const reg of historicoMensal || []) {
    if (
      reg &&
      typeof reg.mes_referencia === 'string' &&
      reg.mes_referencia >= mesInicio &&
      reg.mes_referencia < mesReferenciaAtual
    ) {
      porMes.set(reg.mes_referencia, reg);
    }
  }

  const anterioresOrdenados = Array.from(porMes.values()).sort((a, b) =>
    a.mes_referencia.localeCompare(b.mes_referencia)
  );

  // Se já houver 12 ou mais meses consolidados no banco, usa exatamente a janela móvel dos últimos 12 meses
  if (anterioresOrdenados.length >= 12) {
    const ultimos12 = anterioresOrdenados.slice(-12);
    const fatAcumuladoBase = round2(
      ultimos12.reduce((acc, r) => acc + Number(r.faturamento_bruto || 0), 0)
    );
    const folhaAcumuladaBase = round2(
      ultimos12.reduce((acc, r) => acc + Number(r.pro_labore || 0), 0)
    );
    return {
      fatAcumuladoBase,
      folhaAcumuladaBase,
      fatorRBase: fatAcumuladoBase > 0 ? folhaAcumuladaBase / fatAcumuladoBase : 0,
      origem: 'janela_12_meses',
      mesesHistoricoConsiderados: ultimos12.length,
    };
  }

  // Enquanto houver menos de 12 meses após a base inicial, agrega à base inicial
  const somaFatHistorico = anterioresOrdenados.reduce(
    (acc, r) => acc + Number(r.faturamento_bruto || 0),
    0
  );
  const somaFolhaHistorico = anterioresOrdenados.reduce(
    (acc, r) => acc + Number(r.pro_labore || 0),
    0
  );

  const fatAcumuladoBase = round2(fatInicial + somaFatHistorico);
  const folhaAcumuladaBase = round2(folhaInicial + somaFolhaHistorico);

  return {
    fatAcumuladoBase,
    folhaAcumuladaBase,
    fatorRBase: fatAcumuladoBase > 0 ? folhaAcumuladaBase / fatAcumuladoBase : 0,
    origem:
      anterioresOrdenados.length > 0
        ? 'base_mais_historico'
        : 'inicial_dezembro',
    mesesHistoricoConsiderados: anterioresOrdenados.length,
  };
}

/**
 * Calcula automaticamente o menor Pró-labore para manter o Fator R >= 28%,
 * respeitando obrigatoriamente o piso de R$ 1.621,00, e calcula os impostos PJ.
 */
export function calcularProLaboreFatorR(
  faturamentoMesRaw: number,
  base: FatorRBaseResolvida,
  mesReferencia: string,
  despesasRaw: number = 0
): CalculoFatorRResult {
  const faturamentoMes = round2(Math.max(0, Number(faturamentoMesRaw || 0)));
  const despesas = round2(Math.max(0, Number(despesasRaw || 0)));
  const fatAcumuladoBase = round2(base.fatAcumuladoBase);
  const folhaAcumuladaBase = round2(base.folhaAcumuladaBase);

  const novoFatAcumulado = round2(fatAcumuladoBase + faturamentoMes);
  const folhaNecessaria = META_FATOR_R * novoFatAcumulado;

  // Arredonda para cima em centavos, evitando ruído de ponto flutuante em valores exatos
  const diferencaCentavos = Number(
    ((folhaNecessaria - folhaAcumuladaBase) * 100).toFixed(6)
  );
  const proLaboreCalculado = Math.ceil(diferencaCentavos) / 100;

  // Regra inegociável: nunca abaixo de R$ 1.621,00
  const proLaboreFinal = round2(Math.max(PISO_PRO_LABORE, proLaboreCalculado));
  const pisoAplicado = proLaboreCalculado < PISO_PRO_LABORE;

  const novaFolhaAcumulada = round2(folhaAcumuladaBase + proLaboreFinal);
  const fatorRResultante =
    novoFatAcumulado > 0 ? novaFolhaAcumulada / novoFatAcumulado : 0;

  // Impostos PJ com base no Faturamento do mês e Pró-labore final (Anexo III)
  const dasSimples = round2(faturamentoMes * 0.06);
  const darf = round2(proLaboreFinal * 0.11);
  const totalImpostos = round2(dasSimples + darf);
  const faturamentoLiquido = round2(faturamentoMes - totalImpostos - despesas);
  const percentualImpostos =
    faturamentoMes > 0 ? round2((totalImpostos / faturamentoMes) * 100) : 0;
  const proLaborePercentual =
    faturamentoMes > 0 ? round2((proLaboreFinal / faturamentoMes) * 100) : 0;
  const lucroIsento = round2(faturamentoLiquido - proLaboreFinal);

  return {
    modoProLabore: 'automatico',
    mesReferencia,
    faturamentoMes,
    despesas,
    fatAcumuladoBase,
    folhaAcumuladaBase,
    novoFatAcumulado,
    folhaNecessaria,
    proLaboreCalculado,
    proLaboreFinal,
    pisoAplicado,
    novaFolhaAcumulada,
    fatorRResultante,
    origemBase: base.origem,
    mesesHistoricoConsiderados: base.mesesHistoricoConsiderados,
    dasSimples,
    darf,
    totalImpostos,
    faturamentoLiquido,
    percentualImpostos,
    proLaborePercentual,
    lucroIsento,
  };
}

/**
 * Simulação local em modo MANUAL (estritamente isolada do Fator R e do Supabase).
 * NÃO consulta nem grava nenhum dado no banco de dados e NÃO aplica histórico de 12 meses.
 */
export function calcularPJManual(
  faturamentoMesRaw: number,
  proLaboreManualRaw: number,
  despesasRaw: number,
  mesReferencia: string
): CalculoFatorRResult {
  const faturamentoMes = round2(Math.max(0, Number(faturamentoMesRaw || 0)));
  const proLaboreFinal = round2(Math.max(0, Number(proLaboreManualRaw || 0)));
  const despesas = round2(Math.max(0, Number(despesasRaw || 0)));

  const dasSimples = round2(faturamentoMes * 0.06);
  const darf = round2(proLaboreFinal * 0.11);
  const totalImpostos = round2(dasSimples + darf);
  const faturamentoLiquido = round2(faturamentoMes - totalImpostos - despesas);
  const percentualImpostos =
    faturamentoMes > 0 ? round2((totalImpostos / faturamentoMes) * 100) : 0;
  const proLaborePercentual =
    faturamentoMes > 0 ? round2((proLaboreFinal / faturamentoMes) * 100) : 0;
  const lucroIsento = round2(faturamentoLiquido - proLaboreFinal);

  return {
    modoProLabore: 'manual',
    mesReferencia,
    faturamentoMes,
    despesas,
    fatAcumuladoBase: 0,
    folhaAcumuladaBase: 0,
    novoFatAcumulado: 0,
    folhaNecessaria: 0,
    proLaboreCalculado: proLaboreFinal,
    proLaboreFinal,
    pisoAplicado: false,
    novaFolhaAcumulada: 0,
    fatorRResultante: 0,
    origemBase: 'inicial_dezembro',
    mesesHistoricoConsiderados: 0,
    dasSimples,
    darf,
    totalImpostos,
    faturamentoLiquido,
    percentualImpostos,
    proLaborePercentual,
    lucroIsento,
  };
}

export interface CarregarBaseResponse {
  baseResolvida: FatorRBaseResolvida;
  registroMesAtual: PJFatorRMensalRecord | null;
  historico: PJFatorRMensalRecord[];
  baseConfig: PJFatorRBaseRecord | null;
}

export async function carregarContextoFatorR(
  mesReferenciaAtual: string
): Promise<CarregarBaseResponse> {
  let baseConfig: PJFatorRBaseRecord | null = null;
  let historico: PJFatorRMensalRecord[] = [];

  try {
    const [baseRes, histRes] = await Promise.all([
      directSupabaseClient
        .from('pj_fator_r_base')
        .select('*')
        .eq('codigo', BASE_CODIGO_PADRAO)
        .maybeSingle(),
      directSupabaseClient
        .from('pj_fator_r_mensal')
        .select('*')
        .order('mes_referencia', { ascending: true }),
    ]);

    if (baseRes.error) {
      console.error('[FatorR] Erro ao consultar pj_fator_r_base no Supabase:', baseRes.error);
    } else if (baseRes.data) {
      baseConfig = baseRes.data as PJFatorRBaseRecord;
    }

    if (histRes.error) {
      console.error('[FatorR] Erro ao consultar pj_fator_r_mensal no Supabase:', histRes.error);
    } else if (Array.isArray(histRes.data)) {
      historico = histRes.data as PJFatorRMensalRecord[];
    }
  } catch (err) {
    console.error('[FatorR] Falha de rede/exceção ao carregar contexto do Supabase:', err);
  }

  const baseResolvida = resolverBaseAcumulada12Meses(
    mesReferenciaAtual,
    historico,
    baseConfig
  );
  const registroMesAtual =
    historico.find((r) => r.mes_referencia === mesReferenciaAtual) || null;

  return {
    baseResolvida,
    registroMesAtual,
    historico,
    baseConfig,
  };
}

function buildFriendlySaveErrorMessage(error: {
  code?: string;
  message?: string;
}): string {
  const code = error?.code || '';
  const msg = error?.message || 'Erro desconhecido ao gravar no Supabase.';

  if (code === '42501') {
    return 'Falha ao salvar no Supabase (erro 42501 — permissão RLS negada para escrita em pj_fator_r_mensal). Execute o SQL de ajuste das políticas RLS no Supabase.';
  }
  if (code === '42P10') {
    return 'Falha ao salvar no Supabase (erro 42P10 — falta constraint UNIQUE em mes_referencia para executar o UPSERT). Execute o SQL de correção no Supabase.';
  }
  if (code === '42P01' || code === 'PGRST205') {
    return `Falha ao salvar no Supabase (${code} — tabela pj_fator_r_mensal não encontrada). Execute o SQL no Supabase.`;
  }
  if (code === '42703' || code === 'PGRST204') {
    return `Falha ao salvar no Supabase (${code} — coluna divergente em pj_fator_r_mensal: ${msg}). Execute o SQL de ajuste no Supabase.`;
  }
  return `Falha ao salvar no Supabase${code ? ` (${code})` : ''}: ${msg}`;
}

export async function salvarCalculoFatorRMensal(
  calculo: CalculoFatorRResult
): Promise<{
  ok: boolean;
  calculadoEm: string;
  record: PJFatorRMensalRecord;
  sobrescrito: boolean;
  errorCode?: string;
  errorMessage?: string;
}> {
  const agoraIso = new Date().toISOString();
  const proLaboreSeguro = round2(Math.max(PISO_PRO_LABORE, calculo.proLaboreFinal));

  const payload: PJFatorRMensalRecord = {
    mes_referencia: calculo.mesReferencia,
    faturamento_bruto: round2(Math.max(0, calculo.faturamentoMes)),
    pro_labore: proLaboreSeguro,
    fator_r_resultante: round4(calculo.fatorRResultante),
    calculado_em: agoraIso,
    updated_at: agoraIso,
  };

  try {
    // Verifica se já existe registro no mês (apenas para sinalizar sobrescrita na UI)
    const existingRes = await directSupabaseClient
      .from('pj_fator_r_mensal')
      .select('id, mes_referencia')
      .eq('mes_referencia', calculo.mesReferencia)
      .maybeSingle();

    if (existingRes.error) {
      console.error(
        '[FatorR] Aviso ao verificar registro existente em pj_fator_r_mensal:',
        existingRes.error
      );
    }

    const sobrescrito = Boolean(existingRes?.data);

    // UPSERT real no Supabase pela chave única mes_referencia
    const { data, error } = await directSupabaseClient
      .from('pj_fator_r_mensal')
      .upsert(payload, { onConflict: 'mes_referencia' })
      .select()
      .maybeSingle();

    if (error) {
      console.error('[FatorR] Erro real ao executar UPSERT em pj_fator_r_mensal:', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
        payload,
      });
      return {
        ok: false,
        calculadoEm: agoraIso,
        record: payload,
        sobrescrito,
        errorCode: error.code,
        errorMessage: buildFriendlySaveErrorMessage(error),
      };
    }

    if (!data) {
      console.error('[FatorR] UPSERT sem erro, mas nenhum registro retornado pelo Supabase.', {
        payload,
      });
      return {
        ok: false,
        calculadoEm: agoraIso,
        record: payload,
        sobrescrito,
        errorMessage:
          'O Supabase não confirmou o registro salvo (verifique as políticas RLS de SELECT/INSERT/UPDATE em pj_fator_r_mensal).',
      };
    }

    const saved = data as PJFatorRMensalRecord;
    return {
      ok: true,
      calculadoEm: saved.calculado_em || agoraIso,
      record: saved,
      sobrescrito,
    };
  } catch (err: any) {
    console.error('[FatorR] Exceção ao salvar cálculo em pj_fator_r_mensal:', err);
    return {
      ok: false,
      calculadoEm: agoraIso,
      record: payload,
      sobrescrito: false,
      errorMessage: `Erro de conexão ao salvar no Supabase: ${err?.message || 'falha inesperada.'}`,
    };
  }
}
