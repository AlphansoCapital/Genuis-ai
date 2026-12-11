import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Plus,
  Radar,
  Sparkles,
  Zap,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { getCategorySchema } from '../../shared/categories.ts';
import {
  insertKeywordIntoListing,
  type KeywordInsertTarget,
} from '../../shared/seoEngine.ts';
import type { MarketplaceId } from '../../shared/marketplace.ts';
import type { CompetitorReportRecord, ProductRecord } from '../../types/app.ts';

interface CompetitorKeywordGapWidgetProps {
  marketplace?: MarketplaceId;
  product: ProductRecord;
  reports: CompetitorReportRecord[];
  busyActionKey: string | null;
  onRefresh: () => Promise<void>;
  onInsertKeyword: (keyword: string, target: KeywordInsertTarget) => Promise<void>;
  onBatchWeaveKeywords: (keywords: string[]) => Promise<void>;
  onLoadIntoInjector: (keywords: string[]) => void;
  onNotify?: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

const BENCHMARK_BY_CATEGORY: Record<string, { title: string; description: string }> = {
  cosmetic_puffs_sponges: {
    title: '6-Piece Hydrophilic Latex-Free Makeup Blender Sponge & Velvet Triangle Powder Puff Set with Travel Case',
    description:
      'Ultra-soft washable blending sponges for liquid foundation, concealer, and loose setting powder. Includes ventilated storage box and satin finger strap.',
  },
  beauty_personal_care: {
    title: '15% Vitamin C Face Serum with Hyaluronic Acid & Ferulic Acid for Glowing Skin, Dark Spot Reduction (30ml)',
    description:
      'Dermatologically tested daily brightening facial serum with pump dropper bottle. Lightweight non-sticky formula suitable for oily, dry, and combination skin.',
  },
  makeup_accessories: {
    title: '14-Piece Professional Synthetic Bristle Makeup Brush Set with Soft Travel Pouch for Face & Eye Blending',
    description:
      'Cruelty-free dense synthetic bristles with ergonomic handle for foundation, contour, blush, and eyeshadow application. Shed-free and easy to clean.',
  },
  home_kitchen: {
    title: '16-Jar 360-Degree Revolving Stainless Steel Masala & Spice Rack Organizer with Airtight Sifter Lids',
    description:
      'Space-saving countertop spice carousel with food-grade clear glass jars, rust-resistant brushed steel body, and dual-pour shaker caps.',
  },
  fashion_accessories: {
    title: 'PU Leather Double-Layer Travel Jewelry Organizer Box with Mirror, Ring Rolls & Necklace Hooks',
    description:
      'Compact zip-around jewelry storage case with soft velvet lining, removable dividers for earrings, bracelets, and watches. Ideal gift for women.',
  },
  electronics_accessories: {
    title: '8-in-1 Aluminum USB-C Multiport Hub with 4K 60Hz HDMI, 100W PD Fast Charging, USB 3.0 & SD/TF Reader',
    description:
      'Plug-and-play CNC aluminum Type-C adapter compatible with MacBook, Windows laptops, and tablets. 5Gbps high-speed data transfer and braided cable.',
  },
  general_merchandise: {
    title: 'Multi-Purpose Heavy Duty Desk & Home Storage Organizer Set with Removable Compartments (Pack of 2)',
    description:
      'Durable BPA-free matte finish organizer built for study tables, bathrooms, and wardrobes. Easy-clean stackable design.',
  },
};

export function CompetitorKeywordGapWidget({
  marketplace = 'flipkart',
  product,
  reports,
  busyActionKey,
  onRefresh,
  onInsertKeyword,
  onBatchWeaveKeywords,
  onLoadIntoInjector,
  onNotify,
}: CompetitorKeywordGapWidgetProps) {
  // Prioritize reports linked directly to this SKU, then same category, then latest report
  const sortedReports = useMemo(() => {
    return [...reports].sort((a, b) => {
      const aDirect = a.productId === product.id ? 2 : a.categoryId === product.categoryId ? 1 : 0;
      const bDirect = b.productId === product.id ? 2 : b.categoryId === product.categoryId ? 1 : 0;
      if (aDirect !== bDirect) return bDirect - aDirect;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [reports, product.id, product.categoryId]);

  const [selectedReportId, setSelectedReportId] = useState<string>(
    sortedReports[0] ? String(sortedReports[0].id) : '',
  );
  const [scannerOpen, setScannerOpen] = useState<boolean>(sortedReports.length === 0);
  const [showInsights, setShowInsights] = useState<boolean>(false);

  // Quick scanner inputs
  const [compTitle, setCompTitle] = useState('');
  const [compUrl, setCompUrl] = useState('');
  const [compDesc, setCompDesc] = useState('');
  const [scanning, setScanning] = useState(false);
  const [weavingAll, setWeavingAll] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  useEffect(() => {
    const preferred = sortedReports[0];
    if (preferred) {
      setSelectedReportId(String(preferred.id));
    } else {
      setSelectedReportId('');
      setScannerOpen(true);
    }
  }, [product.id, sortedReports.length]);

  const activeReport =
    sortedReports.find((r) => String(r.id) === selectedReportId) || sortedReports[0] || null;

  // Deterministic live coverage comparison of competitor keywords against the currently selected SKU
  const gapAnalysis = useMemo(() => {
    if (!activeReport) return null;
    const rawPool = [
      ...(activeReport.analysisJson?.missingKeywords || []),
      ...(activeReport.analysisJson?.commonKeywords || []),
    ];
    const seen = new Set<string>();
    const uniqueCompetitorKws: string[] = [];
    for (const raw of rawPool) {
      const clean = String(raw || '').trim();
      const lower = clean.toLowerCase();
      if (!clean || seen.has(lower)) continue;
      seen.add(lower);
      uniqueCompetitorKws.push(clean);
    }

    const titleLower = (product.seoTitle || '').toLowerCase();
    const descLower = (product.description || '').toLowerCase();
    const featLower = (product.keyFeatures || []).join(' ').toLowerCase();
    const indexedLower = [
      ...(product.keywords?.primary || []),
      ...(product.keywords?.secondary || []),
      ...(product.keywords?.longTail || []),
      ...(product.keywords?.highIntent || []),
      ...(product.keywords?.synonyms || []),
      ...(product.keywords?.categoryTerms || []),
    ]
      .join(' ')
      .toLowerCase();

    const evaluated = uniqueCompetitorKws.map((kw) => {
      const l = kw.toLowerCase();
      const inTitle = titleLower.includes(l);
      const inDesc = descLower.includes(l);
      const inFeat = featLower.includes(l);
      const inIndex = indexedLower.includes(l);
      const coveredInCopy = inTitle || inDesc || inFeat;
      const canInsertTitle = !inTitle && insertKeywordIntoListing(product, kw, 'title', marketplace).applied;
      return {
        keyword: kw,
        inTitle,
        inDesc,
        inFeat,
        inIndex,
        covered: coveredInCopy,
        canInsertTitle,
      };
    });

    const missing = evaluated.filter((e) => !e.covered);
    const covered = evaluated.filter((e) => e.covered);
    const total = evaluated.length;
    const coveragePct = total > 0 ? Math.round((covered.length / total) * 100) : 0;

    return {
      total,
      covered,
      missing,
      coveragePct,
      contentGaps: activeReport.analysisJson?.contentGaps || [],
      titleImprovements: activeReport.analysisJson?.suggestedTitleImprovements || [],
      publicFetchNote: activeReport.analysisJson?.publicFetchNote || '',
    };
  }, [activeReport, product, marketplace]);

  const handleFillCategoryBenchmark = () => {
    const preset = BENCHMARK_BY_CATEGORY[product.categoryId] || BENCHMARK_BY_CATEGORY.general_merchandise;
    setCompTitle(preset.title);
    setCompDesc(preset.description);
    setCompUrl('');
    setScanError(null);
  };

  const handleRunGapScan = async () => {
    if (!compTitle.trim() && !compUrl.trim()) {
      setScanError('Enter a competitor product title, search benchmark, or public URL.');
      return;
    }
    setScanning(true);
    setScanError(null);
    try {
      const resp = await authFetch('/api/ai/competitor-analysis', {
        method: 'POST',
        body: JSON.stringify({
          marketplace,
          competitorTitle: compTitle.trim(),
          competitorUrl: compUrl.trim(),
          competitorDescription: compDesc.trim(),
          productId: product.id,
          categoryId: product.categoryId,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Competitor gap scan failed');
      await onRefresh();
      if (data.report?.id) {
        setSelectedReportId(String(data.report.id));
      }
      setScannerOpen(false);
      onNotify?.(
        'success',
        'Competitor Keyword Gap Ready',
        `Analyzed "${data.report?.competitorTitle?.slice(0, 48) || 'competitor'}" against ${product.sku}.`,
      );
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Unable to run competitor gap scan');
    } finally {
      setScanning(false);
    }
  };

  const handleWeaveAllMissing = async () => {
    if (!gapAnalysis || gapAnalysis.missing.length === 0) return;
    setWeavingAll(true);
    try {
      await onBatchWeaveKeywords(gapAnalysis.missing.slice(0, 6).map((m) => m.keyword));
    } finally {
      setWeavingAll(false);
    }
  };

  const schema = getCategorySchema(product.categoryId);

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Radar className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Competitor Keyword Gap Analysis
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Live keyword coverage of <span className="font-mono font-medium text-slate-700 dark:text-slate-300">{product.sku}</span> against competitor benchmarks ({schema.name}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {sortedReports.length > 0 && (
            <select
              value={activeReport ? String(activeReport.id) : ''}
              onChange={(e) => setSelectedReportId(e.target.value)}
              aria-label="Select saved competitor report"
              className="max-w-[220px] px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 truncate"
            >
              {sortedReports.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.productId === product.id ? '★ ' : ''}
                  {r.competitorTitle.slice(0, 42)}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setScannerOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            {scannerOpen ? 'Hide Scan Form' : 'New Gap Scan'}
          </button>
        </div>
      </div>

      {/* Collapsible Inline Competitor Scanner */}
      {scannerOpen && (
        <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Benchmark a Competitor Listing Against {product.sku}
            </span>
            <button
              type="button"
              onClick={handleFillCategoryBenchmark}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              Load {schema.name.split('&')[0].trim()} Benchmark
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Competitor Product Title / Search Term
              </label>
              <input
                value={compTitle}
                onChange={(e) => setCompTitle(e.target.value)}
                placeholder={`Paste top-ranking ${marketplace === 'amazon' ? 'Amazon.in' : 'Flipkart'} competitor title...`}
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                Competitor Public URL (Optional)
              </label>
              <input
                value={compUrl}
                onChange={(e) => setCompUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
              Competitor Highlights / Description (Optional)
            </label>
            <textarea
              rows={2}
              value={compDesc}
              onChange={(e) => setCompDesc(e.target.value)}
              placeholder="Paste visible competitor features or specifications for deeper keyword gap detection..."
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
          </div>

          {scanError && (
            <div className="text-xs text-red-600 dark:text-red-400 font-medium">{scanError}</div>
          )}

          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] text-slate-500">
              Respects public page access rules; never bypasses site controls.
            </span>
            <button
              type="button"
              onClick={() => void handleRunGapScan()}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Radar className="w-3.5 h-3.5" />
              {scanning ? 'Analyzing Gaps...' : 'Analyze Competitor Gap'}
            </button>
          </div>
        </div>
      )}

      {/* Active Competitor Gap Breakdown */}
      {activeReport && gapAnalysis ? (
        <div className="space-y-4">
          {/* Coverage Progress & Batch Actions */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <span className="text-slate-500 dark:text-slate-400">Benchmark: </span>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {activeReport.competitorTitle.slice(0, 72)}
                  {activeReport.competitorTitle.length > 72 ? '…' : ''}
                </span>
              </div>
              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
                {gapAnalysis.covered.length}/{gapAnalysis.total} covered ({gapAnalysis.coveragePct}%)
              </span>
            </div>

            <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  gapAnalysis.coveragePct >= 75
                    ? 'bg-emerald-600'
                    : gapAnalysis.coveragePct >= 45
                      ? 'bg-blue-600'
                      : 'bg-amber-500'
                }`}
                style={{ width: `${gapAnalysis.coveragePct}%` }}
              />
            </div>

            {gapAnalysis.missing.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                  {gapAnalysis.missing.length} uncovered competitor keyword{gapAnalysis.missing.length > 1 ? 's' : ''} detected
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onLoadIntoInjector(gapAnalysis.missing.map((m) => m.keyword))}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <ArrowDownToLine className="w-3 h-3" />
                    Load into Injector
                  </button>
                  <button
                    type="button"
                    disabled={weavingAll || busyActionKey !== null}
                    onClick={() => void handleWeaveAllMissing()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Zap className="w-3 h-3" />
                    {weavingAll ? 'Weaving...' : 'Weave All Gaps'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Missing Competitor Keywords Table */}
          {gapAnalysis.missing.length > 0 ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              {gapAnalysis.missing.slice(0, 8).map((row) => {
                const busyTitle = busyActionKey === `kw:${row.keyword}:title`;
                const busyDesc = busyActionKey === `kw:${row.keyword}:description`;
                const busyFeat = busyActionKey === `kw:${row.keyword}:features`;
                const busyIdx = busyActionKey === `kw:${row.keyword}:keywords`;
                return (
                  <div
                    key={row.keyword}
                    className="px-3.5 py-2.5 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {row.keyword}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Missing in copy{row.inIndex ? ' · Already in keyword index' : ' · Not indexed'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {row.canInsertTitle && (
                        <button
                          type="button"
                          disabled={busyActionKey !== null || weavingAll}
                          onClick={() => void onInsertKeyword(row.keyword, 'title')}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3 h-3" />
                          {busyTitle ? '...' : 'Title'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyActionKey !== null || weavingAll}
                        onClick={() => void onInsertKeyword(row.keyword, 'description')}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3 h-3" />
                        {busyDesc ? '...' : 'Desc'}
                      </button>
                      <button
                        type="button"
                        disabled={busyActionKey !== null || weavingAll}
                        onClick={() => void onInsertKeyword(row.keyword, 'features')}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3 h-3" />
                        {busyFeat ? '...' : 'Bullet'}
                      </button>
                      {!row.inIndex && (
                        <button
                          type="button"
                          disabled={busyActionKey !== null || weavingAll}
                          onClick={() => void onInsertKeyword(row.keyword, 'keywords')}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3 h-3" />
                          {busyIdx ? '...' : 'Index'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400 py-1">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Your listing covers 100% of keywords identified in this competitor benchmark.
            </div>
          )}

          {/* Already-Covered Competitor Keywords (Quiet unboxed inline list) */}
          {gapAnalysis.covered.length > 0 && (
            <div className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              <span className="font-semibold text-slate-800 dark:text-slate-200 mr-1.5">
                Already Covered ({gapAnalysis.covered.length}):
              </span>
              {gapAnalysis.covered.map((c, idx) => (
                <span key={c.keyword}>
                  {idx > 0 && <span className="mx-1.5 text-slate-300 dark:text-slate-700">·</span>}
                  <span className="text-emerald-700 dark:text-emerald-400">{c.keyword}</span>
                </span>
              ))}
            </div>
          )}

          {/* Expandable Content Gaps & Title Suggestions */}
          {(gapAnalysis.contentGaps.length > 0 || gapAnalysis.titleImprovements.length > 0) && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowInsights((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
              >
                {showInsights ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                {showInsights ? 'Hide' : 'Show'} Content Gaps &amp; Title Insights (
                {gapAnalysis.contentGaps.length + gapAnalysis.titleImprovements.length})
              </button>

              {showInsights && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 text-xs">
                  {gapAnalysis.contentGaps.length > 0 && (
                    <div className="space-y-1">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">Content Gaps</div>
                      <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-400">
                        {gapAnalysis.contentGaps.slice(0, 4).map((g, idx) => (
                          <li key={idx}>{g}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {gapAnalysis.titleImprovements.length > 0 && (
                    <div className="space-y-1">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        Suggested Title Improvements
                      </div>
                      <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-400">
                        {gapAnalysis.titleImprovements.slice(0, 4).map((t, idx) => (
                          <li key={idx}>{t}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        !scannerOpen && (
          <div className="text-xs text-slate-500 py-2">
            No competitor benchmark analyzed yet. Click &ldquo;New Gap Scan&rdquo; above to benchmark {product.sku}.
          </div>
        )
      )}
    </div>
  );
}
