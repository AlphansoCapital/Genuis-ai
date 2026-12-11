import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Edit3,
  Wand2,
  XCircle,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { downloadCsvText } from '../../lib/utils.ts';
import { generateValidationErrorReportCsv } from '../../shared/flipkartExport.ts';
import { evaluateListingQuality } from '../../shared/seoEngine.ts';
import { getCategorySchema } from '../../shared/categories.ts';
import type { MarketplaceId } from '../../shared/marketplace.ts';
import type { ProductRecord } from '../../types/app.ts';

interface QualityCheckerViewProps {
  marketplace?: MarketplaceId;
  products: ProductRecord[];
  onRefresh: () => Promise<void>;
  onOpenEdit: (product: ProductRecord) => void;
}

export function QualityCheckerView({
  marketplace = 'flipkart',
  products,
  onRefresh,
  onOpenEdit,
}: QualityCheckerViewProps) {
  const isAmazon = marketplace === 'amazon';
  const [filter, setFilter] = useState<'ALL' | 'ERROR' | 'WARNING' | 'PASS'>('ALL');
  const [fixingId, setFixingId] = useState<number | 'all' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const audited = useMemo(() => {
    return products.map((p) => ({
      product: p,
      report: evaluateListingQuality(p, marketplace),
    }));
  }, [products, marketplace]);

  const counts = useMemo(
    () => ({
      pass: audited.filter((a) => a.report.status === 'PASS').length,
      warning: audited.filter((a) => a.report.status === 'WARNING').length,
      error: audited.filter((a) => a.report.status === 'ERROR').length,
    }),
    [audited],
  );

  const visible = useMemo(() => {
    if (filter === 'ALL') return audited;
    return audited.filter((a) => a.report.status === filter);
  }, [audited, filter]);

  const handleApplySafeFix = async (ids: number[], label: string) => {
    if (ids.length === 0) return;
    setFixingId(ids.length === 1 ? ids[0] : 'all');
    setNotice(null);
    try {
      const resp = await authFetch('/api/products/bulk-update', {
        method: 'POST',
        body: JSON.stringify({ ids, action: 'apply_safe_fixes' }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Safe fix failed');
      await onRefresh();
      setNotice(`Applied deterministic safe fixes to ${data.updatedCount} listing(s) (${label}).`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Fix failed');
    } finally {
      setFixingId(null);
    }
  };

  const handleDownloadFullReport = () => {
    const csv = generateValidationErrorReportCsv(products);
    downloadCsvText(csv, `listing-genius-quality-report-${Date.now()}.csv`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Listing Quality Checker ({isAmazon ? 'Amazon India' : 'Flipkart'})
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Pre-export compliance audit inspecting mandatory attributes, pricing logic, keyword stuffing, image links, and{' '}
            {isAmazon ? 'Amazon Seller Central (200-char title & policy)' : 'Flipkart Seller Hub'} policy risks.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleDownloadFullReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Download Error Report (.csv)
          </button>
          <button
            onClick={() =>
              void handleApplySafeFix(
                audited.filter((a) => a.report.findings.some((f) => f.autoFixable)).map((a) => a.product.id),
                'All Fixable SKUs',
              )
            }
            disabled={fixingId !== null}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Wand2 className="w-3.5 h-3.5" />
            {fixingId === 'all' ? 'Applying Safe Fixes...' : 'Apply Safe Fixes Across Catalogue'}
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {/* Status Filter Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-6 text-sm">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
            <CheckCircle2 className="w-4 h-4" /> {counts.pass} PASS — Ready for export
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
            <AlertTriangle className="w-4 h-4" /> {counts.warning} WARNING — Improvements recommended
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-red-600 dark:text-red-400 tabular-nums">
            <XCircle className="w-4 h-4" /> {counts.error} ERROR — Must correct before export
          </span>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {(['ALL', 'ERROR', 'WARNING', 'PASS'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === tab
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {/* Per-SKU Inspection Cards */}
      <div className="space-y-4">
        {visible.map(({ product, report }) => {
          const autoFixableCount = report.findings.filter((f) => f.autoFixable).length;
          return (
            <div
              key={product.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span
                      className={`font-bold ${
                        report.status === 'PASS'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : report.status === 'ERROR'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {report.status}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {product.sku}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {product.productName}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                    {getCategorySchema(product.categoryId).name} · Quality Score {report.score}/100 ·{' '}
                    {report.errorCount} error(s) · {report.warningCount} warning(s)
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {autoFixableCount > 0 && (
                    <button
                      onClick={() => void handleApplySafeFix([product.id], product.sku)}
                      disabled={fixingId === product.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      {fixingId === product.id ? 'Fixing...' : `Auto-Fix ${autoFixableCount} Safe Issue(s)`}
                    </button>
                  )}
                  <button
                    onClick={() => onOpenEdit(product)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit Listing
                  </button>
                </div>
              </div>

              {report.findings.length > 0 ? (
                <div className="border-t border-slate-100 dark:border-slate-800 pt-3 divide-y divide-slate-100 dark:divide-slate-800/60">
                  {report.findings.map((f, idx) => (
                    <div key={idx} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-semibold w-16 shrink-0 ${
                            f.severity === 'ERROR'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {f.severity}
                        </span>
                        <span className="font-mono text-slate-400">{f.field}</span>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="text-slate-700 dark:text-slate-300">{f.message}</span>
                      </div>
                      {f.suggestedValue && (
                        <span className="text-[11px] font-mono text-blue-700 dark:text-blue-400">
                          Suggested: {f.suggestedValue}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-emerald-700 dark:text-emerald-400 pt-1">
                  All mandatory fields, category attributes, pricing checks, image URLs, and copy rules passed.
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
