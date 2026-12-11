import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Circle,
  Plus,
  RefreshCw,
  Sparkles,
  Zap,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  buildInteractiveSeoChecklist,
  evaluateListingSeo,
  insertKeywordIntoListing,
  type KeywordInsertTarget,
  type ProductListingInput,
  type SeoChecklistItem,
} from '../../shared/seoEngine.ts';
import { FlipkartPreviewCard } from '../ui/FlipkartPreviewCard.tsx';
import { CompetitorKeywordGapWidget } from '../ui/CompetitorKeywordGapWidget.tsx';
import type { MarketplaceId } from '../../shared/marketplace.ts';
import type { CompetitorReportRecord, ProductRecord } from '../../types/app.ts';

interface SeoOptimizerViewProps {
  marketplace?: MarketplaceId;
  products: ProductRecord[];
  competitorReports: CompetitorReportRecord[];
  onRefresh: () => Promise<void>;
  onNotify?: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

interface OptimizedProposal {
  seoTitle: string;
  description: string;
  keyFeatures: string[];
  injectedKeywords: string[];
  improvementsSummary: string[];
}

export function SeoOptimizerView({
  marketplace = 'flipkart',
  products,
  competitorReports,
  onRefresh,
  onNotify,
}: SeoOptimizerViewProps) {
  const isAmazon = marketplace === 'amazon';
  const [selectedId, setSelectedId] = useState<string>(products[0] ? String(products[0].id) : '');
  const [missingKeywordsInput, setMissingKeywordsInput] = useState('');
  const [tone, setTone] = useState('Persuasive, clear, marketplace-compliant');
  const [checklistFilter, setChecklistFilter] = useState<'all' | 'actionable' | 'passed'>('all');
  const [optimizing, setOptimizing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyingItemId, setApplyingItemId] = useState<string | null>(null);
  const [applyingAllChecklist, setApplyingAllChecklist] = useState(false);
  const [proposal, setProposal] = useState<OptimizedProposal | null>(null);
  const [bulkRewriting, setBulkRewriting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const product = products.find((p) => String(p.id) === selectedId) || products[0] || null;

  const customKeywords = useMemo(
    () =>
      missingKeywordsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    [missingKeywordsInput],
  );

  const currentEval = useMemo(() => {
    if (!product) return null;
    return evaluateListingSeo(product, marketplace);
  }, [product, marketplace]);

  const checklist = useMemo(() => {
    if (!product) return null;
    return buildInteractiveSeoChecklist(product, customKeywords, marketplace);
  }, [product, customKeywords, marketplace]);

  const filteredChecklistItems = useMemo(() => {
    if (!checklist) return [];
    if (checklistFilter === 'all') return checklist.items;
    return checklist.items.filter((i) => i.status === checklistFilter);
  }, [checklist, checklistFilter]);

  const proposedEval = useMemo(() => {
    if (!product || !proposal) return null;
    return evaluateListingSeo(
      {
        ...product,
        seoTitle: proposal.seoTitle,
        description: proposal.description,
        keyFeatures: proposal.keyFeatures,
      },
      marketplace,
    );
  }, [product, proposal, marketplace]);

  const persistPatch = async (
    patch: Partial<ProductListingInput>,
    changeSummary: string,
    toastTitle: string,
  ) => {
    if (!product) return;
    const prevScore = currentEval?.seoScore ?? product.seoScore;
    const resp = await authFetch(`/api/products/${product.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        ...patch,
        changeSummary,
      }),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Failed to apply SEO fix');
    await onRefresh();
    const nextScore: number = data.product?.seoScore ?? prevScore;
    const delta = nextScore - prevScore;
    const deltaLabel = delta > 0 ? ` (+${delta} pts)` : '';
    const detail = `${changeSummary} · SEO Score ${prevScore} → ${nextScore}${deltaLabel}`;
    setNotice(detail);
    onNotify?.('success', toastTitle, detail);
  };

  const handleApplyChecklistItem = async (item: SeoChecklistItem) => {
    if (!product || item.status !== 'actionable' || !item.patch) return;
    setApplyingItemId(item.id);
    setNotice(null);
    try {
      await persistPatch(
        item.patch,
        item.changeSummary || `Applied SEO checklist fix: ${item.title}`,
        'Instant SEO Fix Applied',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to apply fix';
      setNotice(msg);
      onNotify?.('error', 'Fix Failed', msg);
    } finally {
      setApplyingItemId(null);
    }
  };

  const handleApplyAllChecklistFixes = async () => {
    if (!product || !checklist) return;
    const actionable = checklist.items.filter((i) => i.status === 'actionable' && i.patch);
    if (actionable.length === 0) return;

    setApplyingAllChecklist(true);
    setNotice(null);
    try {
      // Apply sequentially onto an in-memory working copy so combined edits never overwrite each other
      let working: ProductListingInput = { ...product };
      const appliedSummaries: string[] = [];

      // Order: policy cleanup -> brand -> primary title keyword -> description -> features -> keyword index
      const orderedIds = [
        'policy-clean-copy',
        'brand-in-title',
        'primary-kw-title',
        'keywords-in-desc',
        'keywords-in-features',
        'keyword-index-health',
        'amazon-backend-bytes',
      ];
      for (const id of orderedIds) {
        const refreshed = buildInteractiveSeoChecklist(working, customKeywords, marketplace);
        const stepItem = refreshed.items.find((i) => i.id === id && i.status === 'actionable' && i.patch);
        if (stepItem?.patch) {
          working = { ...working, ...stepItem.patch };
          appliedSummaries.push(stepItem.title);
        }
      }

      if (appliedSummaries.length === 0) return;

      const combinedPatch: Partial<ProductListingInput> = {
        seoTitle: working.seoTitle,
        description: working.description,
        keyFeatures: working.keyFeatures,
        keywords: working.keywords,
      };
      await persistPatch(
        combinedPatch,
        `Applied ${appliedSummaries.length} interactive SEO checklist fix(es)`,
        `Applied ${appliedSummaries.length} SEO Fixes`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to apply checklist fixes';
      setNotice(msg);
      onNotify?.('error', 'Batch Fix Failed', msg);
    } finally {
      setApplyingAllChecklist(false);
    }
  };

  const handleInsertSingleKeyword = async (keyword: string, target: KeywordInsertTarget) => {
    if (!product) return;
    const actionKey = `kw:${keyword}:${target}`;
    setApplyingItemId(actionKey);
    setNotice(null);
    try {
      const res = insertKeywordIntoListing(product, keyword, target, marketplace);
      if (!res.applied) {
        onNotify?.('info', 'Keyword Insertion Skipped', res.reason || 'Keyword could not be inserted.');
        setNotice(res.reason || 'Keyword could not be inserted.');
        return;
      }
      await persistPatch(res.patch, res.changeSummary, 'Keyword Inserted Instantly');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Keyword insertion failed';
      setNotice(msg);
      onNotify?.('error', 'Insertion Failed', msg);
    } finally {
      setApplyingItemId(null);
    }
  };

  const handleBatchWeaveCompetitorKeywords = async (keywordsToWeave: string[]) => {
    if (!product || keywordsToWeave.length === 0) return;
    setNotice(null);
    try {
      let working: ProductListingInput = { ...product };
      const inserted: string[] = [];

      for (const kw of keywordsToWeave) {
        const descRes = insertKeywordIntoListing(working, kw, 'description', marketplace);
        if (descRes.applied && descRes.patch.description) {
          working = { ...working, description: descRes.patch.description };
          inserted.push(kw);
        }
        const idxRes = insertKeywordIntoListing(working, kw, 'keywords', marketplace);
        if (idxRes.applied && idxRes.patch.keywords) {
          working = { ...working, keywords: idxRes.patch.keywords };
        }
      }

      if (inserted.length === 0) {
        onNotify?.('info', 'Already Covered', 'These competitor keywords are already present in your description.');
        return;
      }

      await persistPatch(
        {
          description: working.description,
          keywords: working.keywords,
        },
        `Wove ${inserted.length} competitor gap keyword(s) (${inserted.slice(0, 3).join(', ')})`,
        `Wove ${inserted.length} Competitor Gap Keywords`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to weave competitor keywords';
      setNotice(msg);
      onNotify?.('error', 'Weave Failed', msg);
    }
  };

  const handleLoadCompetitorGapsIntoInjector = (gapKeywords: string[]) => {
    const existing = missingKeywordsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const merged = Array.from(new Set([...existing, ...gapKeywords]));
    setMissingKeywordsInput(merged.join(', '));
    onNotify?.(
      'info',
      'Loaded into Keyword Injector',
      `${gapKeywords.length} competitor gap keyword(s) added to the checklist & AI rewriter.`,
    );
  };

  const handleRunOptimizer = async () => {
    if (!product) return;
    setOptimizing(true);
    setNotice(null);
    setProposal(null);
    try {
      const resp = await authFetch('/api/ai/optimize-seo', {
        method: 'POST',
        body: JSON.stringify({
          marketplace,
          productId: product.id,
          missingKeywords: customKeywords,
          tone,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Optimization failed');
      setProposal(data.optimized);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Optimization error');
    } finally {
      setOptimizing(false);
    }
  };

  const handleApplyProposal = async () => {
    if (!product || !proposal) return;
    setApplying(true);
    try {
      await persistPatch(
        {
          seoTitle: proposal.seoTitle,
          description: proposal.description,
          keyFeatures: proposal.keyFeatures,
        },
        `AI SEO Optimizer rewrite (${currentEval?.seoScore} → ${proposedEval?.seoScore})`,
        'AI SEO Rewrite Applied',
      );
      setProposal(null);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Apply failed');
    } finally {
      setApplying(false);
    }
  };

  const handleBulkRewriteLowSeo = async () => {
    const targets = products.filter((p) => p.seoScore < 85).slice(0, 5);
    if (targets.length === 0) {
      setNotice('All listings already have SEO score 85+.');
      return;
    }
    setBulkRewriting(true);
    setNotice(null);
    let updatedCount = 0;
    try {
      for (const p of targets) {
        const optResp = await authFetch('/api/ai/optimize-seo', {
          method: 'POST',
          body: JSON.stringify({ marketplace, productId: p.id, missingKeywords: [], tone }),
        });
        if (!optResp.ok) continue;
        const optData = await optResp.json();
        if (optData.optimized) {
          await authFetch(`/api/products/${p.id}`, {
            method: 'PUT',
            body: JSON.stringify({
              seoTitle: optData.optimized.seoTitle,
              description: optData.optimized.description,
              keyFeatures: optData.optimized.keyFeatures,
              changeSummary: 'Bulk SEO Rewriter pass',
            }),
          });
          updatedCount += 1;
        }
      }
      await onRefresh();
      const msg = `Bulk SEO Rewriter optimized ${updatedCount} listing(s) and saved version snapshots.`;
      setNotice(msg);
      onNotify?.('success', 'Bulk SEO Complete', msg);
    } finally {
      setBulkRewriting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Listing SEO Intelligence &amp; Optimizer ({isAmazon ? 'Amazon India' : 'Flipkart'})
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {isAmazon
              ? 'Audit 6-dimension Amazon.in SEO readiness (200-char title, 5 bullets, 250-byte generic_keywords), apply 1-click checklist fixes, and close competitor keyword gaps.'
              : 'Inspect 6-dimension deterministic SEO scores, click checklist items for instant keyword insertion fixes, and compare full AI rewrites.'}
          </p>
        </div>
        <button
          onClick={() => void handleBulkRewriteLowSeo()}
          disabled={bulkRewriting}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${bulkRewriting ? 'animate-spin' : ''}`} />
          {bulkRewriting ? 'Rewriting Low-SEO SKUs...' : 'Bulk SEO Rewrite (<85 Score)'}
        </button>
      </div>

      {notice && (
        <div className="px-4 py-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-medium underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* SKU Selector & Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Select Product to Audit
            </label>
            <select
              value={product ? String(product.id) : ''}
              onChange={(e) => {
                setSelectedId(e.target.value);
                setProposal(null);
                setNotice(null);
              }}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} (SEO {p.seoScore}/100) — {p.productName.slice(0, 36)}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-5">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Smart Keyword Injector (Type terms to appear in instant checklist below)
            </label>
            <input
              value={missingKeywordsInput}
              onChange={(e) => setMissingKeywordsInput(e.target.value)}
              placeholder="e.g. latex free, washable, travel pouch"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="md:col-span-3">
            <button
              onClick={() => void handleRunOptimizer()}
              disabled={optimizing || !product}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4" />
              {optimizing ? 'Optimizing...' : 'AI Rewrite Listing'}
            </button>
          </div>
        </div>
      </div>

      {product && currentEval && checklist && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* LEFT: 6-Dimension Breakdown + Interactive Click-to-Fix Checklist + Missing Keyword Matrix */}
          <div className="xl:col-span-5 space-y-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
              <div className="flex items-baseline justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
                <div>
                  <div className="text-xs text-slate-500">Overall Listing SEO Score</div>
                  <div className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50 mt-1">
                    {currentEval.seoScore}
                    <span className="text-base font-normal text-slate-400">/100</span>
                  </div>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {checklist.passedCount}/{checklist.items.length} checks passed
                </span>
              </div>

              <div className="space-y-3.5">
                {(
                  [
                    ['Title Optimisation', currentEval.breakdown.titleOptimisation],
                    ['Keyword Optimisation', currentEval.breakdown.keywordOptimisation],
                    ['Description Optimisation', currentEval.breakdown.descriptionOptimisation],
                    ['Attribute Completeness', currentEval.breakdown.attributeCompleteness],
                    ['Search Relevance', currentEval.breakdown.searchRelevance],
                    ['Content Quality', currentEval.breakdown.contentQuality],
                  ] as const
                ).map(([label, score]) => (
                  <div key={label} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-slate-700 dark:text-slate-300">{label}</span>
                      <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {score}/100
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          score >= 80 ? 'bg-emerald-600' : score >= 55 ? 'bg-blue-600' : 'bg-red-500'
                        }`}
                        style={{ width: `${score}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* Interactive Click-to-Fix SEO Checklist */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Interactive SEO Fix Checklist
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Click any actionable item to apply the keyword insertion fix instantly.
                    </p>
                  </div>
                  {checklist.actionableCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleApplyAllChecklistFixes()}
                      disabled={applyingAllChecklist || applyingItemId !== null}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      {applyingAllChecklist
                        ? 'Fixing All...'
                        : `Fix All (${checklist.actionableCount})`}
                    </button>
                  )}
                </div>

                {/* Segmented Filter */}
                <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                  {(
                    [
                      ['all', `All (${checklist.items.length})`],
                      ['actionable', `Actionable (${checklist.actionableCount})`],
                      ['passed', `Passed (${checklist.passedCount})`],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setChecklistFilter(key)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        checklistFilter === key
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  {filteredChecklistItems.map((item) => {
                    const isBusy = applyingItemId === item.id;
                    if (item.status === 'passed') {
                      return (
                        <div
                          key={item.id}
                          className="px-3.5 py-3 bg-slate-50/40 dark:bg-slate-950/30 flex items-start gap-2.5"
                        >
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-medium text-slate-700 dark:text-slate-300">
                                {item.title}
                              </span>
                              <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                                {item.dimension}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {item.detail}
                            </p>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={applyingItemId !== null || applyingAllChecklist}
                        onClick={() => void handleApplyChecklistItem(item)}
                        className="w-full text-left px-3.5 py-3 bg-white dark:bg-slate-900 hover:bg-blue-50/60 dark:hover:bg-blue-950/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 transition-colors disabled:opacity-50 group"
                      >
                        <div className="flex items-start gap-2.5">
                          <Circle className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5 group-hover:scale-105 transition-transform" />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-start justify-between gap-2 text-xs">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {item.title}
                              </span>
                              <span className="text-[11px] font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
                                {isBusy
                                  ? 'Applying...'
                                  : item.scoreDelta > 0
                                    ? `+${item.scoreDelta} pts`
                                    : item.actionLabel || 'Apply'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                              {item.detail}
                            </p>
                            <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px]">
                              <span className="text-slate-500 dark:text-slate-400 truncate">
                                {item.dimension}
                                {item.keywordsToInsert?.length
                                  ? ` · ${item.keywordsToInsert.join(', ')}`
                                  : ''}
                              </span>
                              <span className="font-semibold text-blue-600 dark:text-blue-400 group-hover:underline whitespace-nowrap shrink-0">
                                {isBusy ? 'Saving...' : item.actionLabel || 'Apply Fix'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                  {filteredChecklistItems.length === 0 && (
                    <div className="px-4 py-6 text-center text-xs text-slate-500">
                      No checklist items in this filter.
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Instant Missing Keyword Insertion Matrix */}
            {checklist.missingKeywords.length > 0 && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    One-Click Keyword Insertion ({checklist.missingKeywords.length} gaps)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Click a placement button next to any keyword to insert it directly into your listing copy.
                  </p>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {checklist.missingKeywords.slice(0, 8).map((entry) => {
                    const busyTitle = applyingItemId === `kw:${entry.keyword}:title`;
                    const busyDesc = applyingItemId === `kw:${entry.keyword}:description`;
                    const busyFeat = applyingItemId === `kw:${entry.keyword}:features`;
                    return (
                      <div
                        key={entry.keyword}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                            {entry.keyword}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {entry.source === 'custom' ? 'Injector input' : entry.source}
                            {' · '}
                            {entry.inTitle ? 'In Title' : 'Not in Title'}
                            {' / '}
                            {entry.inDescription ? 'In Desc' : 'Not in Desc'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {entry.canInsertInTitle && (
                            <button
                              type="button"
                              disabled={applyingItemId !== null || applyingAllChecklist}
                              onClick={() => void handleInsertSingleKeyword(entry.keyword, 'title')}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                            >
                              <Plus className="w-3 h-3" />
                              {busyTitle ? '...' : 'Title'}
                            </button>
                          )}
                          {!entry.inDescription && (
                            <button
                              type="button"
                              disabled={applyingItemId !== null || applyingAllChecklist}
                              onClick={() => void handleInsertSingleKeyword(entry.keyword, 'description')}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                            >
                              <Plus className="w-3 h-3" />
                              {busyDesc ? '...' : 'Desc'}
                            </button>
                          )}
                          {!entry.inFeatures && (
                            <button
                              type="button"
                              disabled={applyingItemId !== null || applyingAllChecklist}
                              onClick={() => void handleInsertSingleKeyword(entry.keyword, 'features')}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                            >
                              <Plus className="w-3 h-3" />
                              {busyFeat ? '...' : 'Bullet'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT: AI Listing Comparison (Before vs After) + Live Shopper Preview */}
          <div className="xl:col-span-7 space-y-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
              {proposal && proposedEval ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        AI Listing Comparison
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {currentEval.seoScore} <ArrowRight className="w-3.5 h-3.5" /> {proposedEval.seoScore}/100
                      </span>
                    </div>
                    <button
                      onClick={() => void handleApplyProposal()}
                      disabled={applying}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {applying ? 'Applying...' : 'Apply Optimized Version'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="space-y-3 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                      <div className="font-semibold text-slate-500">Before (Current v{product.versionNumber})</div>
                      <div>
                        <div className="text-[11px] text-slate-400 mb-0.5">Title</div>
                        <div className="text-slate-700 dark:text-slate-300 font-medium">{product.seoTitle || '—'}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400 mb-0.5">Description</div>
                        <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{product.description || '—'}</p>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400 mb-0.5">
                          Features ({product.keyFeatures?.length || 0})
                        </div>
                        <ul className="list-disc pl-4 space-y-1 text-slate-600 dark:text-slate-400">
                          {(product.keyFeatures || []).map((f, i) => (
                            <li key={i}>{f}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="space-y-3 p-3.5 rounded-lg bg-emerald-50/40 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900">
                      <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                        After (AI Optimized Proposal)
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 mb-0.5">Title</div>
                        <div className="text-slate-900 dark:text-slate-100 font-semibold">{proposal.seoTitle}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 mb-0.5">Description</div>
                        <p className="text-slate-800 dark:text-slate-200 leading-relaxed">{proposal.description}</p>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 mb-0.5">
                          Features ({proposal.keyFeatures?.length || 0})
                        </div>
                        <ul className="list-disc pl-4 space-y-1 text-slate-800 dark:text-slate-200">
                          {(proposal.keyFeatures || []).map((f, i) => (
                            <li key={i}>{f}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>

                  {proposal.improvementsSummary?.length > 0 && (
                    <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">Key Improvements Applied:</div>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {proposal.improvementsSummary.map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              ) : (
                <div className="py-10 text-center space-y-3">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Ready to Compare &amp; Optimize {product.sku}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    Click any checklist item on the left for instant keyword insertion, or click &ldquo;AI Rewrite Listing&rdquo; above for a full side-by-side Before vs. After proposal.
                  </p>
                  <div className="pt-2 flex justify-center">
                    <select
                      value={tone}
                      onChange={(e) => setTone(e.target.value)}
                      className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="Persuasive, clear, Flipkart marketplace-compliant">
                        Tone: Persuasive &amp; Marketplace-Compliant
                      </option>
                      <option value="Concise, specification-driven, clinical clarity">
                        Tone: Concise &amp; Specification-Driven
                      </option>
                      <option value="Warm lifestyle & gifting focused">Tone: Lifestyle &amp; Gifting Focused</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Competitor Keyword Gap Analysis Widget */}
            <CompetitorKeywordGapWidget
              marketplace={marketplace}
              product={product}
              reports={competitorReports}
              busyActionKey={applyingItemId}
              onRefresh={onRefresh}
              onInsertKeyword={handleInsertSingleKeyword}
              onBatchWeaveKeywords={handleBatchWeaveCompetitorKeywords}
              onLoadIntoInjector={handleLoadCompetitorGapsIntoInjector}
              onNotify={onNotify}
            />

            <FlipkartPreviewCard
              marketplace={marketplace}
              product={
                proposal
                  ? {
                      ...product,
                      seoTitle: proposal.seoTitle,
                      description: proposal.description,
                      keyFeatures: proposal.keyFeatures,
                    }
                  : product
              }
              defaultMode="desktop"
              compact
            />
          </div>
        </div>
      )}
    </div>
  );
}
