import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Edit3,
  History,
  RotateCcw,
  Search,
  Trash2,
  X,
  AlertTriangle,
  Wand2,
  Save,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { FLIPKART_CATEGORIES, getCategorySchema } from '../../shared/categories.ts';
import { ProductThumb } from '../ui/ProductThumb.tsx';
import type { ProductRecord, ProductVersionRecord } from '../../types/app.ts';

interface CatalogueViewProps {
  products: ProductRecord[];
  onRefresh: () => Promise<void>;
  initialEditProduct?: ProductRecord | null;
  onClearInitialEdit?: () => void;
}

export function CatalogueView({
  products,
  onRefresh,
  initialEditProduct,
  onClearInitialEdit,
}: CatalogueViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'updatedAt' | 'seoScore' | 'sku'>('updatedAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  // Bulk selection & actions
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkActionOpen, setBulkActionOpen] = useState<'none' | 'category' | 'keyword'>('none');
  const [bulkCategory, setBulkCategory] = useState(FLIPKART_CATEGORIES[0].id);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [busyMsg, setBusyMsg] = useState<string | null>(null);

  // Edit & Version History modals
  const [editing, setEditing] = useState<ProductRecord | null>(initialEditProduct || null);
  const [versionsFor, setVersionsFor] = useState<ProductRecord | null>(null);
  const [versions, setVersions] = useState<ProductVersionRecord[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        if (categoryFilter !== 'all' && p.categoryId !== categoryFilter) return false;
        if (statusFilter !== 'all' && p.qualityStatus !== statusFilter) return false;
        if (!q) return true;
        return (
          p.sku.toLowerCase().includes(q) ||
          p.productName.toLowerCase().includes(q) ||
          p.brand.toLowerCase().includes(q) ||
          (p.seoTitle || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const dir = sortDir === 'asc' ? 1 : -1;
        if (sortBy === 'seoScore') return (a.seoScore - b.seoScore) * dir;
        if (sortBy === 'sku') return a.sku.localeCompare(b.sku) * dir;
        return (new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()) * dir;
      });
  }, [products, search, categoryFilter, statusFilter, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const handleSort = (col: 'updatedAt' | 'seoScore' | 'sku') => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(col);
      setSortDir('desc');
    }
  };

  const handleDuplicate = async (id: number) => {
    setBusyMsg('Duplicating product...');
    try {
      await authFetch(`/api/products/${id}/duplicate`, { method: 'POST' });
      await onRefresh();
    } finally {
      setBusyMsg(null);
    }
  };

  const handleDelete = async (id: number) => {
    setBusyMsg('Deleting product...');
    try {
      await authFetch(`/api/products/${id}`, { method: 'DELETE' });
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      await onRefresh();
    } finally {
      setBusyMsg(null);
    }
  };

  const handleOpenVersions = async (product: ProductRecord) => {
    setVersionsFor(product);
    setLoadingVersions(true);
    try {
      const resp = await authFetch(`/api/products/${product.id}/versions`);
      const data = await resp.json();
      setVersions(data.versions || []);
    } finally {
      setLoadingVersions(false);
    }
  };

  const handleRestoreVersion = async (productId: number, versionId: number) => {
    setBusyMsg('Restoring snapshot...');
    try {
      const resp = await authFetch(`/api/products/${productId}/restore/${versionId}`, { method: 'POST' });
      if (resp.ok) {
        await onRefresh();
        const vResp = await authFetch(`/api/products/${productId}/versions`);
        const vData = await vResp.json();
        setVersions(vData.versions || []);
      }
    } finally {
      setBusyMsg(null);
    }
  };

  const handleBulkAction = async (
    action: 'set_category' | 'replace_keyword' | 'apply_safe_fixes' | 'set_export_status',
    payload?: Record<string, string>,
  ) => {
    if (selectedIds.length === 0) return;
    setBusyMsg(`Updating ${selectedIds.length} products...`);
    try {
      await authFetch('/api/products/bulk-update', {
        method: 'POST',
        body: JSON.stringify({ ids: selectedIds, action, payload }),
      });
      setBulkActionOpen('none');
      setFindText('');
      setReplaceText('');
      await onRefresh();
    } finally {
      setBusyMsg(null);
    }
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    setBusyMsg('Saving changes & creating new version...');
    try {
      const resp = await authFetch(`/api/products/${editing.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...editing,
          changeSummary: 'Edited in Product Catalogue',
        }),
      });
      if (resp.ok) {
        await onRefresh();
        setEditing(null);
        onClearInitialEdit?.();
      }
    } finally {
      setBusyMsg(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Product Catalogue
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Central PostgreSQL listing database with filtering, sorting, bulk editing, and full version history control.
          </p>
        </div>
        {busyMsg && <span className="text-xs font-medium text-blue-600 dark:text-blue-400">{busyMsg}</span>}
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-56">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by SKU, brand, product name, or SEO title..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
          >
            <option value="all">All Categories</option>
            {FLIPKART_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['all', 'PASS', 'WARNING', 'ERROR'] as const).map((st) => (
              <button
                key={st}
                onClick={() => {
                  setStatusFilter(st);
                  setPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === st
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {st === 'all' ? 'All Status' : st}
              </button>
            ))}
          </div>
        </div>

        {/* Bulk Actions Bar when rows selected */}
        {selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <span className="text-xs font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
              {selectedIds.length} SKU(s) selected
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => setBulkActionOpen(bulkActionOpen === 'category' ? 'none' : 'category')}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Bulk Map Category
              </button>
              <button
                onClick={() => setBulkActionOpen(bulkActionOpen === 'keyword' ? 'none' : 'keyword')}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Bulk Keyword Replace
              </button>
              <button
                onClick={() => void handleBulkAction('apply_safe_fixes')}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700"
              >
                <Wand2 className="w-3.5 h-3.5" />
                Apply Safe Quality Fixes
              </button>
              <button
                onClick={() => setSelectedIds([])}
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {bulkActionOpen === 'category' && selectedIds.length > 0 && (
          <div className="flex items-center gap-2 pt-2">
            <select
              value={bulkCategory}
              onChange={(e) => setBulkCategory(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {FLIPKART_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              onClick={() => void handleBulkAction('set_category', { categoryId: bulkCategory })}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900"
            >
              Apply Category
            </button>
          </div>
        )}

        {bulkActionOpen === 'keyword' && selectedIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <input
              value={findText}
              onChange={(e) => setFindText(e.target.value)}
              placeholder="Find keyword phrase..."
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              value={replaceText}
              onChange={(e) => setReplaceText(e.target.value)}
              placeholder="Replace with..."
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button
              onClick={() => void handleBulkAction('replace_keyword', { findText, replaceText })}
              disabled={!findText.trim()}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-40"
            >
              Replace Across Selected
            </button>
          </div>
        )}
      </div>

      {/* Main Data Grid */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-slate-500 dark:text-slate-400">
                <th className="py-3 pl-4 pr-2 w-8">
                  <input
                    type="checkbox"
                    checked={paged.length > 0 && paged.every((p) => selectedIds.includes(p.id))}
                    onChange={() => {
                      const ids = paged.map((p) => p.id);
                      const allIn = ids.every((id) => selectedIds.includes(id));
                      setSelectedIds(
                        allIn
                          ? selectedIds.filter((id) => !ids.includes(id))
                          : Array.from(new Set([...selectedIds, ...ids])),
                      );
                    }}
                    className="w-3.5 h-3.5 accent-blue-600 rounded"
                  />
                </th>
                <th className="py-3 px-3 font-medium cursor-pointer" onClick={() => handleSort('sku')}>
                  SKU & Listing {sortBy === 'sku' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                </th>
                <th className="py-3 px-3 font-medium">Category</th>
                <th className="py-3 px-3 font-medium text-right">Price (₹)</th>
                <th className="py-3 px-3 font-medium text-right cursor-pointer" onClick={() => handleSort('seoScore')}>
                  SEO Score {sortBy === 'seoScore' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                </th>
                <th className="py-3 px-3 font-medium">Quality</th>
                <th className="py-3 px-3 font-medium text-right cursor-pointer" onClick={() => handleSort('updatedAt')}>
                  Version / Updated
                </th>
                <th className="py-3 pl-3 pr-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {paged.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                  <td className="py-3 pl-4 pr-2">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(p.id)}
                      onChange={() =>
                        setSelectedIds((prev) =>
                          prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id],
                        )
                      }
                      className="w-3.5 h-3.5 accent-blue-600 rounded"
                    />
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <ProductThumb src={p.images?.[0]?.url} alt={p.productName} size="sm" />
                      <div className="min-w-0 max-w-sm">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {p.seoTitle || p.productName}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                          {p.sku} · {p.brand || 'Unbranded'} · {p.images?.length || 0} img
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {getCategorySchema(p.categoryId).name}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      ₹{p.sellingPrice || 0}
                    </div>
                    <div className="text-[11px] text-slate-400 line-through">₹{p.mrp || 0}</div>
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">
                    <span
                      className={
                        p.seoScore >= 80
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : p.seoScore >= 55
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-red-600 dark:text-red-400'
                      }
                    >
                      {p.seoScore}/100
                    </span>
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    {p.qualityStatus === 'PASS' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" /> PASS
                      </span>
                    ) : p.qualityStatus === 'ERROR' ? (
                      <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium">
                        <AlertTriangle className="w-3.5 h-3.5" /> ERROR
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                        <AlertTriangle className="w-3.5 h-3.5" /> WARNING
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-slate-500 whitespace-nowrap tabular-nums">
                    v{p.versionNumber} · {new Date(p.updatedAt).toLocaleDateString()}
                  </td>
                  <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        onClick={() => setEditing(p)}
                        className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                        title="Edit Listing"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => void handleOpenVersions(p)}
                        className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                        title="Version History"
                      >
                        <History className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => void handleDuplicate(p.id)}
                        className="p-1.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                        title="Duplicate Product"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => void handleDelete(p.id)}
                        className="p-1.5 rounded hover:bg-red-100 dark:hover:bg-red-950/60 text-slate-500 hover:text-red-600"
                        title="Delete Product"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {paged.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    No products match the active search or filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">
            Showing {filtered.length === 0 ? 0 : (page - 1) * pageSize + 1}–
            {Math.min(page * pageSize, filtered.length)} of {filtered.length} SKUs
          </span>
          <div className="flex items-center gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
            >
              Previous
            </button>
            <span className="font-mono tabular-nums">
              {page} / {totalPages}
            </span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Full Listing Editor Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Edit Listing — {editing.sku}
                </h2>
                <p className="text-xs text-slate-500">
                  Saving creates version v{editing.versionNumber + 1} automatically and recalculates SEO & Quality scores.
                </p>
              </div>
              <button
                onClick={() => {
                  setEditing(null);
                  onClearInitialEdit?.();
                }}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-sm">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">SKU</label>
                  <input
                    value={editing.sku}
                    onChange={(e) => setEditing({ ...editing, sku: e.target.value })}
                    className="w-full px-3 py-1.5 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Brand</label>
                  <input
                    value={editing.brand}
                    onChange={(e) => setEditing({ ...editing, brand: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Category</label>
                  <select
                    value={editing.categoryId}
                    onChange={(e) => setEditing({ ...editing, categoryId: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {FLIPKART_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">SEO Title</label>
                <input
                  value={editing.seoTitle || ''}
                  onChange={(e) => setEditing({ ...editing, seoTitle: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Product Description</label>
                <textarea
                  rows={4}
                  value={editing.description || ''}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Key Features (One per line)
                </label>
                <textarea
                  rows={4}
                  value={(editing.keyFeatures || []).join('\n')}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      keyFeatures: e.target.value.split('\n').filter((line) => line.trim().length > 0),
                    })
                  }
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">MRP (₹)</label>
                  <input
                    type="number"
                    value={editing.mrp || 0}
                    onChange={(e) => setEditing({ ...editing, mrp: Number(e.target.value) })}
                    className="w-full px-3 py-1.5 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Selling Price (₹)</label>
                  <input
                    type="number"
                    value={editing.sellingPrice || 0}
                    onChange={(e) => setEditing({ ...editing, sellingPrice: Number(e.target.value) })}
                    className="w-full px-3 py-1.5 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Generic Name</label>
                  <input
                    value={editing.genericName || ''}
                    onChange={(e) => setEditing({ ...editing, genericName: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Net Quantity</label>
                  <input
                    value={editing.netQuantity || ''}
                    onChange={(e) => setEditing({ ...editing, netQuantity: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-500 mb-1">Sales Package Contents</label>
                  <input
                    value={editing.packageContents || ''}
                    onChange={(e) => setEditing({ ...editing, packageContents: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-slate-500 mb-1">Manufacturer Details</label>
                  <input
                    value={editing.manufacturerDetails || ''}
                    onChange={(e) => setEditing({ ...editing, manufacturerDetails: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              {/* Category Specs */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Category Attributes ({getCategorySchema(editing.categoryId).name})
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {getCategorySchema(editing.categoryId).attributes.map((attr) => (
                    <div key={attr.key}>
                      <label className="block text-xs text-slate-500 mb-1">
                        {attr.label} {attr.mandatory ? '*' : ''}
                      </label>
                      <input
                        value={editing.specifications?.[attr.key] || ''}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            specifications: {
                              ...(editing.specifications || {}),
                              [attr.key]: e.target.value,
                            },
                          })
                        }
                        className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
              <button
                onClick={() => {
                  setEditing(null);
                  onClearInitialEdit?.();
                }}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleSaveEdit()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700"
              >
                <Save className="w-3.5 h-3.5" />
                Save New Version
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Version History & Restore Modal */}
      {versionsFor && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Listing Version History — {versionsFor.sku}
                </h2>
                <p className="text-xs text-slate-500">
                  Restore any previous listing snapshot safely without losing your audit trail.
                </p>
              </div>
              <button
                onClick={() => setVersionsFor(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
              {loadingVersions ? (
                <div className="py-10 text-center text-xs text-slate-400">Loading versions...</div>
              ) : versions.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">No saved snapshots yet.</div>
              ) : (
                versions.map((ver) => (
                  <div key={ver.id} className="py-3.5 flex items-start justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          v{ver.versionNumber}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {ver.changeSummary}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono text-blue-600 dark:text-blue-400">
                          SEO {ver.seoScore ?? 0}/100
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        Title: {String(ver.snapshotJson?.seoTitle || '—')}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {new Date(ver.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <button
                      onClick={() => void handleRestoreVersion(versionsFor.id, ver.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Restore
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
