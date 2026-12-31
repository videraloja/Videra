"use client";

// Entrada de mercadoria, Retirada do distribuidor e Conferência de contagem.
// Toda quantidade passa por uma função do banco (uma chamada, tudo ou nada, com
// log): entrada por receive_stock (`increase` / `reserve_in`, contam como
// ENTRADA no relatório); retirada por withdraw_stock (`distributor_withdrawal`,
// coluna RETIRADAS, fora do repasse — não é venda nem entrada).
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AuthGuard from "@/app/components/AuthGuard";
import ThemeToggle from "@/app/components/ThemeToggle";
import { getAdminProductsWithAvailableStock } from "@/lib/productService";
import { correctMovement, depositoOf, loadDepositos, loadRecentMovements, previewWithdraw, receiveStock, ReceiveItem, StockMovement, withdrawStock, WithdrawItem } from "@/lib/depositoService";
import { revalidateProductPages } from "@/lib/revalidateProduct";

interface Product {
  id: number;
  name: string;
  slug?: string | null;
  category?: string | null;
  supplier_code?: string | null;
  gtin?: string | null;
  image_url?: string | null;
  stock: number;
  deposito_qty: number;
}

interface EntryRow {
  product: Product;
  shelf: string;
  deposito: string;
}

interface WithdrawRow {
  product: Product;
  qty: string;
}

const cardStyle = {
  background: "var(--bg-card)",
  borderRadius: 8,
  border: "1px solid var(--border-color)",
  padding: 20,
};

const fieldStyle = {
  padding: "10px",
  border: "1px solid var(--border-color)",
  borderRadius: 6,
  fontSize: 16,
  background: "var(--bg-primary)",
  color: "var(--text-primary)",
};

const numberFieldStyle = { ...fieldStyle, width: 90, textAlign: "right" as const };

const buttonStyle = (bg: string, disabled = false) => ({
  background: bg,
  color: "white",
  padding: "10px 18px",
  border: "none",
  borderRadius: 6,
  cursor: disabled ? "not-allowed" : "pointer",
  opacity: disabled ? 0.5 : 1,
  fontWeight: 600,
  whiteSpace: "nowrap" as const,
});

const cellStyle = { padding: "10px 8px", borderBottom: "1px solid var(--border-color)", textAlign: "left" as const };
const numCellStyle = { ...cellStyle, textAlign: "right" as const };

async function loadProducts(): Promise<Product[]> {
  const [products, depositos] = await Promise.all([getAdminProductsWithAvailableStock(), loadDepositos()]);
  return products
    .map(p => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      category: p.category,
      supplier_code: p.supplier_code,
      gtin: p.gtin,
      image_url: p.image_url,
      stock: p.stock || 0,
      deposito_qty: depositoOf(depositos, p.id).qty,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const toQty = (value: string) => {
  const n = parseInt(value);
  return isNaN(n) || n < 0 ? 0 : n;
};

// stock_log.created_at é timestamp sem fuso gravado em UTC (ver inventory).
const dataHoraManaus = (valor: string) => {
  const comFuso = /[Zz]|[+-]\d{2}:?\d{2}$/.test(valor) ? valor : `${valor}Z`;
  return new Date(comFuso).toLocaleString("pt-BR", { timeZone: "America/Manaus", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
};

const movementLabel = (m: StockMovement) =>
  m.kind === "entry" ? (m.place === "vitrine" ? "Entrada na vitrine" : "Entrada no depósito")
                     : (m.place === "vitrine" ? "Retirada da vitrine" : "Retirada do depósito");

const noticeStyle = {
  background: "#eff6ff",
  color: "#1e40af",
  border: "1px solid #93c5fd",
  borderRadius: 6,
  padding: "8px 12px",
  fontSize: 14,
  marginBottom: 12,
};

// "Vai ficar: vitrine X · depósito Y · total Z", embaixo de cada linha.
function WillBe({ stock, deposito, error }: { stock: number; deposito: number; error?: string }) {
  if (error) return <div style={{ fontSize: 13, color: "#dc2626", fontWeight: 600, marginTop: 2 }}>{error}</div>;
  return (
    <div style={{ fontSize: 13, color: "#059669", fontWeight: 600, marginTop: 2 }}>
      Vai ficar: vitrine {stock} · depósito {deposito} · total {stock + deposito}
    </div>
  );
}

// Busca por nome, código do distribuidor ou código de barras (até 10 resultados).
function ProductSearch({ products, excludeIds, onPick, onReload, showCreate }: {
  products: Product[];
  excludeIds: number[];
  onPick: (p: Product) => void;
  onReload: () => void;
  showCreate: boolean;
}) {
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const results = term.length < 2 ? [] : products
    .filter(p => !excludeIds.includes(p.id))
    .filter(p =>
      p.name.toLowerCase().includes(term) ||
      (p.supplier_code || "").toLowerCase().includes(term) ||
      (p.gtin || "").toLowerCase().includes(term))
    .slice(0, 10);

  return (
    <div style={cardStyle}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="🔍 Buscar por nome, código do distribuidor ou código de barras"
          style={{ ...fieldStyle, flex: 1, minWidth: 260 }}
        />
        {showCreate && (
          <button onClick={() => window.open("/admin/products/new", "_blank")} style={buttonStyle("#7c3aed")}>
            ➕ Cadastrar produto novo
          </button>
        )}
      </div>
      {term.length >= 2 && (
        <div style={{ marginTop: 8, display: "grid", gap: 4 }}>
          {results.length === 0 ? (
            <div style={{ color: "var(--text-secondary)", fontSize: 14, padding: 8 }}>
              {showCreate ? "Nenhum produto encontrado. Se ele ainda não existe, cadastre e depois clique em Recarregar." : "Nenhum produto encontrado."}
            </div>
          ) : results.map(p => (
            <button
              key={p.id}
              onClick={() => { onPick(p); setSearch(""); }}
              style={{ textAlign: "left", padding: "8px 12px", borderRadius: 6, border: "1px solid var(--border-color)", background: "var(--bg-secondary)", color: "var(--text-primary)", cursor: "pointer" }}
            >
              <strong>{p.name}</strong>
              <span style={{ color: "var(--text-secondary)", fontSize: 12 }}>
                {p.supplier_code ? ` · cód. ${p.supplier_code}` : ""}{p.gtin ? ` · EAN ${p.gtin}` : ""} · Vitrine {p.stock} · Depósito {p.deposito_qty}
              </span>
            </button>
          ))}
        </div>
      )}
      <button onClick={onReload} style={{ marginTop: 8, background: "none", border: "none", color: "var(--accent-color)", cursor: "pointer", padding: 0, fontSize: 13 }}>
        ↻ Recarregar produtos
      </button>
    </div>
  );
}

function EntradaContent() {
  const router = useRouter();
  const [tab, setTab] = useState<"entrada" | "retirada" | "conferencia" | "corrigir">("entrada");
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Entrada
  const [rows, setRows] = useState<EntryRow[]>([]);

  // Retirada
  const [wRows, setWRows] = useState<WithdrawRow[]>([]);

  // Corrigir lançamento
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [loadingMovements, setLoadingMovements] = useState(false);

  // Conferência
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [counts, setCounts] = useState<Record<number, string>>({});

  const reload = async () => {
    setLoading(true);
    try {
      setProducts(await loadProducts());
    } catch (error: any) {
      alert(`Erro ao carregar produtos:\n\n${error?.message || error}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { reload(); }, []);

  const reloadMovements = async () => {
    setLoadingMovements(true);
    try {
      setMovements(await loadRecentMovements(30));
    } catch (error: any) {
      alert(`Erro ao carregar os lançamentos:\n\n${error?.message || error}`);
    } finally {
      setLoadingMovements(false);
    }
  };

  useEffect(() => { if (tab === "corrigir") reloadMovements(); }, [tab]);

  // ─── Entrada ───────────────────────────────────────────────
  const addRow = (product: Product) => {
    setRows(prev => [...prev, { product, shelf: "", deposito: "" }]);
  };

  const updateRow = (id: number, field: "shelf" | "deposito", value: string) => {
    setRows(prev => prev.map(r => r.product.id === id ? { ...r, [field]: value } : r));
  };

  const entryItems: ReceiveItem[] = rows
    .map(r => ({ product_id: r.product.id, to_shelf: toQty(r.shelf), to_reserve: toQty(r.deposito) }))
    .filter(i => i.to_shelf > 0 || i.to_reserve > 0);

  const saveEntry = async () => {
    if (entryItems.length === 0) {
      alert("Informe ao menos uma quantidade.");
      return;
    }
    const totalShelf = entryItems.reduce((s, i) => s + i.to_shelf, 0);
    const totalDeposito = entryItems.reduce((s, i) => s + i.to_reserve, 0);
    if (!window.confirm(`Lançar entrada de ${entryItems.length} produto(s)?\nVitrine: +${totalShelf} · Depósito: +${totalDeposito}`)) return;

    setSaving(true);
    try {
      await receiveStock(entryItems);
      // A vitrine mudou: atualiza as páginas desses produtos no site.
      await Promise.all(rows
        .filter(r => toQty(r.shelf) > 0)
        .map(r => revalidateProductPages(r.product.slug, r.product.category)));
      alert(`✅ Entrada lançada.\nVitrine: +${totalShelf} · Depósito: +${totalDeposito}`);
      setRows([]);
      await reload();
    } catch (error: any) {
      alert(`Nada foi lançado.\n\n${error?.message || error}`);
    } finally {
      setSaving(false);
    }
  };

  // ─── Retirada ──────────────────────────────────────────────
  const withdrawItems: WithdrawItem[] = wRows
    .map(r => ({ product_id: r.product.id, qty: toQty(r.qty) }))
    .filter(i => i.qty > 0);
  const withdrawInvalid = wRows.some(r => !previewWithdraw(r.product.stock, r.product.deposito_qty, toQty(r.qty)).ok);

  const saveWithdraw = async () => {
    if (withdrawItems.length === 0) {
      alert("Informe ao menos uma quantidade.");
      return;
    }
    if (withdrawInvalid) {
      alert("Algum produto não tem unidades suficientes. Corrija as linhas em vermelho.");
      return;
    }
    const total = withdrawItems.reduce((s, i) => s + i.qty, 0);
    if (!window.confirm(`Registrar retirada do distribuidor: ${total} unidade(s) de ${withdrawItems.length} produto(s)?\nSai primeiro do depósito, depois da vitrine.`)) return;

    setSaving(true);
    try {
      await withdrawStock(withdrawItems);
      // Se a vitrine mudou, atualiza as páginas desses produtos no site.
      await Promise.all(wRows
        .filter(r => toQty(r.qty) > r.product.deposito_qty)
        .map(r => revalidateProductPages(r.product.slug, r.product.category)));
      alert(`✅ Retirada registrada: ${total} unidade(s).`);
      setWRows([]);
      await reload();
    } catch (error: any) {
      alert(`Nada foi registrado.\n\n${error?.message || error}`);
    } finally {
      setSaving(false);
    }
  };

  // ─── Conferência ───────────────────────────────────────────
  const categories = Array.from(new Set(products.map(p => p.category).filter(Boolean))) as string[];
  const listed = products.filter(p => categoryFilter === "all" || p.category === categoryFilter);
  const diffOf = (p: Product) => {
    const raw = counts[p.id];
    if (raw === undefined || raw.trim() === "") return null;
    return toQty(raw) - (p.stock + p.deposito_qty);
  };
  const positives = listed.filter(p => (diffOf(p) || 0) > 0);
  const negatives = listed.filter(p => (diffOf(p) || 0) < 0);

  const applyDifferences = async () => {
    if (positives.length === 0) return;
    const total = positives.reduce((s, p) => s + (diffOf(p) || 0), 0);
    if (!window.confirm(`Lançar ${total} unidade(s) no depósito, em ${positives.length} produto(s)?\nDiferenças negativas não são aplicadas.`)) return;

    setSaving(true);
    try {
      // Relê os números agora: se uma venda foi paga depois que a lista abriu,
      // a diferença na tela está velha e não pode ser lançada.
      const fresh = await loadProducts();
      const changed = positives.filter(p => {
        const now = fresh.find(f => f.id === p.id);
        return !now || now.stock !== p.stock || now.deposito_qty !== p.deposito_qty;
      });
      if (changed.length > 0) {
        setProducts(fresh);
        alert(`O estoque mudou desde que a lista abriu (${changed.map(p => p.name).join(", ")}).\nOs números foram atualizados; confira as diferenças e aplique de novo.`);
        return;
      }

      await receiveStock(positives.map(p => ({ product_id: p.id, to_shelf: 0, to_reserve: diffOf(p) || 0 })));
      alert(`✅ ${total} unidade(s) lançadas no depósito.`);
      setCounts(prev => {
        const next = { ...prev };
        positives.forEach(p => delete next[p.id]);
        return next;
      });
      await reload();
    } catch (error: any) {
      alert(`Nada foi lançado.\n\n${error?.message || error}`);
    } finally {
      setSaving(false);
    }
  };

  // ─── Corrigir lançamento ───────────────────────────────────
  const correct = async (m: StockMovement) => {
    const product = products.find(p => p.id === m.product_id);
    const name = product?.name || "(produto apagado)";
    const typed = window.prompt(
      `${movementLabel(m)} de "${name}"\nValor atual: ${m.current}\n\nDigite a quantidade CERTA (0 = desfazer):`,
      String(m.current));
    if (typed === null) return;
    const qty = Number(typed.trim());
    if (!Number.isInteger(qty) || qty < 0) {
      alert("Digite um número inteiro, zero ou maior.");
      return;
    }
    if (qty === m.current) {
      alert("Já está com esse valor. Nada foi alterado.");
      return;
    }
    const diff = qty - m.current;
    const stockEffect = m.kind === "entry" ? diff : -diff;
    const effectText = stockEffect > 0
      ? `+${stockEffect} unidade(s) voltam para ${m.place === "vitrine" ? "a vitrine" : "o depósito"}.`
      : `${-stockEffect} unidade(s) saem do estoque (primeiro ${m.place === "vitrine" ? "da vitrine" : "do depósito"}, depois do outro).`;
    if (!window.confirm(`Corrigir de ${m.current} para ${qty}${qty === 0 ? " (desfazer)" : ""}?\n${effectText}`)) return;

    setSaving(true);
    try {
      await correctMovement(m.id, qty);
      if (product) await revalidateProductPages(product.slug, product.category);
      alert("✅ Lançamento corrigido.");
      await Promise.all([reload(), reloadMovements()]);
    } catch (error: any) {
      alert(`Nada foi alterado.\n\n${error?.message || error}`);
    } finally {
      setSaving(false);
    }
  };

  // Falta na contagem (diferença negativa) que o distribuidor levou.
  const registerAsWithdrawal = async (p: Product) => {
    const diff = diffOf(p);
    if (diff === null || diff >= 0) return;
    const qty = -diff;
    if (!window.confirm(`Registrar ${qty} unidade(s) de "${p.name}" como retirada do distribuidor?\nSai primeiro do depósito, depois da vitrine.`)) return;

    setSaving(true);
    try {
      // Mesma proteção do "Aplicar diferenças": se o estoque mudou desde que a
      // lista abriu, a diferença na tela está velha.
      const fresh = await loadProducts();
      const now = fresh.find(f => f.id === p.id);
      if (!now || now.stock !== p.stock || now.deposito_qty !== p.deposito_qty) {
        setProducts(fresh);
        alert(`O estoque de "${p.name}" mudou desde que a lista abriu.\nOs números foram atualizados; confira a diferença e tente de novo.`);
        return;
      }

      await withdrawStock([{ product_id: p.id, qty }]);
      if (qty > p.deposito_qty) await revalidateProductPages(p.slug, p.category);
      alert(`✅ ${qty} unidade(s) registradas como retirada.`);
      setCounts(prev => {
        const next = { ...prev };
        delete next[p.id];
        return next;
      });
      await reload();
    } catch (error: any) {
      alert(`Nada foi registrado.\n\n${error?.message || error}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ padding: 24, maxWidth: 1100, margin: "0 auto", background: "var(--bg-primary)", color: "var(--text-primary)", minHeight: "100vh" }}>
      <button
        onClick={() => router.push("/admin")}
        style={{ background: "#6b7280", color: "white", padding: "8px 16px", border: "none", borderRadius: 6, cursor: "pointer", marginBottom: 16 }}
      >
        ← Início
      </button>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20, gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: 0 }}>📥 Entrada de Mercadoria</h1>
          <p style={{ color: "var(--text-secondary)", margin: "4px 0 0" }}>
            Vitrine = o que o site vende. Depósito = guardado na loja, não aparece no site.
          </p>
        </div>
        <ThemeToggle />
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        {(["entrada", "retirada", "conferencia", "corrigir"] as const).map(t => (
          <button
            key={t}
            onClick={() => setTab(t)}
            style={{
              padding: "10px 18px",
              borderRadius: 6,
              border: "1px solid var(--border-color)",
              background: tab === t ? "var(--accent-color)" : "var(--bg-card)",
              color: tab === t ? "white" : "var(--text-primary)",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {t === "entrada" ? "Entrada" : t === "retirada" ? "Retirada" : t === "conferencia" ? "Conferência" : "Corrigir lançamento"}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="global-loading-container">
          <div className="global-spinner"></div>
          <p className="global-loading-text">Carregando produtos...</p>
        </div>
      ) : tab === "entrada" ? (
        <div style={{ display: "grid", gap: 16 }}>
          <ProductSearch products={products} excludeIds={rows.map(r => r.product.id)} onPick={addRow} onReload={reload} showCreate />

          <div style={cardStyle}>
            <div style={noticeStyle}>ℹ️ As quantidades são somadas ao que já existe.</div>
            {rows.length === 0 ? (
              <div style={{ color: "var(--text-secondary)", textAlign: "center", padding: 20 }}>
                Busque um produto acima para adicionar à entrada.
              </div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th style={cellStyle}>Produto</th>
                      <th style={numCellStyle}>Qtd. vitrine</th>
                      <th style={numCellStyle}>Qtd. depósito</th>
                      <th style={cellStyle}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(r => (
                      <tr key={r.product.id}>
                        <td style={cellStyle}>
                          {r.product.name}
                          <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                            Hoje: vitrine {r.product.stock} · depósito {r.product.deposito_qty}
                          </div>
                          <WillBe stock={r.product.stock + toQty(r.shelf)} deposito={r.product.deposito_qty + toQty(r.deposito)} />
                        </td>
                        <td style={numCellStyle}>
                          <input type="number" min="0" value={r.shelf} onChange={e => updateRow(r.product.id, "shelf", e.target.value)} style={numberFieldStyle} onWheel={e => e.currentTarget.blur()} />
                        </td>
                        <td style={numCellStyle}>
                          <input type="number" min="0" value={r.deposito} onChange={e => updateRow(r.product.id, "deposito", e.target.value)} style={numberFieldStyle} onWheel={e => e.currentTarget.blur()} />
                        </td>
                        <td style={{ ...cellStyle, textAlign: "center" }}>
                          <button onClick={() => setRows(prev => prev.filter(x => x.product.id !== r.product.id))} style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontSize: 18 }} title="Remover">✕</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
              <button onClick={saveEntry} disabled={saving || entryItems.length === 0} style={buttonStyle("#059669", saving || entryItems.length === 0)}>
                {saving ? "Salvando..." : "Salvar entrada"}
              </button>
            </div>
          </div>
        </div>
      ) : tab === "corrigir" ? (
        <div style={cardStyle}>
          <div style={noticeStyle}>
            ℹ️ Entradas e retiradas dos últimos 30 dias. Em &ldquo;Corrigir&rdquo;, digite a quantidade certa: o sistema lança só a diferença,
            mesmo que parte já tenha sido vendida. Corrigir para 0 = desfazer.
          </div>
          {loadingMovements ? (
            <div style={{ color: "var(--text-secondary)", textAlign: "center", padding: 20 }}>Carregando lançamentos...</div>
          ) : movements.length === 0 ? (
            <div style={{ color: "var(--text-secondary)", textAlign: "center", padding: 20 }}>Nenhuma entrada ou retirada nos últimos 30 dias.</div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={cellStyle}>Data</th>
                    <th style={cellStyle}>Produto</th>
                    <th style={cellStyle}>Tipo</th>
                    <th style={numCellStyle}>Lançado</th>
                    <th style={numCellStyle}>Atual</th>
                    <th style={cellStyle}></th>
                  </tr>
                </thead>
                <tbody>
                  {movements.map(m => (
                    <tr key={String(m.id)}>
                      <td style={{ ...cellStyle, whiteSpace: "nowrap" }}>
                        {dataHoraManaus(m.created_at)}
                        {m.performed_by_email && <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>{m.performed_by_email}</div>}
                      </td>
                      <td style={cellStyle}>{products.find(p => p.id === m.product_id)?.name || "(produto apagado)"}</td>
                      <td style={{ ...cellStyle, color: m.kind === "entry" ? "#059669" : "#dc2626" }}>{movementLabel(m)}</td>
                      <td style={numCellStyle}>{m.original}</td>
                      <td style={{ ...numCellStyle, fontWeight: 700 }}>
                        {m.current}
                        {m.corrections > 0 && <div style={{ fontSize: 11, color: "#7c3aed", fontWeight: 400 }}>corrigido</div>}
                      </td>
                      <td style={{ ...cellStyle, textAlign: "center" }}>
                        <button
                          onClick={() => correct(m)}
                          disabled={saving || m.product_id === null}
                          style={{ ...buttonStyle("#2563eb", saving || m.product_id === null), padding: "6px 12px", fontSize: 13 }}
                        >
                          Corrigir
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button onClick={reloadMovements} style={{ marginTop: 8, background: "none", border: "none", color: "var(--accent-color)", cursor: "pointer", padding: 0, fontSize: 13 }}>
            ↻ Recarregar lançamentos
          </button>
        </div>
      ) : tab === "retirada" ? (
        <div style={{ display: "grid", gap: 16 }}>
          <ProductSearch
            products={products}
            excludeIds={wRows.map(r => r.product.id)}
            onPick={p => setWRows(prev => [...prev, { product: p, qty: "" }])}
            onReload={reload}
            showCreate={false}
          />

          <div style={cardStyle}>
            <div style={noticeStyle}>
              ℹ️ As quantidades são descontadas do que já existe: sai primeiro do depósito, depois da vitrine.
              Retirada não conta como venda nem como entrada; na planilha do distribuidor ela aparece em RETIRADAS.
            </div>
            {wRows.length === 0 ? (
              <div style={{ color: "var(--text-secondary)", textAlign: "center", padding: 20 }}>
                Busque um produto acima para adicionar à retirada.
              </div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th style={cellStyle}>Produto</th>
                      <th style={numCellStyle}>Qtd. retirada</th>
                      <th style={cellStyle}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {wRows.map(r => {
                      const qty = toQty(r.qty);
                      const after = previewWithdraw(r.product.stock, r.product.deposito_qty, qty);
                      const total = r.product.stock + r.product.deposito_qty;
                      return (
                        <tr key={r.product.id}>
                          <td style={cellStyle}>
                            {r.product.name}
                            <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                              Hoje: vitrine {r.product.stock} · depósito {r.product.deposito_qty}
                            </div>
                            <WillBe
                              stock={after.stock}
                              deposito={after.deposito}
                              error={after.ok ? undefined : `Só tem ${total} unidade(s) somando vitrine e depósito.`}
                            />
                          </td>
                          <td style={numCellStyle}>
                            <input
                              type="number"
                              min="0"
                              value={r.qty}
                              onChange={e => setWRows(prev => prev.map(x => x.product.id === r.product.id ? { ...x, qty: e.target.value } : x))}
                              style={numberFieldStyle}
                              onWheel={e => e.currentTarget.blur()}
                            />
                          </td>
                          <td style={{ ...cellStyle, textAlign: "center" }}>
                            <button onClick={() => setWRows(prev => prev.filter(x => x.product.id !== r.product.id))} style={{ background: "none", border: "none", color: "#dc2626", cursor: "pointer", fontSize: 18 }} title="Remover">✕</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
              <button
                onClick={saveWithdraw}
                disabled={saving || withdrawItems.length === 0 || withdrawInvalid}
                style={buttonStyle("#dc2626", saving || withdrawItems.length === 0 || withdrawInvalid)}
              >
                {saving ? "Salvando..." : "Registrar retirada"}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 16 }}>
          <div style={{ background: "#fff7ed", color: "#9a3412", border: "1px solid #fdba74", borderRadius: 8, padding: "12px 16px", fontWeight: 600 }}>
            ⚠️ Separe os pedidos pagos que ainda não foram entregues. Eles não entram na contagem.
          </div>

          <div style={{ ...cardStyle, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" }}>
            <select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} style={fieldStyle}>
              <option value="all">Todas as Categorias</option>
              {categories.map(c => <option key={c} value={c}>{c.toUpperCase()}</option>)}
            </select>
            <div style={{ fontSize: 14, color: "var(--text-secondary)" }}>
              {positives.length} a lançar no depósito
              {negatives.length > 0 && <span style={{ color: "#dc2626" }}> · {negatives.length} com falta (não aplicadas; use &ldquo;Registrar como retirada&rdquo; na linha)</span>}
            </div>
            <button onClick={applyDifferences} disabled={saving || positives.length === 0} style={buttonStyle("#059669", saving || positives.length === 0)}>
              {saving ? "Aplicando..." : "Aplicar diferenças"}
            </button>
          </div>

          <div style={{ ...cardStyle, overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={cellStyle}>Produto</th>
                  <th style={numCellStyle}>Vitrine</th>
                  <th style={numCellStyle}>Depósito</th>
                  <th style={numCellStyle}>No sistema</th>
                  <th style={numCellStyle}>Contei</th>
                  <th style={numCellStyle}>Diferença</th>
                </tr>
              </thead>
              <tbody>
                {listed.map(p => {
                  const diff = diffOf(p);
                  return (
                    <tr key={p.id}>
                      <td style={cellStyle}>{p.name}</td>
                      <td style={numCellStyle}>{p.stock}</td>
                      <td style={numCellStyle}>{p.deposito_qty}</td>
                      <td style={{ ...numCellStyle, fontWeight: 700 }}>{p.stock + p.deposito_qty}</td>
                      <td style={numCellStyle}>
                        <input
                          type="number"
                          min="0"
                          value={counts[p.id] ?? ""}
                          onChange={e => setCounts(prev => ({ ...prev, [p.id]: e.target.value }))}
                          style={numberFieldStyle}
                          onWheel={e => e.currentTarget.blur()}
                        />
                      </td>
                      <td style={{ ...numCellStyle, fontWeight: 700, color: diff === null || diff === 0 ? "var(--text-secondary)" : diff > 0 ? "#059669" : "#dc2626" }}>
                        {diff === null ? "—" : diff > 0 ? `+${diff}` : diff}
                        {diff !== null && diff < 0 && (
                          <div>
                            <button
                              onClick={() => registerAsWithdrawal(p)}
                              disabled={saving}
                              style={{ ...buttonStyle("#dc2626", saving), padding: "4px 8px", fontSize: 12, marginTop: 4 }}
                            >
                              Registrar como retirada
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default function EntradaPage() {
  return (
    <AuthGuard>
      <EntradaContent />
    </AuthGuard>
  );
}
