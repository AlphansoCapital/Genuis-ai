import {
  getCategorySchema,
  type FlipkartCategorySchema,
} from './categories.ts';
import {
  buildAmazonBackendSearchTerms,
  type MarketplaceId,
} from './marketplace.ts';
import type {
  ProductImageRecord,
  ProductKeywordsRecord,
  QualityFindingRecord,
  QualityReportRecord,
  SeoBreakdownRecord,
} from '../db/schema.ts';

export interface ProductListingInput {
  sku: string;
  productName: string;
  brand: string;
  categoryId: string;
  genericName?: string | null;
  modelName?: string | null;
  colour?: string | null;
  material?: string | null;
  size?: string | null;
  dimensions?: string | null;
  weight?: string | null;
  packQuantity?: string | null;
  netQuantity?: string | null;
  targetAudience?: string | null;
  manufacturerDetails?: string | null;
  countryOfOrigin?: string | null;
  packageContents?: string | null;
  warranty?: string | null;
  complianceDeclarations?: string | null;
  mrp?: number | null;
  sellingPrice?: number | null;
  seoTitle?: string | null;
  description?: string | null;
  keyFeatures?: string[] | null;
  keywords?: ProductKeywordsRecord | null;
  specifications?: Record<string, string> | null;
  images?: ProductImageRecord[] | null;
}

const PROHIBITED_PROMO_PHRASES = [
  'best seller',
  'bestseller',
  '100% genuine',
  '100% original',
  'cheapest',
  'free shipping',
  'free delivery',
  'limited offer',
  'discount',
  'buy now',
  'hot deal',
  'guaranteed cure',
  'cures cancer',
  'miracle cure',
  'number 1',
  '#1',
  "amazon's choice",
  'amazon choice',
];

const DIMENSION_PATTERN = /^\d+(\.\d+)?\s*[x×]\s*\d+(\.\d+)?(\s*[x×]\s*\d+(\.\d+)?)?\s*(cm|mm|in|inch|inches|m)?$/i;

function normalizeWords(str: string): string[] {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

function getAllKeywords(keywords?: ProductKeywordsRecord | null): string[] {
  if (!keywords) return [];
  return [
    ...(keywords.primary || []),
    ...(keywords.secondary || []),
    ...(keywords.longTail || []),
    ...(keywords.highIntent || []),
    ...(keywords.synonyms || []),
    ...(keywords.categoryTerms || []),
  ]
    .map((k) => k.trim())
    .filter(Boolean);
}

function detectKeywordStuffing(text: string): { stuffed: boolean; repeatedWords: string[] } {
  const words = normalizeWords(text);
  const stopWords = new Set(['for', 'and', 'with', 'the', 'from', 'set', 'pack', 'pcs', 'use', 'your', 'that', 'this']);
  const counts = new Map<string, number>();
  for (const w of words) {
    if (stopWords.has(w)) continue;
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  const repeated: string[] = [];
  for (const [word, count] of counts.entries()) {
    if (count >= 3) {
      repeated.push(`${word} (${count}x)`);
    }
  }
  return { stuffed: repeated.length > 0, repeatedWords: repeated };
}

export function evaluateListingSeo(
  product: ProductListingInput,
  marketplace: MarketplaceId = 'flipkart',
): {
  seoScore: number;
  breakdown: SeoBreakdownRecord;
} {
  const schema: FlipkartCategorySchema = getCategorySchema(product.categoryId);
  const titleCharLimit = marketplace === 'amazon' ? 200 : schema.titleCharLimit;
  const minTitleIdeal = marketplace === 'amazon' ? 70 : 45;
  const marketplaceLabel = marketplace === 'amazon' ? 'Amazon India' : 'Flipkart';
  const suggestions: SeoBreakdownRecord['suggestions'] = [];

  const title = (product.seoTitle || '').trim();
  const desc = (product.description || '').trim();
  const brand = (product.brand || '').trim();
  const features = product.keyFeatures || [];
  const allKeywords = getAllKeywords(product.keywords);
  const specs = product.specifications || {};

  // 1. Title Optimisation (0-100)
  let titleScore = 0;
  if (title.length > 0) {
    if (title.length >= minTitleIdeal && title.length <= titleCharLimit) {
      titleScore += 35;
    } else if (title.length > titleCharLimit) {
      titleScore += 15;
      suggestions.push({
        area: 'Title',
        severity: 'high',
        message: `Title is ${title.length} chars, exceeding the ${titleCharLimit}-char ${marketplaceLabel} guideline for ${schema.name}.`,
        source: 'deterministic_rule',
      });
    } else {
      titleScore += 18;
      suggestions.push({
        area: 'Title',
        severity: 'medium',
        message: `Title is only ${title.length} chars. Aim for ${minTitleIdeal}–${titleCharLimit} chars for ${marketplaceLabel} with product type, key attribute, and pack quantity.`,
        source: 'deterministic_rule',
      });
    }

    if (brand && title.toLowerCase().includes(brand.toLowerCase())) {
      titleScore += 20;
    } else if (brand) {
      suggestions.push({
        area: 'Title',
        severity: 'medium',
        message: `Start the Flipkart title with brand name "${brand}" for clear catalog hierarchy.`,
        source: 'deterministic_rule',
      });
    }

    const titleStuffing = detectKeywordStuffing(title);
    if (!titleStuffing.stuffed) {
      titleScore += 25;
    } else {
      titleScore += 5;
      suggestions.push({
        area: 'Title',
        severity: 'high',
        message: `Possible keyword stuffing in title: repeated terms ${titleStuffing.repeatedWords.join(', ')}.`,
        source: 'deterministic_rule',
      });
    }

    const lowerTitle = title.toLowerCase();
    const hasProhibited = PROHIBITED_PROMO_PHRASES.some((p) => lowerTitle.includes(p));
    const isAllCaps = title.length > 10 && title === title.toUpperCase();
    if (!hasProhibited && !isAllCaps) {
      titleScore += 20;
    } else {
      suggestions.push({
        area: 'Title',
        severity: 'high',
        message: isAllCaps
          ? 'Avoid ALL-CAPS titles; use clean Title Case.'
          : 'Remove promotional claims (e.g. "Best Seller", "100% Genuine", "Free Shipping") from the title.',
        source: 'deterministic_rule',
      });
    }
  } else {
    suggestions.push({
      area: 'Title',
      severity: 'high',
      message: 'SEO title is missing. Generate or enter a keyword-rich, natural title.',
      source: 'deterministic_rule',
    });
  }

  // 2. Keyword Optimisation (0-100)
  let keywordScore = 0;
  const uniqueKeywords = Array.from(new Set(allKeywords.map((k) => k.toLowerCase())));
  const duplicationRatio = allKeywords.length > 0 ? uniqueKeywords.length / allKeywords.length : 0;

  if (uniqueKeywords.length >= 15) keywordScore += 35;
  else if (uniqueKeywords.length >= 8) keywordScore += 24;
  else if (uniqueKeywords.length > 0) keywordScore += 12;
  else {
    suggestions.push({
      area: 'Keywords',
      severity: 'high',
      message: 'No search keywords added. Populate primary, secondary, long-tail, and high-intent keywords.',
      source: 'deterministic_rule',
    });
  }

  const kwGroupsFilled = [
    (product.keywords?.primary?.length || 0) > 0,
    (product.keywords?.secondary?.length || 0) > 0,
    (product.keywords?.longTail?.length || 0) > 0,
    (product.keywords?.highIntent?.length || 0) > 0,
    (product.keywords?.synonyms?.length || 0) > 0,
    (product.keywords?.categoryTerms?.length || 0) > 0,
  ].filter(Boolean).length;
  keywordScore += Math.round((kwGroupsFilled / 6) * 35);

  if (duplicationRatio >= 0.9 || allKeywords.length === 0) {
    keywordScore += 15;
  } else {
    suggestions.push({
      area: 'Keywords',
      severity: 'low',
      message: `Duplicate keywords detected (${allKeywords.length - uniqueKeywords.length} duplicates). Deduplicate to widen search coverage.`,
      source: 'deterministic_rule',
    });
  }

  const primaryKws = product.keywords?.primary || [];
  const primaryInTitle = primaryKws.filter((k) => title.toLowerCase().includes(k.toLowerCase())).length;
  if (primaryKws.length > 0 && primaryInTitle > 0) {
    keywordScore += 15;
  } else if (primaryKws.length > 0) {
    suggestions.push({
      area: 'Keywords',
      severity: 'medium',
      message: `Include at least one primary keyword (e.g. "${primaryKws[0]}") naturally in the SEO title.`,
      source: 'deterministic_rule',
    });
  }

  // 3. Description Optimisation (0-100)
  let descScore = 0;
  if (desc.length >= schema.descriptionMinChars && desc.length <= schema.descriptionMaxChars) {
    descScore += 40;
  } else if (desc.length > 0) {
    descScore += 18;
    suggestions.push({
      area: 'Description',
      severity: 'medium',
      message:
        desc.length < schema.descriptionMinChars
          ? `Description is ${desc.length} chars; expand to at least ${schema.descriptionMinChars} chars focusing on customer benefits and usage.`
          : `Description exceeds ${schema.descriptionMaxChars} chars; tighten for shopper readability.`,
      source: 'deterministic_rule',
    });
  } else {
    suggestions.push({
      area: 'Description',
      severity: 'high',
      message: 'Product description is empty.',
      source: 'deterministic_rule',
    });
  }

  const sentences = desc.split(/[.!?]+/).filter((s) => s.trim().length > 10);
  const avgWordsPerSentence =
    sentences.length > 0
      ? sentences.reduce((sum, s) => sum + s.trim().split(/\s+/).length, 0) / sentences.length
      : 0;
  if (sentences.length >= 3 && avgWordsPerSentence >= 8 && avgWordsPerSentence <= 26) {
    descScore += 30;
  } else if (sentences.length >= 2) {
    descScore += 18;
  }

  const descLower = desc.toLowerCase();
  const kwCoveredInDesc = uniqueKeywords.filter((k) => descLower.includes(k)).length;
  if (kwCoveredInDesc >= 3) descScore += 30;
  else if (kwCoveredInDesc >= 1) descScore += 18;
  else if (uniqueKeywords.length > 0) {
    suggestions.push({
      area: 'Description',
      severity: 'medium',
      message: 'Weave 3–5 primary or long-tail keywords naturally into the product description.',
      source: 'deterministic_rule',
    });
  }

  // 4. Attribute Completeness (0-100)
  const coreChecks = [
    Boolean(product.sku?.trim()),
    Boolean(product.brand?.trim()),
    Boolean(product.genericName?.trim()),
    Boolean(product.countryOfOrigin?.trim()),
    Boolean(product.netQuantity?.trim()),
    Boolean(product.packageContents?.trim()),
    Boolean(product.manufacturerDetails?.trim()),
    Boolean(product.colour?.trim()),
    Boolean(product.material?.trim()),
  ];
  const mandatoryCatAttrs = schema.attributes.filter((a) => a.mandatory);
  const filledMandatoryCatAttrs = mandatoryCatAttrs.filter((a) => Boolean(specs[a.key]?.trim())).length;
  const optionalCatAttrs = schema.attributes.filter((a) => !a.mandatory);
  const filledOptionalCatAttrs = optionalCatAttrs.filter((a) => Boolean(specs[a.key]?.trim())).length;

  const coreRatio = coreChecks.filter(Boolean).length / coreChecks.length;
  const catMandRatio = mandatoryCatAttrs.length > 0 ? filledMandatoryCatAttrs / mandatoryCatAttrs.length : 1;
  const catOptRatio = optionalCatAttrs.length > 0 ? filledOptionalCatAttrs / optionalCatAttrs.length : 1;
  const attributeScore = Math.round(coreRatio * 45 + catMandRatio * 45 + catOptRatio * 10);

  if (filledMandatoryCatAttrs < mandatoryCatAttrs.length) {
    const missingNames = mandatoryCatAttrs
      .filter((a) => !specs[a.key]?.trim())
      .map((a) => a.label);
    suggestions.push({
      area: 'Attributes',
      severity: 'high',
      message: `Missing mandatory ${schema.name} attributes: ${missingNames.join(', ')}.`,
      source: 'deterministic_rule',
    });
  }

  // 5. Search Relevance (0-100)
  const combinedCopy = `${title} ${desc} ${features.join(' ')}`.toLowerCase();
  const productNameWords = normalizeWords(product.productName || '');
  const matchedNameWords = productNameWords.filter((w) => combinedCopy.includes(w)).length;
  const nameAlignment = productNameWords.length > 0 ? matchedNameWords / productNameWords.length : 0.5;
  const kwHitRatio =
    uniqueKeywords.length > 0
      ? Math.min(1, uniqueKeywords.filter((k) => combinedCopy.includes(k)).length / Math.min(uniqueKeywords.length, 8))
      : 0;
  const searchRelevance = Math.round(nameAlignment * 50 + kwHitRatio * 50);

  // 6. Content Quality (0-100)
  let contentQuality = 0;
  if (features.length >= schema.minFeatures && features.length <= schema.maxFeatures) {
    contentQuality += 35;
  } else if (features.length > 0) {
    contentQuality += 15;
    suggestions.push({
      area: 'Key Features',
      severity: 'medium',
      message: `Provide between ${schema.minFeatures} and ${schema.maxFeatures} benefit-focused bullet highlights (currently ${features.length}).`,
      source: 'deterministic_rule',
    });
  } else {
    suggestions.push({
      area: 'Key Features',
      severity: 'high',
      message: 'Add 5–10 key feature highlights to improve shopper conversion and clarity.',
      source: 'deterministic_rule',
    });
  }

  const images = product.images || [];
  const validImages = images.filter((img) => img.url && img.status !== 'broken');
  if (validImages.length >= 3) contentQuality += 30;
  else if (validImages.length >= 1) {
    contentQuality += 18;
    suggestions.push({
      area: 'Images',
      severity: 'low',
      message: `Only ${validImages.length} image(s) attached. Add 3–5 clean studio angles for better marketplace presentation.`,
      source: 'deterministic_rule',
    });
  } else {
    suggestions.push({
      area: 'Images',
      severity: 'high',
      message: 'No valid product image URL attached.',
      source: 'deterministic_rule',
    });
  }

  const hasPricing = (product.mrp || 0) > 0 && (product.sellingPrice || 0) > 0 && (product.sellingPrice || 0) <= (product.mrp || 0);
  if (hasPricing) contentQuality += 15;
  else {
    suggestions.push({
      area: 'Pricing',
      severity: 'medium',
      message: 'Ensure both MRP and Selling Price are populated and Selling Price does not exceed MRP.',
      source: 'deterministic_rule',
    });
  }

  const copyHasProhibited = PROHIBITED_PROMO_PHRASES.some((p) => combinedCopy.includes(p));
  if (!copyHasProhibited) contentQuality += 20;
  else {
    suggestions.push({
      area: 'Compliance',
      severity: 'high',
      message: 'Remove unsupported claims or promotional language from listing copy to reduce marketplace rejection risk.',
      source: 'deterministic_rule',
    });
  }

  const seoScore = Math.min(
    100,
    Math.round(
      titleScore * 0.22 +
        keywordScore * 0.18 +
        descScore * 0.18 +
        attributeScore * 0.18 +
        searchRelevance * 0.12 +
        contentQuality * 0.12,
    ),
  );

  return {
    seoScore,
    breakdown: {
      titleOptimisation: Math.min(100, titleScore),
      keywordOptimisation: Math.min(100, keywordScore),
      descriptionOptimisation: Math.min(100, descScore),
      attributeCompleteness: Math.min(100, attributeScore),
      searchRelevance: Math.min(100, searchRelevance),
      contentQuality: Math.min(100, contentQuality),
      suggestions,
    },
  };
}

export function evaluateListingQuality(
  product: ProductListingInput,
  marketplace: MarketplaceId = 'flipkart',
): QualityReportRecord {
  const schema = getCategorySchema(product.categoryId);
  const titleCharLimit = marketplace === 'amazon' ? 200 : schema.titleCharLimit;
  const marketplaceLabel = marketplace === 'amazon' ? 'Amazon Seller Central' : 'Flipkart';
  const findings: QualityFindingRecord[] = [];
  const specs = product.specifications || {};

  // Mandatory core fields
  if (!product.sku?.trim()) {
    findings.push({
      code: 'MISSING_SKU',
      field: 'sku',
      severity: 'ERROR',
      message: 'Seller SKU ID is mandatory for Flipkart upload.',
      autoFixable: true,
      suggestedValue: `SKU-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    });
  }
  if (!product.brand?.trim()) {
    findings.push({
      code: 'MISSING_BRAND',
      field: 'brand',
      severity: 'ERROR',
      message: 'Brand name is missing.',
      autoFixable: false,
    });
  }
  if (!product.genericName?.trim()) {
    findings.push({
      code: 'MISSING_GENERIC_NAME',
      field: 'genericName',
      severity: 'ERROR',
      message: 'Generic Name is mandatory under Legal Metrology compliance.',
      autoFixable: true,
      suggestedValue: schema.name.replace(/&.*/, '').trim(),
    });
  }
  if (!product.countryOfOrigin?.trim()) {
    findings.push({
      code: 'MISSING_COO',
      field: 'countryOfOrigin',
      severity: 'ERROR',
      message: 'Country of Origin is mandatory on Flipkart.',
      autoFixable: true,
      suggestedValue: 'India',
    });
  }
  if (!product.netQuantity?.trim()) {
    findings.push({
      code: 'MISSING_NET_QTY',
      field: 'netQuantity',
      severity: 'ERROR',
      message: 'Net Quantity is mandatory.',
      autoFixable: true,
      suggestedValue: `${product.packQuantity || '1'} Unit`,
    });
  }
  if (!product.packageContents?.trim()) {
    findings.push({
      code: 'MISSING_SALES_PACKAGE',
      field: 'packageContents',
      severity: 'ERROR',
      message: 'Sales Package / Package Contents is required.',
      autoFixable: true,
      suggestedValue: `${product.packQuantity || '1'} x ${product.productName || 'Product'}`,
    });
  }
  if (!product.manufacturerDetails?.trim()) {
    findings.push({
      code: 'MISSING_MANUFACTURER',
      field: 'manufacturerDetails',
      severity: 'WARNING',
      message: 'Manufacturer / Packer details should be populated for Legal Metrology compliance.',
      autoFixable: false,
    });
  }

  // Title checks
  const title = (product.seoTitle || '').trim();
  if (!title) {
    findings.push({
      code: 'MISSING_TITLE',
      field: 'seoTitle',
      severity: 'ERROR',
      message: 'SEO Product Title is empty.',
      autoFixable: false,
    });
  } else {
    if (title.length > titleCharLimit) {
      findings.push({
        code: 'TITLE_TOO_LONG',
        field: 'seoTitle',
        severity: 'ERROR',
        message: `Title (${title.length} chars) exceeds ${titleCharLimit} character limit for ${marketplaceLabel}.`,
        autoFixable: true,
        suggestedValue: title.slice(0, titleCharLimit - 1).trim(),
      });
    }
    if (title.length > 10 && title === title.toUpperCase()) {
      findings.push({
        code: 'TITLE_ALL_CAPS',
        field: 'seoTitle',
        severity: 'WARNING',
        message: 'Title is in ALL CAPS, which hurts readability and may fail QC.',
        autoFixable: true,
        suggestedValue: title
          .toLowerCase()
          .replace(/\b\w/g, (c) => c.toUpperCase()),
      });
    }
    const stuffing = detectKeywordStuffing(title);
    if (stuffing.stuffed) {
      findings.push({
        code: 'KEYWORD_STUFFING',
        field: 'seoTitle',
        severity: 'WARNING',
        message: `Repeated keywords in title: ${stuffing.repeatedWords.join(', ')}.`,
        autoFixable: false,
      });
    }
  }

  // Pricing checks
  if ((product.mrp || 0) <= 0 || (product.sellingPrice || 0) <= 0) {
    findings.push({
      code: 'MISSING_PRICING',
      field: 'sellingPrice',
      severity: 'WARNING',
      message: 'MRP and Selling Price must be greater than ₹0 before Seller Hub upload.',
      autoFixable: false,
    });
  } else if ((product.sellingPrice || 0) > (product.mrp || 0)) {
    findings.push({
      code: 'PRICE_EXCEEDS_MRP',
      field: 'sellingPrice',
      severity: 'ERROR',
      message: `Selling Price (₹${product.sellingPrice}) cannot be higher than MRP (₹${product.mrp}).`,
      autoFixable: true,
      suggestedValue: String(product.mrp),
    });
  }

  // Category mandatory attributes & enum validation
  for (const attr of schema.attributes) {
    const val = (specs[attr.key] || '').trim();
    if (attr.mandatory && !val) {
      findings.push({
        code: `MISSING_ATTR_${attr.key.toUpperCase()}`,
        field: `specifications.${attr.key}`,
        severity: 'ERROR',
        message: `Missing mandatory category attribute "${attr.label}" for ${schema.name}.`,
        autoFixable: Boolean(attr.recommendedValues?.[0]),
        suggestedValue: attr.recommendedValues?.[0],
      });
    } else if (val && attr.dataType === 'enum' && attr.allowedValues && !attr.allowedValues.includes(val)) {
      findings.push({
        code: `INVALID_ENUM_${attr.key.toUpperCase()}`,
        field: `specifications.${attr.key}`,
        severity: 'WARNING',
        message: `"${val}" is not a standard value for "${attr.label}". Recommended: ${attr.allowedValues.join(', ')}.`,
        autoFixable: Boolean(attr.recommendedValues?.[0]),
        suggestedValue: attr.recommendedValues?.[0],
      });
    }
  }

  // Dimensions format check
  if (product.dimensions?.trim() && !DIMENSION_PATTERN.test(product.dimensions.trim())) {
    findings.push({
      code: 'INVALID_DIMENSIONS_FORMAT',
      field: 'dimensions',
      severity: 'WARNING',
      message: `Dimensions "${product.dimensions}" should follow L x W x H cm format (e.g. 15 x 10 x 5 cm).`,
      autoFixable: false,
    });
  }

  // Image URL checks
  const images = product.images || [];
  if (images.length === 0) {
    findings.push({
      code: 'MISSING_IMAGES',
      field: 'images',
      severity: 'ERROR',
      message: 'At least one accessible Main Image URL is required for Flipkart listing.',
      autoFixable: false,
    });
  } else {
    const brokenImages = images.filter((img) => img.status === 'broken');
    if (brokenImages.length > 0) {
      findings.push({
        code: 'BROKEN_IMAGE_URL',
        field: 'images',
        severity: 'ERROR',
        message: `${brokenImages.length} image URL(s) failed accessibility verification.`,
        autoFixable: false,
      });
    }
  }

  // Policy & unsupported claims check
  const allCopy = `${title} ${product.description || ''} ${(product.keyFeatures || []).join(' ')}`.toLowerCase();
  const matchedPolicies = PROHIBITED_PROMO_PHRASES.filter((phrase) => allCopy.includes(phrase));
  if (matchedPolicies.length > 0) {
    findings.push({
      code: 'POLICY_RISK_CLAIMS',
      field: 'description',
      severity: 'ERROR',
      message: `Marketplace policy risk: remove prohibited promotional/unsupported terms (${matchedPolicies.join(', ')}).`,
      autoFixable: false,
    });
  }

  // Duplicate feature check
  const features = product.keyFeatures || [];
  if (features.length < 5) {
    findings.push({
      code: 'LOW_FEATURE_COUNT',
      field: 'keyFeatures',
      severity: 'WARNING',
      message: `Only ${features.length} key features found; Flipkart listings perform best with 5–10 distinct bullet points.`,
      autoFixable: false,
    });
  } else {
    const normalizedSet = new Set(features.map((f) => f.trim().toLowerCase()));
    if (normalizedSet.size < features.length) {
      findings.push({
        code: 'DUPLICATE_FEATURES',
        field: 'keyFeatures',
        severity: 'WARNING',
        message: 'Duplicate key feature highlights detected.',
        autoFixable: true,
      });
    }
  }

  const errorCount = findings.filter((f) => f.severity === 'ERROR').length;
  const warningCount = findings.filter((f) => f.severity === 'WARNING').length;
  const score = Math.max(0, 100 - errorCount * 16 - warningCount * 5);
  const status: QualityReportRecord['status'] =
    errorCount > 0 ? 'ERROR' : warningCount > 0 ? 'WARNING' : 'PASS';

  return {
    status,
    score,
    errorCount,
    warningCount,
    findings,
    checkedAt: new Date().toISOString(),
  };
}

// ============================================================================
// INTERACTIVE SEO CHECKLIST & INSTANT KEYWORD INSERTION ENGINE
// ============================================================================

export type KeywordInsertTarget = 'title' | 'description' | 'features' | 'keywords';

export interface SeoChecklistItem {
  id: string;
  dimension: 'Title' | 'Keywords' | 'Description' | 'Search Relevance' | 'Key Features' | 'Compliance';
  title: string;
  detail: string;
  status: 'passed' | 'actionable';
  actionLabel?: string;
  keywordsToInsert?: string[];
  patch?: Partial<ProductListingInput>;
  changeSummary?: string;
  projectedSeoScore: number;
  scoreDelta: number;
}

export interface MissingKeywordEntry {
  keyword: string;
  source: 'primary' | 'highIntent' | 'longTail' | 'secondary' | 'custom';
  inTitle: boolean;
  inDescription: boolean;
  inFeatures: boolean;
  canInsertInTitle: boolean;
}

export interface InteractiveSeoChecklistResult {
  currentScore: number;
  passedCount: number;
  actionableCount: number;
  items: SeoChecklistItem[];
  missingKeywords: MissingKeywordEntry[];
}

function toCleanTitleCase(str: string): string {
  const minor = new Set(['for', 'and', 'with', 'of', 'in', 'to', 'the', 'a', 'an', 'by', 'on']);
  return str
    .trim()
    .split(/\s+/)
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (idx > 0 && minor.has(lower)) return lower;
      if (/^[0-9]+[a-z]+$/i.test(word) || /^(usb-c|hdmi|pd|uv|led|pvc|pu|spf|bpa)$/i.test(word)) {
        return word.toUpperCase();
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

function trimToWordBoundary(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(' ');
  return (lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace) : sliced).replace(/[,;\-–|]+$/, '').trim();
}

function stripProhibitedPhrases(text: string): string {
  let result = text;
  for (const phrase of PROHIBITED_PROMO_PHRASES) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), '');
  }
  return result
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;!?])/g, '$1')
    .replace(/([,.\-–])\s*\1+/g, '$1')
    .trim();
}

function formatListHuman(terms: string[]): string {
  if (terms.length === 0) return '';
  if (terms.length === 1) return terms[0];
  if (terms.length === 2) return `${terms[0]} and ${terms[1]}`;
  return `${terms.slice(0, -1).join(', ')}, and ${terms[terms.length - 1]}`;
}

export function insertKeywordIntoListing(
  product: ProductListingInput,
  rawKeyword: string,
  target: KeywordInsertTarget,
  marketplace: MarketplaceId = 'flipkart',
): {
  patch: Partial<ProductListingInput>;
  changeSummary: string;
  applied: boolean;
  reason?: string;
} {
  const keyword = rawKeyword.trim();
  if (!keyword) {
    return { patch: {}, changeSummary: '', applied: false, reason: 'Keyword is empty.' };
  }
  const schema = getCategorySchema(product.categoryId);
  const titleCharLimit = marketplace === 'amazon' ? 200 : schema.titleCharLimit;
  const marketplaceLabel = marketplace === 'amazon' ? 'Amazon' : 'Flipkart';
  const kwLower = keyword.toLowerCase();

  if (target === 'title') {
    const currentTitle = (product.seoTitle || product.productName || '').trim();
    if (currentTitle.toLowerCase().includes(kwLower)) {
      return { patch: {}, changeSummary: '', applied: false, reason: `"${keyword}" is already in the SEO title.` };
    }
    const formattedKw = toCleanTitleCase(keyword);
    const separator = currentTitle.includes(' - ') ? ', ' : ' - ';
    const candidate = currentTitle ? `${currentTitle}${separator}${formattedKw}` : formattedKw;
    if (candidate.length > titleCharLimit) {
      return {
        patch: {},
        changeSummary: '',
        applied: false,
        reason: `Adding "${keyword}" would exceed the ${titleCharLimit}-character ${marketplaceLabel} title limit.`,
      };
    }
    if (detectKeywordStuffing(candidate).stuffed) {
      return {
        patch: {},
        changeSummary: '',
        applied: false,
        reason: `Adding "${keyword}" would repeat words already used multiple times in the title.`,
      };
    }
    return {
      patch: { seoTitle: candidate },
      changeSummary: `Inserted "${keyword}" into SEO Title`,
      applied: true,
    };
  }

  if (target === 'description') {
    const currentDesc = (product.description || '').trim();
    if (currentDesc.toLowerCase().includes(kwLower)) {
      return { patch: {}, changeSummary: '', applied: false, reason: `"${keyword}" is already in the description.` };
    }
    const productRef = (product.genericName || product.productName || 'product').trim();
    const sentence = `Ideal for everyday shoppers searching for ${keyword}, this ${productRef} delivers dependable performance and practical convenience.`;
    const nextDesc = currentDesc
      ? `${currentDesc.replace(/[.!?]*$/, '.')} ${sentence}`
      : `${product.brand ? `${product.brand} ` : ''}${product.productName || productRef} is crafted for reliable daily use. ${sentence}`;
    return {
      patch: { description: nextDesc.slice(0, schema.descriptionMaxChars) },
      changeSummary: `Inserted "${keyword}" into Product Description`,
      applied: true,
    };
  }

  if (target === 'features') {
    const currentFeatures = [...(product.keyFeatures || [])];
    if (currentFeatures.some((f) => f.toLowerCase().includes(kwLower))) {
      return { patch: {}, changeSummary: '', applied: false, reason: `"${keyword}" is already covered in highlights.` };
    }
    const bullet = `${toCleanTitleCase(keyword)}: Thoughtfully designed for practical everyday use and dependable results.`;
    const nextFeatures =
      currentFeatures.length >= schema.maxFeatures
        ? [...currentFeatures.slice(0, schema.maxFeatures - 1), bullet]
        : [...currentFeatures, bullet];
    return {
      patch: { keyFeatures: nextFeatures },
      changeSummary: `Added "${keyword}" highlight to Key Features`,
      applied: true,
    };
  }

  // target === 'keywords'
  const currentKw: ProductKeywordsRecord = {
    primary: [...(product.keywords?.primary || [])],
    secondary: [...(product.keywords?.secondary || [])],
    longTail: [...(product.keywords?.longTail || [])],
    highIntent: [...(product.keywords?.highIntent || [])],
    synonyms: [...(product.keywords?.synonyms || [])],
    categoryTerms: [...(product.keywords?.categoryTerms || [])],
  };
  const existingAll = new Set(getAllKeywords(currentKw).map((k) => k.toLowerCase()));
  if (existingAll.has(kwLower)) {
    return { patch: {}, changeSummary: '', applied: false, reason: `"${keyword}" is already indexed in search keywords.` };
  }
  const bucket = keyword.split(/\s+/).length >= 3 ? 'longTail' : 'primary';
  currentKw[bucket] = [...currentKw[bucket], keyword];
  return {
    patch: { keywords: currentKw },
    changeSummary: `Indexed "${keyword}" into search keywords`,
    applied: true,
  };
}

export function buildInteractiveSeoChecklist(
  product: ProductListingInput,
  customKeywords: string[] = [],
  marketplace: MarketplaceId = 'flipkart',
): InteractiveSeoChecklistResult {
  const schema = getCategorySchema(product.categoryId);
  const titleCharLimit = marketplace === 'amazon' ? 200 : schema.titleCharLimit;
  const minTitleIdeal = marketplace === 'amazon' ? 70 : 45;
  const marketplaceLabel = marketplace === 'amazon' ? 'Amazon' : 'Flipkart';
  const currentEval = evaluateListingSeo(product, marketplace);
  const currentScore = currentEval.seoScore;

  const title = (product.seoTitle || '').trim();
  const titleLower = title.toLowerCase();
  const desc = (product.description || '').trim();
  const descLower = desc.toLowerCase();
  const brand = (product.brand || '').trim();
  const features = [...(product.keyFeatures || [])];
  const featuresLower = features.join(' ').toLowerCase();

  const existingKeywords = product.keywords || {
    primary: [],
    secondary: [],
    longTail: [],
    highIntent: [],
    synonyms: [],
    categoryTerms: [],
  };

  // Build ordered pool of candidate target keywords (custom terms first, then primary -> highIntent -> longTail -> secondary)
  const seenPool = new Set<string>();
  const candidatePool: Array<{ keyword: string; source: MissingKeywordEntry['source'] }> = [];
  const pushCandidates = (list: string[] | undefined, source: MissingKeywordEntry['source']) => {
    for (const raw of list || []) {
      const clean = raw.trim();
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (seenPool.has(lower)) continue;
      seenPool.add(lower);
      candidatePool.push({ keyword: clean, source });
    }
  };
  pushCandidates(customKeywords, 'custom');
  pushCandidates(existingKeywords.primary, 'primary');
  pushCandidates(existingKeywords.highIntent, 'highIntent');
  pushCandidates(existingKeywords.longTail, 'longTail');
  pushCandidates(existingKeywords.secondary, 'secondary');

  // Fallback derived keywords from category & product name if listing has none yet
  if (candidatePool.length === 0) {
    const derived = [
      product.productName?.trim(),
      product.genericName?.trim(),
      schema.name.replace(/&.*/, '').trim().toLowerCase(),
      product.material ? `${product.material.trim().toLowerCase()} ${schema.name.split(' ')[0].toLowerCase()}` : '',
    ].filter(Boolean) as string[];
    pushCandidates(derived, 'primary');
  }

  const missingKeywords: MissingKeywordEntry[] = candidatePool
    .map((entry) => {
      const lower = entry.keyword.toLowerCase();
      const inTitle = titleLower.includes(lower);
      const inDescription = descLower.includes(lower);
      const inFeatures = featuresLower.includes(lower);
      const titleCheck = insertKeywordIntoListing(product, entry.keyword, 'title', marketplace);
      return {
        keyword: entry.keyword,
        source: entry.source,
        inTitle,
        inDescription,
        inFeatures,
        canInsertInTitle: !inTitle && titleCheck.applied,
      };
    })
    .filter((entry) => !entry.inTitle || !entry.inDescription || !entry.inFeatures)
    .slice(0, 12);

  const items: SeoChecklistItem[] = [];
  const makeItem = (
    base: Omit<SeoChecklistItem, 'projectedSeoScore' | 'scoreDelta'>,
  ): SeoChecklistItem => {
    if (base.status === 'passed' || !base.patch) {
      return { ...base, projectedSeoScore: currentScore, scoreDelta: 0 };
    }
    const nextScore = evaluateListingSeo({ ...product, ...base.patch }, marketplace).seoScore;
    return {
      ...base,
      projectedSeoScore: nextScore,
      scoreDelta: Math.max(0, nextScore - currentScore),
    };
  };

  // CHECK 1: Brand at front of Title
  if (brand) {
    const hasBrand = titleLower.includes(brand.toLowerCase());
    if (hasBrand) {
      items.push(
        makeItem({
          id: 'brand-in-title',
          dimension: 'Title',
          title: `Brand "${brand}" included in SEO Title`,
          detail: `Catalog brand hierarchy is clear in ${marketplaceLabel} search results.`,
          status: 'passed',
        }),
      );
    } else {
      const nextTitle = trimToWordBoundary(`${brand} ${title || product.productName}`, titleCharLimit);
      items.push(
        makeItem({
          id: 'brand-in-title',
          dimension: 'Title',
          title: `Prefix SEO Title with brand "${brand}"`,
          detail: `Inserts "${brand}" at the start of the title within the ${titleCharLimit}-char ${marketplaceLabel} limit.`,
          status: 'actionable',
          actionLabel: 'Insert Brand',
          keywordsToInsert: [brand],
          patch: { seoTitle: nextTitle },
          changeSummary: `Prepended brand "${brand}" to SEO Title`,
        }),
      );
    }
  }

  // CHECK 2: Primary / High-Intent Keyword in SEO Title
  const primaryPool = candidatePool.filter(
    (c) => c.source === 'custom' || c.source === 'primary' || c.source === 'highIntent',
  );
  const titleHasPrimary =
    primaryPool.length > 0 && primaryPool.some((c) => titleLower.includes(c.keyword.toLowerCase()));
  const insertableTitleKw = candidatePool.find(
    (c) =>
      !titleLower.includes(c.keyword.toLowerCase()) &&
      insertKeywordIntoListing(product, c.keyword, 'title', marketplace).applied,
  );

  if (titleHasPrimary && (title.length >= minTitleIdeal || !insertableTitleKw)) {
    items.push(
      makeItem({
        id: 'primary-kw-title',
        dimension: 'Title',
        title: 'Primary search keyword covered in SEO Title',
        detail: `Title (${title.length}/${titleCharLimit} chars) captures core ${marketplaceLabel} search intent.`,
        status: 'passed',
      }),
    );
  } else if (insertableTitleKw) {
    const res = insertKeywordIntoListing(product, insertableTitleKw.keyword, 'title', marketplace);
    items.push(
      makeItem({
        id: 'primary-kw-title',
        dimension: 'Title',
        title: `Insert "${insertableTitleKw.keyword}" into SEO Title`,
        detail: `Adds high-relevance search phrase naturally while keeping title under ${titleCharLimit} chars.`,
        status: 'actionable',
        actionLabel: 'Insert in Title',
        keywordsToInsert: [insertableTitleKw.keyword],
        patch: res.patch,
        changeSummary: res.changeSummary,
      }),
    );
  }

  // CHECK 3: Policy-Safe & Clean Title Case (No ALL-CAPS or Banned Promo Claims)
  const combinedCopy = `${title} ${desc} ${features.join(' ')}`.toLowerCase();
  const matchedPromo = PROHIBITED_PROMO_PHRASES.filter((p) => combinedCopy.includes(p));
  const isAllCaps = title.length > 10 && title === title.toUpperCase();
  const titleOverCap = title.length > titleCharLimit;

  if (matchedPromo.length > 0 || isAllCaps || titleOverCap) {
    let cleanTitle = stripProhibitedPhrases(title);
    if (isAllCaps) cleanTitle = toCleanTitleCase(cleanTitle);
    if (cleanTitle.length > titleCharLimit) {
      cleanTitle = trimToWordBoundary(cleanTitle, titleCharLimit);
    }
    const cleanDesc = stripProhibitedPhrases(desc);
    const cleanFeatures = features.map((f) => stripProhibitedPhrases(f)).filter(Boolean);
    items.push(
      makeItem({
        id: 'policy-clean-copy',
        dimension: 'Compliance',
        title:
          matchedPromo.length > 0
            ? `Remove policy-risk terms (${matchedPromo.slice(0, 2).join(', ')})`
            : isAllCaps
              ? 'Convert ALL-CAPS title to clean Title Case'
              : `Trim SEO Title to ${titleCharLimit}-char ${marketplaceLabel} limit`,
        detail: 'Eliminates Marketplace QC rejection triggers while preserving core keywords.',
        status: 'actionable',
        actionLabel: 'Clean & Fix',
        patch: {
          seoTitle: cleanTitle,
          description: cleanDesc,
          keyFeatures: cleanFeatures,
        },
        changeSummary: `Cleaned promotional claims and normalized ${marketplaceLabel} title formatting`,
      }),
    );
  } else {
    items.push(
      makeItem({
        id: 'policy-clean-copy',
        dimension: 'Compliance',
        title: `Title & copy pass ${marketplaceLabel} policy and length rules`,
        detail: 'Zero banned promotional claims, no ALL-CAPS shouting, and within category cap.',
        status: 'passed',
      }),
    );
  }

  // CHECK 4: Weave Missing Target Keywords into Product Description
  const allUniqueKws = Array.from(new Set(getAllKeywords(existingKeywords).map((k) => k.toLowerCase())));
  const descCoveredCount = allUniqueKws.filter((k) => descLower.includes(k)).length;
  const missingInDesc = candidatePool
    .map((c) => c.keyword)
    .filter((kw) => !descLower.includes(kw.toLowerCase()))
    .slice(0, 4);

  if (descCoveredCount >= 3 && desc.length >= schema.descriptionMinChars && customKeywords.every((ck) => descLower.includes(ck.toLowerCase()))) {
    items.push(
      makeItem({
        id: 'keywords-in-desc',
        dimension: 'Description',
        title: `Description covers ${descCoveredCount} target keywords (${desc.length} chars)`,
        detail: 'Natural keyword density and shopper-friendly length meet Flipkart benchmarks.',
        status: 'passed',
      }),
    );
  } else if (missingInDesc.length > 0) {
    const productRef = (product.genericName || product.productName || 'product').trim();
    const specSnippet = [
      product.material ? `crafted with ${product.material}` : '',
      product.colour ? `finished in ${product.colour}` : '',
      product.packQuantity && product.packQuantity !== '1' ? `in a convenient pack of ${product.packQuantity}` : '',
    ]
      .filter(Boolean)
      .join(', ');
    const leadSentence = desc
      ? desc.replace(/[.!?]*$/, '.')
      : `${brand ? `${brand} ` : ''}${product.productName || productRef}${specSnippet ? ` is ${specSnippet}` : ''} for reliable everyday performance.`;
    const kwSentence = `Designed for buyers looking for ${formatListHuman(missingInDesc)}, this ${productRef} combines practical functionality with consistent quality for daily use.`;
    const extraSentence =
      `${leadSentence} ${kwSentence}`.length < schema.descriptionMinChars
        ? ` Easy to handle, store, and maintain, it fits seamlessly into your routine and arrives securely packed for immediate use.`
        : '';
    const nextDesc = `${leadSentence} ${kwSentence}${extraSentence}`.trim().slice(0, schema.descriptionMaxChars);

    items.push(
      makeItem({
        id: 'keywords-in-desc',
        dimension: 'Description',
        title: `Weave ${missingInDesc.length} missing keyword${missingInDesc.length > 1 ? 's' : ''} into Description`,
        detail: `Inserts ${missingInDesc.map((k) => `"${k}"`).join(', ')} naturally into shopper prose.`,
        status: 'actionable',
        actionLabel: 'Insert in Description',
        keywordsToInsert: missingInDesc,
        patch: { description: nextDesc },
        changeSummary: `Wove keywords (${missingInDesc.join(', ')}) into Product Description`,
      }),
    );
  }

  // CHECK 5: Key Features Keyword & Count Coverage
  const missingInFeatures = candidatePool
    .map((c) => c.keyword)
    .filter((kw) => !featuresLower.includes(kw.toLowerCase()))
    .slice(0, 3);

  if (features.length >= schema.minFeatures && missingInFeatures.length === 0) {
    items.push(
      makeItem({
        id: 'keywords-in-features',
        dimension: 'Key Features',
        title: `${features.length} keyword-aligned Key Features ready`,
        detail: 'Highlights reinforce primary search intent and shopper scanability.',
        status: 'passed',
      }),
    );
  } else if (missingInFeatures.length > 0 || features.length < schema.minFeatures) {
    const nextFeatures = [...features];
    for (const kw of missingInFeatures) {
      if (nextFeatures.length >= schema.maxFeatures) break;
      nextFeatures.push(
        `${toCleanTitleCase(kw)}: Engineered for reliable everyday use with ${product.material || 'quality construction'}.`,
      );
    }
    if (nextFeatures.length < schema.minFeatures && product.packageContents) {
      nextFeatures.push(`Complete Package: Includes ${product.packageContents} ready for immediate use.`);
    }
    items.push(
      makeItem({
        id: 'keywords-in-features',
        dimension: 'Key Features',
        title:
          missingInFeatures.length > 0
            ? `Add keyword highlight${missingInFeatures.length > 1 ? 's' : ''} (${missingInFeatures.slice(0, 2).join(', ')})`
            : `Expand Key Features to ${schema.minFeatures}+ bullets`,
        detail: `Appends scannable Flipkart highlights covering missing search phrases.`,
        status: 'actionable',
        actionLabel: 'Add Highlights',
        keywordsToInsert: missingInFeatures,
        patch: { keyFeatures: nextFeatures },
        changeSummary: `Added keyword-aligned highlights (${missingInFeatures.join(', ') || 'features'})`,
      }),
    );
  }

  // CHECK 6: Search Keyword Index & Deduplication
  const rawAll = getAllKeywords(existingKeywords);
  const hasDuplicates = rawAll.length > allUniqueKws.length;
  const unindexedCustom = customKeywords.filter((ck) => !allUniqueKws.includes(ck.toLowerCase()));
  const emptyGroupCount = [
    existingKeywords.primary?.length || 0,
    existingKeywords.secondary?.length || 0,
    existingKeywords.longTail?.length || 0,
    existingKeywords.highIntent?.length || 0,
    existingKeywords.synonyms?.length || 0,
    existingKeywords.categoryTerms?.length || 0,
  ].filter((len) => len === 0).length;

  if (!hasDuplicates && unindexedCustom.length === 0 && emptyGroupCount === 0 && allUniqueKws.length >= 12) {
    items.push(
      makeItem({
        id: 'keyword-index-health',
        dimension: 'Keywords',
        title: `${allUniqueKws.length} unique search keywords across all 6 groups`,
        detail: 'Zero duplicate keywords; primary, long-tail, high-intent, and category buckets are filled.',
        status: 'passed',
      }),
    );
  } else {
    const dedup = (arr: string[], seen: Set<string>) =>
      arr
        .map((s) => s.trim())
        .filter((s) => {
          const l = s.toLowerCase();
          if (!l || seen.has(l)) return false;
          seen.add(l);
          return true;
        });
    const seen = new Set<string>();
    const nextKw: ProductKeywordsRecord = {
      primary: dedup([...(existingKeywords.primary || []), ...unindexedCustom], seen),
      secondary: dedup(existingKeywords.secondary || [], seen),
      longTail: dedup(existingKeywords.longTail || [], seen),
      highIntent: dedup(existingKeywords.highIntent || [], seen),
      synonyms: dedup(existingKeywords.synonyms || [], seen),
      categoryTerms: dedup(existingKeywords.categoryTerms || [], seen),
    };
    const baseName = (product.genericName || product.productName || schema.name).trim().toLowerCase();
    if (nextKw.primary.length === 0) nextKw.primary.push(baseName);
    if (nextKw.secondary.length === 0) nextKw.secondary.push(`${baseName} online`, `${schema.name.toLowerCase()}`);
    if (nextKw.longTail.length === 0) {
      nextKw.longTail.push(
        `${product.colour ? `${product.colour.toLowerCase()} ` : ''}${baseName} for daily use`.trim(),
      );
    }
    if (nextKw.highIntent.length === 0) nextKw.highIntent.push(`buy ${baseName}`, `${baseName} india`);
    if (nextKw.synonyms.length === 0) nextKw.synonyms.push(`${baseName} pack`, `${baseName} kit`);
    if (nextKw.categoryTerms.length === 0) nextKw.categoryTerms.push(schema.name.toLowerCase());

    items.push(
      makeItem({
        id: 'keyword-index-health',
        dimension: 'Keywords',
        title:
          unindexedCustom.length > 0
            ? `Index ${unindexedCustom.length} custom keyword${unindexedCustom.length > 1 ? 's' : ''} into Search Terms`
            : hasDuplicates
              ? `Deduplicate ${rawAll.length - allUniqueKws.length} repeated keyword(s) & balance buckets`
              : `Populate ${emptyGroupCount} empty keyword group${emptyGroupCount > 1 ? 's' : ''}`,
        detail: 'Ensures all 6 Flipkart keyword clusters are populated with zero duplicate waste.',
        status: 'actionable',
        actionLabel: 'Optimize Index',
        keywordsToInsert: unindexedCustom.length > 0 ? unindexedCustom : undefined,
        patch: { keywords: nextKw },
        changeSummary: 'Deduplicated and balanced search keyword clusters',
      }),
    );
  }

  if (marketplace === 'amazon') {
    const packed = buildAmazonBackendSearchTerms([
      existingKeywords.primary,
      existingKeywords.highIntent,
      existingKeywords.longTail,
      existingKeywords.secondary,
      existingKeywords.synonyms,
      existingKeywords.categoryTerms,
    ]);
    if (packed.byteLength >= 80 && packed.byteLength <= 250) {
      items.push(
        makeItem({
          id: 'amazon-backend-bytes',
          dimension: 'Keywords',
          title: `Amazon Backend Search Terms ready (${packed.byteLength}/250 bytes)`,
          detail: 'Deduplicated space-separated generic_keywords fit cleanly inside Amazon Seller Central 250-byte limit.',
          status: 'passed',
        }),
      );
    }
  }

  // Sort actionable items first (highest projected score gain first), then passed items
  items.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'actionable' ? -1 : 1;
    return b.scoreDelta - a.scoreDelta;
  });

  const passedCount = items.filter((i) => i.status === 'passed').length;
  const actionableCount = items.filter((i) => i.status === 'actionable').length;

  return {
    currentScore,
    passedCount,
    actionableCount,
    items,
    missingKeywords,
  };
}

