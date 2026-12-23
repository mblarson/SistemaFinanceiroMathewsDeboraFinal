import React, { useEffect, useRef, useState } from 'react';
import {
  Calculator as CalcIcon,
  TrendingUp,
  Receipt,
  Percent,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FileText,
  PieChart as PieIcon,
  CheckCircle2,
  RefreshCw,
  Loader2,
  AlertCircle,
  Database,
  ShieldCheck,
  TrendingDown,
  Wallet,
  Info,
} from 'lucide-react';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { updateSalaryRevenue } from '../utils/salaryUpdater';
import {
  CalculoFatorRResult,
  calcularPJManual,
  carregarContextoFatorR,
  calcularProLaboreFatorR,
  FatorRBaseResolvida,
  formatCompetenciaLabel,
  formatDataHoraBR,
  getCurrentMesReferencia,
  INITIAL_FAT_ACUMULADO_BASE,
  INITIAL_FOLHA_ACUMULADA_BASE,
  ModoProLabore,
  PISO_PRO_LABORE,
  PJFatorRMensalRecord,
  salvarCalculoFatorRMensal,
} from '../utils/fatorRCalculator';

export type PJResult = CalculoFatorRResult;

interface SaveStatus {
  state: 'idle' | 'saving' | 'saved' | 'error';
  message: string | null;
  sobrescrito?: boolean;
}

const DEFAULT_BASE: FatorRBaseResolvida = {
  fatAcumuladoBase: INITIAL_FAT_ACUMULADO_BASE,
  folhaAcumuladaBase: INITIAL_FOLHA_ACUMULADA_BASE,
  fatorRBase: INITIAL_FOLHA_ACUMULADA_BASE / INITIAL_FAT_ACUMULADO_BASE,
  origem: 'inicial_dezembro',
  mesesHistoricoConsiderados: 0,
};

const PJCalculator: React.FC = () => {
  const [invoiceValue, setInvoiceValue] = useState<string>('');
  const [expensesValue, setExpensesValue] = useState<string>('');
  const [proLaboreMode, setProLaboreMode] = useState<ModoProLabore>('automatico');
  const [manualProLaboreValue, setManualProLaboreValue] = useState<string>('');
  const [results, setResults] = useState<PJResult | null>(null);
  const [showMemoria, setShowMemoria] = useState<boolean>(true);
  const [updatingSalary, setUpdatingSalary] = useState<boolean>(false);
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);

  const [mesReferencia] = useState<string>(() => getCurrentMesReferencia());
  const [baseFatorR, setBaseFatorR] = useState<FatorRBaseResolvida>(DEFAULT_BASE);
  const [ultimoRegistroMes, setUltimoRegistroMes] = useState<PJFatorRMensalRecord | null>(null);
  const [loadingBase, setLoadingBase] = useState<boolean>(true);
  const [calculating, setCalculating] = useState<boolean>(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({
    state: 'idle',
    message: null,
  });

  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const initBase = async () => {
      setLoadingBase(true);
      try {
        const ctx = await carregarContextoFatorR(mesReferencia);
        if (!active) return;
        setBaseFatorR(ctx.baseResolvida);
        setUltimoRegistroMes(ctx.registroMesAtual);
      } finally {
        if (active) setLoadingBase(false);
      }
    };
    initBase();
    return () => {
      active = false;
    };
  }, [mesReferencia]);

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }).format(value);
  };

  const formatPercent = (ratio: number) => {
    return `${(ratio * 100).toFixed(2).replace('.', ',')}%`;
  };

  const maskCurrency = (value: string) => {
    const digits = value.replace(/\D/g, '');
    if (!digits) return '';
    const amount = Number(digits) / 100;
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(amount);
  };

  const parseCurrency = (value: string) => {
    const digits = (value || '').replace(/\D/g, '');
    if (!digits) return 0;
    return Number(digits) / 100;
  };

  const handleCalculate = async (e: React.FormEvent) => {
    e.preventDefault();
    const f = parseCurrency(invoiceValue);
    const despesas = parseCurrency(expensesValue);
    if (f <= 0 || calculating) return;

    setUpdateMessage(null);

    // MODO MANUAL: simulação estritamente local (NÃO altera Fator R e NÃO chama Supabase)
    if (proLaboreMode === 'manual') {
      const proLaboreManual = parseCurrency(manualProLaboreValue);
      const resManual = calcularPJManual(f, proLaboreManual, despesas, mesReferencia);
      setResults(resManual);
      setShowMemoria(true);
      setSaveStatus({ state: 'idle', message: null });

      setTimeout(() => {
        resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
      return;
    }

    // MODO AUTOMÁTICO: mantém 100% da regra do Fator R + persistência real no Supabase
    setCalculating(true);
    setSaveStatus({ state: 'saving', message: 'Calculando Pró-labore e salvando no banco de dados...' });

    try {
      // Atualiza o contexto histórico para garantir base correta na virada de mês
      const ctx = await carregarContextoFatorR(mesReferencia);
      const baseAtiva = ctx.baseResolvida;
      setBaseFatorR(baseAtiva);

      // Calcula Pró-labore automático (Fator R >= 28% e piso >= R$ 1.621,00) + impostos + despesas
      const res = calcularProLaboreFatorR(f, baseAtiva, mesReferencia, despesas);
      setResults(res);
      setShowMemoria(true);

      setTimeout(() => {
        resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);

      // Persiste automaticamente (UPSERT real pela chave única mes_referencia)
      const saveRes = await salvarCalculoFatorRMensal(res);
      if (saveRes.ok) {
        const dataHoraFormatada = formatDataHoraBR(saveRes.calculadoEm);
        const fatSalvo = Number(saveRes.record.faturamento_bruto);
        const plSalvo = Number(saveRes.record.pro_labore);
        setUltimoRegistroMes(saveRes.record);
        setSaveStatus({
          state: 'saved',
          sobrescrito: saveRes.sobrescrito,
          message: `Faturamento (${formatCurrency(fatSalvo)}) e Pró-labore (${formatCurrency(plSalvo)}) salvos no banco de dados em ${dataHoraFormatada}.`,
        });
      } else {
        setSaveStatus({
          state: 'error',
          message:
            saveRes.errorMessage ||
            'Cálculo concluído, mas não foi possível salvar no banco de dados.',
        });
      }
    } catch (err: any) {
      console.error('[PJCalculator] Erro inesperado ao calcular/salvar Fator R:', err);
      setSaveStatus({
        state: 'error',
        message: `Erro inesperado ao salvar no Supabase: ${err?.message || 'verifique o console do navegador.'}`,
      });
    } finally {
      setCalculating(false);
    }
  };

  const handleUpdateSalary = async () => {
    if (!results) return;
    setUpdatingSalary(true);
    setUpdateMessage(null);
    const res = await updateSalaryRevenue('debora', results.faturamentoLiquido);
    setUpdateMessage(res.message);
    setUpdatingSalary(false);
  };

  // Preparação de dados para o Gráfico de Rosca (Donut Chart)
  const getChartData = () => {
    if (!results) return [];
    return [
      { name: 'Valor Líquido', value: Math.max(0, results.faturamentoLiquido), color: '#16a34a' },
      { name: 'Despesas', value: results.despesas, color: '#64748b' },
      { name: 'DAS Simples (6%)', value: results.dasSimples, color: '#d97706' },
      { name: 'DARF (11% s/ PL)', value: results.darf, color: '#dc2626' },
    ].filter((item) => item.value > 0);
  };

  const CustomChartTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const item = payload[0].payload;
      return (
        <div className="bg-gray-900 text-white p-3 rounded-xl shadow-xl text-xs space-y-1 border border-gray-800">
          <p className="font-bold uppercase tracking-wider text-[10px] text-gray-400">{item.name}</p>
          <p className="font-black text-sm text-white">{formatCurrency(item.value)}</p>
          {results && results.faturamentoMes > 0 && (
            <p className="text-[10px] font-medium text-gray-300">
              {((item.value / results.faturamentoMes) * 100).toFixed(2).replace('.', ',')}% do Faturamento
            </p>
          )}
        </div>
      );
    }
    return null;
  };

  const origemBaseLabel =
    baseFatorR.origem === 'janela_12_meses'
      ? 'Janela móvel dos últimos 12 meses salvos'
      : baseFatorR.origem === 'base_mais_historico'
      ? `Base inicial + ${baseFatorR.mesesHistoricoConsiderados} ${
          baseFatorR.mesesHistoricoConsiderados === 1 ? 'mês consolidado' : 'meses consolidados'
        }`
      : 'Base histórica inicial de referência (12 meses)';

  return (
    <div className="space-y-6 lg:space-y-8 pb-[env(safe-area-inset-bottom)] animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex flex-col lg:flex-row gap-6 lg:gap-8">
        {/* ENTRADA DE DADOS (Formulário PJ) */}
        <div className="flex-1">
          <div className="bg-white rounded-[2rem] lg:rounded-[2.5rem] p-6 lg:p-10 border border-gray-100 shadow-xl shadow-gray-200/50">
            <div className="flex items-center gap-3 lg:gap-4 mb-6 lg:mb-8">
              <div className="bg-gray-900 text-white p-3 lg:p-4 rounded-xl lg:rounded-2xl shadow-lg shadow-gray-900/30">
                <CalcIcon size={20} className="lg:w-6 lg:h-6" />
              </div>
              <div>
                <div className="flex items-center flex-wrap gap-2">
                  <h2 className="text-xl lg:text-2xl font-black tracking-tight uppercase leading-none text-gray-900">
                    Calculadora PJ
                  </h2>
                  <span className="bg-blue-100 text-blue-800 text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider">
                    Fator R
                  </span>
                </div>
                <p className="text-[9px] lg:text-[10px] font-black text-gray-400 uppercase tracking-widest mt-1">
                  Previsão & Retenção de Impostos • {formatCompetenciaLabel(mesReferencia)}
                </p>
              </div>
            </div>

            <form onSubmit={handleCalculate} className="space-y-5">
              {/* 1. Faturamento */}
              <div>
                <label className="block text-[10px] lg:text-[11px] font-black text-gray-500 uppercase tracking-widest mb-2 ml-1">
                  Valor da Nota Fiscal (Faturamento Bruto) *
                </label>
                <div className="relative group">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={invoiceValue}
                    onChange={(e) => setInvoiceValue(maskCurrency(e.target.value))}
                    placeholder="R$ 0,00"
                    required
                    className="w-full bg-gray-50 border-2 border-transparent group-focus-within:border-gray-900 group-focus-within:bg-white rounded-2xl lg:rounded-[1.2rem] px-5 lg:px-6 py-4 lg:py-5 pr-14 text-xl lg:text-2xl font-black text-gray-900 outline-none transition-all placeholder:text-gray-300 tabular-nums"
                  />
                  <div className="absolute right-5 top-1/2 -translate-y-1/2 text-gray-300 group-focus-within:text-gray-900 transition-colors pointer-events-none">
                    <Receipt size={24} />
                  </div>
                </div>
              </div>

              {/* 2. Despesas (Opcional) */}
              <div>
                <label className="block text-[10px] lg:text-[11px] font-black text-gray-500 uppercase tracking-widest mb-2 ml-1">
                  Despesas <span className="text-gray-400 font-bold normal-case tracking-normal">(opcional)</span>
                </label>
                <div className="relative group">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={expensesValue}
                    onChange={(e) => setExpensesValue(maskCurrency(e.target.value))}
                    placeholder="R$ 0,00"
                    className="w-full bg-gray-50 border-2 border-transparent group-focus-within:border-gray-900 group-focus-within:bg-white rounded-2xl lg:rounded-[1.2rem] px-5 lg:px-6 py-3.5 lg:py-4 pr-14 text-lg lg:text-xl font-black text-gray-900 outline-none transition-all placeholder:text-gray-300 tabular-nums"
                  />
                  <div className="absolute right-5 top-1/2 -translate-y-1/2 text-gray-300 group-focus-within:text-gray-900 transition-colors pointer-events-none">
                    <TrendingDown size={22} />
                  </div>
                </div>
              </div>

              {/* 3. Seletor de Modo do Pró-labore */}
              <div className="space-y-3">
                <label className="block text-[10px] lg:text-[11px] font-black text-gray-500 uppercase tracking-widest ml-1">
                  Pró-labore
                </label>
                <div
                  role="tablist"
                  aria-label="Modo de cálculo do Pró-labore"
                  className="bg-gray-100 p-1.5 rounded-2xl grid grid-cols-2 gap-1.5 border border-gray-200/70"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={proLaboreMode === 'automatico'}
                    onClick={() => setProLaboreMode('automatico')}
                    className={`min-h-[44px] px-3 py-2.5 rounded-xl text-[11px] lg:text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
                      proLaboreMode === 'automatico'
                        ? 'bg-gray-900 text-white shadow-md shadow-gray-900/20'
                        : 'text-gray-500 hover:text-gray-900 hover:bg-white/60'
                    }`}
                  >
                    Automático
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={proLaboreMode === 'manual'}
                    onClick={() => setProLaboreMode('manual')}
                    className={`min-h-[44px] px-3 py-2.5 rounded-xl text-[11px] lg:text-xs font-black uppercase tracking-wider transition-all cursor-pointer leading-tight ${
                      proLaboreMode === 'manual'
                        ? 'bg-amber-600 text-white shadow-md shadow-amber-600/25'
                        : 'text-gray-500 hover:text-gray-900 hover:bg-white/60'
                    }`}
                  >
                    Definir Manualmente
                  </button>
                </div>

                {/* Campo condicional de Pró-labore Manual */}
                {proLaboreMode === 'manual' && (
                  <div className="pt-1 space-y-2 animate-in fade-in slide-in-from-top-1 duration-200">
                    <label className="block text-[10px] lg:text-[11px] font-black text-amber-800 uppercase tracking-widest ml-1">
                      Valor do Pró-labore (Simulação Manual)
                    </label>
                    <div className="relative group">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={manualProLaboreValue}
                        onChange={(e) => setManualProLaboreValue(maskCurrency(e.target.value))}
                        placeholder="R$ 0,00"
                        className="w-full bg-amber-50/60 border-2 border-amber-200 group-focus-within:border-amber-600 group-focus-within:bg-white rounded-2xl lg:rounded-[1.2rem] px-5 lg:px-6 py-3.5 lg:py-4 pr-14 text-lg lg:text-xl font-black text-gray-900 outline-none transition-all placeholder:text-gray-300 tabular-nums"
                      />
                      <div className="absolute right-5 top-1/2 -translate-y-1/2 text-amber-400 group-focus-within:text-amber-700 transition-colors pointer-events-none">
                        <Wallet size={22} />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={!invoiceValue || invoiceValue === 'R$ 0,00' || calculating}
                className="w-full min-h-[52px] bg-gray-900 hover:bg-black text-white font-black py-4 lg:py-5 rounded-2xl text-xs lg:text-sm uppercase tracking-[0.2em] shadow-xl shadow-gray-900/20 hover:scale-[1.01] active:scale-95 transition-all flex items-center justify-center gap-3 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {calculating ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    Calculando e Salvando...
                  </>
                ) : (
                  <>
                    Calcular Impostos
                    <ArrowRight size={18} />
                  </>
                )}
              </button>
            </form>

            {/* Regras + Base Acumulada 12 Meses */}
            {proLaboreMode === 'automatico' ? (
              <div className="mt-8 space-y-3">
                <div className="p-4 bg-blue-50/60 rounded-2xl border border-blue-100 flex items-start gap-3">
                  <div className="bg-blue-100 p-2 rounded-xl text-blue-700 shrink-0">
                    <Percent size={16} />
                  </div>
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-[11px] font-black text-blue-900 uppercase tracking-tight">
                      Regra Automática do Fator R (Anexo III)
                    </p>
                    <p className="text-[10px] font-medium text-blue-800/80 leading-relaxed">
                      Pró-labore ajustado automaticamente para manter Fator R ≥ 28% (piso obrigatório de{' '}
                      <span className="font-bold tabular-nums">{formatCurrency(PISO_PRO_LABORE)}</span>) • DAS Simples: 6% • DARF INSS: 11% sobre o Pró-labore.
                    </p>
                  </div>
                </div>

                <div className="p-4 bg-gray-50 rounded-2xl border border-gray-200/70 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <Database size={14} className="text-gray-500 shrink-0" />
                      <p className="text-[10px] font-black text-gray-600 uppercase tracking-wider">
                        Base 12 Meses • {formatCompetenciaLabel(mesReferencia)}
                      </p>
                    </div>
                    <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-white text-gray-600 border border-gray-200">
                      {loadingBase ? 'Carregando...' : `Fator R base: ${formatPercent(baseFatorR.fatorRBase)}`}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="bg-white p-2.5 rounded-xl border border-gray-100">
                      <p className="text-[9px] font-black text-gray-400 uppercase tracking-wider">
                        Faturamento Acumulado
                      </p>
                      <p className="text-xs sm:text-sm font-black text-gray-900 tabular-nums mt-0.5">
                        {formatCurrency(baseFatorR.fatAcumuladoBase)}
                      </p>
                    </div>
                    <div className="bg-white p-2.5 rounded-xl border border-gray-100">
                      <p className="text-[9px] font-black text-gray-400 uppercase tracking-wider">
                        Pró-labore Acumulado
                      </p>
                      <p className="text-xs sm:text-sm font-black text-blue-700 tabular-nums mt-0.5">
                        {formatCurrency(baseFatorR.folhaAcumuladaBase)}
                      </p>
                    </div>
                  </div>

                  <p className="text-[10px] font-medium text-gray-500 leading-snug">
                    {origemBaseLabel}
                    {ultimoRegistroMes && ultimoRegistroMes.calculado_em && (
                      <span className="block text-emerald-700 font-semibold mt-0.5 tabular-nums">
                        Último salvo em {formatCompetenciaLabel(mesReferencia)}:{' '}
                        {formatCurrency(Number(ultimoRegistroMes.faturamento_bruto))} / PL{' '}
                        {formatCurrency(Number(ultimoRegistroMes.pro_labore))} (
                        {formatDataHoraBR(ultimoRegistroMes.calculado_em)}).
                      </span>
                    )}
                  </p>
                </div>
              </div>
            ) : (
              <div className="mt-8 p-4 bg-amber-50/70 rounded-2xl border border-amber-200/80 flex items-start gap-3">
                <div className="bg-amber-100 p-2 rounded-xl text-amber-700 shrink-0">
                  <Info size={16} />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <p className="text-[11px] font-black text-amber-900 uppercase tracking-tight">
                    Modo de Simulação Manual
                  </p>
                  <p className="text-[10px] font-medium text-amber-800 leading-relaxed">
                    Os cálculos neste modo são apenas locais para simular o valor líquido. Não afetam o Fator R nem salvam dados no Supabase.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* DEMONSTRATIVO & RESULTADOS */}
        <div className="flex-1 space-y-6">
          {results ? (
            <div ref={resultsRef} className="space-y-6 animate-in fade-in zoom-in duration-500">
              {/* CARD PRINCIPAL DE RESULTADO */}
              <div className="bg-gradient-to-br from-gray-900 via-slate-800 to-gray-950 rounded-[2rem] lg:rounded-[2.5rem] p-6 lg:p-8 text-white shadow-2xl shadow-gray-950/20 relative overflow-hidden">
                <div className="absolute -right-10 -bottom-10 w-48 h-48 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />

                <div className="flex justify-between items-start gap-3 mb-6">
                  <div>
                    <div className="flex items-center flex-wrap gap-2">
                      <span className="bg-blue-900/60 text-blue-200 text-[10px] font-black px-3 py-1 rounded-full uppercase tracking-widest border border-blue-700/30">
                        Resultado Final PJ
                      </span>
                      {results.modoProLabore === 'automatico' ? (
                        <span className="bg-emerald-500/20 text-emerald-300 text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wider border border-emerald-400/30 inline-flex items-center gap-1 tabular-nums">
                          <ShieldCheck size={12} />
                          Fator R {formatPercent(results.fatorRResultante)} • Anexo III
                        </span>
                      ) : (
                        <span className="bg-amber-500/20 text-amber-200 text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wider border border-amber-400/30 inline-flex items-center gap-1">
                          <Info size={12} />
                          Simulação Manual
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] lg:text-[11px] font-black text-gray-300 uppercase tracking-[0.2em] mt-3">
                      {results.despesas > 0 ? 'Valor Líquido (após despesas)' : 'Faturamento Líquido'}
                    </p>
                    <h3
                      className={`text-4xl lg:text-5xl font-black tracking-tighter mt-1 tabular-nums ${
                        results.faturamentoLiquido < 0 ? 'text-rose-400' : 'text-white'
                      }`}
                    >
                      {formatCurrency(results.faturamentoLiquido)}
                    </h3>
                  </div>
                  <div className="bg-white/10 p-3.5 rounded-2xl text-emerald-400 border border-white/10 backdrop-blur-sm shrink-0">
                    <TrendingUp size={28} />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 sm:gap-3 pt-4 border-t border-gray-700/60">
                  <div className="bg-black/30 p-3 rounded-xl border border-gray-700/40 min-w-0">
                    <p className="text-[9px] font-black text-gray-400 uppercase tracking-wider truncate">
                      Faturamento Bruto
                    </p>
                    <p className="text-xs sm:text-sm lg:text-base font-black text-white mt-0.5 tabular-nums truncate">
                      {formatCurrency(results.faturamentoMes)}
                    </p>
                  </div>
                  <div className="bg-black/30 p-3 rounded-xl border border-gray-700/40 min-w-0">
                    <p className="text-[9px] font-black text-gray-400 uppercase tracking-wider truncate">
                      Total Impostos
                    </p>
                    <p className="text-xs sm:text-sm lg:text-base font-black text-rose-400 mt-0.5 tabular-nums truncate">
                      {formatCurrency(results.totalImpostos)}
                    </p>
                  </div>
                  <div className="bg-black/30 p-3 rounded-xl border border-gray-700/40 min-w-0">
                    <p className="text-[9px] font-black text-gray-400 uppercase tracking-wider truncate">
                      {results.despesas > 0 ? 'Despesas' : 'Impostos (%)'}
                    </p>
                    <p className="text-xs sm:text-sm lg:text-base font-black text-amber-400 mt-0.5 tabular-nums truncate">
                      {results.despesas > 0
                        ? `-${formatCurrency(results.despesas)}`
                        : `${results.percentualImpostos.toFixed(2).replace('.', ',')}%`}
                    </p>
                  </div>
                </div>

                {/* Destaque Pró-labore */}
                <div
                  className={`mt-3 rounded-xl p-3 flex items-center justify-between gap-3 border ${
                    results.modoProLabore === 'manual'
                      ? 'bg-amber-950/40 border-amber-500/30'
                      : 'bg-blue-950/50 border-blue-500/30'
                  }`}
                >
                  <div className="min-w-0">
                    <p
                      className={`text-[9px] font-black uppercase tracking-wider ${
                        results.modoProLabore === 'manual' ? 'text-amber-300' : 'text-blue-300'
                      }`}
                    >
                      {results.modoProLabore === 'manual'
                        ? 'Pró-labore Informado (Manual)'
                        : `Pró-labore Calculado (${formatCompetenciaLabel(results.mesReferencia)})`}
                    </p>
                    <p
                      className={`text-[10px] font-medium mt-0.5 ${
                        results.modoProLabore === 'manual' ? 'text-amber-100/80' : 'text-blue-100/80'
                      }`}
                    >
                      {results.modoProLabore === 'manual'
                        ? 'Não altera o Fator R nem salva no Supabase'
                        : results.pisoAplicado
                        ? `Piso obrigatório aplicado (cálculo bruto: ${formatCurrency(Math.max(0, results.proLaboreCalculado))})`
                        : 'Valor mínimo necessário para manter Fator R ≥ 28%'}
                    </p>
                  </div>
                  <span className="text-base lg:text-lg font-black text-white tabular-nums whitespace-nowrap">
                    {formatCurrency(results.proLaboreFinal)}
                  </span>
                </div>

                {/* BOTÃO ATUALIZAR SALÁRIO */}
                <div className="mt-4 pt-4 border-t border-gray-700/60 flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={handleUpdateSalary}
                    disabled={updatingSalary}
                    className="w-full min-h-[44px] bg-white hover:bg-gray-100 text-gray-900 font-black py-3 px-5 rounded-2xl shadow-xl transition-all flex items-center justify-center gap-2.5 uppercase tracking-wider text-xs active:scale-95 disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw size={16} className={updatingSalary ? 'animate-spin' : ''} />
                    {updatingSalary ? 'Sincronizando Banco...' : 'Atualizar Salário'}
                  </button>
                  {updateMessage && (
                    <div
                      className={`w-full p-3 rounded-xl text-[11px] font-bold text-center leading-tight animate-in fade-in ${
                        updateMessage.includes('Erro')
                          ? 'bg-rose-500/20 text-rose-200 border border-rose-500/30'
                          : 'bg-emerald-500/30 text-emerald-100 border border-emerald-400/30'
                      }`}
                    >
                      {updateMessage}
                    </div>
                  )}
                </div>
              </div>

              {/* GRÁFICO DE COMPOSIÇÃO (Donut Chart) */}
              <div className="bg-white rounded-[2rem] p-6 border border-gray-100 shadow-xl">
                <div className="flex items-center gap-2 mb-4">
                  <div className="bg-blue-100 p-2 rounded-xl text-blue-700">
                    <PieIcon size={18} />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-gray-900 uppercase tracking-tight">
                      Composição da Nota Fiscal
                    </h4>
                    <p className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">
                      Distribuição visual do faturamento
                    </p>
                  </div>
                </div>

                <div className="h-64 w-full flex items-center justify-center">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={getChartData()}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={90}
                        paddingAngle={4}
                        dataKey="value"
                      >
                        {getChartData().map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} stroke="none" />
                        ))}
                      </Pie>
                      <Tooltip content={<CustomChartTooltip />} />
                      <Legend
                        formatter={(value) => (
                          <span className="text-[11px] font-bold text-gray-700 uppercase">{value}</span>
                        )}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          ) : (
            <div className="h-full min-h-[300px] lg:min-h-[400px] bg-gray-100/50 rounded-[2rem] lg:rounded-[2.5rem] border-2 border-dashed border-gray-200 flex flex-col items-center justify-center p-8 lg:p-12 text-center">
              <div className="bg-white p-4 lg:p-6 rounded-2xl lg:rounded-3xl shadow-sm mb-4 lg:mb-6 text-gray-300">
                <CalcIcon size={32} className="lg:w-12 lg:h-12" />
              </div>
              <h3 className="text-lg lg:text-xl font-black text-gray-900 uppercase tracking-tight mb-1 lg:mb-2 text-center">
                Aguardando Valor
              </h3>
              <p className="text-[10px] lg:text-xs font-bold text-gray-400 uppercase tracking-widest leading-relaxed max-w-[260px]">
                Insira o valor da nota fiscal e clique em Calcular Impostos para definir o Pró-labore via Fator R.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* MEMÓRIA DE CÁLCULO (Estilo Holerite / Tabela) */}
      {results && (
        <div className="bg-white rounded-[2rem] border border-gray-100 shadow-xl overflow-hidden mt-8">
          <button
            type="button"
            onClick={() => setShowMemoria(!showMemoria)}
            className="w-full bg-gray-900 text-white p-5 flex items-center justify-between hover:bg-gray-800 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <FileText size={20} className="text-blue-400 shrink-0" />
              <div className="text-left">
                <h3 className="text-sm lg:text-base font-black uppercase tracking-wider">
                  Ver Memória de Cálculo PJ
                </h3>
                <p className="text-[10px] text-gray-400 uppercase tracking-widest">
                  Detalhamento de Faturamento, Pró-labore (Fator R) e Impostos
                </p>
              </div>
            </div>
            {showMemoria ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
          </button>

          {showMemoria && (
            <div className="p-6 lg:p-8 space-y-5">
              {/* Tabela de Holerite PJ Adaptativa (Desktop e Mobile) */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-gray-200 text-gray-400 font-black uppercase tracking-wider text-[10px]">
                      <th className="pb-3 text-left pr-2">Item / Imposto</th>
                      <th className="pb-3 text-center hidden md:table-cell">Alíquota / Regra</th>
                      <th className="pb-3 text-center hidden md:table-cell">Base de Cálculo</th>
                      <th className="pb-3 text-right hidden md:table-cell">Proventos (R$)</th>
                      <th className="pb-3 text-right pl-2">
                        <span className="hidden md:inline">Descontos / Impostos (R$)</span>
                        <span className="md:hidden">Valores (R$)</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 font-medium">
                    <tr className="hover:bg-gray-50/60">
                      <td className="py-3 font-bold text-gray-900 pr-2">Valor Bruto da Nota Fiscal</td>
                      <td className="py-3 text-center text-gray-400 hidden md:table-cell">-</td>
                      <td className="py-3 text-center text-gray-400 hidden md:table-cell">-</td>
                      <td className="py-3 text-right font-bold text-gray-900 hidden md:table-cell tabular-nums">
                        {formatCurrency(results.faturamentoMes)}
                      </td>
                      <td className="py-3 text-right font-bold text-emerald-700 md:text-gray-400 pl-2 whitespace-nowrap tabular-nums">
                        <span className="md:hidden text-emerald-700">+</span> {formatCurrency(results.faturamentoMes)}
                      </td>
                    </tr>

                    <tr className="hover:bg-gray-50/60">
                      <td className="py-3 font-bold text-blue-700 pr-2">
                        <span>
                          {results.modoProLabore === 'manual'
                            ? 'Pró-labore (Definido Manualmente)'
                            : 'Pró-labore (Fator R ≥ 28%)'}
                        </span>
                        {results.modoProLabore === 'automatico' && results.pisoAplicado && (
                          <span className="ml-2 inline-block bg-blue-100 text-blue-800 text-[9px] font-black px-1.5 py-0.5 rounded uppercase align-middle">
                            Piso mín.
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-center font-bold text-gray-700 hidden md:table-cell tabular-nums">
                        {results.proLaborePercentual.toFixed(2).replace('.', ',')}% do mês
                      </td>
                      <td className="py-3 text-center text-gray-600 hidden md:table-cell tabular-nums">
                        {results.modoProLabore === 'manual'
                          ? 'Simulação local'
                          : `12m: ${formatCurrency(results.novoFatAcumulado)}`}
                      </td>
                      <td className="py-3 text-right font-bold text-blue-700 hidden md:table-cell tabular-nums">
                        {formatCurrency(results.proLaboreFinal)}
                      </td>
                      <td className="py-3 text-right font-bold text-blue-700 md:text-gray-400 pl-2 whitespace-nowrap tabular-nums">
                        <span className="md:hidden text-blue-700">+</span> {formatCurrency(results.proLaboreFinal)}
                      </td>
                    </tr>

                    <tr className="hover:bg-gray-50/60">
                      <td className="py-3 font-bold text-amber-700 pr-2">DAS Simples Nacional (Anexo III)</td>
                      <td className="py-3 text-center font-bold text-gray-700 hidden md:table-cell">6,00%</td>
                      <td className="py-3 text-center text-gray-600 hidden md:table-cell tabular-nums">
                        {formatCurrency(results.faturamentoMes)}
                      </td>
                      <td className="py-3 text-right text-gray-400 hidden md:table-cell">-</td>
                      <td className="py-3 text-right font-bold text-amber-700 pl-2 whitespace-nowrap tabular-nums">
                        -{formatCurrency(results.dasSimples)}
                      </td>
                    </tr>

                    <tr className="hover:bg-gray-50/60">
                      <td className="py-3 font-bold text-rose-700 pr-2">DARF INSS (s/ Pró-labore)</td>
                      <td className="py-3 text-center font-bold text-gray-700 hidden md:table-cell">11,00%</td>
                      <td className="py-3 text-center text-gray-600 hidden md:table-cell tabular-nums">
                        {formatCurrency(results.proLaboreFinal)}
                      </td>
                      <td className="py-3 text-right text-gray-400 hidden md:table-cell">-</td>
                      <td className="py-3 text-right font-bold text-rose-700 pl-2 whitespace-nowrap tabular-nums">
                        -{formatCurrency(results.darf)}
                      </td>
                    </tr>

                    {results.despesas > 0 && (
                      <tr className="hover:bg-gray-50/60">
                        <td className="py-3 font-bold text-slate-700 pr-2">Despesas Informadas</td>
                        <td className="py-3 text-center text-gray-400 hidden md:table-cell">Dedução direta</td>
                        <td className="py-3 text-center text-gray-400 hidden md:table-cell">-</td>
                        <td className="py-3 text-right text-gray-400 hidden md:table-cell">-</td>
                        <td className="py-3 text-right font-bold text-slate-700 pl-2 whitespace-nowrap tabular-nums">
                          -{formatCurrency(results.despesas)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-gray-900 font-black text-sm hidden md:table-row">
                      <td colSpan={3} className="pt-4 text-gray-900 uppercase tracking-wider">
                        Totais
                      </td>
                      <td className="pt-4 text-right text-emerald-700 tabular-nums">
                        {formatCurrency(results.faturamentoMes)}
                      </td>
                      <td className="pt-4 text-right text-rose-700 tabular-nums">
                        {formatCurrency(results.totalImpostos + results.despesas)}
                      </td>
                    </tr>
                    {/* Mobile: Card empilhado em duas linhas */}
                    <tr className="bg-emerald-50/80 font-black border-t-2 border-emerald-300 md:hidden">
                      <td colSpan={2} className="py-4 px-3 text-center">
                        <div
                          className={`text-2xl font-black tracking-tight tabular-nums ${
                            results.faturamentoLiquido < 0 ? 'text-rose-700' : 'text-emerald-950'
                          }`}
                        >
                          {formatCurrency(results.faturamentoLiquido)}
                        </div>
                        <div className="text-[10px] font-extrabold text-emerald-700 uppercase tracking-widest mt-1">
                          {results.despesas > 0 ? 'Valor Líquido (após despesas)' : 'Valor Líquido Atualizado'}
                        </div>
                      </td>
                    </tr>
                    {/* Desktop: Linha única original */}
                    <tr className="bg-emerald-50/80 font-black text-base border-t border-emerald-200 hidden md:table-row">
                      <td colSpan={3} className="py-3 px-2 text-emerald-950 uppercase tracking-widest">
                        {results.despesas > 0 ? 'Valor Líquido Final (após despesas)' : 'Faturamento Líquido Final'}
                      </td>
                      <td
                        colSpan={2}
                        className={`py-3 text-right text-lg tabular-nums ${
                          results.faturamentoLiquido < 0 ? 'text-rose-700' : 'text-emerald-800'
                        }`}
                      >
                        {formatCurrency(results.faturamentoLiquido)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* AVISO DE SIMULAÇÃO MANUAL OU MENSAGEM DE CONFIRMAÇÃO (LOGO ABAIXO DA TABELA — Desktop e Mobile) */}
              {results.modoProLabore === 'manual' ? (
                <div
                  role="note"
                  className="rounded-2xl p-4 border bg-amber-50 border-amber-200 text-amber-900 flex items-start sm:items-center gap-3 text-xs sm:text-sm font-semibold leading-snug animate-in fade-in"
                >
                  <Info size={18} className="text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
                  <p className="min-w-0 flex-1">
                    Simulação manual: este cálculo não altera o Fator R e não foi salvo no banco de dados.
                  </p>
                </div>
              ) : (
                saveStatus.state !== 'idle' &&
                saveStatus.message && (
                  <div
                    role={saveStatus.state === 'error' ? 'alert' : 'status'}
                    className={`rounded-2xl p-4 border flex items-start sm:items-center gap-3 text-xs sm:text-sm font-semibold leading-snug animate-in fade-in ${
                      saveStatus.state === 'saved'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : saveStatus.state === 'error'
                        ? 'bg-rose-50 border-rose-200 text-rose-900'
                        : 'bg-blue-50 border-blue-200 text-blue-900'
                    }`}
                  >
                    <div className="shrink-0 mt-0.5 sm:mt-0">
                      {saveStatus.state === 'saved' && (
                        <CheckCircle2 size={18} className="text-emerald-600" />
                      )}
                      {saveStatus.state === 'error' && (
                        <AlertCircle size={18} className="text-rose-600" />
                      )}
                      {saveStatus.state === 'saving' && (
                        <Loader2 size={18} className="text-blue-600 animate-spin" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 tabular-nums">
                      <p>{saveStatus.message}</p>
                      {saveStatus.state === 'saved' && saveStatus.sobrescrito && (
                        <p className="text-[11px] font-medium text-emerald-700 mt-0.5">
                          Registro anterior de {formatCompetenciaLabel(results.mesReferencia)} atualizado sem duplicidade.
                        </p>
                      )}
                    </div>
                  </div>
                )
              )}

              {/* Informações Explicativas da Memória de Cálculo PJ */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-gray-100 text-[11px] font-medium text-gray-600">
                {results.modoProLabore === 'automatico' ? (
                  <div className="bg-blue-50/60 p-4 rounded-2xl border border-blue-100 space-y-1">
                    <p className="font-black text-blue-900 uppercase tracking-wider text-[10px]">
                      Fator R (12 Meses)
                    </p>
                    <p className="tabular-nums">
                      Fator R Resultante:{' '}
                      <span className="font-bold text-blue-900">{formatPercent(results.fatorRResultante)}</span>
                    </p>
                    <p className="text-[10px] text-blue-800/80 leading-relaxed mt-1 tabular-nums">
                      Folha 12m: {formatCurrency(results.novaFolhaAcumulada)} ÷ Fat. 12m:{' '}
                      {formatCurrency(results.novoFatAcumulado)}. Mantém o enquadramento no Anexo III (≥ 28%).
                    </p>
                  </div>
                ) : (
                  <div className="bg-amber-50/60 p-4 rounded-2xl border border-amber-100 space-y-1">
                    <p className="font-black text-amber-900 uppercase tracking-wider text-[10px]">
                      Pró-labore (Manual)
                    </p>
                    <p className="tabular-nums">
                      Valor Simulado:{' '}
                      <span className="font-bold text-amber-900">{formatCurrency(results.proLaboreFinal)}</span>
                    </p>
                    <p className="text-[10px] text-amber-800/80 leading-relaxed mt-1">
                      Utilizado apenas para estimativa local de impostos e valor líquido, sem alterar o Fator R.
                    </p>
                  </div>
                )}

                <div className="bg-amber-50/60 p-4 rounded-2xl border border-amber-100 space-y-1">
                  <p className="font-black text-amber-900 uppercase tracking-wider text-[10px]">
                    DAS Simples (6%)
                  </p>
                  <p className="tabular-nums">
                    Imposto Único: <span className="font-bold">{formatCurrency(results.dasSimples)}</span>
                  </p>
                  <p className="text-[10px] text-amber-800/80 leading-relaxed mt-1">
                    Incide diretamente sobre o valor bruto faturado na nota fiscal do mês.
                  </p>
                </div>

                <div className="bg-emerald-50/60 p-4 rounded-2xl border border-emerald-100 space-y-1">
                  <p className="font-black text-emerald-900 uppercase tracking-wider text-[10px]">
                    Distribuição de Lucros
                  </p>
                  <p className="tabular-nums">
                    Lucro Isento:{' '}
                    <span className="font-bold text-emerald-700">{formatCurrency(results.lucroIsento)}</span>
                  </p>
                  <p className="text-[10px] text-emerald-800/80 leading-relaxed mt-1">
                    Isento de Imposto de Renda Pessoa Física (IRPF) para transferência da empresa para sua conta física.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default PJCalculator;
