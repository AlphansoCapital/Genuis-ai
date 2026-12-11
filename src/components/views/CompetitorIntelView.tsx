import { useState } from 'react';
import { Globe, Radar, Sparkles } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { FLIPKART_CATEGORIES } from '../../shared/categories.ts';
import type { MarketplaceId } from '../../shared/marketplace.ts';
import type { CompetitorReportRecord, ProductRecord } from '../../types/app.ts';

interface CompetitorIntelViewProps {
  marketplace?: MarketplaceId;
  products: ProductRecord[];
  reports: CompetitorReportRecord[];
  onRefresh: () => Promise<void>;
}

export function CompetitorIntelView({
  marketplace = 'flipkart',
  products,
  reports,
  onRefresh,
}: CompetitorIntelViewProps) {
  const isAmazon = marketplace === 'amazon';
  const [competitorUrl, setCompetitorUrl] = useState('');
  const [competitorTitle, setCompetitorTitle] = useState(
    'Generic 5-Piece Beauty Makeup Sponge Blender Set for Liquid Foundation (Multicolor)',
  );
  const [competitorDescription, setCompetitorDescription] = useState(
    'Soft makeup sponges for face blending. Comes in 5 pieces. Good for cream and powder makeup.',
  );
  const [competitorPrice, setCompetitorPrice] = useState('₹299');
  const [productId, setProductId] = useState(products[0] ? String(products[0].id) : '');
  const [categoryId, setCategoryId] = useState(products[0]?.categoryId || 'cosmetic_puffs_sponges');
  const [analyzing, setAnalyzing] = useState(false);
  const [activeReport, setActiveReport] = useState<CompetitorReportRecord | null>(reports[0] || null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleAnalyze = async () => {
    setAnalyzing(true);
    setErrorMsg(null);
    try {
      const resp = await authFetch('/api/ai/competitor-analysis', {
        method: 'POST',
        body: JSON.stringify({
          marketplace,
          competitorUrl: competitorUrl.trim(),
          competitorTitle: competitorTitle.trim(),
          competitorDescription: competitorDescription.trim(),
          competitorPrice: competitorPrice.trim(),
          productId: productId ? Number(productId) : undefined,
          categoryId,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Competitor analysis failed');
      setActiveReport(data.report);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Analysis failed');
    } finally {
      setAnalyzing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Competitor Intelligence &amp; Gap Finder ({isAmazon ? 'Amazon India' : 'Flipkart'})
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Compare {isAmazon ? 'Amazon.in' : 'Flipkart'} competitor titles, features, pricing, and keyword patterns against your catalogue SKUs to uncover differentiation gaps.
        </p>
      </div>

      {errorMsg && (
        <div className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Input Form */}
        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Competitor Input & Benchmark SKU
          </h2>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Your Catalogue Product to Compare
            </label>
            <select
              value={productId}
              onChange={(e) => {
                setProductId(e.target.value);
                const found = products.find((p) => String(p.id) === e.target.value);
                if (found) setCategoryId(found.categoryId);
              }}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="">General Category Benchmark</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} — {p.productName.slice(0, 42)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Competitor Public URL (Optional — respects site access controls)
            </label>
            <div className="relative">
              <Globe className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="url"
                value={competitorUrl}
                onChange={(e) => setCompetitorUrl(e.target.value)}
                placeholder="https://..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Competitor Product Title / Search Benchmark *
            </label>
            <input
              value={competitorTitle}
              onChange={(e) => setCompetitorTitle(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Category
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
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Visible Price (Optional)
              </label>
              <input
                value={competitorPrice}
                onChange={(e) => setCompetitorPrice(e.target.value)}
                placeholder="₹299"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Competitor Features / Description / Public Specs
            </label>
            <textarea
              rows={4}
              value={competitorDescription}
              onChange={(e) => setCompetitorDescription(e.target.value)}
              placeholder="Paste publicly visible bullet points, description, or specifications..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <button
            onClick={() => void handleAnalyze()}
            disabled={analyzing || (!competitorTitle.trim() && !competitorUrl.trim())}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            <Sparkles className="w-4 h-4" />
            {analyzing ? 'Generating Comparison Report...' : 'Run Competitor Gap Analysis'}
          </button>

          {/* Saved Reports History */}
          {reports.length > 0 && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Saved Competitor Reports ({reports.length})
              </div>
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {reports.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => setActiveReport(r)}
                    className={`w-full text-left p-2 rounded-lg border text-xs transition-colors ${
                      activeReport?.id === r.id
                        ? 'border-blue-600 bg-blue-50/40 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {r.competitorTitle}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">
                      {new Date(r.createdAt).toLocaleDateString()}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Comparison Report Display */}
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          {activeReport ? (
            <div className="space-y-5">
              <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Competitor Comparison Report</div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-1">
                  {activeReport.competitorTitle}
                </h2>
                {activeReport.analysisJson.summary && (
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
                    {activeReport.analysisJson.summary}
                  </p>
                )}
                {activeReport.analysisJson.publicFetchNote && (
                  <p className="text-xs text-slate-500 mt-2">{activeReport.analysisJson.publicFetchNote}</p>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Common Keywords</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {(activeReport.analysisJson.commonKeywords || []).join(' · ') || '—'}
                  </p>
                </div>
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                    Missing Keyword Opportunities
                  </h3>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {(activeReport.analysisJson.missingKeywords || []).join(' · ') || '—'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">Competitor Content Gaps</h3>
                  <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
                    {(activeReport.analysisJson.contentGaps || []).map((g, i) => (
                      <li key={i}>{g}</li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    Product Differentiation Opportunities
                  </h3>
                  <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pl-4">
                    {(activeReport.analysisJson.differentiationOpportunities || []).map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Suggested Title Improvements
                </h3>
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pl-4">
                  {(activeReport.analysisJson.suggestedTitleImprovements || []).map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Suggested Feature Improvements
                </h3>
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pl-4">
                  {(activeReport.analysisJson.suggestedFeatureImprovements || []).map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              </div>

              {activeReport.analysisJson.pricingPositioningNote && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
                  <strong className="text-slate-900 dark:text-slate-100">Pricing Positioning: </strong>
                  {activeReport.analysisJson.pricingPositioningNote}
                </div>
              )}
            </div>
          ) : (
            <div className="py-20 text-center space-y-2">
              <Radar className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                No Competitor Report Selected
              </div>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Enter a competitor listing title, public product URL, or benchmark description on the left to uncover keyword and content gaps.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
