// lib/depositoService.ts — "Depósito" (tabela product_reserves): estoque que a
// loja tem mas não mostra no site. Só o admin usa este arquivo. A vitrine
// continua sendo products.stock; toda mudança de quantidade passa pelas funções
// do banco (receive_stock, release_reserve), que travam as linhas e gravam
// stock_log. Nunca gravar stock ou product_reserves direto daqui.
import { supabase } from './supabaseClient';

export interface DepositoInfo {
  qty: number;
  refill_batch: number | null;
  refill_delay_hours: number;
}

export interface ReceiveItem {
  product_id: number;
  to_shelf: number;
  to_reserve: number;
}

export const DEFAULT_REFILL_DELAY_HOURS = 12;

const EMPTY_DEPOSITO: DepositoInfo = { qty: 0, refill_batch: null, refill_delay_hours: DEFAULT_REFILL_DELAY_HOURS };

export const depositoOf = (map: Map<number, DepositoInfo>, productId: number): DepositoInfo =>
  map.get(productId) ?? EMPTY_DEPOSITO;

// Produto sem linha em product_reserves = depósito 0, automático desligado.
export async function loadDepositos(productIds?: number[]): Promise<Map<number, DepositoInfo>> {
  let query = supabase.from('product_reserves').select('product_id, qty, refill_batch, refill_delay_hours');
  if (productIds) query = query.in('product_id', productIds);
  const { data, error } = await query;
  if (error) throw new Error(`depósito: ${error.message}`);

  const map = new Map<number, DepositoInfo>();
  data?.forEach(r => map.set(r.product_id, {
    qty: r.qty,
    refill_batch: r.refill_batch,
    refill_delay_hours: r.refill_delay_hours,
  }));
  return map;
}

// Traduz os códigos que as funções do banco levantam (RAISE EXCEPTION).
export function depositoErrorMessage(error: { message?: string } | null | undefined): string {
  const msg = error?.message || String(error);
  if (msg.includes('NOT_AUTHENTICATED')) return 'Sua sessão expirou. Entre de novo no admin.';
  const insuf = msg.match(/INSUFFICIENT_RESERVE:\d+:(\d+):(\d+)/);
  if (insuf) return `O depósito só tem ${insuf[2]} unidade(s); não dá para liberar ${insuf[1]}. Nada foi alterado.`;
  const semEstoque = msg.match(/INSUFFICIENT_STOCK:\d+:(\d+):(\d+)/);
  if (semEstoque) return `Um dos produtos só tem ${semEstoque[2]} unidade(s) somando vitrine e depósito; não dá para retirar ${semEstoque[1]}. Nada foi alterado.`;
  if (msg.includes('PRODUCT_NOT_FOUND')) return 'Produto não encontrado (pode ter sido apagado).';
  if (msg.includes('INVALID_QUANTITY') || msg.includes('INVALID_ITEMS')) return 'Quantidade inválida.';
  if (msg.includes('INVALID_BATCH')) return 'O lote precisa ser maior que zero (ou vazio para desligar).';
  if (msg.includes('INVALID_DELAY')) return 'As horas de espera não podem ser negativas.';
  return msg;
}

// Entrada de mercadoria: tudo ou nada, numa chamada só.
export async function receiveStock(items: ReceiveItem[]): Promise<void> {
  const { error } = await supabase.rpc('receive_stock', { p_items: items });
  if (error) throw new Error(depositoErrorMessage(error));
}

export interface WithdrawItem {
  product_id: number;
  qty: number;
}

// Retirada do distribuidor: tira primeiro do depósito, depois da vitrine.
// Tudo ou nada; se algum produto não tiver o total, nada muda.
export async function withdrawStock(items: WithdrawItem[]): Promise<void> {
  const { error } = await supabase.rpc('withdraw_stock', { p_items: items });
  if (error) throw new Error(depositoErrorMessage(error));
}

// Mesma regra do withdraw_stock, para mostrar na tela antes de salvar.
export function previewWithdraw(stock: number, deposito: number, qty: number) {
  const fromDeposito = Math.min(deposito, qty);
  const fromShelf = qty - fromDeposito;
  return { stock: stock - fromShelf, deposito: deposito - fromDeposito, ok: fromShelf <= stock };
}

// Depósito → vitrine.
export async function releaseDeposito(productId: number, qty: number): Promise<{ stock: number; reserve: number }> {
  const { data, error } = await supabase.rpc('release_reserve', { p_product_id: productId, p_qty: qty });
  if (error) throw new Error(depositoErrorMessage(error));
  return { stock: data.stock, reserve: data.reserve };
}

// refillBatch null = reposição automática desligada.
export async function saveRefillSettings(productId: number, refillBatch: number | null, refillDelayHours: number): Promise<void> {
  const { error } = await supabase.rpc('set_reserve_settings', {
    p_product_id: productId,
    p_refill_batch: refillBatch,
    p_refill_delay_hours: refillDelayHours,
  });
  if (error) throw new Error(depositoErrorMessage(error));
}
