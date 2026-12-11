import { useState } from 'react';
import { Check, Plus, Search, Sparkles } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { FLIPKART_CATEGORIES } from '../../shared/categories.ts';
import { buildAmazonBackendSearchTerms, type MarketplaceId } from '../../shared/marketplace.ts';
import type { ProductRecord } from '../../types/app.ts';

interface KeywordResearchViewProps {
  marketplace?: MarketplaceId;
  products: ProductRecord[];
  onRefresh: () => Promise<void>;
}

interface KeywordResearchResult {
  primary: string[];
  secondary: string[];
  longTail: string[];
  highIntent: string[];
  synonyms: string[];
  categoryTerms: string[];
  clusters: Array<{
    clusterName: string;
    intent: string;
    estimatedOpportunity: string;
    keywords: string[];
    titleUsageTip: string;
  }>;
}

export function KeywordResearchView({
  marketplace = 'flipkart',
  products,
  onRefresh,
}: KeywordResearchViewProps) {
  const isAmazon = marketplace === 'amazon';
  const [query, setQuery] = useState('makeup blender sponge and velvet powder puff');
  const [categoryId, setCategoryId] = useState('cosmetic_puffs_sponges');
  const [targetProductId, setTargetProductId] = useState(products[0] ? String(products[0].id) : '');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<KeywordResearchResult | null>(null);
  const [injecting, setInjecting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedProduct = products.find((p) => String(p.id) === targetProductId) || null;

  const handleResearch = async () => {
    if (!query.trim()) return;
    setLoading(true);
    setNotice(null);
    try {
      const resp = await authFetch('/api/ai/keyword-research', {
        method: 'POST',
        body: JSON.stringify({
          marketplace,
          query: query.trim(),
          categoryId,
          existingListingText: selectedProduct
            ? `${selectedProduct.seoTitle || ''} ${selectedProduct.description || ''}`
            : '',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Keyword research failed');
      setResult(data.research);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Research failed');
    } finally {
      setLoading(false);
    }
  };

  const handleInjectIntoProduct = async () => {
    if (!result || !selectedProduct) return;
    setInjecting(true);
    setNotice(null);
    try {
      const merge = (a: string[] = [], b: string[] = []) =>
        Array.from(new Set([...a, ...b].map((s) => s.trim()).filter(Boolean)));
      const nextKeywords = {
        primary: merge(selectedProduct.keywords?.primary, result.primary),
        secondary: merge(selectedProduct.keywords?.secondary, result.secondary),
        longTail: merge(selectedProduct.keywords?.longTail, result.longTail),
        highIntent: merge(selectedProduct.keywords?.highIntent, result.highIntent),
        synonyms: merge(selectedProduct.keywords?.synonyms, result.synonyms),
        categoryTerms: merge(selectedProduct.keywords?.categoryTerms, result.categoryTerms),
      };
      const resp = await authFetch(`/api/products/${selectedProduct.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          keywords: nextKeywords,
          changeSummary: `Merged researched keywords for "${query.trim()}"`,
        }),
      });
      if (!resp.ok) throw new Error('Failed to inject keywords');
      await onRefresh();
      setNotice(`Injected researched keyword clusters into SKU ${selectedProduct.sku} and recalculated SEO score.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Injection failed');
    } finally {
      setInjecting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Keyword Research &amp; Semantic Clustering ({isAmazon ? 'Amazon India' : 'Flipkart'})
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Discover high-intent {isAmazon ? 'Amazon.in (A9/Cosmo)' : 'Flipkart India'} search terms, long-tail modifiers, and shopper intent clusters.
        </p>
      </div>

      {/* Transparency Notice */}
      <div className="px-4 py-3 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
        <strong className="text-slate-900 dark:text-slate-100">Data Transparency:</strong> Opportunity tiers and intent
        clusters below are AI-estimated recommendations based on Indian e-commerce search patterns—not proprietary{' '}
        {isAmazon ? 'Amazon' : 'Flipkart'} internal search volume or ranking telemetry.
      </div>

      {/* Query Panel */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Seed Product or Search Phrase
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleResearch()}
                placeholder="e.g. revolving stainless steel spice rack 12 jar"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              {isAmazon ? 'Amazon.in / Product Category' : 'Flipkart Category'}
            </label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {FLIPKART_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Compare / Inject SKU
            </label>
            <select
              value={targetProductId}
              onChange={(e) => setTargetProductId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2 flex items-end">
            <button
              onClick={() => void handleResearch()}
              disabled={loading || !query.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4" />
              {loading ? 'Analyzing...' : 'Research'}
            </button>
          </div>
        </div>
      </div>

      {notice && (
        <div className="px-4 py-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {result && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Keyword Clusters & Intent Analysis (AI-Estimated)
            </h2>
            {selectedProduct && (
              <button
                onClick={() => void handleInjectIntoProduct()}
                disabled={injecting}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                {injecting ? 'Injecting...' : `Merge All Keywords into ${selectedProduct.sku}`}
              </button>
            )}
          </div>

          {isAmazon && (() => {
            const packed = buildAmazonBackendSearchTerms([
              result.primary,
              result.highIntent,
              result.longTail,
              result.secondary,
              result.synonyms,
              result.categoryTerms,
            ]);
            return (
              <div className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900/60 rounded-xl p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Ready-to-Paste Amazon Backend Search Terms (<span className="font-mono font-normal">generic_keywords</span>)
                  </span>
                  <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    {packed.byteLength} / 250 bytes ({packed.wordCount} deduplicated words)
                  </span>
                </div>
                <p className="text-xs font-mono text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 break-words">
                  {packed.terms || '—'}
                </p>
              </div>
            );
          })()}

          {/* 6 Structured Keyword Buckets */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {(
              [
                ['Primary Keywords', result.primary],
                ['High-Intent Purchase Terms', result.highIntent],
                ['Long-Tail Keywords', result.longTail],
                ['Secondary Keywords', result.secondary],
                ['Shopper Synonyms', result.synonyms],
                ['Category Search Terms', result.categoryTerms],
              ] as const
            ).map(([label, list]) => (
              <div
                key={label}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">{label}</h3>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">{list?.length || 0}</span>
                </div>
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                  {(list || []).map((term, idx) => {
                    const covered =
                      selectedProduct &&
                      `${selectedProduct.seoTitle || ''} ${selectedProduct.description || ''}`
                        .toLowerCase()
                        .includes(term.toLowerCase());
                    return (
                      <li key={idx} className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-700 dark:text-slate-300">{term}</span>
                        {covered && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] text-emerald-700 dark:text-emerald-400 shrink-0">
                            <Check className="w-3 h-3" /> In copy
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>

          {/* Semantic Intent Clusters Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Shopper Intent Clusters & Placement Strategy
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-4 font-medium">Cluster</th>
                    <th className="py-2 pr-4 font-medium">Search Intent</th>
                    <th className="py-2 pr-4 font-medium">Est. Opportunity</th>
                    <th className="py-2 pr-4 font-medium">Keywords</th>
                    <th className="py-2 font-medium">Recommended Placement</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {(result.clusters || []).map((c, idx) => (
                    <tr key={idx}>
                      <td className="py-3 pr-4 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {c.clusterName}
                      </td>
                      <td className="py-3 pr-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">{c.intent}</td>
                      <td className="py-3 pr-4 font-medium whitespace-nowrap text-blue-700 dark:text-blue-400">
                        {c.estimatedOpportunity}
                      </td>
                      <td className="py-3 pr-4 text-slate-700 dark:text-slate-300">
                        {(c.keywords || []).join(' · ')}
                      </td>
                      <td className="py-3 text-slate-600 dark:text-slate-400">{c.titleUsageTip}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
