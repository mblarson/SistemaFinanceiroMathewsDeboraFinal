import React, { useMemo, useState } from 'react';
import {
  Calculator as CalcIcon,
  Plus,
  X,
  Receipt,
  Wallet,
  TrendingDown,
  CheckCircle2,
  AlertTriangle,
  Percent,
  Building2,
} from 'lucide-react';
import {
  calcularPJReforma,
  CenarioPJReforma,
  MENSALIDADE,
  TETO,
} from '../utils/pjReformaCalculator';

interface ServicoInput {
  id: number;
  valorStr: string;
}

const formatBRL = (value: number): string =>
  value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const formatPercent = (ratio: number): string =>
  `${(ratio * 100).toFixed(1).replace('.', ',')}%`;

const maskCurrency = (value: string): string => {
  const digits = value.replace(/\D/g, '');
  const amount = digits ? Number(digits) / 100 : 0;
  return formatBRL(amount);
};

const parseCurrency = (formatted: string): number => {
  const digits = formatted.replace(/\D/g, '');
  if (!digits) return 0;
  return Number(digits) / 100;
};

interface CenarioCardProps {
  titulo: string;
  subtitulo: string;
  ativo: boolean;
  dados: CenarioPJReforma;
}

const CenarioCard: React.FC<CenarioCardProps> = ({
  titulo,
  subtitulo,
  ativo,
  dados,
}) => {
  const lucroNegativo = dados.lucroDisponivel < 0;

  return (
    <div
      className={`rounded-[2rem] lg:rounded-[2.5rem] p-6 lg:p-8 border-2 transition-all flex flex-col justify-between ${
        ativo
          ? 'bg-white border-emerald-500 shadow-2xl shadow-emerald-900/10 ring-4 ring-emerald-500/10'
          : 'bg-white/90 border-gray-200/80 shadow-lg shadow-gray-200/40'
      }`}
    >
      <div>
        {/* Cabeçalho do Card */}
        <div className="flex items-start justify-between gap-3 mb-5">
          <div className="min-w-0">
            <div className="flex items-center flex-wrap gap-2">
              <h3 className="text-lg lg:text-xl font-black text-gray-900 uppercase tracking-tight">
                {titulo}
              </h3>
              <span
                className={`text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider border ${
                  ativo
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                    : 'bg-gray-100 text-gray-500 border-gray-200'
                }`}
              >
                {ativo ? 'Enquadramento Atual' : 'Comparativo'}
              </span>
            </div>
            <p
              className={`text-[11px] font-bold mt-1.5 leading-snug ${
                ativo ? 'text-emerald-700' : 'text-gray-500'
              }`}
            >
              {subtitulo}
            </p>
          </div>

          <div
            className={`p-2.5 rounded-2xl shrink-0 ${
              ativo
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                : 'bg-gray-100 text-gray-400 border border-gray-200/70'
            }`}
          >
            {ativo ? <CheckCircle2 size={20} /> : <Building2 size={20} />}
          </div>
        </div>

        {/* Destaque Principal */}
        <div
          className={`rounded-2xl p-5 mb-6 border ${
            ativo
              ? 'bg-gradient-to-br from-gray-900 via-slate-800 to-gray-950 text-white border-gray-800 shadow-xl shadow-gray-900/15'
              : 'bg-gray-50 text-gray-900 border-gray-200/70'
          }`}
        >
          <p
            className={`text-3xl lg:text-4xl font-black tracking-tight tabular-nums leading-none ${
              ativo ? 'text-white' : 'text-gray-900'
            }`}
          >
            {formatBRL(dados.totalLiquido)}
          </p>
          <p
            className={`text-[11px] font-bold uppercase tracking-wider mt-2 ${
              ativo ? 'text-emerald-300' : 'text-gray-500'
            }`}
          >
            líquido por mês na conta pessoal
          </p>
        </div>

        {/* Detalhamento */}
        <div className="divide-y divide-gray-100 text-xs lg:text-sm">
          <div className="flex items-center justify-between gap-3 py-3">
            <span className="text-gray-600 font-semibold">
              DAS ({formatPercent(dados.aliquotaEfetiva)} efetiva)
            </span>
            <span className="font-bold text-gray-900 tabular-nums whitespace-nowrap">
              {formatBRL(dados.das)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 py-3">
            <span className="text-gray-600 font-semibold">
              INSS do pró-labore (11%)
            </span>
            <span className="font-bold text-gray-900 tabular-nums whitespace-nowrap">
              {formatBRL(dados.inss)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 py-3">
            <span className="text-gray-600 font-semibold">
              IR retido no pró-labore
            </span>
            <span className="font-bold text-gray-900 tabular-nums whitespace-nowrap">
              {formatBRL(dados.ir)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 py-3">
            <span className="text-gray-600 font-semibold">
              Pró-labore líquido
            </span>
            <span className="font-bold text-gray-900 tabular-nums whitespace-nowrap">
              {formatBRL(dados.proLaboreLiquido)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 py-3">
            <span
              className={`font-semibold ${
                lucroNegativo ? 'text-rose-600' : 'text-gray-600'
              }`}
            >
              Lucro disponível
              {lucroNegativo ? ' (negativo)' : ''}
            </span>
            <span
              className={`font-bold tabular-nums whitespace-nowrap ${
                lucroNegativo ? 'text-rose-600' : 'text-gray-900'
              }`}
            >
              {formatBRL(dados.lucroDisponivel)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 pt-3.5 pb-1 border-t-2 border-gray-900/10">
            <span className="font-black text-gray-900 uppercase tracking-wider text-xs">
              Total líquido
            </span>
            <span
              className={`font-black text-base lg:text-lg tabular-nums whitespace-nowrap ${
                ativo ? 'text-emerald-700' : 'text-gray-900'
              }`}
            >
              {formatBRL(dados.totalLiquido)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

const PJReformaCalculator: React.FC = () => {
  const [servicos, setServicos] = useState<ServicoInput[]>([
    { id: 1, valorStr: 'R$ 12.000,00' },
  ]);
  const [nextServicoId, setNextServicoId] = useState<number>(2);
  const [proLaboreStr, setProLaboreStr] = useState<string>('R$ 5.000,00');
  const [despesasStr, setDespesasStr] = useState<string>('R$ 3.000,00');

  const handleAddServico = () => {
    setServicos((prev) => [...prev, { id: nextServicoId, valorStr: 'R$ 0,00' }]);
    setNextServicoId((prev) => prev + 1);
  };

  const handleRemoveServico = (id: number) => {
    setServicos((prev) => (prev.length > 1 ? prev.filter((s) => s.id !== id) : prev));
  };

  const handleServicoChange = (id: number, rawValue: string) => {
    const masked = maskCurrency(rawValue);
    setServicos((prev) =>
      prev.map((s) => (s.id === id ? { ...s, valorStr: masked } : s))
    );
  };

  const faturamentoTotal = useMemo(
    () => servicos.reduce((acc, s) => acc + parseCurrency(s.valorStr), 0),
    [servicos]
  );

  const proLabore = useMemo(() => parseCurrency(proLaboreStr), [proLaboreStr]);
  const despesas = useMemo(() => parseCurrency(despesasStr), [despesasStr]);

  const resultado = useMemo(
    () => calcularPJReforma(faturamentoTotal, proLabore, despesas, MENSALIDADE),
    [faturamentoTotal, proLabore, despesas]
  );

  return (
    <div className="space-y-6 lg:space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      {/* CARD DE ENTRADAS */}
      <div className="bg-white rounded-[2rem] lg:rounded-[2.5rem] p-6 lg:p-10 border border-gray-100 shadow-xl shadow-gray-200/50">
        <div className="flex items-center gap-3 lg:gap-4 mb-6 lg:mb-8">
          <div className="bg-gray-900 text-white p-3 lg:p-4 rounded-xl lg:rounded-2xl shadow-lg shadow-gray-900/30 shrink-0">
            <CalcIcon size={20} className="lg:w-6 lg:h-6" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center flex-wrap gap-2">
              <h2 className="text-lg sm:text-xl lg:text-2xl font-black tracking-tight uppercase leading-none text-gray-900">
                Calculadora PJ (Nova Reforma)
              </h2>
              <span className="bg-emerald-100 text-emerald-800 text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider">
                Anexo III vs V
              </span>
            </div>
            <p className="text-[9px] lg:text-[10px] font-black text-gray-400 uppercase tracking-widest mt-1">
              Simulador de Fator R, INSS e IRRF (Isenção até R$ 5.000,00)
            </p>
          </div>
        </div>

        <div className="space-y-6">
          {/* Faturamento por Múltiplos Serviços */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {servicos.map((servico, index) => (
                <div key={servico.id} className="min-w-0">
                  <label className="block text-[10px] lg:text-[11px] font-black text-gray-500 uppercase tracking-widest mb-2 ml-1">
                    {index === 0
                      ? 'Faturamento'
                      : `Faturamento (serviço ${index + 1})`}
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 group">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={servico.valorStr}
                        onChange={(e) =>
                          handleServicoChange(servico.id, e.target.value)
                        }
                        placeholder="R$ 0,00"
                        className="w-full bg-gray-50 border-2 border-transparent group-focus-within:border-gray-900 group-focus-within:bg-white rounded-2xl px-4 lg:px-5 py-3.5 lg:py-4 pr-12 text-lg lg:text-xl font-black text-gray-900 outline-none transition-all tabular-nums placeholder:text-gray-300"
                      />
                      <div className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-300 group-focus-within:text-gray-900 transition-colors pointer-events-none">
                        <Receipt size={20} />
                      </div>
                    </div>

                    {index > 0 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveServico(servico.id)}
                        title={`Remover serviço ${index + 1}`}
                        aria-label={`Remover serviço ${index + 1}`}
                        className="h-[54px] w-[54px] lg:h-[60px] lg:w-[60px] shrink-0 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200/70 flex items-center justify-center transition-all active:scale-95 cursor-pointer"
                      >
                        <X size={20} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={handleAddServico}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-800 border border-gray-200 font-black text-[11px] uppercase tracking-wider transition-all active:scale-95 cursor-pointer w-full sm:w-auto"
              >
                <Plus size={16} />
                Adicionar serviço
              </button>

              {servicos.length > 1 && (
                <p className="text-xs lg:text-sm font-black text-gray-700 bg-emerald-50 border border-emerald-200/80 px-4 py-2.5 rounded-xl tabular-nums text-center sm:text-right">
                  Faturamento total:{' '}
                  <span className="text-emerald-800">
                    {formatBRL(faturamentoTotal)}
                  </span>
                </p>
              )}
            </div>
          </div>

          <div className="h-px bg-gray-100" />

          {/* Pró-labore e Despesas */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="min-w-0">
              <label className="block text-[10px] lg:text-[11px] font-black text-gray-500 uppercase tracking-widest mb-2 ml-1">
                Pró-labore
              </label>
              <div className="relative group">
                <input
                  type="text"
                  inputMode="numeric"
                  value={proLaboreStr}
                  onChange={(e) => setProLaboreStr(maskCurrency(e.target.value))}
                  placeholder="R$ 0,00"
                  className="w-full bg-gray-50 border-2 border-transparent group-focus-within:border-gray-900 group-focus-within:bg-white rounded-2xl px-4 lg:px-5 py-3.5 lg:py-4 pr-12 text-lg lg:text-xl font-black text-gray-900 outline-none transition-all tabular-nums placeholder:text-gray-300"
                />
                <div className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-300 group-focus-within:text-gray-900 transition-colors pointer-events-none">
                  <Wallet size={20} />
                </div>
              </div>
            </div>

            <div className="min-w-0">
              <label className="block text-[10px] lg:text-[11px] font-black text-gray-500 uppercase tracking-widest mb-2 ml-1">
                Despesas
              </label>
              <div className="relative group">
                <input
                  type="text"
                  inputMode="numeric"
                  value={despesasStr}
                  onChange={(e) => setDespesasStr(maskCurrency(e.target.value))}
                  placeholder="R$ 0,00"
                  className="w-full bg-gray-50 border-2 border-transparent group-focus-within:border-gray-900 group-focus-within:bg-white rounded-2xl px-4 lg:px-5 py-3.5 lg:py-4 pr-12 text-lg lg:text-xl font-black text-gray-900 outline-none transition-all tabular-nums placeholder:text-gray-300"
                />
                <div className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-300 group-focus-within:text-gray-900 transition-colors pointer-events-none">
                  <TrendingDown size={20} />
                </div>
              </div>
            </div>
          </div>

          {/* Nota das constantes internas */}
          <div className="p-4 bg-blue-50/60 rounded-2xl border border-blue-100 flex items-start gap-3">
            <div className="bg-blue-100 p-2 rounded-xl text-blue-700 shrink-0">
              <Percent size={16} />
            </div>
            <div className="space-y-0.5">
              <p className="text-[11px] font-black text-blue-900 uppercase tracking-tight">
                Parâmetros da Simulação
              </p>
              <p className="text-[10px] font-medium text-blue-800/80 leading-relaxed tabular-nums">
                Custo fixo mensal deduzido do lucro disponível: {formatBRL(MENSALIDADE)} • Teto INSS: {formatBRL(TETO)} (11%) • Isenção IRRF até R$ 5.000,00 e redução gradual até R$ 7.350,00.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ESTADO VAZIO OU RESULTADOS */}
      {!resultado ? (
        <div className="bg-gray-100/60 rounded-[2rem] lg:rounded-[2.5rem] border-2 border-dashed border-gray-200 p-10 lg:p-14 text-center flex flex-col items-center justify-center gap-3">
          <div className="bg-white p-4 rounded-2xl shadow-sm text-gray-400">
            <CalcIcon size={28} />
          </div>
          <p className="text-sm lg:text-base font-black text-gray-700">
            Digite um faturamento maior que zero.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* INDICADOR DE FATOR R */}
          <div
            className={`rounded-2xl lg:rounded-3xl p-5 lg:p-6 border-2 flex items-start sm:items-center gap-4 shadow-sm ${
              resultado.enquadradoAnexoIII
                ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                : 'bg-amber-50 border-amber-200 text-amber-950'
            }`}
          >
            <div
              className={`p-3 rounded-2xl shrink-0 ${
                resultado.enquadradoAnexoIII
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-amber-100 text-amber-700'
              }`}
            >
              {resultado.enquadradoAnexoIII ? (
                <CheckCircle2 size={22} />
              ) : (
                <AlertTriangle size={22} />
              )}
            </div>
            <div className="space-y-1">
              <p className="text-sm lg:text-base font-black tracking-tight tabular-nums">
                Fator R: {formatPercent(resultado.fatorR)} (pró-labore ÷ faturamento).
              </p>
              <p
                className={`text-xs lg:text-sm font-semibold ${
                  resultado.enquadradoAnexoIII
                    ? 'text-emerald-800'
                    : 'text-amber-800'
                }`}
              >
                {resultado.enquadradoAnexoIII
                  ? 'Acima de 28%, então a empresa fica no Anexo III.'
                  : 'Abaixo de 28%, então a empresa cairia no Anexo V.'}
              </p>
            </div>
          </div>

          {/* DOIS CARDS COMPARATIVOS (Desktop lado a lado / Mobile empilhados) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 lg:gap-6">
            <CenarioCard
              titulo="Anexo III"
              subtitulo={
                resultado.enquadradoAnexoIII
                  ? 'É o seu enquadramento com esse pró-labore'
                  : 'Só vale se o Fator R chegar a 28%'
              }
              ativo={resultado.enquadradoAnexoIII}
              dados={resultado.anexoIII}
            />

            <CenarioCard
              titulo="Anexo V"
              subtitulo={
                !resultado.enquadradoAnexoIII
                  ? 'É o seu enquadramento com esse pró-labore'
                  : 'Comparação: o que aconteceria abaixo de 28%'
              }
              ativo={!resultado.enquadradoAnexoIII}
              dados={resultado.anexoV}
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default PJReformaCalculator;
