import React, { useState, useEffect } from 'react';
import { Receipt, Zap, Trash2, CheckCircle2, Circle, Pencil, X as LucideX, TrendingUp, CalendarClock, Fuel, Plus, AlertTriangle, Copy, Loader2, AlertCircle, Check, Percent } from 'lucide-react';
import { supabaseClient } from '../services/supabase';
import { Month, Expense, PixExpense, AbastecimentoItem } from '../types';

interface ExpensesProps {
  currentMonth: Month;
  triggerAdd: number;
}

const MESES_NOMES = [
  "JANEIRO", "FEVEREIRO", "MARÇO", "ABRIL", "MAIO", "JUNHO",
  "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO"
];

const normalizeDesc = (desc: string | null | undefined) => (desc || '').trim().toLowerCase();

const round2 = (n: number) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

const DEFAULT_PIX_TAX = 4.99;

const formatTaxDisplay = (val: number) => round2(val).toFixed(2).replace('.', ',');

const parseTaxInput = (raw: string): number => {
  const cleaned = raw.replace(/[^\d.,]/g, '').replace(',', '.');
  const parsed = parseFloat(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? round2(parsed) : DEFAULT_PIX_TAX;
};

const getNextMonthInfo = (month: Month) => {
  const idx = MESES_NOMES.indexOf((month.nome || '').trim().toUpperCase());
  if (idx === -1) return null;
  const nextIdx = (idx + 1) % 12;
  const nextYear = idx === 11 ? month.ano + 1 : month.ano;
  return {
    idx,
    nextIdx,
    nextYear,
    nextMonthName: MESES_NOMES[nextIdx]
  };
};

const buildNextMonthDate = (originalDateStr: string | null | undefined, nextIdx: number, nextYear: number): string => {
  let dDay = '01';
  try {
    if (originalDateStr) {
      const parts = originalDateStr.split('T')[0].split('-');
      if (parts.length === 3 && /^\d+$/.test(parts[2])) {
        dDay = parts[2].padStart(2, '0');
      }
    }
  } catch {
    dDay = '01';
  }
  const maxDays = new Date(nextYear, nextIdx + 1, 0).getDate();
  if (parseInt(dDay, 10) > maxDays) {
    dDay = String(maxDays).padStart(2, '0');
  }
  const dMonth = String(nextIdx + 1).padStart(2, '0');
  return `${nextYear}-${dMonth}-${dDay}`;
};

const formatDateSafe = (dateStr: string | null | undefined) => {
  if (!dateStr) return 'S/D';
  try {
    const parts = dateStr.split('T')[0].split('-');
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    const d = new Date(dateStr);
    return isNaN(d.getTime()) ? 'S/D' : d.toLocaleDateString('pt-BR');
  } catch (e) {
    return 'S/D';
  }
};

const Expenses: React.FC<ExpensesProps> = ({ currentMonth, triggerAdd }) => {
  const [activeTab, setActiveTab] = useState<'contas' | 'pix'>('contas');
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [pixExpenses, setPixExpenses] = useState<PixExpense[]>([]);
  const [replicatedDescriptions, setReplicatedDescriptions] = useState<Set<string>>(new Set());
  const [pixTax, setPixTax] = useState(DEFAULT_PIX_TAX);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formData, setFormData] = useState({ 
    desc: '', 
    val: 'R$ 0,00', 
    date: new Date().toISOString().split('T')[0],
    tax: DEFAULT_PIX_TAX,
    taxInput: formatTaxDisplay(DEFAULT_PIX_TAX),
    pago: false,
    programarProximo: false
  });
  const [submitting, setSubmitting] = useState(false);

  // States para Modal de Abastecimento (GASOLINA)
  const [selectedGasolineExpense, setSelectedGasolineExpense] = useState<Expense | null>(null);
  const [showAbastecimentoModal, setShowAbastecimentoModal] = useState<boolean>(false);
  const [abastecimentoForm, setAbastecimentoForm] = useState({
    val: 'R$ 0,00',
    date: new Date().toISOString().split('T')[0]
  });
  const [submittingAbastecimento, setSubmittingAbastecimento] = useState<boolean>(false);
  const [itemToDeleteAbastecimento, setItemToDeleteAbastecimento] = useState<AbastecimentoItem | null>(null);

  // States para Replicação em Lote (Isolamento Estrito por Grupo)
  const [batchConfirmGroup, setBatchConfirmGroup] = useState<'contas' | 'pix' | null>(null);
  const [replicatingBatch, setReplicatingBatch] = useState<boolean>(false);

  // States para Atualização de Taxa em Lote (Exclusivo Grupo PIX)
  const [batchTaxConfirm, setBatchTaxConfirm] = useState<3.99 | 4.99 | null>(null);
  const [updatingBatchTax, setUpdatingBatchTax] = useState<boolean>(false);

  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(prev => (prev?.message === message ? null : prev));
    }, 4500);
  };

  const isGasolinaExpense = (desc: string) => {
    if (!desc) return false;
    return desc.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes("gasolina");
  };

  const getHistorico = (exp: Expense): AbastecimentoItem[] => {
    if (!exp.historico_abastecimentos) return [];
    if (Array.isArray(exp.historico_abastecimentos)) return exp.historico_abastecimentos;
    try {
      return JSON.parse(exp.historico_abastecimentos as any);
    } catch {
      return [];
    }
  };

  const openAbastecimentoModal = (exp: Expense) => {
    setSelectedGasolineExpense(exp);
    setAbastecimentoForm({
      val: 'R$ 0,00',
      date: new Date().toISOString().split('T')[0]
    });
    setShowAbastecimentoModal(true);
  };

  const handleAddAbastecimento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGasolineExpense || submittingAbastecimento) return;

    const valAbastecimento = parseCurrency(abastecimentoForm.val);
    if (valAbastecimento <= 0) return;

    setSubmittingAbastecimento(true);
    try {
      const currentVal = selectedGasolineExpense.valor;
      const newVal = Math.max(0, Number((currentVal - valAbastecimento).toFixed(2)));
      const existingHist = getHistorico(selectedGasolineExpense);
      const newHistItem: AbastecimentoItem = {
        id: Date.now().toString(),
        data: abastecimentoForm.date,
        valor: valAbastecimento,
        criado_em: new Date().toISOString()
      };
      const updatedHist = [newHistItem, ...existingHist];

      const { error } = await supabaseClient
        .from('despesas_contas')
        .update({
          valor: newVal,
          historico_abastecimentos: updatedHist
        })
        .eq('id', selectedGasolineExpense.id);

      if (error) throw error;

      setSelectedGasolineExpense({
        ...selectedGasolineExpense,
        valor: newVal,
        historico_abastecimentos: updatedHist
      });
      setAbastecimentoForm({
        val: 'R$ 0,00',
        date: new Date().toISOString().split('T')[0]
      });
      fetchData();
    } catch (err: any) {
      alert("Erro ao registrar abastecimento: " + (err.message || err));
    } finally {
      setSubmittingAbastecimento(false);
    }
  };

  const confirmDeleteAbastecimento = async () => {
    if (!selectedGasolineExpense || !itemToDeleteAbastecimento || submittingAbastecimento) return;

    const itemToDelete = itemToDeleteAbastecimento;
    setSubmittingAbastecimento(true);
    try {
      const currentVal = selectedGasolineExpense.valor;
      const newVal = Number((currentVal + itemToDelete.valor).toFixed(2));
      const existingHist = getHistorico(selectedGasolineExpense);
      const updatedHist = existingHist.filter((item) => String(item.id) !== String(itemToDelete.id));

      const { error } = await supabaseClient
        .from('despesas_contas')
        .update({
          valor: newVal,
          historico_abastecimentos: updatedHist
        })
        .eq('id', selectedGasolineExpense.id);

      if (error) throw error;

      setSelectedGasolineExpense({
        ...selectedGasolineExpense,
        valor: newVal,
        historico_abastecimentos: updatedHist
      });
      setItemToDeleteAbastecimento(null);
      fetchData();
    } catch (err: any) {
      alert("Erro ao excluir abastecimento: " + (err.message || err));
    } finally {
      setSubmittingAbastecimento(false);
    }
  };

  useEffect(() => {
    fetchPixConfig();
    fetchData();
  }, [currentMonth, activeTab]);

  const resetFormToDefault = () => {
    setFormData({
      desc: '',
      val: 'R$ 0,00',
      date: new Date().toISOString().split('T')[0],
      tax: DEFAULT_PIX_TAX,
      taxInput: formatTaxDisplay(DEFAULT_PIX_TAX),
      pago: false,
      programarProximo: false
    });
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingId(null);
    resetFormToDefault();
  };

  useEffect(() => {
    if (triggerAdd > 0) {
      setEditingId(null);
      resetFormToDefault();
      setShowModal(true);
    }
  }, [triggerAdd]);

  const fetchPixConfig = async () => {
    const { data } = await supabaseClient.from('configuracoes').select('*').eq('chave', 'taxa_pix').single();
    if (data) {
      const parsed = parseFloat(data.valor);
      if (Number.isFinite(parsed) && parsed > 0) {
        setPixTax(parsed);
      }
    }
  };

  const fetchData = async () => {
    setLoading(true);
    try {
      if (activeTab === 'contas') {
        const { data } = await supabaseClient
          .from('despesas_contas')
          .select('*')
          .eq('mes_id', currentMonth.id)
          .order('data', { ascending: true })
          .order('id', { ascending: true });
        setExpenses(data || []);
      } else {
        const { data } = await supabaseClient
          .from('despesas_pix_credito')
          .select('*')
          .eq('mes_id', currentMonth.id)
          .order('data', { ascending: true })
          .order('id', { ascending: true });
        setPixExpenses(data || []);
      }

      // Busca as descrições das despesas do próximo mês para destaque de replicação
      const nextInfo = getNextMonthInfo(currentMonth);
      if (nextInfo) {
        const { data: yearMonths } = await supabaseClient
          .from('meses')
          .select('*')
          .eq('ano', nextInfo.nextYear);

        const nextMonth = (yearMonths || []).find(
          (m: Month) => (m.nome || '').trim().toUpperCase() === nextInfo.nextMonthName
        );

        if (nextMonth) {
          const table = activeTab === 'contas' ? 'despesas_contas' : 'despesas_pix_credito';
          const { data: nextExpenses } = await supabaseClient
            .from(table)
            .select('descricao')
            .eq('mes_id', nextMonth.id);

          if (nextExpenses) {
            const descs = new Set(nextExpenses.map((item: { descricao: string }) => normalizeDesc(item.descricao)));
            setReplicatedDescriptions(descs);
          } else {
            setReplicatedDescriptions(new Set());
          }
        } else {
          setReplicatedDescriptions(new Set());
        }
      } else {
        setReplicatedDescriptions(new Set());
      }
    } catch (err) {
      console.error("Erro no fetchData:", err);
    } finally {
      setLoading(false);
    }
  };

  const getOrCreateNextMonth = async (nextMonthName: string, nextYear: number): Promise<Month | null> => {
    const { data: yearMonths } = await supabaseClient
      .from('meses')
      .select('*')
      .eq('ano', nextYear);

    const existing = (yearMonths || []).find(
      (m: Month) => (m.nome || '').trim().toUpperCase() === nextMonthName
    );

    if (existing) return existing;

    try {
      const { data: created, error } = await supabaseClient
        .from('meses')
        .insert([{ nome: nextMonthName, ano: nextYear, status: 'provisionamento' }])
        .select()
        .single();

      if (!error && created) return created;

      const { data: createdAtivo } = await supabaseClient
        .from('meses')
        .insert([{ nome: nextMonthName, ano: nextYear, status: 'ativo' }])
        .select()
        .single();

      return createdAtivo || null;
    } catch {
      return null;
    }
  };

  const handleOpenBatchTaxModal = (tax: 3.99 | 4.99) => {
    if (loading || updatingBatchTax || replicatingBatch || currentMonth.status === 'fechado' || currentMonth.id === -1) return;

    if (pixExpenses.length === 0) {
      showToast('Não há despesas no grupo PIX deste mês para recalcular.', 'info');
      return;
    }

    setBatchTaxConfirm(tax);
  };

  const handleConfirmBatchPixTax = async () => {
    if (batchTaxConfirm === null || updatingBatchTax || currentMonth.status === 'fechado' || currentMonth.id === -1) return;

    const targetTax = batchTaxConfirm;
    const targetTaxDisplay = `${formatTaxDisplay(targetTax)}%`;

    setUpdatingBatchTax(true);
    try {
      // Busca isolada exclusivamente da tabela despesas_pix_credito da competência atual
      const { data: currentPixRows, error: fetchErr } = await supabaseClient
        .from('despesas_pix_credito')
        .select('id, valor_original')
        .eq('mes_id', currentMonth.id);

      if (fetchErr) throw fetchErr;
      const rows = currentPixRows || [];

      if (rows.length === 0) {
        setBatchTaxConfirm(null);
        showToast('Não há despesas no grupo PIX deste mês para recalcular.', 'info');
        return;
      }

      // Atualiza apenas taxa_percentual e valor_final usando sempre valor_original (evita taxa sobre taxa)
      const updateResults = await Promise.all(
        rows.map((item: { id: number; valor_original: number }) => {
          const valOriginal = round2(Number(item.valor_original || 0));
          const finalVal = round2(valOriginal + valOriginal * (targetTax / 100));
          return supabaseClient
            .from('despesas_pix_credito')
            .update({
              taxa_percentual: targetTax,
              valor_final: finalVal
            })
            .eq('id', item.id)
            .eq('mes_id', currentMonth.id);
        })
      );

      const firstError = updateResults.find(res => res && res.error)?.error;
      if (firstError) throw firstError;

      setBatchTaxConfirm(null);
      await fetchData();
      showToast(
        `Taxa de ${targetTaxDisplay} aplicada com sucesso em ${rows.length} ${rows.length === 1 ? 'despesa' : 'despesas'} do grupo PIX.`,
        'success'
      );
    } catch (err: any) {
      showToast(`Erro ao atualizar taxa em lote no PIX: ${err?.message || 'Falha na operação'}`, 'error');
    } finally {
      setUpdatingBatchTax(false);
    }
  };

  const handleOpenBatchModal = (group: 'contas' | 'pix') => {
    if (loading || replicatingBatch || updatingBatchTax || currentMonth.status === 'fechado' || currentMonth.id === -1) return;

    const groupItems = group === 'pix' ? pixExpenses : expenses;
    const groupLabel = group === 'pix' ? 'PIX' : 'Fixas';

    if (groupItems.length === 0) {
      showToast(`Não há despesas no grupo ${groupLabel} para replicar.`, 'info');
      return;
    }

    const pendingItems = groupItems.filter(
      item => !replicatedDescriptions.has(normalizeDesc(item.descricao))
    );

    if (pendingItems.length === 0) {
      const nextInfo = getNextMonthInfo(currentMonth);
      const nextLabel = nextInfo ? `${nextInfo.nextMonthName}/${nextInfo.nextYear}` : 'o próximo mês';
      showToast(`Todas as ${groupItems.length} despesas de ${groupLabel} já estão replicadas em ${nextLabel}.`, 'info');
      return;
    }

    setBatchConfirmGroup(group);
  };

  const handleConfirmBatchReplication = async () => {
    if (!batchConfirmGroup || replicatingBatch || currentMonth.status === 'fechado' || currentMonth.id === -1) return;

    const targetGroup = batchConfirmGroup;
    const table = targetGroup === 'pix' ? 'despesas_pix_credito' : 'despesas_contas';
    const groupLabel = targetGroup === 'pix' ? 'PIX' : 'Fixas';
    const nextInfo = getNextMonthInfo(currentMonth);

    if (!nextInfo) {
      setBatchConfirmGroup(null);
      showToast('Não foi possível identificar o próximo mês.', 'error');
      return;
    }

    setReplicatingBatch(true);
    try {
      const nextMonth = await getOrCreateNextMonth(nextInfo.nextMonthName, nextInfo.nextYear);
      if (!nextMonth || nextMonth.id === -1) {
        throw new Error('Não foi possível localizar ou criar o mês de destino.');
      }

      // Busca isolada exclusivamente da tabela do grupo selecionado (PIX ou Fixas)
      const { data: currentRows, error: fetchCurrentErr } = await supabaseClient
        .from(table)
        .select('*')
        .eq('mes_id', currentMonth.id)
        .order('data', { ascending: true })
        .order('id', { ascending: true });

      if (fetchCurrentErr) throw fetchCurrentErr;
      const sourceRows = currentRows || [];

      if (sourceRows.length === 0) {
        setBatchConfirmGroup(null);
        showToast(`Não há despesas no grupo ${groupLabel} para replicar.`, 'info');
        return;
      }

      // Proteção contra duplicidade no mês de destino (isolado por grupo)
      const { data: existingNextRows, error: fetchNextErr } = await supabaseClient
        .from(table)
        .select('descricao')
        .eq('mes_id', nextMonth.id);

      if (fetchNextErr) throw fetchNextErr;

      const existingNextSet = new Set(
        (existingNextRows || []).map((row: { descricao: string }) => normalizeDesc(row.descricao))
      );

      const payloads: any[] = [];
      for (const item of sourceRows) {
        const descKey = normalizeDesc(item.descricao);
        if (!descKey || existingNextSet.has(descKey)) {
          continue;
        }
        existingNextSet.add(descKey);

        const nextDate = buildNextMonthDate(item.data, nextInfo.nextIdx, nextInfo.nextYear);

        if (targetGroup === 'contas') {
          payloads.push({
            mes_id: nextMonth.id,
            descricao: item.descricao,
            valor: round2(Number(item.valor || 0)),
            data: nextDate,
            pago: false
          });
        } else {
          const valOriginal = round2(Number(item.valor_original || 0));
          const selectedTax = round2(Number(item.taxa_percentual ?? DEFAULT_PIX_TAX));
          const finalVal = round2(valOriginal + valOriginal * (selectedTax / 100));
          payloads.push({
            mes_id: nextMonth.id,
            descricao: item.descricao,
            valor_original: valOriginal,
            taxa_percentual: selectedTax,
            valor_final: finalVal,
            data: nextDate,
            pago: false
          });
        }
      }

      if (payloads.length === 0) {
        setBatchConfirmGroup(null);
        await fetchData();
        showToast(
          `Todas as despesas de ${groupLabel} já estavam replicadas em ${nextInfo.nextMonthName}/${nextInfo.nextYear}.`,
          'info'
        );
        return;
      }

      const { error: insertError } = await supabaseClient
        .from(table)
        .insert(payloads);

      if (insertError) throw insertError;

      const skippedCount = sourceRows.length - payloads.length;
      setBatchConfirmGroup(null);
      await fetchData();

      if (skippedCount > 0) {
        showToast(
          `${payloads.length} ${payloads.length === 1 ? 'despesa' : 'despesas'} de ${groupLabel} replicada${payloads.length === 1 ? '' : 's'} para ${nextInfo.nextMonthName}/${nextInfo.nextYear} (${skippedCount} já existente${skippedCount === 1 ? '' : 's'} preservada${skippedCount === 1 ? '' : 's'}).`,
          'success'
        );
      } else {
        showToast(
          `${payloads.length} ${payloads.length === 1 ? 'despesa' : 'despesas'} de ${groupLabel} replicada${payloads.length === 1 ? '' : 's'} para ${nextInfo.nextMonthName}/${nextInfo.nextYear} com status em aberto!`,
          'success'
        );
      }
    } catch (err: any) {
      showToast(`Erro ao replicar grupo ${groupLabel}: ${err?.message || 'Falha na operação'}`, 'error');
    } finally {
      setReplicatingBatch(false);
    }
  };

  const maskCurrency = (value: string) => {
    const digits = value.replace(/\D/g, "");
    const amount = Number(digits) / 100;
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }).format(amount);
  };

  const parseCurrency = (value: string) => {
    return parseFloat(value.replace(/[^\d,]/g, '').replace(',', '.')) || 0;
  };

  const handleTogglePaid = async (table: string, id: number, currentStatus: boolean) => {
    if (currentMonth.status === 'fechado') return;
    await supabaseClient.from(table).update({ pago: !currentStatus }).eq('id', id);
    fetchData();
  };

  const handleDelete = async (table: string, id: number) => {
    if (currentMonth.status === 'fechado' || !confirm("Deseja realmente excluir?")) return;
    await supabaseClient.from(table).delete().eq('id', id);
    fetchData();
  };

  // Verifica dinamicamente se a despesa correspondente já foi replicada para o mês seguinte
  const checkReplicacao = async (itemDesc: string) => {
    try {
      const meses_nomes = ["JANEIRO", "FEVEREIRO", "MARÇO", "ABRIL", "MAIO", "JUNHO", "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO"];
      let idx = meses_nomes.indexOf(currentMonth.nome.trim().toUpperCase());
      if (idx !== -1) {
        let nextIdx = (idx + 1) % 12;
        let nextYear = idx === 11 ? currentMonth.ano + 1 : currentMonth.ano;
        const nextMonthName = meses_nomes[nextIdx];

        const { data: nextMonth } = await supabaseClient
          .from('meses')
          .select('*')
          .ilike('nome', nextMonthName)
          .eq('ano', nextYear)
          .maybeSingle();

        if (nextMonth) {
          const table = activeTab === 'contas' ? 'despesas_contas' : 'despesas_pix_credito';
          const { data: existing } = await supabaseClient
            .from(table)
            .select('*')
            .eq('mes_id', nextMonth.id)
            .eq('descricao', itemDesc)
            .maybeSingle();

          if (existing) {
            setFormData(prev => ({ ...prev, programarProximo: true }));
            return;
          }
        }
      }
      setFormData(prev => ({ ...prev, programarProximo: false }));
    } catch (err) {
      console.error("Erro ao checar replicação:", err);
    }
  };

  const openEditModal = (item: any) => {
    setEditingId(item.id);
    const numericVal = item.valor || item.valor_original || 0;
    const itemTax = item.taxa_percentual !== undefined && item.taxa_percentual !== null
      ? Number(item.taxa_percentual)
      : DEFAULT_PIX_TAX;
    setFormData({
      desc: item.descricao,
      val: maskCurrency((numericVal * 100).toString()),
      date: item.data,
      tax: itemTax,
      taxInput: formatTaxDisplay(itemTax),
      pago: !!item.pago,
      programarProximo: false // Inicializa como falso e busca dinamicamente
    });
    setShowModal(true);
    checkReplicacao(item.descricao);
  };

  const handleToggleReplicar = async () => {
    const newValue = !formData.programarProximo;
    setFormData(prev => ({ ...prev, programarProximo: newValue }));
    
    // Se for uma despesa existente, salvamos e replicamos imediatamente de forma transparente
    if (editingId) {
      const table = activeTab === 'contas' ? 'despesas_contas' : 'despesas_pix_credito';
      try {
        const meses_nomes = ["JANEIRO", "FEVEREIRO", "MARÇO", "ABRIL", "MAIO", "JUNHO", "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO"];
        let idx = meses_nomes.indexOf(currentMonth.nome.trim().toUpperCase());
        if (idx !== -1) {
          let nextIdx = (idx + 1) % 12;
          let nextYear = idx === 11 ? currentMonth.ano + 1 : currentMonth.ano;
          const nextMonthName = meses_nomes[nextIdx];

          const getOrCreateMonth = async (nome: string, ano: number) => {
            const { data: existing } = await supabaseClient
              .from('meses')
              .select('*')
              .ilike('nome', nome)
              .eq('ano', ano)
              .maybeSingle();

            if (existing) return existing;

            try {
              const { data: created, error } = await supabaseClient
                .from('meses')
                .insert([{ nome, ano, status: 'provisionamento' }])
                .select()
                .single();
              
              if (!error && created) return created;

              const { data: createdAtivo } = await supabaseClient
                .from('meses')
                .insert([{ nome, ano, status: 'ativo' }])
                .select()
                .single();
              
              return createdAtivo;
            } catch (e) {
              return null;
            }
          };

          const nextMonth = await getOrCreateMonth(nextMonthName, nextYear);
          if (nextMonth) {
            // Buscamos a despesa atual correspondente
            const { data: currentExpense } = await supabaseClient
              .from(table)
              .select('*')
              .eq('id', editingId)
              .single();

            if (currentExpense) {
              if (newValue) {
                // Verificar se a réplica já existe no próximo mês com a mesma descrição (impedir duplicações)
                const { data: existingReplica } = await supabaseClient
                  .from(table)
                  .select('*')
                  .eq('mes_id', nextMonth.id)
                  .eq('descricao', currentExpense.descricao)
                  .maybeSingle();

                if (!existingReplica) {
                  const originalDateStr = currentExpense.data || formData.date;
                  let nextMonthDate = originalDateStr;
                  try {
                    const parts = originalDateStr.split('-');
                    if (parts.length === 3) {
                      let dYear = nextYear;
                      let dMonth = String(nextIdx + 1).padStart(2, '0');
                      let dDay = parts[2];
                      const maxDays = new Date(dYear, nextIdx + 1, 0).getDate();
                      if (parseInt(dDay, 10) > maxDays) {
                        dDay = String(maxDays).padStart(2, '0');
                      }
                      nextMonthDate = `${dYear}-${dMonth}-${dDay}`;
                    }
                  } catch (e) {
                    console.error("Error setting next month date:", e);
                  }

                  const val = currentExpense.valor || currentExpense.valor_original || 0;
                  const nextPayload: any = {
                    mes_id: nextMonth.id,
                    descricao: currentExpense.descricao,
                    data: nextMonthDate,
                    pago: false
                  };

                  if (activeTab === 'contas') {
                    nextPayload.valor = val;
                    await supabaseClient.from('despesas_contas').insert([nextPayload]);
                  } else {
                    const selectedTax = round2(Number(currentExpense.taxa_percentual ?? DEFAULT_PIX_TAX));
                    const valRounded = round2(val);
                    const finalVal = round2(valRounded + (valRounded * (selectedTax / 100)));
                    nextPayload.valor_original = valRounded;
                    nextPayload.taxa_percentual = selectedTax;
                    nextPayload.valor_final = finalVal;
                    await supabaseClient.from('despesas_pix_credito').insert([nextPayload]);
                  }
                }
              } else {
                // Se o usuário mudou para NÃO, excluímos a réplica correspondente imediatamente do próximo mês
                await supabaseClient
                  .from(table)
                  .delete()
                  .eq('mes_id', nextMonth.id)
                  .eq('descricao', currentExpense.descricao);
              }
            }
          }
        }
        fetchData();
      } catch (err) {
        console.error("Erro ao alternar replicação imediata:", err);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const val = parseCurrency(formData.val);
    if (!formData.desc || val <= 0) return;

    setSubmitting(true);
    try {
      const payload: any = {
        mes_id: currentMonth.id,
        descricao: formData.desc,
        data: formData.date,
        pago: formData.pago
      };

      if (activeTab === 'contas') {
        payload.valor = round2(val);
        if (editingId) {
          await supabaseClient.from('despesas_contas').update(payload).eq('id', editingId);
        } else {
          await supabaseClient.from('despesas_contas').insert([payload]);
        }
      } else {
        const selectedTax = parseTaxInput(formData.taxInput);
        const valRounded = round2(val);
        const finalVal = round2(valRounded + (valRounded * (selectedTax / 100)));
        payload.valor_original = valRounded;
        payload.taxa_percentual = selectedTax;
        payload.valor_final = finalVal;
        if (editingId) {
          await supabaseClient.from('despesas_pix_credito').update(payload).eq('id', editingId);
        } else {
          await supabaseClient.from('despesas_pix_credito').insert([payload]);
        }
      }

      // Replicar no mês seguinte se for uma nova despesa preenchida com a opção marcada
      if (!editingId && formData.programarProximo) {
        try {
          const meses_nomes = ["JANEIRO", "FEVEREIRO", "MARÇO", "ABRIL", "MAIO", "JUNHO", "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO"];
          let idx = meses_nomes.indexOf(currentMonth.nome.trim().toUpperCase());
          if (idx !== -1) {
            let nextIdx = (idx + 1) % 12;
            let nextYear = idx === 11 ? currentMonth.ano + 1 : currentMonth.ano;
            const nextMonthName = meses_nomes[nextIdx];

            const getOrCreateMonth = async (nome: string, ano: number) => {
              const { data: existing } = await supabaseClient
                .from('meses')
                .select('*')
                .ilike('nome', nome)
                .eq('ano', ano)
                .maybeSingle();

              if (existing) return existing;

              try {
                const { data: created, error } = await supabaseClient
                  .from('meses')
                  .insert([{ nome, ano, status: 'provisionamento' }])
                  .select()
                  .single();
                
                if (!error && created) return created;

                const { data: createdAtivo } = await supabaseClient
                  .from('meses')
                  .insert([{ nome, ano, status: 'ativo' }])
                  .select()
                  .single();
                
                return createdAtivo;
              } catch (e) {
                return null;
              }
            };

            const nextMonth = await getOrCreateMonth(nextMonthName, nextYear);
            if (nextMonth) {
              const table = activeTab === 'contas' ? 'despesas_contas' : 'despesas_pix_credito';
              
              // Evitar duplicações
              const { data: duplicateCheck } = await supabaseClient
                .from(table)
                .select('*')
                .eq('mes_id', nextMonth.id)
                .eq('descricao', formData.desc)
                .maybeSingle();

              if (!duplicateCheck) {
                const originalDateStr = formData.date;
                let nextMonthDate = originalDateStr;
                try {
                  const parts = originalDateStr.split('-');
                  if (parts.length === 3) {
                    let dYear = nextYear;
                    let dMonth = String(nextIdx + 1).padStart(2, '0');
                    let dDay = parts[2];
                    const maxDays = new Date(dYear, nextIdx + 1, 0).getDate();
                    if (parseInt(dDay, 10) > maxDays) {
                      dDay = String(maxDays).padStart(2, '0');
                    }
                    nextMonthDate = `${dYear}-${dMonth}-${dDay}`;
                  }
                } catch (e) {
                  console.error("Error setting next month date:", e);
                }

                const nextPayload: any = {
                  mes_id: nextMonth.id,
                  descricao: formData.desc,
                  data: nextMonthDate,
                  pago: false
                };

                if (activeTab === 'contas') {
                  nextPayload.valor = round2(val);
                  await supabaseClient.from('despesas_contas').insert([nextPayload]);
                } else {
                  const selectedTax = parseTaxInput(formData.taxInput);
                  const valRounded = round2(val);
                  const finalVal = round2(valRounded + (valRounded * (selectedTax / 100)));
                  nextPayload.valor_original = valRounded;
                  nextPayload.taxa_percentual = selectedTax;
                  nextPayload.valor_final = finalVal;
                  await supabaseClient.from('despesas_pix_credito').insert([nextPayload]);
                }
              }
            }
          }
        } catch (repErr) {
          console.error("Erro ao replicar despesa para o próximo mês:", repErr);
        }
      }

      closeModal();
      fetchData();
    } catch (err: any) {
      showToast("Erro ao salvar despesa: " + (err?.message || 'Falha desconhecida'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const formatCurrency = (val: number) => 
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);

  const totalExpenses = expenses.reduce((acc, curr) => acc + curr.valor, 0);
  const totalExpensesAberto = expenses.filter(e => !e.pago).reduce((acc, curr) => acc + curr.valor, 0);
  
  const totalPix = pixExpenses.reduce((acc, curr) => acc + curr.valor_final, 0);
  const totalPixAberto = pixExpenses.filter(e => !e.pago).reduce((acc, curr) => acc + curr.valor_final, 0);
  const totalPixFeesPaid = pixExpenses.filter(e => e.pago).reduce((acc, curr) => acc + (curr.valor_final - (curr.valor_original || 0)), 0);

  const currentTotal = activeTab === 'contas' ? totalExpenses : totalPix;
  const currentTotalAberto = activeTab === 'contas' ? totalExpensesAberto : totalPixAberto;

  const canEdit = currentMonth.status !== 'fechado';

  const nextMonthInfo = getNextMonthInfo(currentMonth);
  const nextMonthLabel = nextMonthInfo ? `${nextMonthInfo.nextMonthName} ${nextMonthInfo.nextYear}` : 'Próximo Mês';

  const currentGroupItems = activeTab === 'contas' ? expenses : pixExpenses;
  const pendingReplicationCount = currentGroupItems.filter(
    item => !replicatedDescriptions.has(normalizeDesc(item.descricao))
  ).length;
  const alreadyReplicatedCount = currentGroupItems.length - pendingReplicationCount;
  const currentGroupLabel = activeTab === 'pix' ? 'PIX' : 'Fixas';

  const batchModalItems = batchConfirmGroup === 'pix' ? pixExpenses : expenses;
  const batchModalPendingCount = batchModalItems.filter(
    item => !replicatedDescriptions.has(normalizeDesc(item.descricao))
  ).length;
  const batchModalAlreadyCount = batchModalItems.length - batchModalPendingCount;
  const batchModalGroupLabel = batchConfirmGroup === 'pix' ? 'PIX' : 'Fixas';

  const allPixSameTax = (targetTax: number) =>
    pixExpenses.length > 0 &&
    pixExpenses.every(item => Math.abs(Number(item.taxa_percentual ?? DEFAULT_PIX_TAX) - targetTax) < 0.001);

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex w-full bg-gray-200/50 p-0.5 rounded-xl gap-0.5 max-w-[200px] border border-gray-200">
          <button 
            onClick={() => setActiveTab('contas')} 
            className={`flex-1 py-1.5 rounded-lg text-[9px] font-bold transition-all uppercase tracking-widest ${activeTab === 'contas' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-400'}`}
          >
            Fixas
          </button>
          <button 
            onClick={() => setActiveTab('pix')} 
            className={`flex-1 py-1.5 rounded-lg text-[9px] font-bold transition-all uppercase tracking-widest ${activeTab === 'pix' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-400'}`}
          >
            Pix
          </button>
        </div>

        {!loading && (
          <div className={`grid ${activeTab === 'pix' ? 'grid-cols-3' : 'grid-cols-2'} gap-2 w-full sm:w-auto`}>
            {activeTab === 'pix' && (
              <div className="bg-white px-3 py-3 sm:px-5 rounded-2xl border border-gray-100 shadow-sm flex items-center justify-between sm:justify-start gap-2 sm:gap-3 lg:rounded-3xl lg:shadow-md lg:shadow-gray-200/50 lg:border-gray-150/70 lg:hover:shadow-lg lg:transition-all">
                <div>
                  <p className="text-[7px] sm:text-[8px] font-bold text-gray-400 uppercase tracking-widest leading-none mb-1 text-blue-600">Taxas Pagas</p>
                  <p className="text-sm sm:text-base font-black text-blue-700 leading-none">{formatCurrency(totalPixFeesPaid)}</p>
                </div>
                <div className="hidden sm:flex p-1.5 sm:p-2 rounded-xl bg-blue-50 text-blue-600 shrink-0 lg:rounded-2xl lg:shadow-xs">
                  <TrendingUp size={14} className="sm:w-4 sm:h-4" />
                </div>
              </div>
            )}
            <div className="bg-white px-3 py-3 sm:px-5 rounded-2xl border border-gray-100 shadow-sm flex items-center justify-between sm:justify-start gap-2 sm:gap-3 lg:rounded-3xl lg:shadow-md lg:shadow-gray-200/50 lg:border-gray-150/70 lg:hover:shadow-lg lg:transition-all">
              <div>
                <p className="text-[7px] sm:text-[8px] font-bold text-gray-400 uppercase tracking-widest leading-none mb-1">Total da Tela</p>
                <p className="text-sm sm:text-base font-black text-gray-900 leading-none">{formatCurrency(currentTotal)}</p>
              </div>
              <div className="hidden sm:flex p-1.5 sm:p-2 rounded-xl bg-gray-50 text-gray-400 shrink-0 lg:rounded-2xl lg:shadow-xs">
                <Receipt size={14} className="sm:w-4 sm:h-4" />
              </div>
            </div>

            <div className="bg-white px-3 py-3 sm:px-5 rounded-2xl border border-gray-100 shadow-sm flex items-center justify-between sm:justify-start gap-2 sm:gap-3 lg:rounded-3xl lg:shadow-md lg:shadow-gray-200/50 lg:border-gray-150/70 lg:hover:shadow-lg lg:transition-all">
              <div>
                <p className="text-[7px] sm:text-[8px] font-bold text-gray-400 uppercase tracking-widest leading-none mb-1">Total em Aberto</p>
                <p className="text-sm sm:text-base font-black text-red-600 leading-none">{formatCurrency(currentTotalAberto)}</p>
              </div>
              <div className="hidden sm:flex p-1.5 sm:p-2 rounded-xl bg-red-50 text-red-600 shrink-0 lg:rounded-2xl lg:shadow-xs">
                <Zap size={14} className="sm:w-4 sm:h-4" />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* BARRA DE REPLICAÇÃO EM LOTE ISOLADA POR GRUPO (DESKTOP E MOBILE) */}
      {!loading && canEdit && (
        <>
          {/* Desktop (hidden md:block) */}
          <div className="hidden md:block">
            <div className="bg-white px-5 py-3.5 rounded-3xl border border-gray-100 shadow-md shadow-gray-200/40 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`p-2.5 rounded-2xl shrink-0 ${activeTab === 'pix' ? 'bg-blue-50 text-blue-600' : 'bg-gray-100 text-gray-800'}`}>
                  <CalendarClock size={18} />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-black uppercase tracking-wider text-gray-900 leading-tight">
                    Replicar Grupo {currentGroupLabel} para {nextMonthLabel}
                  </p>
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mt-0.5 truncate">
                    {currentGroupItems.length === 0
                      ? `Nenhuma despesa cadastrada em ${currentGroupLabel}`
                      : pendingReplicationCount === 0
                        ? `Todas as ${currentGroupItems.length} despesas de ${currentGroupLabel} já foram replicadas`
                        : `${pendingReplicationCount} ${pendingReplicationCount === 1 ? 'despesa será replicada' : 'despesas serão replicadas'} em aberto${alreadyReplicatedCount > 0 ? ` (${alreadyReplicatedCount} já replicada${alreadyReplicatedCount === 1 ? '' : 's'})` : ''}`}
                  </p>
                </div>
              </div>

              {activeTab === 'pix' ? (
                <div className="flex items-center gap-2.5 shrink-0">
                  {/* Controle de Taxa em Lote (Exclusivo PIX - Desktop) */}
                  <div className="flex items-center gap-1.5 bg-gray-100/90 border border-gray-200 rounded-2xl p-1">
                    <span className="pl-2 pr-1 text-[10px] font-black uppercase tracking-wider text-gray-500 flex items-center gap-1 select-none">
                      <Percent size={12} className="text-blue-600" />
                      Taxa:
                    </span>
                    {([3.99, 4.99] as const).map((t) => {
                      const isActive = allPixSameTax(t);
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => handleOpenBatchTaxModal(t)}
                          disabled={loading || updatingBatchTax || replicatingBatch || pixExpenses.length === 0 || currentMonth.id === -1}
                          title={pixExpenses.length === 0 ? 'Não há despesas no grupo PIX para recalcular' : `Aplicar taxa de ${formatTaxDisplay(t)}% em todas as despesas PIX deste mês`}
                          className={`px-3 py-2 rounded-xl font-black text-[11px] tabular-nums transition-all cursor-pointer active:scale-95 disabled:bg-transparent disabled:text-gray-300 disabled:shadow-none disabled:cursor-not-allowed ${
                            isActive
                              ? 'bg-emerald-700 text-white shadow-sm'
                              : 'bg-white text-gray-700 hover:bg-blue-50 hover:text-blue-700 border border-gray-200/70'
                          }`}
                        >
                          {formatTaxDisplay(t)}%
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleOpenBatchModal('pix')}
                    disabled={loading || replicatingBatch || updatingBatchTax || pixExpenses.length === 0 || currentMonth.id === -1}
                    title={pixExpenses.length === 0 ? 'Não há despesas no grupo PIX para replicar' : `Replicar todas as despesas do grupo PIX para ${nextMonthLabel}`}
                    className="shrink-0 bg-blue-600 hover:bg-blue-700 text-white px-5 py-3 rounded-2xl font-black text-[11px] uppercase tracking-wider shadow-md shadow-blue-600/20 active:scale-95 transition-all flex items-center gap-2 cursor-pointer disabled:bg-gray-200 disabled:text-gray-400 disabled:shadow-none disabled:cursor-not-allowed"
                  >
                    {replicatingBatch ? <Loader2 size={15} className="animate-spin" /> : <Copy size={15} />}
                    {replicatingBatch ? 'Replicando...' : 'Replicar todas (PIX)'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => handleOpenBatchModal('contas')}
                  disabled={loading || replicatingBatch || expenses.length === 0 || currentMonth.id === -1}
                  title={expenses.length === 0 ? 'Não há despesas no grupo Fixas para replicar' : `Replicar todas as despesas do grupo Fixas para ${nextMonthLabel}`}
                  className="shrink-0 bg-gray-900 hover:bg-black text-white px-5 py-3 rounded-2xl font-black text-[11px] uppercase tracking-wider shadow-md shadow-gray-900/15 active:scale-95 transition-all flex items-center gap-2 cursor-pointer disabled:bg-gray-200 disabled:text-gray-400 disabled:shadow-none disabled:cursor-not-allowed"
                >
                  {replicatingBatch ? <Loader2 size={15} className="animate-spin" /> : <Copy size={15} />}
                  {replicatingBatch ? 'Replicando...' : 'Replicar todas (Fixas)'}
                </button>
              )}
            </div>
          </div>

          {/* Mobile (block md:hidden) — Área de toque mínima 44px sem interferir nos totalizadores */}
          <div className="block md:hidden space-y-2">
            {activeTab === 'pix' ? (
              <>
                {/* Controle de Taxa em Lote (Exclusivo PIX - Mobile) */}
                <div className="bg-white border border-gray-200 rounded-2xl p-1.5 shadow-sm flex items-center gap-1.5">
                  <span className="pl-2 pr-1 text-[10px] font-black uppercase tracking-wider text-gray-500 flex items-center gap-1 shrink-0 select-none">
                    <Percent size={13} className="text-blue-600" />
                    Taxa:
                  </span>
                  {([3.99, 4.99] as const).map((t) => {
                    const isActive = allPixSameTax(t);
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => handleOpenBatchTaxModal(t)}
                        disabled={loading || updatingBatchTax || replicatingBatch || pixExpenses.length === 0 || currentMonth.id === -1}
                        className={`flex-1 min-h-[44px] px-3 py-2 rounded-xl font-black text-xs tabular-nums transition-all cursor-pointer active:scale-[0.98] flex items-center justify-center gap-1.5 disabled:bg-gray-100 disabled:text-gray-400 disabled:border-transparent disabled:shadow-none disabled:cursor-not-allowed ${
                          isActive
                            ? 'bg-emerald-700 text-white shadow-sm'
                            : 'bg-gray-50 text-gray-800 border border-gray-200 hover:bg-blue-50 hover:text-blue-700'
                        }`}
                      >
                        {updatingBatchTax && batchTaxConfirm === t && <Loader2 size={14} className="animate-spin shrink-0" />}
                        {formatTaxDisplay(t)}%
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => handleOpenBatchModal('pix')}
                  disabled={loading || replicatingBatch || updatingBatchTax || pixExpenses.length === 0 || currentMonth.id === -1}
                  className="w-full min-h-[46px] px-4 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-black text-[11px] uppercase tracking-wider shadow-sm shadow-blue-600/20 active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:bg-gray-200 disabled:text-gray-400 disabled:shadow-none disabled:cursor-not-allowed"
                >
                  {replicatingBatch ? <Loader2 size={16} className="animate-spin shrink-0" /> : <Copy size={16} className="shrink-0" />}
                  <span>
                    {replicatingBatch
                      ? 'Replicando PIX...'
                      : pixExpenses.length === 0
                        ? 'Replicar todas (PIX) · Vazio'
                        : pendingReplicationCount === 0
                          ? 'PIX já replicado para o próximo mês'
                          : `Replicar todas (PIX) · ${pendingReplicationCount}`}
                  </span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => handleOpenBatchModal('contas')}
                disabled={loading || replicatingBatch || expenses.length === 0 || currentMonth.id === -1}
                className="w-full min-h-[46px] px-4 py-3 rounded-2xl bg-gray-900 hover:bg-black text-white font-black text-[11px] uppercase tracking-wider shadow-sm shadow-gray-900/15 active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:bg-gray-200 disabled:text-gray-400 disabled:shadow-none disabled:cursor-not-allowed"
              >
                {replicatingBatch ? <Loader2 size={16} className="animate-spin shrink-0" /> : <Copy size={16} className="shrink-0" />}
                <span>
                  {replicatingBatch
                    ? 'Replicando Fixas...'
                    : expenses.length === 0
                      ? 'Replicar todas (Fixas) · Vazio'
                      : pendingReplicationCount === 0
                        ? 'Fixas já replicadas para o próximo mês'
                        : `Replicar todas (Fixas) · ${pendingReplicationCount}`}
                </span>
              </button>
            )}
          </div>
        </>
      )}

      {loading ? (
        <div className="py-20 flex flex-col items-center gap-3 text-gray-400">
          <div className="w-8 h-8 border-3 border-green-700 border-t-transparent rounded-full animate-spin"></div>
          <p className="font-bold uppercase tracking-widest text-[9px]">Sincronizando...</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {activeTab === 'contas' ? (
            expenses.length === 0 ? <p className="col-span-full text-center py-20 text-gray-400 font-bold uppercase tracking-widest text-[10px]">Sem despesas fixas.</p> :
            expenses.map(exp => {
              const isReplicated = replicatedDescriptions.has(normalizeDesc(exp.descricao));
              return (
                <div 
                  key={exp.id} 
                  className={`p-4 rounded-2xl border transition-all shadow-sm relative lg:rounded-3xl lg:p-5 lg:shadow-md lg:shadow-gray-200/50 lg:hover:shadow-xl lg:hover:-translate-y-0.5 ${
                    exp.pago ? 'opacity-50 bg-gray-50' : 'bg-white'
                  } ${
                    isReplicated 
                      ? 'border-blue-500 animate-border-glow shadow-[0_0_15px_rgba(59,130,246,0.1)]' 
                      : exp.pago 
                        ? 'border-transparent' 
                        : 'border-gray-100 hover:border-red-100'
                  }`}
                >
                  {isReplicated && (
                    <div className="absolute top-3 right-3 select-none">
                      <span className="bg-blue-600 text-white text-[8px] font-bold uppercase px-2 py-0.5 rounded-full tracking-wider border border-blue-400 shadow-sm">
                        REPLICADA
                      </span>
                    </div>
                  )}
                  <div className="flex items-start gap-2.5 mb-3">
                    <button 
                      onClick={() => handleTogglePaid('despesas_contas', exp.id, exp.pago)} 
                      className={`shrink-0 mt-0.5 ${exp.pago ? 'text-green-600' : 'text-gray-200 hover:text-green-400'}`}
                      disabled={!canEdit}
                    >
                      {exp.pago ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                    </button>
                    <div className="min-w-0">
                      <h4 className={`font-bold text-gray-800 text-sm truncate leading-tight ${exp.pago ? 'line-through' : ''}`}>{exp.descricao}</h4>
                      <p className="text-[9px] text-gray-400 font-bold uppercase tracking-widest mt-0.5">{formatDateSafe(exp.data)}</p>
                    </div>
                  </div>

                  <div className="h-px bg-gray-50 mb-3" />

                  <div className="flex items-center justify-between">
                    <span className="font-black text-base text-gray-900 tracking-tight">{formatCurrency(exp.valor)}</span>
                    <div className="flex items-center gap-1">
                      {canEdit && (
                        <>
                          <button onClick={() => openEditModal(exp)} className="text-gray-400 hover:text-blue-600 p-2 bg-gray-50 rounded-lg transition-colors"><Pencil size={18} /></button>
                          <button onClick={() => handleDelete('despesas_contas', exp.id)} className="text-gray-400 hover:text-red-500 p-2 bg-gray-50 rounded-lg transition-colors"><Trash2 size={18} /></button>
                        </>
                      )}
                    </div>
                  </div>

                  {isGasolinaExpense(exp.descricao) && (
                    <div className="mt-3 pt-2.5 border-t border-gray-100 flex items-center justify-between gap-2">
                      <button
                        onClick={() => openAbastecimentoModal(exp)}
                        className="bg-amber-500 hover:bg-amber-600 text-white font-bold text-[10px] uppercase tracking-wider py-1.5 px-3 rounded-xl transition-all flex items-center gap-1.5 shadow-sm active:scale-95 cursor-pointer"
                      >
                        <Fuel size={14} />
                        Abastecer
                      </button>
                      {getHistorico(exp).length > 0 && (
                        <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                          {getHistorico(exp).length} {getHistorico(exp).length === 1 ? 'abastecimento' : 'abastecimentos'}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            pixExpenses.length === 0 ? <p className="col-span-full text-center py-20 text-gray-400 font-bold uppercase tracking-widest text-[10px]">Sem despesas via Pix.</p> :
            pixExpenses.map(exp => {
              const isReplicated = replicatedDescriptions.has(normalizeDesc(exp.descricao));
              return (
                <div 
                  key={exp.id} 
                  className={`p-4 rounded-2xl border transition-all shadow-sm relative lg:rounded-3xl lg:p-5 lg:shadow-md lg:shadow-gray-200/50 lg:hover:shadow-xl lg:hover:-translate-y-0.5 ${
                    exp.pago ? 'opacity-50 bg-gray-50' : 'bg-white'
                  } ${
                    isReplicated 
                      ? 'border-blue-500 animate-border-glow shadow-[0_0_15px_rgba(59,130,246,0.1)]' 
                      : exp.pago 
                        ? 'border-transparent' 
                        : 'border-gray-100 hover:border-yellow-100'
                  }`}
                >
                  {isReplicated && (
                    <div className="absolute top-3 right-3 select-none">
                      <span className="bg-blue-600 text-white text-[8px] font-bold uppercase px-2 py-0.5 rounded-full tracking-wider border border-blue-400 shadow-sm">
                        REPLICADA
                      </span>
                    </div>
                  )}
                  <div className="flex items-start gap-2.5 mb-3">
                    <button 
                      onClick={() => handleTogglePaid('despesas_pix_credito', exp.id, exp.pago)} 
                      className={`shrink-0 mt-0.5 ${exp.pago ? 'text-green-600' : 'text-gray-200 hover:text-green-400'}`}
                      disabled={!canEdit}
                    >
                      {exp.pago ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                    </button>
                    <div className="min-w-0">
                      <h4 className={`font-bold text-gray-800 text-sm truncate leading-tight ${exp.pago ? 'line-through' : ''}`}>{exp.descricao}</h4>
                      <p className="text-[9px] text-gray-400 font-bold uppercase tracking-widest mt-0.5">Taxa: {exp.taxa_percentual}%</p>
                    </div>
                  </div>

                  <div className="h-px bg-gray-50 mb-3" />

                  <div className="flex items-center justify-between">
                    <span className="font-black text-base text-gray-900 tracking-tight">{formatCurrency(exp.valor_final)}</span>
                    <div className="flex items-center gap-1">
                      {canEdit && (
                        <>
                          <button onClick={() => openEditModal(exp)} className="text-gray-400 hover:text-blue-600 p-2 bg-gray-50 rounded-lg transition-colors"><Pencil size={18} /></button>
                          <button onClick={() => handleDelete('despesas_pix_credito', exp.id)} className="text-gray-400 hover:text-red-500 p-2 bg-gray-50 rounded-lg transition-colors"><Trash2 size={18} /></button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white w-full max-w-sm p-6 rounded-3xl shadow-2xl animate-in zoom-in duration-200">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-lg font-black text-gray-900 uppercase tracking-tight">{editingId ? 'Editar' : 'Novo Gasto'}</h2>
              <button type="button" onClick={closeModal} className="text-gray-400 hover:text-gray-600"><LucideX size={20} /></button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-[9px] font-bold text-gray-400 uppercase mb-1.5 tracking-widest">Descrição</label>
                <input type="text" value={formData.desc} onChange={e => setFormData({...formData, desc: e.target.value})} className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 outline-none focus:border-green-700 font-bold text-sm" placeholder="Mercado, Net..." required />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="block text-[9px] font-bold text-gray-400 uppercase mb-1.5 tracking-widest">Valor</label>
                  <input type="text" inputMode="numeric" value={formData.val} onChange={e => setFormData({...formData, val: maskCurrency(e.target.value)})} className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 outline-none focus:border-green-700 font-black text-sm" required />
                </div>
                <div className="min-w-0">
                  <label className="block text-[9px] font-bold text-gray-400 uppercase mb-1.5 tracking-widest">Data</label>
                  <input type="date" value={formData.date} onChange={e => setFormData({...formData, date: e.target.value})} className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 outline-none focus:border-green-700 font-bold text-xs" required />
                </div>
              </div>
              <div className="flex items-center justify-between bg-gray-50 p-4 rounded-xl border border-gray-100">
                <div className="flex items-center gap-3">
                  <div className={`p-2 rounded-lg ${formData.pago ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-400'}`}>
                    {formData.pago ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                  </div>
                  <span className="text-xs font-black text-gray-700 uppercase tracking-widest">Status de Pagamento</span>
                </div>
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, pago: !formData.pago })}
                  className={`px-4 py-2 rounded-lg font-black text-[10px] uppercase tracking-widest transition-all ${
                    formData.pago 
                      ? 'bg-green-700 text-white' 
                      : 'bg-gray-200 text-gray-500'
                  }`}
                >
                  {formData.pago ? 'Pago' : 'Pendente'}
                </button>
              </div>
              <div className="flex items-center justify-between bg-gray-50 p-4 rounded-xl border border-gray-100">
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`p-2 rounded-lg ${formData.programarProximo ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-400'}`}>
                    <CalendarClock size={18} />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] font-black text-gray-700 uppercase tracking-widest block leading-none">Replicar Próximo Mês</span>
                    <span className="text-[8px] text-gray-400 font-bold uppercase tracking-wide block mt-1 truncate">Programar no mês seguinte</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleToggleReplicar}
                  className={`px-4 py-2 rounded-lg font-black text-[10px] uppercase tracking-widest transition-all whitespace-nowrap ${
                    formData.programarProximo 
                      ? 'bg-blue-700 text-white' 
                      : 'bg-gray-200 text-gray-500'
                  }`}
                >
                  {formData.programarProximo ? 'Ativado' : 'Não'}
                </button>
              </div>
              {activeTab === 'pix' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-[9px] font-bold text-gray-400 uppercase tracking-widest">Taxa PIX (%)</label>
                    {parseCurrency(formData.val) > 0 && (
                      <span className="text-[10px] font-black text-blue-700">
                        Final: {formatCurrency(round2(parseCurrency(formData.val) + parseCurrency(formData.val) * (parseTaxInput(formData.taxInput) / 100)))}
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    {[3.99, 4.99].map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setFormData({ ...formData, tax: t, taxInput: formatTaxDisplay(t) })}
                        className={`flex-1 py-2 rounded-xl font-black text-xs border transition-all cursor-pointer ${
                          Math.abs(formData.tax - t) < 0.001
                            ? 'bg-green-800 text-white border-green-800' 
                            : 'bg-gray-50 text-gray-400 border-gray-200 hover:bg-gray-100'
                        }`}
                      >
                        {formatTaxDisplay(t)}%
                      </button>
                    ))}
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={formData.taxInput}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/[^\d.,]/g, '');
                        const parsed = parseFloat(raw.replace(',', '.'));
                        setFormData({
                          ...formData,
                          taxInput: raw,
                          tax: Number.isFinite(parsed) && parsed >= 0 ? round2(parsed) : formData.tax
                        });
                      }}
                      onBlur={() => {
                        const parsed = parseTaxInput(formData.taxInput);
                        setFormData({
                          ...formData,
                          tax: parsed,
                          taxInput: formatTaxDisplay(parsed)
                        });
                      }}
                      placeholder="4,99"
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 pr-9 outline-none focus:border-green-700 font-black text-sm text-gray-900"
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-black text-gray-400 pointer-events-none">%</span>
                  </div>
                </div>
              )}
              <div className="flex gap-3 pt-3">
                <button type="button" onClick={closeModal} className="flex-1 bg-gray-100 text-gray-500 font-bold py-3.5 rounded-xl uppercase text-[10px] tracking-widest cursor-pointer">Sair</button>
                <button type="submit" disabled={submitting} className="flex-1 bg-green-800 text-white font-bold py-3.5 rounded-xl shadow-md uppercase text-[10px] tracking-widest disabled:opacity-50 cursor-pointer">
                  {submitting ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE ABASTECIMENTO (GASOLINA) */}
      {showAbastecimentoModal && selectedGasolineExpense && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white rounded-3xl p-6 lg:p-8 max-w-md w-full shadow-2xl space-y-6">
            <div className="flex items-center justify-between border-b border-gray-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="bg-amber-100 text-amber-700 p-3 rounded-2xl">
                  <Fuel size={22} />
                </div>
                <div>
                  <h3 className="text-base font-black text-gray-900 uppercase tracking-tight">
                    Registrar Abastecimento
                  </h3>
                  <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mt-0.5">
                    {selectedGasolineExpense.descricao}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowAbastecimentoModal(false)}
                className="text-gray-400 hover:text-gray-600 p-2 rounded-xl hover:bg-gray-100 transition-colors"
              >
                <LucideX size={20} />
              </button>
            </div>

            {/* Valor Atual da Despesa */}
            <div className="bg-amber-50/70 border border-amber-100 p-4 rounded-2xl flex items-center justify-between">
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-amber-800">Saldo Atual da Despesa</p>
                <p className="text-xl font-black text-amber-950 mt-0.5">{formatCurrency(selectedGasolineExpense.valor)}</p>
              </div>
              <p className="text-[10px] font-bold text-amber-700 uppercase max-w-[120px] text-right">
                O valor será subtraído deste saldo
              </p>
            </div>

            <form onSubmit={handleAddAbastecimento} className="space-y-4">
              <div>
                <label className="block text-[10px] font-black text-gray-500 uppercase tracking-wider mb-1">
                  Valor do Abastecimento (R$) *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={abastecimentoForm.val}
                  onChange={(e) => setAbastecimentoForm({ ...abastecimentoForm, val: maskCurrency(e.target.value) })}
                  placeholder="R$ 0,00"
                  required
                  className="w-full bg-gray-50 border-2 border-transparent focus:border-amber-500 focus:bg-white rounded-xl px-4 py-3 text-lg font-black text-gray-900 outline-none transition-all"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black text-gray-500 uppercase tracking-wider mb-1">
                  Data do Abastecimento *
                </label>
                <input
                  type="date"
                  value={abastecimentoForm.date}
                  onChange={(e) => setAbastecimentoForm({ ...abastecimentoForm, date: e.target.value })}
                  required
                  className="w-full bg-gray-50 border-2 border-transparent focus:border-amber-500 focus:bg-white rounded-xl px-4 py-3 text-sm font-bold text-gray-900 outline-none transition-all"
                />
              </div>

              <button
                type="submit"
                disabled={submittingAbastecimento || parseCurrency(abastecimentoForm.val) <= 0}
                className="w-full bg-amber-500 hover:bg-amber-600 text-white font-black py-3.5 rounded-xl uppercase tracking-wider text-xs shadow-lg shadow-amber-500/20 active:scale-95 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Plus size={16} />
                {submittingAbastecimento ? 'Salvando...' : 'Confirmar & Abater Saldo'}
              </button>
            </form>

            {/* Histórico de Abastecimentos */}
            <div className="border-t border-gray-100 pt-4 space-y-3">
              <h4 className="text-xs font-black uppercase tracking-wider text-gray-800">
                Histórico de Abastecimentos ({getHistorico(selectedGasolineExpense).length})
              </h4>
              <div className="max-h-40 overflow-y-auto space-y-2 pr-1">
                {getHistorico(selectedGasolineExpense).length === 0 ? (
                  <p className="text-[11px] text-gray-400 font-medium text-center py-3 uppercase tracking-wider">
                    Nenhum abastecimento registrado ainda.
                  </p>
                ) : (
                  getHistorico(selectedGasolineExpense).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between bg-gray-50 p-3 rounded-xl text-xs font-bold border border-gray-100"
                    >
                      <div className="flex items-center gap-2">
                        <Fuel size={14} className="text-amber-600" />
                        <span className="text-gray-600">{formatDateSafe(item.data)}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-amber-700 font-black">-{formatCurrency(item.valor)}</span>
                        <button
                          type="button"
                          onClick={() => setItemToDeleteAbastecimento(item)}
                          title="Excluir Abastecimento"
                          className="text-gray-400 hover:text-rose-600 p-1 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMAÇÃO DE EXCLUSÃO DE ABASTECIMENTO (DO PRÓPRIO SISTEMA) */}
      {itemToDeleteAbastecimento && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-5 text-center border border-gray-100">
            <div className="bg-rose-100 text-rose-600 p-3.5 rounded-2xl w-12 h-12 flex items-center justify-center mx-auto">
              <AlertTriangle size={24} />
            </div>

            <div className="space-y-1.5">
              <h3 className="text-base font-black text-gray-900 uppercase tracking-tight">
                Excluir Abastecimento?
              </h3>
              <p className="text-xs font-semibold text-gray-500 leading-relaxed">
                Deseja realmente remover o abastecimento de{' '}
                <strong className="text-gray-900 font-black">{formatCurrency(itemToDeleteAbastecimento.valor)}</strong> registrado no dia{' '}
                <strong className="text-gray-900 font-black">{formatDateSafe(itemToDeleteAbastecimento.data)}</strong>?
              </p>
              <div className="bg-amber-50 border border-amber-200/60 p-2.5 rounded-xl text-[11px] font-bold text-amber-800 mt-2">
                O valor de {formatCurrency(itemToDeleteAbastecimento.valor)} será somado de volta ao saldo da despesa.
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => setItemToDeleteAbastecimento(null)}
                disabled={submittingAbastecimento}
                className="bg-gray-100 hover:bg-gray-200 text-gray-700 font-extrabold py-3 rounded-xl text-xs uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmDeleteAbastecimento}
                disabled={submittingAbastecimento}
                className="bg-rose-600 hover:bg-rose-700 text-white font-black py-3 rounded-xl text-xs uppercase tracking-wider shadow-lg shadow-rose-600/20 active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <Trash2 size={15} />
                {submittingAbastecimento ? 'Excluindo...' : 'Excluir'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* MODAL DE CONFIRMAÇÃO DE REPLICAÇÃO EM LOTE (SEM CONFIRM NATIVO) */}
      {batchConfirmGroup && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-[120] animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-5 text-center border border-gray-100 animate-in zoom-in duration-200">
            <div className={`p-3.5 rounded-2xl w-12 h-12 flex items-center justify-center mx-auto ${batchConfirmGroup === 'pix' ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-900'}`}>
              <CalendarClock size={24} />
            </div>

            <div className="space-y-2">
              <span className={`inline-block text-[9px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full ${batchConfirmGroup === 'pix' ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'bg-gray-100 text-gray-700 border border-gray-200'}`}>
                Grupo {batchModalGroupLabel} (Isolado)
              </span>
              <h3 className="text-base font-black text-gray-900 uppercase tracking-tight">
                Confirmar Replicação em Lote?
              </h3>
              <p className="text-xs font-semibold text-gray-500 leading-relaxed">
                Deseja replicar todas as{' '}
                <strong className="text-gray-900 font-black">{batchModalPendingCount}</strong>{' '}
                {batchModalPendingCount === 1 ? 'despesa' : 'despesas'} de{' '}
                <strong className="text-gray-900 font-black">{batchModalGroupLabel}</strong> para{' '}
                <strong className="text-gray-900 font-black">{nextMonthLabel}</strong>?
              </p>

              <div className="bg-blue-50 border border-blue-200/60 p-2.5 rounded-xl text-[10px] font-bold text-blue-800 space-y-1">
                <p>Todas as despesas replicadas nascerão com status Em Aberto (Pendente).</p>
                {batchModalAlreadyCount > 0 && (
                  <p className="text-amber-700">
                    {batchModalAlreadyCount} {batchModalAlreadyCount === 1 ? 'despesa já existente' : 'despesas já existentes'} no próximo mês {batchModalAlreadyCount === 1 ? 'será ignorada' : 'serão ignoradas'}.
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setBatchConfirmGroup(null)}
                disabled={replicatingBatch}
                className="min-h-[44px] bg-gray-100 hover:bg-gray-200 text-gray-700 font-extrabold py-3 rounded-xl text-xs uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmBatchReplication}
                disabled={replicatingBatch}
                className={`min-h-[44px] text-white font-black py-3 rounded-xl text-xs uppercase tracking-wider shadow-lg active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed ${
                  batchConfirmGroup === 'pix'
                    ? 'bg-blue-600 hover:bg-blue-700 shadow-blue-600/20'
                    : 'bg-gray-900 hover:bg-black shadow-gray-900/20'
                }`}
              >
                {replicatingBatch ? <Loader2 size={15} className="animate-spin" /> : <Copy size={15} />}
                {replicatingBatch ? 'Replicando...' : 'Replicar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMAÇÃO DE TAXA EM LOTE NO PIX (SEM CONFIRM NATIVO) */}
      {batchTaxConfirm !== null && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-[120] animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-5 text-center border border-gray-100 animate-in zoom-in duration-200">
            <div className="p-3.5 rounded-2xl w-12 h-12 flex items-center justify-center mx-auto bg-emerald-100 text-emerald-700">
              <Percent size={24} />
            </div>

            <div className="space-y-2">
              <span className="inline-block text-[9px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                Grupo PIX (Isolado)
              </span>
              <h3 className="text-base font-black text-gray-900 uppercase tracking-tight">
                Aplicar Taxa em Lote?
              </h3>
              <p className="text-xs font-semibold text-gray-500 leading-relaxed">
                Deseja aplicar a taxa de{' '}
                <strong className="text-gray-900 font-black tabular-nums">{formatTaxDisplay(batchTaxConfirm)}%</strong>{' '}
                e recalcular todas as{' '}
                <strong className="text-gray-900 font-black tabular-nums">{pixExpenses.length}</strong>{' '}
                despesas do grupo PIX deste mês?
              </p>

              <div className="bg-blue-50 border border-blue-200/60 p-2.5 rounded-xl text-[10px] font-bold text-blue-800 space-y-1">
                <p>O recálculo utiliza sempre o valor base original de cada despesa (sem taxa sobre taxa).</p>
                <p className="text-gray-600">Você continuará podendo ajustar a taxa individualmente em cada despesa.</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setBatchTaxConfirm(null)}
                disabled={updatingBatchTax}
                className="min-h-[44px] bg-gray-100 hover:bg-gray-200 text-gray-700 font-extrabold py-3 rounded-xl text-xs uppercase tracking-wider transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmBatchPixTax}
                disabled={updatingBatchTax}
                className="min-h-[44px] bg-emerald-700 hover:bg-emerald-800 text-white font-black py-3 rounded-xl text-xs uppercase tracking-wider shadow-lg shadow-emerald-700/20 active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {updatingBatchTax ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                {updatingBatchTax ? 'Aplicando...' : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TOAST DE NOTIFICAÇÃO (SEM ALERT NATIVO) */}
      {toast && (
        <div className={`fixed bottom-6 left-4 right-4 sm:left-auto sm:right-6 z-[200] sm:max-w-sm px-5 py-3.5 rounded-2xl shadow-2xl border flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4 duration-200 ${
          toast.type === 'error'
            ? 'bg-red-900 text-white border-red-700'
            : toast.type === 'success'
              ? 'bg-emerald-900 text-white border-emerald-700'
              : 'bg-gray-900 text-white border-gray-700'
        }`}>
          {toast.type === 'error' ? (
            <AlertCircle size={18} className="text-red-400 shrink-0" />
          ) : toast.type === 'success' ? (
            <CheckCircle2 size={18} className="text-emerald-400 shrink-0" />
          ) : (
            <Check size={18} className="text-blue-400 shrink-0" />
          )}
          <p className="text-xs font-bold leading-snug">{toast.message}</p>
          <button onClick={() => setToast(null)} className="ml-auto text-white/60 hover:text-white p-1 cursor-pointer">
            <LucideX size={15} />
          </button>
        </div>
      )}
    </div>
  );
};

export default Expenses;