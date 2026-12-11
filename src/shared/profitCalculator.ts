import type { MarketplaceId } from './marketplace.ts';

/**
 * Deterministic Flipkart & Amazon India Seller Profitability & Net Settlement Estimator.
 *
 * NOTE: Fee slabs below represent standard Indian marketplace reference ranges
 * (referral commission by category, fixed closing fee by selling-price tier,
 * local/zonal/national shipping estimate, and 18% GST on marketplace fees).
 * Sellers can override commission %, shipping zone, and unit COGS to match their
 * exact Seller Hub / Seller Central rate card.
 */

export type ShippingZone = 'local' | 'zonal' | 'national';

export interface ProfitInputs {
  marketplace?: MarketplaceId;
  sellingPrice: number;
  mrp: number;
  unitCost: number;
  categoryId: string;
  weightGrams?: number;
  shippingZone?: ShippingZone;
  commissionRateOverride?: number | null;
  packagingCost?: number;
  returnBufferPct?: number;
}

export interface ProfitBreakdown {
  marketplace: MarketplaceId;
  sellingPrice: number;
  mrp: number;
  discountPct: number;
  commissionRatePct: number;
  commissionFee: number;
  fixedClosingFee: number;
  collectionFee: number;
  shippingFee: number;
  gstOnFees: number;
  totalMarketplaceFees: number;
  estimatedSettlement: number;
  unitCost: number;
  packagingCost: number;
  returnBufferCost: number;
  netProfit: number;
  netMarginPct: number;
  roiPct: number;
  breakEvenPrice: number;
  health: 'healthy' | 'tight' | 'loss';
}

const FLIPKART_COMMISSION_BY_CATEGORY: Record<string, number> = {
  cosmetic_puffs_sponges: 12.5,
  beauty_personal_care: 13.0,
  makeup_accessories: 14.0,
  home_kitchen: 11.5,
  fashion_accessories: 16.0,
  electronics_accessories: 9.5,
  general_merchandise: 12.0,
};

const AMAZON_COMMISSION_BY_CATEGORY: Record<string, number> = {
  cosmetic_puffs_sponges: 11.5,
  beauty_personal_care: 12.0,
  makeup_accessories: 12.5,
  home_kitchen: 10.5,
  fashion_accessories: 17.0,
  electronics_accessories: 8.5,
  general_merchandise: 11.0,
};

export function getDefaultCommissionRate(
  categoryId: string,
  marketplace: MarketplaceId = 'flipkart',
): number {
  const table =
    marketplace === 'amazon' ? AMAZON_COMMISSION_BY_CATEGORY : FLIPKART_COMMISSION_BY_CATEGORY;
  return table[categoryId] ?? 12.0;
}

export function parseWeightToGrams(weightText?: string | null): number {
  if (!weightText) return 250;
  const normalized = weightText.toLowerCase().trim();
  const numMatch = normalized.match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return 250;
  const val = parseFloat(numMatch[1]);
  if (!Number.isFinite(val) || val <= 0) return 250;
  if (normalized.includes('kg')) return Math.round(val * 1000);
  if (normalized.includes('ml')) return Math.round(val * 1.05);
  return Math.round(val);
}

function getFixedClosingFee(sellingPrice: number, marketplace: MarketplaceId): number {
  if (sellingPrice <= 0) return 0;
  if (marketplace === 'amazon') {
    // Amazon India Easy Ship / Self-Ship reference closing fee slabs
    if (sellingPrice <= 250) return 7;
    if (sellingPrice <= 500) return 20;
    if (sellingPrice <= 1000) return 41;
    return 65;
  }
  if (sellingPrice <= 300) return 15;
  if (sellingPrice <= 500) return 20;
  if (sellingPrice <= 1000) return 38;
  return 58;
}

function getShippingFee(
  weightGrams: number,
  zone: ShippingZone,
  marketplace: MarketplaceId,
): number {
  const slabs = Math.max(1, Math.ceil(weightGrams / 500));
  if (marketplace === 'amazon') {
    // Amazon India Easy Ship weight-handling reference slabs
    const firstSlab: Record<ShippingZone, number> = {
      local: 46,
      zonal: 55,
      national: 76,
    };
    const extraSlab: Record<ShippingZone, number> = {
      local: 15,
      zonal: 22,
      national: 30,
    };
    return firstSlab[zone] + (slabs - 1) * extraSlab[zone];
  }
  const firstSlab: Record<ShippingZone, number> = {
    local: 44,
    zonal: 56,
    national: 72,
  };
  const extraSlab: Record<ShippingZone, number> = {
    local: 18,
    zonal: 24,
    national: 32,
  };
  return firstSlab[zone] + (slabs - 1) * extraSlab[zone];
}

export function calculateMarketplaceProfit(input: ProfitInputs): ProfitBreakdown {
  const marketplace: MarketplaceId = input.marketplace || 'flipkart';
  const sellingPrice = Math.max(0, Number(input.sellingPrice) || 0);
  const mrp = Math.max(sellingPrice, Number(input.mrp) || sellingPrice);
  const unitCost = Math.max(0, Number(input.unitCost) || 0);
  const packagingCost = Math.max(0, Number(input.packagingCost ?? 15));
  const weightGrams = Math.max(50, Number(input.weightGrams) || 250);
  const shippingZone: ShippingZone = input.shippingZone || 'national';
  const returnBufferPct = Math.max(0, Math.min(40, Number(input.returnBufferPct ?? 4)));

  const commissionRatePct =
    typeof input.commissionRateOverride === 'number' && Number.isFinite(input.commissionRateOverride)
      ? Math.max(0, Math.min(40, input.commissionRateOverride))
      : getDefaultCommissionRate(input.categoryId, marketplace);

  const discountPct = mrp > 0 ? Math.round(((mrp - sellingPrice) / mrp) * 100) : 0;
  const commissionFee = round2((sellingPrice * commissionRatePct) / 100);
  const fixedClosingFee = getFixedClosingFee(sellingPrice, marketplace);
  // Flipkart charges a ~2% collection fee; Amazon folds payment processing into referral/closing
  const collectionRate = marketplace === 'amazon' ? 0 : 0.02;
  const collectionFee = sellingPrice > 0 ? round2(sellingPrice * collectionRate) : 0;
  const shippingFee = sellingPrice > 0 ? getShippingFee(weightGrams, shippingZone, marketplace) : 0;

  const baseMarketplaceFees = commissionFee + fixedClosingFee + collectionFee + shippingFee;
  const gstOnFees = round2(baseMarketplaceFees * 0.18);
  const totalMarketplaceFees = round2(baseMarketplaceFees + gstOnFees);

  const estimatedSettlement = round2(sellingPrice - totalMarketplaceFees);
  const returnBufferCost = round2((sellingPrice * returnBufferPct) / 100);
  const netProfit = round2(estimatedSettlement - unitCost - packagingCost - returnBufferCost);
  const netMarginPct = sellingPrice > 0 ? round2((netProfit / sellingPrice) * 100) : 0;
  const totalInvested = unitCost + packagingCost;
  const roiPct = totalInvested > 0 ? round2((netProfit / totalInvested) * 100) : 0;

  const variableRate = 1.18 * (commissionRatePct / 100 + collectionRate) + returnBufferPct / 100;
  const fixedTotal = 1.18 * (fixedClosingFee + shippingFee) + unitCost + packagingCost;
  const denom = Math.max(0.1, 1 - variableRate);
  const breakEvenPrice = Math.ceil(fixedTotal / denom);

  const health: ProfitBreakdown['health'] =
    netProfit <= 0 ? 'loss' : netMarginPct >= 18 ? 'healthy' : 'tight';

  return {
    marketplace,
    sellingPrice,
    mrp,
    discountPct,
    commissionRatePct,
    commissionFee,
    fixedClosingFee,
    collectionFee,
    shippingFee,
    gstOnFees,
    totalMarketplaceFees,
    estimatedSettlement,
    unitCost,
    packagingCost,
    returnBufferCost,
    netProfit,
    netMarginPct,
    roiPct,
    breakEvenPrice,
    health,
  };
}

// Backwards-compatible alias for Flipkart-specific callers
export function calculateFlipkartProfit(input: ProfitInputs): ProfitBreakdown {
  return calculateMarketplaceProfit({ ...input, marketplace: input.marketplace || 'flipkart' });
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
