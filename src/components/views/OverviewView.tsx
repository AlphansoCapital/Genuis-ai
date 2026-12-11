import { useMemo } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import {
  ArrowRight,
  Layers,
  Sparkles,
  Download,
  AlertTriangle,
  CheckCircle2,
  Wrench,
} from 'lucide-react';
import { getCategorySchema } from '../../shared/categories.ts';
import { ProductThumb } from '../ui/ProductThumb.tsx';
import type {
  ActivityLogRecord,
  BulkJobRecord,
  NavSectionId,
  ProductRecord,
} from '../../types/app.ts';

interface OverviewViewProps {
  products: ProductRecord[];
  bulkJobs: BulkJobRecord[];
  activityLogs: ActivityLogRecord[];
  onNavigate: (tab: NavSectionId) => void;
  onInspectProduct: (product: ProductRecord) => void;
  onAutoFixAll?: () => Promise<void>;
  fixingAll?: boolean;
}

export function OverviewView({
  products,
  bulkJobs,
  activityLogs,
  onNavigate,
  onInspectProduct,
  onAutoFixAll,
  fixingAll = false,
}: OverviewViewProps) {
  const metrics = useMemo(() => {
    const total = products.length;
    const drafts = products.filter((p) => p.exportStatus === 'draft').length;
    const ready = products.filter((p) => p.exportStatus === 'ready' || p.qualityStatus === 'PASS').length;
    const needsFix = products.filter(
      (p) => p.qualityStatus === 'ERROR' || p.exportStatus === 'needs_correction',
    ).length;
    const avgSeo = total > 0 ? Math.round(products.reduce((s, p) => s + (p.seoScore || 0), 0) / total) : 0;
    const avgQuality =
      total > 0 ? Math.round(products.reduce((s, p) => s + (p.qualityScore || 0), 0) / total) : 0;
    return { total, drafts, ready, needsFix, avgSeo, avgQuality };
  }, [products]);

  const seoChartData = useMemo(() => {
    return products.slice(0, 8).map((p) => ({
      sku: p.sku,
      seoScore: p.seoScore,
      qualityScore: p.qualityScore,
      status: p.qualityStatus,
    }));
  }, [products]);

  const topKeywords = useMemo(() => {
    const freq = new Map<string, { term: string; count: number; avgScore: number }>();
    for (const p of products) {
      const kws = [
        ...(p.keywords?.primary || []),
        ...(p.keywords?.highIntent || []),
      ];
      for (const raw of kws) {
        const key = raw.trim().toLowerCase();
        if (!key) continue;
        const curr = freq.get(key);
        if (curr) {
          curr.count += 1;
          curr.avgScore = Math.round((curr.avgScore + p.seoScore) / 2);
        } else {
          freq.set(key, { term: raw.trim(), count: 1, avgScore: p.seoScore });
        }
      }
    }
    return Array.from(freq.values())
      .sort((a, b) => b.avgScore - a.avgScore || b.count - a.count)
      .slice(0, 8);
  }, [products]);

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Seller Command Overview
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Track Flipkart catalogue readiness, deterministic SEO health, bulk batch pipelines, and recent optimization activity.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => onNavigate('bulk')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Layers className="w-4 h-4" />
            Bulk Upload
          </button>
          <button
            onClick={() => onNavigate('generator')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-4 h-4" />
            New AI Listing
          </button>
        </div>
      </div>

      {/* 6 Core KPI Strip (Flat single-elevation surface with hairline dividers) */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Products Processed</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-50 mt-1.5 font-mono tabular-nums">
            {metrics.total}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Active SKUs in DB</div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Ready to Export</div>
          <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1.5 font-mono tabular-nums">
            {metrics.ready}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Pass QC criteria</div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Draft Listings</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-50 mt-1.5 font-mono tabular-nums">
            {metrics.drafts}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Pending review</div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Requires Correction</div>
          <div className="text-2xl font-bold text-red-600 dark:text-red-400 mt-1.5 font-mono tabular-nums">
            {metrics.needsFix}
          </div>
          <button
            onClick={() => onNavigate('quality_checker')}
            className="text-xs text-blue-600 dark:text-blue-400 hover:underline mt-1"
          >
            Inspect errors
          </button>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Average SEO Score</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-50 mt-1.5 font-mono tabular-nums">
            {metrics.avgSeo}
            <span className="text-sm font-normal text-slate-400">/100</span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">6-factor rubric</div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Avg Quality Score</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-50 mt-1.5 font-mono tabular-nums">
            {metrics.avgQuality}
            <span className="text-sm font-normal text-slate-400">/100</span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Compliance audit</div>
        </div>
      </div>

      {/* Launch Readiness Action Strip */}
      {metrics.total > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {metrics.needsFix > 0
                  ? `${metrics.needsFix} SKU${metrics.needsFix > 1 ? 's' : ''} blocked from Flipkart export — fixable in one click`
                  : `${metrics.ready} of ${metrics.total} listings pass Flipkart compliance checks`}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {metrics.needsFix > 0
                  ? 'Run deterministic safe auto-fixes for missing Generic Name, Origin, Net Quantity, Pricing, and Title caps.'
                  : 'Catalogue health is clear. Jump straight into Flipkart CSV/XLSX template export.'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {metrics.needsFix > 0 && onAutoFixAll && (
              <button
                type="button"
                onClick={() => void onAutoFixAll()}
                disabled={fixingAll}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Wrench className="w-3.5 h-3.5" />
                {fixingAll ? 'Applying Safe Fixes...' : 'Auto-Fix All Safe Issues'}
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('flipkart_export')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export Flipkart Sheet
            </button>
          </div>
        </div>
      )}

      {/* Main Analytics Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* SEO Score by SKU Chart */}
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Listing SEO Score by SKU
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Deterministic title, keyword, description, attribute, and compliance score out of 100
              </p>
            </div>
            <button
              onClick={() => onNavigate('seo_optimizer')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              Open SEO Optimizer
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-64 w-full">
            {seoChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={seoChartData} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
                  <XAxis
                    dataKey="sku"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={{ stroke: '#e2e8f0' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: 'none',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="seoScore"
                    name="SEO Score"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={44}
                    className="cursor-pointer"
                    onClick={(data) => {
                      const sku = (data as unknown as { sku?: string })?.sku;
                      const match = products.find((p) => p.sku === sku);
                      if (match) onInspectProduct(match);
                    }}
                  >
                    {seoChartData.map((entry, idx) => (
                      <Cell
                        key={idx}
                        fill={
                          entry.seoScore >= 80
                            ? '#16a34a'
                            : entry.seoScore >= 55
                              ? '#2563eb'
                              : '#dc2626'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-slate-400">
                Create your first product listing to visualize SEO scores.
              </div>
            )}
          </div>
        </div>

        {/* Top Performing Keywords & Bulk Status */}
        <div className="xl:col-span-5 space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Top Catalogue Target Keywords
              </h2>
              <button
                onClick={() => onNavigate('keywords')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                Research More
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {topKeywords.length > 0 ? (
                topKeywords.map((kw, i) => (
                  <div key={i} className="py-2 flex items-center justify-between text-xs gap-3">
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {kw.term}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0">
                      {kw.count} SKU · Avg SEO {kw.avgScore}
                    </span>
                  </div>
                ))
              ) : (
                <p className="text-xs text-slate-500 py-4">No target keywords indexed yet.</p>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Bulk Processing Status
              </h2>
              <button
                onClick={() => onNavigate('flipkart_export')}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                <Download className="w-3.5 h-3.5" />
                Export Center
              </button>
            </div>
            {bulkJobs.length > 0 ? (
              <div className="space-y-2.5">
                {bulkJobs.slice(0, 3).map((job) => (
                  <div
                    key={job.id}
                    className="flex items-center justify-between gap-3 py-2 border-b last:border-b-0 border-slate-100 dark:border-slate-800 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {job.filename}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                        {job.successRows}/{job.totalRows} succeeded · {job.failedRows} failed
                      </div>
                    </div>
                    <span
                      className={`font-medium whitespace-nowrap shrink-0 ${
                        job.failedRows === 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {job.status === 'completed' ? 'Completed' : 'Partial'}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-slate-500 dark:text-slate-400 py-2 flex items-center justify-between gap-2">
                <span>No bulk spreadsheets processed yet.</span>
                <button
                  onClick={() => onNavigate('bulk')}
                  className="text-blue-600 dark:text-blue-400 font-medium hover:underline whitespace-nowrap shrink-0"
                >
                  Run Bulk Batch
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Split: Catalogue Snapshot + Recent Activity */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Listings Requiring Attention or Ready for Upload
            </h2>
            <button
              onClick={() => onNavigate('catalogue')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              View All ({products.length})
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">Product</th>
                  <th className="py-2 pr-3 font-medium">Category</th>
                  <th className="py-2 pr-3 font-medium text-right">SEO</th>
                  <th className="py-2 font-medium text-right">QC Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {products.slice(0, 6).map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => onInspectProduct(p)}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <ProductThumb src={p.images?.[0]?.url} alt={p.productName} size="sm" />
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-xs">
                            {p.productName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                            {p.sku} · {p.brand || 'Unbranded'} · v{p.versionNumber}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {getCategorySchema(p.categoryId).name}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {p.seoScore}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Recent Activity Feed */}
        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Recent Workspace Activity
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto pr-1">
            {activityLogs.slice(0, 10).map((log) => (
              <div key={log.id} className="py-2.5 space-y-0.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-900 dark:text-slate-100">{log.action}</span>
                  <span className="text-[11px] text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0">
                    {new Date(log.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 truncate">
                  {log.entityName}
                  {log.details ? ` — ${log.details}` : ''}
                </div>
                {log.promptTokens + log.completionTokens > 0 && (
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                    {(log.promptTokens + log.completionTokens).toLocaleString()} tokens · est. ${log.estimatedCostUsd}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
