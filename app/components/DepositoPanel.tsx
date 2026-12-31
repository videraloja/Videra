"use client";

// Bloco "Vitrine · Depósito" da edição de produto. Os números são só leitura:
// a quantidade muda pelas funções do banco (Liberar aqui, ou /admin/entrada),
// nunca pelo botão Salvar do formulário — senão salvar uma tela aberta há
// tempo desfazia vendas pagas nesse meio-tempo.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import {
  DEFAULT_REFILL_DELAY_HOURS,
  depositoOf,
  loadDepositos,
  releaseDeposito,
  saveRefillSettings,
} from "@/lib/depositoService";
import { revalidateProductPages } from "@/lib/revalidateProduct";

interface Props {
  productId: number;
  slug?: string | null;
  category?: string | null;
}

const boxStyle = {
  background: 'var(--bg-secondary)',
  border: '1px solid var(--border-color)',
  borderRadius: 8,
  padding: 16,
  display: 'grid',
  gap: 16,
};

const smallLabel = { display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 4, color: 'var(--text-secondary)' };

const fieldStyle = {
  width: '100%',
  padding: '10px',
  border: '1px solid var(--border-color)',
  borderRadius: 6,
  fontSize: 16,
  background: 'var(--bg-card)',
  color: 'var(--text-primary)',
};

const buttonStyle = (bg: string) => ({
  background: bg,
  color: 'white',
  padding: '10px 16px',
  border: 'none',
  borderRadius: 6,
  cursor: 'pointer',
  fontWeight: 600,
  whiteSpace: 'nowrap' as const,
});

export default function DepositoPanel({ productId, slug, category }: Props) {
  const [stock, setStock] = useState<number | null>(null);
  const [deposito, setDeposito] = useState(0);
  const [releaseQty, setReleaseQty] = useState('');
  const [batch, setBatch] = useState('');
  const [delay, setDelay] = useState(String(DEFAULT_REFILL_DELAY_HOURS));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [{ data, error: productError }, depositos] = await Promise.all([
        supabase.from('products').select('stock').eq('id', productId).single(),
        loadDepositos([productId]),
      ]);
      if (productError) throw productError;
      const info = depositoOf(depositos, productId);
      setStock(data.stock ?? 0);
      setDeposito(info.qty);
      setBatch(info.refill_batch ? String(info.refill_batch) : '');
      setDelay(String(info.refill_delay_hours));
      setReleaseQty(info.refill_batch ? String(Math.min(info.refill_batch, info.qty) || '') : '');
    } catch (e: any) {
      setError(`Não foi possível carregar vitrine e depósito: ${e?.message || e}`);
    }
  }, [productId]);

  useEffect(() => { load(); }, [load]);

  const handleRelease = async () => {
    const qty = parseInt(releaseQty);
    if (!qty || qty <= 0) {
      alert('Informe quantas unidades liberar.');
      return;
    }
    setBusy(true);
    try {
      const result = await releaseDeposito(productId, qty);
      setStock(result.stock);
      setDeposito(result.reserve);
      await revalidateProductPages(slug, category);
      alert(`✅ ${qty} unidade(s) foram para a vitrine.\nVitrine: ${result.stock} · Depósito: ${result.reserve}`);
    } catch (e: any) {
      alert(e?.message || e);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async () => {
    const refillBatch = batch.trim() === '' ? null : parseInt(batch);
    const refillDelay = parseInt(delay);
    if (refillBatch !== null && (!refillBatch || refillBatch <= 0)) {
      alert('O lote precisa ser maior que zero (deixe vazio para desligar).');
      return;
    }
    if (isNaN(refillDelay) || refillDelay < 0) {
      alert('Informe as horas de espera (0 ou mais).');
      return;
    }
    setBusy(true);
    try {
      await saveRefillSettings(productId, refillBatch, refillDelay);
      alert(refillBatch
        ? `✅ Reposição automática ligada: ${refillBatch} unidade(s), ${refillDelay}h depois de esgotar.`
        : '✅ Reposição automática desligada.');
    } catch (e: any) {
      alert(e?.message || e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={boxStyle}>
      <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)' }}>
        Vitrine: {stock ?? '…'} · Depósito: {stock === null ? '…' : deposito}
      </div>
      <small style={{ color: 'var(--text-secondary)', marginTop: -8 }}>
        O site vende só a vitrine. Para dar entrada de mercadoria use <a href="/admin/entrada" style={{ color: 'var(--accent-color)' }}>Entrada de mercadoria</a>.
      </small>
      {error && <div style={{ color: '#dc2626', fontSize: 14 }}>{error}</div>}

      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <div style={{ flex: 1 }}>
          <label style={smallLabel}>Liberar do depósito para a vitrine</label>
          <input
            type="number"
            min="1"
            value={releaseQty}
            onChange={e => setReleaseQty(e.target.value)}
            placeholder="Qtd."
            style={fieldStyle}
            onWheel={e => e.currentTarget.blur()}
          />
        </div>
        <button type="button" onClick={handleRelease} disabled={busy || deposito === 0} style={{ ...buttonStyle('#059669'), opacity: busy || deposito === 0 ? 0.5 : 1 }}>
          Liberar
        </button>
      </div>

      <div>
        <label style={smallLabel}>Reposição automática</label>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', color: 'var(--text-primary)' }}>
          <span>lote</span>
          <input
            type="number"
            min="1"
            value={batch}
            onChange={e => setBatch(e.target.value)}
            placeholder="vazio = desligada"
            style={{ ...fieldStyle, width: 150 }}
            onWheel={e => e.currentTarget.blur()}
          />
          <span>esperar</span>
          <input
            type="number"
            min="0"
            value={delay}
            onChange={e => setDelay(e.target.value)}
            style={{ ...fieldStyle, width: 80 }}
            onWheel={e => e.currentTarget.blur()}
          />
          <span>horas depois de esgotar</span>
          <button type="button" onClick={handleSaveSettings} disabled={busy} style={{ ...buttonStyle('#2563eb'), opacity: busy ? 0.5 : 1 }}>
            Salvar reposição
          </button>
        </div>
      </div>
    </div>
  );
}
