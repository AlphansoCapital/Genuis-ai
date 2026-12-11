export type MarketplaceId = 'flipkart' | 'amazon';

export interface MarketplaceProfile {
  id: MarketplaceId;
  name: string;
  shortName: string;
  sellerPortalName: string;
  titleLimitDefault: number;
  mobileTitleFoldChars: number;
  recommendedFeaturesMin: number;
  recommendedFeaturesMax: number;
  backendKeywordByteLimit: number | null;
  exportFormats: string[];
  accentTextClass: string;
}

export const MARKETPLACE_PROFILES: Record<MarketplaceId, MarketplaceProfile> = {
  flipkart: {
    id: 'flipkart',
    name: 'Flipkart India',
    shortName: 'Flipkart',
    sellerPortalName: 'Flipkart Seller Hub',
    titleLimitDefault: 120,
    mobileTitleFoldChars: 62,
    recommendedFeaturesMin: 5,
    recommendedFeaturesMax: 10,
    backendKeywordByteLimit: null,
    exportFormats: ['XLSX', 'CSV'],
    accentTextClass: 'text-blue-600 dark:text-blue-400',
  },
  amazon: {
    id: 'amazon',
    name: 'Amazon India',
    shortName: 'Amazon',
    sellerPortalName: 'Amazon Seller Central',
    titleLimitDefault: 200,
    mobileTitleFoldChars: 80,
    recommendedFeaturesMin: 5,
    recommendedFeaturesMax: 5,
    backendKeywordByteLimit: 250,
    exportFormats: ['XLSX', 'TSV', 'CSV'],
    accentTextClass: 'text-amber-700 dark:text-amber-400',
  },
};

export function getMarketplaceProfile(id?: string | null): MarketplaceProfile {
  return id === 'amazon' ? MARKETPLACE_PROFILES.amazon : MARKETPLACE_PROFILES.flipkart;
}

/**
 * Builds an Amazon-compliant space-separated backend search terms string (`generic_keywords`)
 * strictly capped at 250 UTF-8 bytes with zero duplicate words or commas.
 */
export function buildAmazonBackendSearchTerms(
  keywordLists: Array<string[] | undefined | null>,
  maxBytes = 250,
): { terms: string; byteLength: number; wordCount: number; truncated: boolean } {
  const seenWords = new Set<string>();
  const keptWords: string[] = [];
  let truncated = false;

  const encoder = new TextEncoder();

  for (const list of keywordLists) {
    for (const phrase of list || []) {
      const words = String(phrase || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 1);
      for (const word of words) {
        if (seenWords.has(word)) continue;
        const candidate = keptWords.length === 0 ? word : `${keptWords.join(' ')} ${word}`;
        const byteLen = encoder.encode(candidate).length;
        if (byteLen > maxBytes) {
          truncated = true;
          continue;
        }
        seenWords.add(word);
        keptWords.push(word);
      }
    }
  }

  const terms = keptWords.join(' ');
  return {
    terms,
    byteLength: encoder.encode(terms).length,
    wordCount: keptWords.length,
    truncated,
  };
}

export function utf8ByteLength(str: string): number {
  return new TextEncoder().encode(str || '').length;
}
