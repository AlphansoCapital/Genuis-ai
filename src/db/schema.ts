import { relations } from 'drizzle-orm';
import {
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface ProductImageRecord {
  id: string;
  url: string;
  filename: string;
  alt: string;
  status: 'valid' | 'broken' | 'unchecked' | 'warning';
  width?: number;
  height?: number;
  sizeKb?: number;
  isPrimary?: boolean;
  lastCheckedAt?: string;
}

export interface ProductKeywordsRecord {
  primary: string[];
  secondary: string[];
  longTail: string[];
  highIntent: string[];
  synonyms: string[];
  categoryTerms: string[];
}

export interface SeoBreakdownRecord {
  titleOptimisation: number;
  keywordOptimisation: number;
  descriptionOptimisation: number;
  attributeCompleteness: number;
  searchRelevance: number;
  contentQuality: number;
  suggestions: Array<{
    area: string;
    severity: 'high' | 'medium' | 'low';
    message: string;
    source: 'deterministic_rule' | 'ai_recommendation';
  }>;
}

export interface QualityFindingRecord {
  code: string;
  field: string;
  severity: 'ERROR' | 'WARNING';
  message: string;
  autoFixable: boolean;
  suggestedValue?: string;
}

export interface QualityReportRecord {
  status: 'PASS' | 'WARNING' | 'ERROR';
  score: number;
  errorCount: number;
  warningCount: number;
  findings: QualityFindingRecord[];
  checkedAt: string;
}

export interface UserSettingsRecord {
  defaultBrand?: string;
  defaultManufacturer?: string;
  defaultCountryOfOrigin?: string;
  aiProvider?: 'gemini' | 'openai_compatible';
  aiModel?: string;
  marketplaceTarget?: 'flipkart' | 'amazon' | 'meesho' | 'myntra';
  imageGuidelines?: {
    minWidth: number;
    minHeight: number;
    maxFileSizeKb: number;
    requireWhiteBackground: boolean;
    allowedRatios: string[];
  };
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').default(''),
  role: text('role').notNull().default('seller'),
  aiTokenQuota: integer('ai_token_quota').notNull().default(500000),
  settingsJson: jsonb('settings_json').$type<UserSettingsRecord>().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const products = pgTable('products', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  sku: text('sku').notNull(),
  productName: text('product_name').notNull(),
  brand: text('brand').notNull().default(''),
  categoryId: text('category_id').notNull().default('general_merchandise'),
  genericName: text('generic_name').default(''),
  modelName: text('model_name').default(''),
  colour: text('colour').default(''),
  material: text('material').default(''),
  size: text('size').default(''),
  dimensions: text('dimensions').default(''),
  weight: text('weight').default(''),
  packQuantity: text('pack_quantity').default('1'),
  netQuantity: text('net_quantity').default('1 Unit'),
  targetAudience: text('target_audience').default(''),
  manufacturerDetails: text('manufacturer_details').default(''),
  countryOfOrigin: text('country_of_origin').default('India'),
  packageContents: text('package_contents').default(''),
  warranty: text('warranty').default('Not Applicable'),
  complianceDeclarations: text('compliance_declarations').default(''),
  mrp: integer('mrp').default(0),
  sellingPrice: integer('selling_price').default(0),
  seoTitle: text('seo_title').default(''),
  description: text('description').default(''),
  keyFeatures: jsonb('key_features').$type<string[]>().default([]),
  keywords: jsonb('keywords')
    .$type<ProductKeywordsRecord>()
    .default({
      primary: [],
      secondary: [],
      longTail: [],
      highIntent: [],
      synonyms: [],
      categoryTerms: [],
    }),
  specifications: jsonb('specifications').$type<Record<string, string>>().default({}),
  images: jsonb('images').$type<ProductImageRecord[]>().default([]),
  seoScore: integer('seo_score').notNull().default(0),
  seoBreakdown: jsonb('seo_breakdown').$type<SeoBreakdownRecord | null>().default(null),
  qualityScore: integer('quality_score').notNull().default(0),
  qualityStatus: text('quality_status').notNull().default('WARNING'),
  qualityReport: jsonb('quality_report').$type<QualityReportRecord | null>().default(null),
  exportStatus: text('export_status').notNull().default('draft'),
  versionNumber: integer('version_number').notNull().default(1),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const productVersions = pgTable('product_versions', {
  id: serial('id').primaryKey(),
  productId: integer('product_id')
    .references(() => products.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  versionNumber: integer('version_number').notNull(),
  changeSummary: text('change_summary').notNull(),
  snapshotJson: jsonb('snapshot_json').$type<Record<string, unknown>>().notNull(),
  seoScore: integer('seo_score').default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const listingTemplates = pgTable('listing_templates', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  templateType: text('template_type').notNull().default('listing_structure'),
  categoryId: text('category_id').notNull().default('general_merchandise'),
  headersJson: jsonb('headers_json').$type<string[]>().default([]),
  mappingJson: jsonb('mapping_json').$type<Record<string, string>>().default({}),
  structureJson: jsonb('structure_json').$type<Record<string, unknown>>().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const bulkJobs = pgTable('bulk_jobs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  filename: text('filename').notNull(),
  status: text('status').notNull().default('completed'),
  totalRows: integer('total_rows').notNull().default(0),
  processedRows: integer('processed_rows').notNull().default(0),
  successRows: integer('success_rows').notNull().default(0),
  failedRows: integer('failed_rows').notNull().default(0),
  duplicateSkus: jsonb('duplicate_skus').$type<string[]>().default([]),
  errorsJson: jsonb('errors_json')
    .$type<Array<{ rowIndex: number; sku: string; productName: string; error: string; rawRow: Record<string, string> }>>()
    .default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const activityLogs = pgTable('activity_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').default('product'),
  entityName: text('entity_name').default(''),
  details: text('details').default(''),
  aiModel: text('ai_model').default(''),
  promptTokens: integer('prompt_tokens').notNull().default(0),
  completionTokens: integer('completion_tokens').notNull().default(0),
  estimatedCostUsd: text('estimated_cost_usd').notNull().default('0.0000'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const competitorReports = pgTable('competitor_reports', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  productId: integer('product_id'),
  competitorUrl: text('competitor_url').default(''),
  competitorTitle: text('competitor_title').notNull(),
  categoryId: text('category_id').default('general_merchandise'),
  analysisJson: jsonb('analysis_json').$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  products: many(products),
  templates: many(listingTemplates),
  bulkJobs: many(bulkJobs),
  activityLogs: many(activityLogs),
  competitorReports: many(competitorReports),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  owner: one(users, {
    fields: [products.userId],
    references: [users.id],
  }),
  versions: many(productVersions),
}));

export const productVersionsRelations = relations(productVersions, ({ one }) => ({
  product: one(products, {
    fields: [productVersions.productId],
    references: [products.id],
  }),
}));
