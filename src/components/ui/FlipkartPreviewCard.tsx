import { useEffect, useMemo, useState } from 'react';
import { Monitor, Smartphone, Package, CheckCircle2, AlertTriangle } from 'lucide-react';
import { getCategorySchema } from '../../shared/categories.ts';
import {
  buildAmazonBackendSearchTerms,
  getMarketplaceProfile,
  type MarketplaceId,
} from '../../shared/marketplace.ts';
import type { ProductImageRecord, ProductKeywordsRecord } from '../../db/schema.ts';

export interface FlipkartPreviewProduct {
  brand?: string | null;
  productName?: string | null;
  seoTitle?: string | null;
  description?: string | null;
  categoryId: string;
  mrp?: number | null;
  sellingPrice?: number | null;
  colour?: string | null;
  material?: string | null;
  netQuantity?: string | null;
  packageContents?: string | null;
  warranty?: string | null;
  countryOfOrigin?: string | null;
  keyFeatures?: string[] | null;
  keywords?: ProductKeywordsRecord | null;
  specifications?: Record<string, string> | null;
  images?: ProductImageRecord[] | null;
}

interface FlipkartPreviewCardProps {
  product: FlipkartPreviewProduct;
  marketplace?: MarketplaceId;
  defaultMode?: 'mobile' | 'desktop';
  compact?: boolean;
}

export function FlipkartPreviewCard({
  product,
  marketplace = 'flipkart',
  defaultMode = 'mobile',
  compact = false,
}: FlipkartPreviewCardProps) {
  const [previewMp, setPreviewMp] = useState<MarketplaceId>(marketplace);
  const [mode, setMode] = useState<'mobile' | 'desktop'>(defaultMode);
  const [activeImgIdx, setActiveImgIdx] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setPreviewMp(marketplace);
  }, [marketplace]);

  const schema = getCategorySchema(product.categoryId);
  const mpProfile = getMarketplaceProfile(previewMp);
  const isAmazon = previewMp === 'amazon';
  const titleCharCap = isAmazon ? mpProfile.titleLimitDefault : schema.titleCharLimit;
  const mobileCutLimit = mpProfile.mobileTitleFoldChars;

  const displayTitle = (product.seoTitle || product.productName || 'Untitled Product Listing').trim();
  const mrp = Number(product.mrp) || 0;
  const sellingPrice = Number(product.sellingPrice) || 0;
  const discountPct =
    mrp > sellingPrice && mrp > 0 ? Math.round(((mrp - sellingPrice) / mrp) * 100) : 0;

  const images = useMemo(
    () => (product.images || []).filter((img) => Boolean(img?.url)),
    [product.images],
  );
  const safeIdx = activeImgIdx < images.length ? activeImgIdx : 0;
  const activeImg = images[safeIdx];

  const mobileTruncated = displayTitle.length > mobileCutLimit;
  const mobileVisibleText = mobileTruncated
    ? `${displayTitle.slice(0, mobileCutLimit).trimEnd()}...`
    : displayTitle;

  const titleWithinLimit = displayTitle.length <= titleCharCap;

  const amazonBackendTerms = useMemo(() => {
    if (!isAmazon) return null;
    const kw = product.keywords;
    return buildAmazonBackendSearchTerms([
      kw?.primary,
      kw?.highIntent,
      kw?.longTail,
      kw?.secondary,
      kw?.synonyms,
      kw?.categoryTerms,
    ]);
  }, [isAmazon, product.keywords]);

  const specRows = useMemo(() => {
    const entries: Array<[string, string]> = [];
    if (product.brand) entries.push(['Brand', product.brand]);
    if (product.colour) entries.push(['Color', product.colour]);
    if (product.material) entries.push(['Material', product.material]);
    if (product.netQuantity) entries.push([isAmazon ? 'Net Quantity / Count' : 'Net Quantity', product.netQuantity]);
    if (product.packageContents) entries.push([isAmazon ? 'Included Components' : 'In The Box', product.packageContents]);
    if (product.warranty) entries.push(['Warranty', product.warranty]);
    if (product.countryOfOrigin) entries.push(['Country of Origin', product.countryOfOrigin]);
    for (const [k, v] of Object.entries(product.specifications || {})) {
      if (!v) continue;
      const attrLabel = schema.attributes.find((a) => a.key === k)?.label || k;
      entries.push([attrLabel, v]);
    }
    return entries.slice(0, compact ? 6 : 12);
  }, [product, schema, compact, isAmazon]);

  const renderThumb = (url: string | undefined, alt: string, className: string) => {
    if (!url || failedImages[url]) {
      return (
        <div
          className={`${className} bg-slate-100 dark:bg-slate-800/80 flex flex-col items-center justify-center text-slate-400 gap-1.5`}
        >
          <Package className="w-7 h-7" />
          <span className="text-[11px] font-medium">No Image</span>
        </div>
      );
    }
    return (
      <img
        src={url}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailedImages((prev) => ({ ...prev, [url]: true }))}
        className={`${className} object-contain bg-white`}
      />
    );
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
      {/* Simulator Toolbar */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Live {isAmazon ? 'Amazon India' : 'Flipkart'} Shopper Preview
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Simulated buyer view — verifies {mobileCutLimit}-char mobile cutoff, discount math, and{' '}
            {isAmazon ? '5 About-This-Item bullets' : 'Flipkart PDP layout'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Marketplace Preview Toggle */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setPreviewMp('flipkart')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                !isAmazon
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Flipkart
            </button>
            <button
              type="button"
              onClick={() => setPreviewMp('amazon')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                isAmazon
                  ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Amazon.in
            </button>
          </div>

          {/* Viewport Toggle */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setMode('mobile')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'mobile'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              Mobile
            </button>
            <button
              type="button"
              onClick={() => setMode('desktop')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'desktop'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              Desktop PDP
            </button>
          </div>
        </div>
      </div>

      {/* Title Cutoff Telemetry Bar */}
      <div className="px-4 py-2 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2 font-mono tabular-nums text-slate-600 dark:text-slate-400">
          <span>
            Title: {displayTitle.length}/{titleCharCap} chars
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Mobile fold: {Math.min(displayTitle.length, mobileCutLimit)}/{mobileCutLimit} chars
          </span>
          {isAmazon && amazonBackendTerms && (
            <>
              <span aria-hidden="true">·</span>
              <span>Backend terms: {amazonBackendTerms.byteLength}/250 bytes</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-1.5 font-medium">
          {titleWithinLimit ? (
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" /> Within {isAmazon ? 'Amazon 200-char' : 'Flipkart category'} cap
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
              <AlertTriangle className="w-3.5 h-3.5" /> Exceeds {titleCharCap} char cap
            </span>
          )}
        </div>
      </div>

      {mode === 'mobile' ? (
        /* Mobile Search Feed Simulation */
        <div className="p-5 bg-slate-100/70 dark:bg-slate-950/80 flex justify-center">
          <div className="w-full max-w-[356px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs">
            <div className="p-3.5 flex gap-3.5">
              <div className="w-24 h-28 shrink-0 rounded-lg border border-slate-100 dark:border-slate-800 overflow-hidden bg-white">
                {renderThumb(activeImg?.url, displayTitle, 'w-full h-full p-1')}
              </div>
              <div className="min-w-0 flex-1 flex flex-col justify-between space-y-1.5">
                <div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                    {isAmazon
                      ? `${product.brand || 'Seller Brand'} · amazon.in`
                      : `${product.brand || 'Unbranded'} · ${schema.name}`}
                  </div>
                  <div
                    className="text-[13px] font-semibold text-slate-900 dark:text-slate-100 leading-snug mt-0.5"
                    title={displayTitle}
                  >
                    {mobileVisibleText}
                  </div>
                  {product.colour && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {product.colour}
                      {product.netQuantity ? ` · ${product.netQuantity}` : ''}
                    </div>
                  )}
                </div>

                <div className="pt-1 space-y-1">
                  <div className="flex items-baseline gap-2 flex-wrap font-mono tabular-nums">
                    {isAmazon && discountPct > 0 && (
                      <span className="text-xs font-semibold text-red-600 dark:text-red-400">
                        -{discountPct}%
                      </span>
                    )}
                    <span className="text-base font-bold text-slate-900 dark:text-slate-50">
                      ₹{sellingPrice > 0 ? sellingPrice.toLocaleString('en-IN') : '—'}
                    </span>
                    {mrp > sellingPrice && (
                      <span className="text-xs text-slate-400 line-through">
                        {isAmazon ? `M.R.P.: ₹${mrp.toLocaleString('en-IN')}` : `₹${mrp.toLocaleString('en-IN')}`}
                      </span>
                    )}
                    {!isAmazon && discountPct > 0 && (
                      <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        {discountPct}% off
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {product.keyFeatures?.[0]
                      ? product.keyFeatures[0].slice(0, 52)
                      : isAmazon
                        ? 'Add 5 About-this-item bullets for Amazon search indexing'
                        : 'Add key highlights to boost click-through clarity'}
                  </div>
                </div>
              </div>
            </div>
            {mobileTruncated && (
              <div className="px-3.5 py-2 border-t border-slate-100 dark:border-slate-800 bg-amber-50/60 dark:bg-amber-950/20 text-[11px] text-amber-800 dark:text-amber-300">
                Fold cutoff preview: Keep brand, core keyword, and pack size inside the first {mobileCutLimit} characters.
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Desktop Product Detail Page (PDP) Simulation */
        <div className="p-5 grid grid-cols-1 md:grid-cols-12 gap-6">
          {/* Left Gallery */}
          <div className="md:col-span-5 space-y-3">
            <div className="aspect-square rounded-lg border border-slate-200 dark:border-slate-800 bg-white overflow-hidden p-3">
              {renderThumb(activeImg?.url, displayTitle, 'w-full h-full')}
            </div>
            {images.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {images.slice(0, 6).map((img, idx) => (
                  <button
                    key={img.id || idx}
                    type="button"
                    onClick={() => setActiveImgIdx(idx)}
                    className={`w-12 h-12 rounded-md border overflow-hidden shrink-0 bg-white p-0.5 transition-colors ${
                      safeIdx === idx
                        ? 'border-blue-600 ring-1 ring-blue-600'
                        : 'border-slate-200 dark:border-slate-700 hover:border-slate-400'
                    }`}
                  >
                    {renderThumb(img.url, img.alt || displayTitle, 'w-full h-full')}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right PDP Content */}
          <div className="md:col-span-7 space-y-4 min-w-0">
            <div className="space-y-1">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {isAmazon
                  ? `Visit the ${product.brand || 'Seller'} Store · ${schema.name}`
                  : `Home / ${schema.name} / ${product.brand || 'Seller Brand'}`}
              </div>
              <h4 className="text-base font-bold text-slate-900 dark:text-slate-50 leading-snug">
                {displayTitle}
              </h4>
            </div>

            <div className="flex items-baseline gap-2.5 flex-wrap font-mono tabular-nums pb-3 border-b border-slate-100 dark:border-slate-800">
              {isAmazon && discountPct > 0 && (
                <span className="text-lg font-medium text-red-600 dark:text-red-400">
                  -{discountPct}%
                </span>
              )}
              <span className="text-2xl font-bold text-slate-900 dark:text-slate-50">
                ₹{sellingPrice > 0 ? sellingPrice.toLocaleString('en-IN') : '—'}
              </span>
              {mrp > sellingPrice && (
                <span className="text-sm text-slate-400 line-through">
                  {isAmazon ? `M.R.P.: ₹${mrp.toLocaleString('en-IN')}` : `₹${mrp.toLocaleString('en-IN')}`}
                </span>
              )}
              {!isAmazon && discountPct > 0 && (
                <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                  {discountPct}% off
                </span>
              )}
            </div>

            {/* Highlights / About This Item */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200">
                <span>{isAmazon ? 'About this item' : 'Highlights'}</span>
                {isAmazon && (
                  <span className="text-[11px] font-mono font-normal text-slate-400">
                    {Math.min((product.keyFeatures || []).filter(Boolean).length, 5)}/5 bullets shown on Amazon
                  </span>
                )}
              </div>
              {(product.keyFeatures || []).filter(Boolean).length > 0 ? (
                <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                  {(product.keyFeatures || [])
                    .filter(Boolean)
                    .slice(0, isAmazon ? 5 : compact ? 5 : 8)
                    .map((feat, idx) => (
                      <li key={idx}>{feat}</li>
                    ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-400 italic">
                  {isAmazon ? 'No About-this-item bullets added yet.' : 'No product highlights added yet.'}
                </p>
              )}
            </div>

            {/* Description */}
            {!compact && product.description && (
              <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {isAmazon ? 'Product Description' : 'Description'}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-4">
                  {product.description}
                </p>
              </div>
            )}

            {/* Specifications Table */}
            {specRows.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {isAmazon ? 'Product Details' : 'Specifications'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                  {specRows.map(([k, v]) => (
                    <div
                      key={k}
                      className="flex justify-between gap-2 border-b border-slate-100 dark:border-slate-800/60 pb-1"
                    >
                      <span className="text-slate-500 dark:text-slate-400 truncate">{k}</span>
                      <span className="font-medium text-slate-800 dark:text-slate-200 text-right truncate">
                        {v}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Amazon 250-Byte Backend Search Terms Preview */}
            {isAmazon && amazonBackendTerms && (
              <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Amazon Backend Search Terms (<span className="font-mono font-normal">generic_keywords</span>)
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-500">
                    {amazonBackendTerms.byteLength} / 250 bytes ({amazonBackendTerms.wordCount} terms)
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      amazonBackendTerms.byteLength >= 120 ? 'bg-emerald-600' : 'bg-amber-500'
                    }`}
                    style={{ width: `${Math.min(100, Math.round((amazonBackendTerms.byteLength / 250) * 100))}%` }}
                  />
                </div>
                <p className="text-[11px] font-mono text-slate-600 dark:text-slate-400 leading-relaxed break-words bg-slate-50 dark:bg-slate-950 p-2 rounded border border-slate-200 dark:border-slate-800">
                  {amazonBackendTerms.terms || 'Add search keywords to populate Amazon generic_keywords (250-byte limit).'}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
