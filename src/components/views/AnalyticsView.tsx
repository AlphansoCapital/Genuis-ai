import { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { getCategorySchema } from '../../shared/categories.ts';
import {
  calculateMarketplaceProfit,
  parseWeightToGrams,
  type ShippingZone,
} from '../../shared/profitCalculator.ts';
import type { MarketplaceId } from '../../shared/marketplace.ts';
import type { ActivityLogRecord, ProductRecord } from '../../types/app.ts';

interface AnalyticsViewProps {
  marketplace?: MarketplaceId;
  products: ProductRecord[];
  activityLogs: ActivityLogRecord[];
  aiUsage: {
    totalTokensUsed: number;
    quota: number;
    estimatedCostUsd: string;
  };
}

export function AnalyticsView({
  marketplace = 'flipkart',
  products,
  activityLogs,
  aiUsage,
}: AnalyticsViewProps) {
  const [shippingZone, setShippingZone] = useState<ShippingZone>('national');
  const [assumedCogsPct, setAssumedCogsPct] = useState<number>(38);
  const [econMode, setEconMode] = useState<'compare' | 'flipkart' | 'amazon'>(() =>
    marketplace === 'amazon' ? 'amazon' : 'compare',
  );

  const profitRows = useMemo(() => {
    return products.map((p) => {
      const sp = Number(p.sellingPrice) || 0;
      const estCost = Math.round((sp * assumedCogsPct) / 100);
      const base = {
        sellingPrice: sp,
        mrp: Number(p.mrp) || sp,
        unitCost: estCost,
        categoryId: p.categoryId,
        weightGrams: parseWeightToGrams(p.weight),
        shippingZone,
      };
      const fk = calculateMarketplaceProfit({ ...base, marketplace: 'flipkart' });
      const amz = calculateMarketplaceProfit({ ...base, marketplace: 'amazon' });
      const active = econMode === 'amazon' ? amz : fk;
      return { product: p, fk, amz, calc: active };
    });
  }, [products, shippingZone, assumedCogsPct, econMode]);
  const categoryStats = useMemo(() => {
    const map = new Map<string, { name: string; count: number; seoSum: number; qualSum: number }>();
    for (const p of products) {
      const schema = getCategorySchema(p.categoryId);
      const curr = map.get(schema.id) || { name: schema.name, count: 0, seoSum: 0, qualSum: 0 };
      curr.count += 1;
      curr.seoSum += p.seoScore;
      curr.qualSum += p.qualityScore;
      map.set(schema.id, curr);
    }
    return Array.from(map.values()).map((c) => ({
      name: c.name.length > 18 ? `${c.name.slice(0, 16)}…` : c.name,
      fullName: c.name,
      count: c.count,
      avgSeo: Math.round(c.seoSum / c.count),
      avgQuality: Math.round(c.qualSum / c.count),
    }));
  }, [products]);

  const readinessPie = useMemo(() => {
    return [
      { name: 'PASS', value: products.filter((p) => p.qualityStatus === 'PASS').length, color: '#16a34a' },
      { name: 'WARNING', value: products.filter((p) => p.qualityStatus === 'WARNING').length, color: '#d97706' },
      { name: 'ERROR', value: products.filter((p) => p.qualityStatus === 'ERROR').length, color: '#dc2626' },
    ].filter((x) => x.value > 0);
  }, [products]);

  const aiEvents = useMemo(() => {
    return activityLogs.filter((l) => l.promptTokens + l.completionTokens > 0);
  }, [activityLogs]);

  const quotaPct = Math.min(100, Math.round((aiUsage.totalTokensUsed / Math.max(1, aiUsage.quota)) * 100));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Catalogue Analytics & AI Usage Telemetry
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Measure category-wise listing completeness, SEO quality benchmarks, and actual Gemini AI token usage and cost estimates.
        </p>
      </div>

      {/* Token & Cost Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5">
          <div className="text-xs text-slate-500">Total AI Tokens Consumed</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50 mt-1">
            {aiUsage.totalTokensUsed.toLocaleString()}
          </div>
          <div className="mt-2 w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div className="h-full bg-blue-600" style={{ width: `${quotaPct}%` }} />
          </div>
          <div className="text-[11px] text-slate-400 font-mono mt-1">
            {quotaPct}% of {aiUsage.quota.toLocaleString()} workspace quota
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">Estimated AI API Cost (USD)</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50 mt-1">
            ${aiUsage.estimatedCostUsd}
          </div>
          <div className="text-xs text-slate-500 mt-1">Computed from real token metadata</div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">AI Operations Logged</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50 mt-1">
            {aiEvents.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">Vision, Generation, SEO, Copilot & Bulk</div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Category-Wise Average SEO vs. Quality Completeness
          </h2>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryStats} margin={{ top: 8, right: 12, left: -16, bottom: 4 }}>
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} tickLine={false} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: 'none',
                    borderRadius: '8px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="avgSeo" name="Avg SEO Score" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={32} />
                <Bar dataKey="avgQuality" name="Avg Quality Score" fill="#16a34a" radius={[4, 4, 0, 0]} maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
            Listing Export Readiness
          </h2>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={readinessPie} dataKey="value" nameKey="name" innerRadius={50} outerRadius={78} paddingAngle={3}>
                  {readinessPie.map((entry, idx) => (
                    <Cell key={idx} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex items-center justify-center gap-4 text-xs mt-2">
            {readinessPie.map((item) => (
              <span key={item.name} className="font-medium text-slate-700 dark:text-slate-300 font-mono">
                {item.name}: {item.value}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Dual-Marketplace Catalogue Margin & Net Settlement Matrix */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Flipkart vs. Amazon India Unit Economics &amp; Settlement Simulator
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Reference fee slabs (category referral + closing + {shippingZone} shipping + 18% GST on fees). Compare per-SKU net settlement across Flipkart and Amazon Easy Ship.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
              {(
                [
                  ['compare', 'Compare Both'],
                  ['flipkart', 'Flipkart'],
                  ['amazon', 'Amazon.in'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setEconMode(m)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    econMode === m
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
              <span>COGS:</span>
              <input
                type="range"
                min={15}
                max={75}
                value={assumedCogsPct}
                onChange={(e) => setAssumedCogsPct(Number(e.target.value))}
                className="w-20 accent-blue-600"
              />
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums w-9">
                {assumedCogsPct}%
              </span>
            </label>
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
              {(['local', 'zonal', 'national'] as const).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setShippingZone(z)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                    shippingZone === z
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {z}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          {econMode === 'compare' ? (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-4 font-medium">SKU</th>
                  <th className="py-2 pr-4 font-medium text-right">Price</th>
                  <th className="py-2 pr-4 font-medium text-right">Flipkart Fees</th>
                  <th className="py-2 pr-4 font-medium text-right">Flipkart Net</th>
                  <th className="py-2 pr-4 font-medium text-right">Amazon Fees</th>
                  <th className="py-2 pr-4 font-medium text-right">Amazon Net</th>
                  <th className="py-2 font-medium text-right">Higher Yield</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {profitRows.map(({ product: p, fk, amz }) => {
                  const diff = amz.netProfit - fk.netProfit;
                  const winner = Math.abs(diff) < 1 ? 'Tie' : diff > 0 ? 'Amazon.in' : 'Flipkart';
                  return (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-4">
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">{p.sku}</div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[200px]">{p.productName}</div>
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                        ₹{fk.sellingPrice.toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        ₹{fk.totalMarketplaceFees.toFixed(0)} ({fk.commissionRatePct}%)
                      </td>
                      <td
                        className={`py-2.5 pr-4 text-right font-mono tabular-nums font-semibold ${
                          fk.health === 'healthy'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : fk.health === 'tight'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {fk.netProfit >= 0 ? '+' : ''}₹{fk.netProfit.toFixed(0)} ({fk.netMarginPct}%)
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        ₹{amz.totalMarketplaceFees.toFixed(0)} ({amz.commissionRatePct}%)
                      </td>
                      <td
                        className={`py-2.5 pr-4 text-right font-mono tabular-nums font-semibold ${
                          amz.health === 'healthy'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : amz.health === 'tight'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {amz.netProfit >= 0 ? '+' : ''}₹{amz.netProfit.toFixed(0)} ({amz.netMarginPct}%)
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {winner}
                        {winner !== 'Tie' ? ` (+₹${Math.abs(diff).toFixed(0)})` : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-4 font-medium">SKU</th>
                  <th className="py-2 pr-4 font-medium text-right">Selling Price</th>
                  <th className="py-2 pr-4 font-medium text-right">Est. Fees + GST</th>
                  <th className="py-2 pr-4 font-medium text-right">Bank Settlement</th>
                  <th className="py-2 pr-4 font-medium text-right">Est. Net Profit</th>
                  <th className="py-2 pr-4 font-medium text-right">Margin</th>
                  <th className="py-2 font-medium text-right">Break-Even</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {profitRows.map(({ product: p, calc }) => (
                  <tr key={p.id}>
                    <td className="py-2.5 pr-4">
                      <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">{p.sku}</div>
                      <div className="text-[11px] text-slate-500 truncate max-w-[220px]">{p.productName}</div>
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                      ₹{calc.sellingPrice.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      ₹{calc.totalMarketplaceFees.toFixed(0)} ({calc.commissionRatePct}%)
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      ₹{calc.estimatedSettlement.toFixed(0)}
                    </td>
                    <td
                      className={`py-2.5 pr-4 text-right font-mono tabular-nums font-semibold ${
                        calc.health === 'healthy'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : calc.health === 'tight'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {calc.netProfit >= 0 ? '+' : ''}₹{calc.netProfit.toFixed(0)}
                    </td>
                    <td
                      className={`py-2.5 pr-4 text-right font-mono tabular-nums font-semibold ${
                        calc.health === 'healthy'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : calc.health === 'tight'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {calc.netMarginPct}%
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      ₹{calc.breakEvenPrice.toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Token Audit Log */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">AI Token Usage &amp; Cost Ledger</h2>
        {aiEvents.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-4 font-medium">Operation</th>
                  <th className="py-2 pr-4 font-medium">Target</th>
                  <th className="py-2 pr-4 font-medium">Model</th>
                  <th className="py-2 pr-4 font-medium text-right">Prompt</th>
                  <th className="py-2 pr-4 font-medium text-right">Output</th>
                  <th className="py-2 font-medium text-right">Est. Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {aiEvents.map((ev) => (
                  <tr key={ev.id}>
                    <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">{ev.action}</td>
                    <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-400 truncate max-w-xs">{ev.entityName}</td>
                    <td className="py-2.5 pr-4 font-mono text-slate-500">{ev.aiModel}</td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{ev.promptTokens.toLocaleString()}</td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{ev.completionTokens.toLocaleString()}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">${ev.estimatedCostUsd}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            Run any AI Listing Generation, Vision Analysis, SEO Optimization, or Keyword Research request to record live token usage.
          </p>
        )}
      </div>
    </div>
  );
}
