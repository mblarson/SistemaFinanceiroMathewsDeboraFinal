import React, { useState } from 'react';
import { Building2, UserCheck, Scale } from 'lucide-react';
import CLTCalculator2026 from './CLTCalculator2026';
import PJCalculator from './PJCalculator';
import PJReformaCalculator from './PJReformaCalculator';

const Calculator: React.FC = () => {
  const [calcType, setCalcType] = useState<'pj' | 'clt' | 'pj-reforma'>('clt');

  return (
    <div className="space-y-6">
      {/* Seletor de Tipo de Calculadora (CLT vs PJ vs PJ Nova Reforma) */}
      <div className="bg-white p-2 rounded-2xl lg:rounded-3xl border border-gray-100 shadow-sm grid grid-cols-1 sm:grid-cols-3 gap-2 max-w-3xl mx-auto">
        <button
          type="button"
          onClick={() => setCalcType('clt')}
          className={`min-h-[44px] py-3 px-4 rounded-xl lg:rounded-2xl font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer ${
            calcType === 'clt'
              ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-600/30'
              : 'text-gray-500 hover:text-gray-900 hover:bg-gray-50'
          }`}
        >
          <UserCheck size={16} className="shrink-0" />
          <span>Calculadora CLT</span>
        </button>

        <button
          type="button"
          onClick={() => setCalcType('pj')}
          className={`min-h-[44px] py-3 px-4 rounded-xl lg:rounded-2xl font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer ${
            calcType === 'pj'
              ? 'bg-gray-900 text-white shadow-lg'
              : 'text-gray-500 hover:text-gray-900 hover:bg-gray-50'
          }`}
        >
          <Building2 size={16} className="shrink-0" />
          <span>Calculadora PJ</span>
        </button>

        <button
          type="button"
          onClick={() => setCalcType('pj-reforma')}
          className={`min-h-[44px] py-3 px-4 rounded-xl lg:rounded-2xl font-black text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer ${
            calcType === 'pj-reforma'
              ? 'bg-blue-700 text-white shadow-lg shadow-blue-700/25'
              : 'text-gray-500 hover:text-gray-900 hover:bg-gray-50'
          }`}
        >
          <Scale size={16} className="shrink-0" />
          <span className="leading-tight text-center">Calculadora PJ (Nova Reforma)</span>
        </button>
      </div>

      {/* RENDER CALCULADORA CLT 2026 */}
      {calcType === 'clt' && <CLTCalculator2026 />}

      {/* RENDER CALCULADORA PJ (Novo padrão visual, sem alterar nenhuma função ou regra) */}
      {calcType === 'pj' && <PJCalculator />}

      {/* RENDER CALCULADORA PJ (NOVA REFORMA) */}
      {calcType === 'pj-reforma' && <PJReformaCalculator />}
    </div>
  );
};

export default Calculator;
