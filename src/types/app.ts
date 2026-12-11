import type {
  ProductImageRecord,
  ProductKeywordsRecord,
  QualityReportRecord,
  SeoBreakdownRecord,
  UserSettingsRecord,
} from '../db/schema.ts';
import type { FlipkartCategorySchema } from '../shared/categories.ts';

export type NavSectionId =
  | 'overview'
  | 'generator'
  | 'bulk'
  | 'catalogue'
  | 'keywords'
  | 'competitors'
  | 'image_studio'
  | 'seo_optimizer'
  | 'quality_checker'
  | 'flipkart_export'
  | 'templates'
  | 'analytics'
  | 'integrations'
  | 'settings';

export interface ProductRecord {
  id: number;
  userId: number;
  sku: string;
  productName: string;
  brand: string;
  categoryId: string;
  genericName: string | null;
  modelName: string | null;
  colour: string | null;
  material: string | null;
  size: string | null;
  dimensions: string | null;
  weight: string | null;
  packQuantity: string | null;
  netQuantity: string | null;
  targetAudience: string | null;
  manufacturerDetails: string | null;
  countryOfOrigin: string | null;
  packageContents: string | null;
  warranty: string | null;
  complianceDeclarations: string | null;
  mrp: number | null;
  sellingPrice: number | null;
  seoTitle: string | null;
  description: string | null;
  keyFeatures: string[] | null;
  keywords: ProductKeywordsRecord | null;
  specifications: Record<string, string> | null;
  images: ProductImageRecord[] | null;
  seoScore: number;
  seoBreakdown: SeoBreakdownRecord | null;
  qualityScore: number;
  qualityStatus: 'PASS' | 'WARNING' | 'ERROR' | string;
  qualityReport: QualityReportRecord | null;
  exportStatus: 'draft' | 'ready' | 'needs_correction' | 'exported' | string;
  versionNumber: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductVersionRecord {
  id: number;
  productId: number;
  versionNumber: number;
  changeSummary: string;
  snapshotJson: Partial<ProductRecord>;
  seoScore: number | null;
  createdAt: string;
}

export interface TemplateRecord {
  id: number;
  name: string;
  templateType: string;
  categoryId: string;
  headersJson: string[] | null;
  mappingJson: Record<string, string> | null;
  structureJson: Record<string, unknown> | null;
  createdAt: string;
}

export interface BulkJobRecord {
  id: number;
  filename: string;
  status: string;
  totalRows: number;
  processedRows: number;
  successRows: number;
  failedRows: number;
  duplicateSkus: string[] | null;
  errorsJson: Array<{
    rowIndex: number;
    sku: string;
    productName: string;
    error: string;
    rawRow: Record<string, string>;
  }> | null;
  createdAt: string;
}

export interface ActivityLogRecord {
  id: number;
  action: string;
  entityType: string | null;
  entityName: string | null;
  details: string | null;
  aiModel: string | null;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: string;
  createdAt: string;
}

export interface CompetitorReportRecord {
  id: number;
  productId: number | null;
  competitorUrl: string | null;
  competitorTitle: string;
  categoryId: string | null;
  analysisJson: {
    summary?: string;
    commonKeywords?: string[];
    missingKeywords?: string[];
    contentGaps?: string[];
    differentiationOpportunities?: string[];
    suggestedTitleImprovements?: string[];
    suggestedFeatureImprovements?: string[];
    pricingPositioningNote?: string;
    publicFetchNote?: string;
  };
  createdAt: string;
}

export interface WorkspaceBootstrap {
  user: {
    id: number;
    uid: string;
    email: string;
    displayName: string;
    role: string;
    aiTokenQuota: number;
    settings: UserSettingsRecord;
  };
  products: ProductRecord[];
  templates: TemplateRecord[];
  bulkJobs: BulkJobRecord[];
  activityLogs: ActivityLogRecord[];
  competitorReports: CompetitorReportRecord[];
  categories: FlipkartCategorySchema[];
  integrationsStatus: {
    geminiConfigured: boolean;
    flipkartApiConfigured: boolean;
    amazonSpApiConfigured?: boolean;
    openaiConfigured: boolean;
  };
  aiUsage: {
    totalTokensUsed: number;
    quota: number;
    estimatedCostUsd: string;
  };
}
