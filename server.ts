import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import multer from 'multer';
import JSZip from 'jszip';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  createBulkJob,
  createProduct,
  createTemplate,
  deleteProduct,
  deleteTemplate,
  ensureStarterWorkspaceData,
  getOrCreateUser,
  getProductById,
  listActivityLogs,
  listBulkJobs,
  listCompetitorReports,
  listProducts,
  listProductVersions,
  listTemplates,
  logActivity,
  restoreProductVersion,
  saveCompetitorReport,
  updateProduct,
  updateUserSettings,
} from './src/db/repository.ts';
import {
  analyzeCompetitorListing,
  analyzeProductImages,
  generateFullListing,
  generateTitleVariations,
  optimizeListingSeo,
  researchKeywords,
  runListingCopilot,
} from './src/server/gemini.ts';
import { assertSafePublicUrl } from './src/server/urlSafety.ts';
import { detectCategoryFromText, FLIPKART_CATEGORIES } from './src/shared/categories.ts';
import { evaluateListingQuality, evaluateListingSeo } from './src/shared/seoEngine.ts';
import type { ProductImageRecord } from './src/db/schema.ts';

const app = express();
const PORT = Number(process.env['PORT'] || 3000);
const UPLOADS_ROOT = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(UPLOADS_ROOT, { recursive: true });

app.set('trust proxy', 1);
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Simple per-user sliding-window rate limiter for AI endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimitAi(req: AuthRequest, res: Response, next: NextFunction): void {
  const key = req.user?.uid || req.ip || 'anon';
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    next();
    return;
  }
  if (bucket.count >= 45) {
    res.status(429).json({ error: 'Rate limit exceeded for AI requests. Please wait a moment and try again.' });
    return;
  }
  bucket.count += 1;
  next();
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 50 },
});

// Serve user-uploaded product images with strict path confinement
app.get('/uploads/:userFolder/:filename', (req: Request, res: Response) => {
  const safeFolder = String(req.params['userFolder'] || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const safeFile = path.basename(String(req.params['filename'] || '')).replace(/[^a-zA-Z0-9._-]/g, '');
  if (!safeFolder || !safeFile) {
    res.status(400).json({ error: 'Invalid upload path' });
    return;
  }
  const resolved = path.resolve(UPLOADS_ROOT, safeFolder, safeFile);
  if (!resolved.startsWith(UPLOADS_ROOT + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Image not found' });
    return;
  }
  res.sendFile(resolved);
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', service: 'listing-genius-ai' });
});

async function resolveCurrentUser(req: AuthRequest) {
  const uid = req.user!.uid;
  const email = req.user!.email || `${uid}@seller.local`;
  const displayName = (req.user!.name as string | undefined) || email.split('@')[0];
  return await getOrCreateUser(uid, email, displayName);
}

// ==========================================
// 1. BOOTSTRAP & DASHBOARD OVERVIEW
// ==========================================
app.get('/api/bootstrap', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    await ensureStarterWorkspaceData(user.id);

    const [catalogue, templates, jobs, logs, reports] = await Promise.all([
      listProducts(user.id),
      listTemplates(user.id),
      listBulkJobs(user.id),
      listActivityLogs(user.id),
      listCompetitorReports(user.id),
    ]);

    const totalTokensUsed = logs.reduce((s, l) => s + (l.promptTokens || 0) + (l.completionTokens || 0), 0);
    const totalEstimatedCost = logs.reduce((s, l) => s + (parseFloat(l.estimatedCostUsd) || 0), 0);

    res.json({
      user: {
        id: user.id,
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        aiTokenQuota: user.aiTokenQuota,
        settings: user.settingsJson || {},
      },
      products: catalogue,
      templates,
      bulkJobs: jobs,
      activityLogs: logs,
      competitorReports: reports,
      categories: FLIPKART_CATEGORIES,
      integrationsStatus: {
        geminiConfigured: Boolean(process.env['GEMINI_API_KEY']),
        flipkartApiConfigured: Boolean(process.env['FLIPKART_APP_ID'] && process.env['FLIPKART_APP_SECRET']),
        amazonSpApiConfigured: Boolean(process.env['AMAZON_SP_CLIENT_ID'] && process.env['AMAZON_SP_CLIENT_SECRET']),
        openaiConfigured: Boolean(process.env['OPENAI_API_KEY']),
      },
      aiUsage: {
        totalTokensUsed,
        quota: user.aiTokenQuota,
        estimatedCostUsd: totalEstimatedCost.toFixed(4),
      },
    });
  } catch (error) {
    console.error('Bootstrap error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load workspace' });
  }
});

// ==========================================
// 2. PRODUCT CATALOGUE CRUD & VERSIONING
// ==========================================
const productSchema = z.object({
  sku: z.string().min(1).max(80),
  productName: z.string().min(1).max(240),
  brand: z.string().max(120).default(''),
  categoryId: z.string().max(80).default('general_merchandise'),
  genericName: z.string().max(180).optional().nullable(),
  modelName: z.string().max(120).optional().nullable(),
  colour: z.string().max(100).optional().nullable(),
  material: z.string().max(160).optional().nullable(),
  size: z.string().max(100).optional().nullable(),
  dimensions: z.string().max(120).optional().nullable(),
  weight: z.string().max(80).optional().nullable(),
  packQuantity: z.string().max(40).optional().nullable(),
  netQuantity: z.string().max(80).optional().nullable(),
  targetAudience: z.string().max(160).optional().nullable(),
  manufacturerDetails: z.string().max(300).optional().nullable(),
  countryOfOrigin: z.string().max(80).optional().nullable(),
  packageContents: z.string().max(400).optional().nullable(),
  warranty: z.string().max(180).optional().nullable(),
  complianceDeclarations: z.string().max(400).optional().nullable(),
  mrp: z.coerce.number().min(0).optional().nullable(),
  sellingPrice: z.coerce.number().min(0).optional().nullable(),
  seoTitle: z.string().max(300).optional().nullable(),
  description: z.string().max(5000).optional().nullable(),
  keyFeatures: z.array(z.string()).optional().nullable(),
  keywords: z
    .object({
      primary: z.array(z.string()).default([]),
      secondary: z.array(z.string()).default([]),
      longTail: z.array(z.string()).default([]),
      highIntent: z.array(z.string()).default([]),
      synonyms: z.array(z.string()).default([]),
      categoryTerms: z.array(z.string()).default([]),
    })
    .optional()
    .nullable(),
  specifications: z.record(z.string(), z.string()).optional().nullable(),
  images: z.array(z.any()).optional().nullable(),
  exportStatus: z.string().max(40).optional(),
  changeSummary: z.string().max(200).optional(),
});

app.get('/api/products', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const items = await listProducts(user.id);
    res.json({ products: items });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to list products' });
  }
});

app.post('/api/products', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid product payload', details: parsed.error.flatten() });
      return;
    }
    const created = await createProduct(
      user.id,
      parsed.data,
      parsed.data.changeSummary || 'Created new listing',
    );
    await logActivity(user.id, {
      action: 'Product Created',
      entityType: 'product',
      entityName: `${created.sku} — ${created.productName}`,
      details: `SEO Score ${created.seoScore}/100 · Quality ${created.qualityStatus}`,
    });
    res.status(201).json({ product: created });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to create product' });
  }
});

app.put('/api/products/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const id = Number(req.params['id']);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid product ID' });
      return;
    }
    const parsed = productSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid update payload', details: parsed.error.flatten() });
      return;
    }
    const updated = await updateProduct(
      user.id,
      id,
      parsed.data,
      parsed.data.changeSummary || 'Updated listing',
    );
    if (!updated) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    await logActivity(user.id, {
      action: 'Product Updated',
      entityType: 'product',
      entityName: `${updated.sku} (v${updated.versionNumber})`,
      details: parsed.data.changeSummary || `Updated listing — SEO ${updated.seoScore}/100`,
    });
    res.json({ product: updated });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update product' });
  }
});

app.delete('/api/products/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const id = Number(req.params['id']);
    const deleted = await deleteProduct(user.id, id);
    if (!deleted) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    await logActivity(user.id, {
      action: 'Product Deleted',
      entityType: 'product',
      entityName: deleted.sku,
      details: 'Removed product from central catalogue',
    });
    res.json({ deletedId: deleted.id });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to delete product' });
  }
});

app.post('/api/products/:id/duplicate', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const id = Number(req.params['id']);
    const existing = await getProductById(user.id, id);
    if (!existing) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const copySku = `${existing.sku}-COPY-${Math.floor(100 + Math.random() * 900)}`;
    const copy = await createProduct(
      user.id,
      {
        ...existing,
        sku: copySku,
        productName: `${existing.productName} (Copy)`,
        exportStatus: 'draft',
      },
      `Duplicated from ${existing.sku}`,
    );
    res.status(201).json({ product: copy });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to duplicate product' });
  }
});

app.get('/api/products/:id/versions', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const id = Number(req.params['id']);
    const versions = await listProductVersions(user.id, id);
    res.json({ versions });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to fetch versions' });
  }
});

app.post('/api/products/:id/restore/:versionId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const id = Number(req.params['id']);
    const versionId = Number(req.params['versionId']);
    const restored = await restoreProductVersion(user.id, id, versionId);
    if (!restored) {
      res.status(404).json({ error: 'Version not found' });
      return;
    }
    await logActivity(user.id, {
      action: 'Version Restored',
      entityType: 'product',
      entityName: `${restored.sku} (v${restored.versionNumber})`,
      details: `Restored previous snapshot for ${restored.sku}`,
    });
    res.json({ product: restored });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to restore version' });
  }
});

app.post('/api/products/bulk-update', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const { ids, action, payload } = req.body as {
      ids: number[];
      action: 'set_category' | 'replace_keyword' | 'set_export_status' | 'apply_safe_fixes';
      payload?: Record<string, string>;
    };
    if (!Array.isArray(ids) || ids.length === 0) {
      res.status(400).json({ error: 'Select at least one product.' });
      return;
    }

    const updatedProducts = [];
    for (const id of ids) {
      const existing = await getProductById(user.id, Number(id));
      if (!existing) continue;

      if (action === 'set_category' && payload?.categoryId) {
        const up = await updateProduct(
          user.id,
          existing.id,
          { categoryId: payload.categoryId },
          `Bulk category mapped to ${payload.categoryId}`,
        );
        if (up) updatedProducts.push(up);
      } else if (action === 'set_export_status' && payload?.exportStatus) {
        const up = await updateProduct(
          user.id,
          existing.id,
          { exportStatus: payload.exportStatus },
          `Export status updated to ${payload.exportStatus}`,
        );
        if (up) updatedProducts.push(up);
      } else if (action === 'replace_keyword' && payload?.findText) {
        const findRe = new RegExp(payload.findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
        const rep = payload.replaceText || '';
        const newTitle = (existing.seoTitle || '').replace(findRe, rep);
        const newDesc = (existing.description || '').replace(findRe, rep);
        const newFeatures = (existing.keyFeatures || []).map((f) => f.replace(findRe, rep));
        const up = await updateProduct(
          user.id,
          existing.id,
          { seoTitle: newTitle, description: newDesc, keyFeatures: newFeatures },
          `Bulk keyword replace "${payload.findText}" → "${rep}"`,
        );
        if (up) updatedProducts.push(up);
      } else if (action === 'apply_safe_fixes') {
        const report = evaluateListingQuality(existing);
        const patch: Record<string, unknown> = {};
        const nextSpecs = { ...(existing.specifications || {}) };
        let changed = false;

        for (const f of report.findings) {
          if (!f.autoFixable) continue;
          if (f.field === 'genericName' && f.suggestedValue) {
            patch.genericName = f.suggestedValue;
            changed = true;
          } else if (f.field === 'countryOfOrigin' && f.suggestedValue) {
            patch.countryOfOrigin = f.suggestedValue;
            changed = true;
          } else if (f.field === 'netQuantity' && f.suggestedValue) {
            patch.netQuantity = f.suggestedValue;
            changed = true;
          } else if (f.field === 'packageContents' && f.suggestedValue) {
            patch.packageContents = f.suggestedValue;
            changed = true;
          } else if (f.field === 'seoTitle' && f.suggestedValue) {
            patch.seoTitle = f.suggestedValue;
            changed = true;
          } else if (f.field === 'sellingPrice' && f.suggestedValue) {
            patch.sellingPrice = Number(f.suggestedValue);
            changed = true;
          } else if (f.field === 'keyFeatures' && f.code === 'DUPLICATE_FEATURES') {
            patch.keyFeatures = Array.from(new Set(existing.keyFeatures || []));
            changed = true;
          } else if (f.field.startsWith('specifications.') && f.suggestedValue) {
            const key = f.field.slice('specifications.'.length);
            nextSpecs[key] = f.suggestedValue;
            patch.specifications = nextSpecs;
            changed = true;
          }
        }
        if (changed) {
          const up = await updateProduct(user.id, existing.id, patch, 'Applied deterministic safe quality fixes');
          if (up) updatedProducts.push(up);
        }
      }
    }

    await logActivity(user.id, {
      action: 'Bulk Update',
      entityType: 'catalogue',
      entityName: `${updatedProducts.length} products`,
      details: `Action: ${action}`,
    });

    res.json({ updatedCount: updatedProducts.length, products: updatedProducts });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Bulk update failed' });
  }
});

// ==========================================
// 3. AI VISION, LISTING, SEO, KEYWORDS, COMPETITOR, COPILOT
// ==========================================
app.post('/api/ai/analyze-images', requireAuth, rateLimitAi, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const { images, productName } = req.body as {
      images: Array<{ base64: string; mimeType: string; filename?: string }>;
      productName?: string;
    };
    if (!Array.isArray(images) || images.length === 0) {
      res.status(400).json({ error: 'Upload at least one image to analyze.' });
      return;
    }
    const { analysis, usage } = await analyzeProductImages(images.slice(0, 4), productName);
    await logActivity(user.id, {
      action: 'AI Image Vision Analysis',
      entityType: 'ai',
      entityName: productName || images[0]?.filename || 'Uploaded image',
      details: `Detected: ${analysis.productType} (${analysis.suggestedCategoryId})`,
      aiModel: usage.model,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      estimatedCostUsd: usage.estimatedCostUsd,
    });
    res.json({ analysis, usage });
  } catch (error) {
    console.error('AI image analysis error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'AI image analysis failed' });
  }
});

app.post('/api/ai/generate-listing', requireAuth, rateLimitAi, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const body = req.body as Record<string, unknown>;
    const productName = String(body.productName || '').trim();
    if (!productName) {
      res.status(400).json({ error: 'Product name is required.' });
      return;
    }

    const marketplace = body.marketplace === 'amazon' ? 'amazon' : 'flipkart';
    const { listing, usage } = await generateFullListing({
      marketplace,
      productName,
      brand: String(body.brand || ''),
      categoryId: body.categoryId ? String(body.categoryId) : undefined,
      colour: body.colour ? String(body.colour) : undefined,
      material: body.material ? String(body.material) : undefined,
      dimensions: body.dimensions ? String(body.dimensions) : undefined,
      weight: body.weight ? String(body.weight) : undefined,
      packQuantity: body.packQuantity ? String(body.packQuantity) : undefined,
      targetAudience: body.targetAudience ? String(body.targetAudience) : undefined,
      sellingPoints: body.sellingPoints ? String(body.sellingPoints) : undefined,
      existingDescription: body.existingDescription ? String(body.existingDescription) : undefined,
      competitorNotes: body.competitorNotes ? String(body.competitorNotes) : undefined,
      visionAnalysis: (body.visionAnalysis as Record<string, unknown> | null) || null,
    });

    const detectedCat = FLIPKART_CATEGORIES.some((c) => c.id === listing.detectedCategoryId)
      ? listing.detectedCategoryId
      : detectCategoryFromText(`${productName} ${listing.seoTitle || ''}`);

    const previewEval = evaluateListingSeo({
      sku: String(body.sku || 'DRAFT-SKU'),
      productName,
      brand: String(body.brand || ''),
      categoryId: detectedCat,
      genericName: listing.genericName,
      modelName: listing.modelName,
      colour: String(body.colour || ''),
      material: String(body.material || ''),
      dimensions: String(body.dimensions || ''),
      weight: String(body.weight || ''),
      packQuantity: String(body.packQuantity || '1'),
      netQuantity: listing.netQuantity,
      packageContents: listing.packageContents,
      manufacturerDetails: String(body.manufacturerDetails || ''),
      countryOfOrigin: String(body.countryOfOrigin || 'India'),
      mrp: Number(body.mrp) || 0,
      sellingPrice: Number(body.sellingPrice) || 0,
      seoTitle: listing.seoTitle,
      description: listing.description,
      keyFeatures: listing.keyFeatures,
      keywords: listing.keywords,
      specifications: listing.specifications,
      images: (body.images as ProductImageRecord[]) || [],
    });

    await logActivity(user.id, {
      action: 'AI Listing Generated',
      entityType: 'ai',
      entityName: productName,
      details: `Category: ${detectedCat} · Initial SEO Score ${previewEval.seoScore}/100`,
      aiModel: usage.model,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      estimatedCostUsd: usage.estimatedCostUsd,
    });

    res.json({
      listing: { ...listing, detectedCategoryId: detectedCat },
      seoPreview: previewEval,
      usage,
    });
  } catch (error) {
    console.error('AI listing generation error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'AI listing generation failed' });
  }
});

app.post('/api/ai/optimize-seo', requireAuth, rateLimitAi, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const { productId, missingKeywords, tone, marketplace } = req.body as {
      productId: number;
      missingKeywords?: string[];
      tone?: string;
      marketplace?: 'flipkart' | 'amazon';
    };
    const product = await getProductById(user.id, Number(productId));
    if (!product) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }

    const { optimized, usage } = await optimizeListingSeo(
      product,
      missingKeywords || [],
      tone,
      marketplace === 'amazon' ? 'amazon' : 'flipkart',
    );
    await logActivity(user.id, {
      action: 'AI SEO Optimization',
      entityType: 'product',
      entityName: product.sku,
      details: `Injected ${optimized.injectedKeywords?.length || 0} keywords (${marketplace === 'amazon' ? 'Amazon' : 'Flipkart'})`,
      aiModel: usage.model,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      estimatedCostUsd: usage.estimatedCostUsd,
    });

    res.json({ optimized, usage });
  } catch (error) {
    console.error('SEO optimize error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'SEO optimization failed' });
  }
});

app.post('/api/ai/keyword-research', requireAuth, rateLimitAi, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const { query, categoryId, existingListingText, marketplace } = req.body as {
      query: string;
      categoryId?: string;
      existingListingText?: string;
      marketplace?: 'flipkart' | 'amazon';
    };
    if (!query?.trim()) {
      res.status(400).json({ error: 'Enter a product seed term or keyword.' });
      return;
    }
    const cat = categoryId || detectCategoryFromText(query);
    const { research, usage } = await researchKeywords(
      query.trim(),
      cat,
      existingListingText || '',
      marketplace === 'amazon' ? 'amazon' : 'flipkart',
    );
    await logActivity(user.id, {
      action: 'Keyword Research',
      entityType: 'ai',
      entityName: query.trim(),
      details: `Generated ${research.clusters?.length || 0} keyword clusters`,
      aiModel: usage.model,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      estimatedCostUsd: usage.estimatedCostUsd,
    });
    res.json({ research, usage });
  } catch (error) {
    console.error('Keyword research error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Keyword research failed' });
  }
});

app.post('/api/ai/competitor-analysis', requireAuth, rateLimitAi, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const { competitorUrl, competitorTitle, competitorDescription, competitorPrice, productId, categoryId, marketplace } =
      req.body as {
        competitorUrl?: string;
        competitorTitle?: string;
        competitorDescription?: string;
        competitorPrice?: string;
        productId?: number;
        categoryId?: string;
        marketplace?: 'flipkart' | 'amazon';
      };

    let fetchedMeta = '';
    let resolvedTitle = (competitorTitle || '').trim();

    if (competitorUrl?.trim()) {
      try {
        const safeUrl = await assertSafePublicUrl(competitorUrl.trim());
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const resp = await fetch(safeUrl.toString(), {
          method: 'GET',
          signal: controller.signal,
          headers: { 'User-Agent': 'ListingGeniusAI-PublicMetadataChecker/1.0' },
        });
        clearTimeout(timer);
        if (resp.ok) {
          const html = (await resp.text()).slice(0, 35_000);
          const titleMatch = html.match(/<title[^>]*>([^<]{3,200})<\/title>/i);
          const descMatch = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{5,400})["']/i);
          const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']{3,200})["']/i);
          const extractedTitle = (ogTitle?.[1] || titleMatch?.[1] || '').trim();
          const extractedDesc = (descMatch?.[1] || '').trim();
          if (extractedTitle && !resolvedTitle) resolvedTitle = extractedTitle;
          if (extractedTitle || extractedDesc) {
            fetchedMeta = `Public Page Title: ${extractedTitle}\nPublic Meta Description: ${extractedDesc}`;
          } else {
            fetchedMeta = 'Target page did not expose open HTML meta tags or restricts automated crawling; analysis relies on provided details.';
          }
        } else {
          fetchedMeta = `Public fetch returned HTTP ${resp.status}; respecting site access controls without bypassing restrictions.`;
        }
      } catch (urlErr) {
        fetchedMeta = `URL note: ${urlErr instanceof Error ? urlErr.message : 'Unable to fetch public page'}; proceeding with supplied listing details.`;
      }
    }

    if (!resolvedTitle) {
      res.status(400).json({ error: 'Provide a competitor product title, search term, or accessible public URL.' });
      return;
    }

    const yourProduct = productId ? await getProductById(user.id, Number(productId)) : null;
    const resolvedCat = categoryId || yourProduct?.categoryId || detectCategoryFromText(resolvedTitle);

    const { analysis, usage } = await analyzeCompetitorListing({
      marketplace: marketplace === 'amazon' ? 'amazon' : 'flipkart',
      competitorTitle: resolvedTitle,
      competitorDescription: competitorDescription || '',
      competitorPrice,
      competitorUrl,
      yourProduct,
      categoryId: resolvedCat,
      fetchedPublicMetadata: fetchedMeta,
    });

    const saved = await saveCompetitorReport(user.id, {
      productId: yourProduct?.id || null,
      competitorUrl: competitorUrl || '',
      competitorTitle: resolvedTitle,
      categoryId: resolvedCat,
      analysisJson: { ...analysis, publicFetchNote: fetchedMeta },
    });

    await logActivity(user.id, {
      action: 'Competitor Intelligence Report',
      entityType: 'competitor',
      entityName: resolvedTitle.slice(0, 80),
      details: `Found ${analysis.missingKeywords?.length || 0} missing keywords and ${analysis.contentGaps?.length || 0} gaps`,
      aiModel: usage.model,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      estimatedCostUsd: usage.estimatedCostUsd,
    });

    res.json({ report: saved, usage });
  } catch (error) {
    console.error('Competitor analysis error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Competitor analysis failed' });
  }
});

app.post('/api/ai/copilot', requireAuth, rateLimitAi, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const { message, productId, history } = req.body as {
      message: string;
      productId?: number | null;
      history?: Array<{ role: 'user' | 'assistant'; text: string }>;
    };
    if (!message?.trim()) {
      res.status(400).json({ error: 'Message is required.' });
      return;
    }
    const product = productId ? await getProductById(user.id, Number(productId)) : null;
    const { result, usage } = await runListingCopilot(message.trim(), product, history || []);

    await logActivity(user.id, {
      action: 'AI Listing Copilot',
      entityType: 'ai',
      entityName: product ? product.sku : 'General Assistant',
      details: message.trim().slice(0, 90),
      aiModel: usage.model,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      estimatedCostUsd: usage.estimatedCostUsd,
    });

    res.json({ copilot: result, usage });
  } catch (error) {
    console.error('Copilot error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Copilot request failed' });
  }
});

app.post('/api/ai/title-variations', requireAuth, rateLimitAi, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const body = req.body as {
      marketplace?: 'flipkart' | 'amazon';
      productName?: string;
      brand?: string;
      categoryId?: string;
      colour?: string;
      material?: string;
      packQuantity?: string;
      sellingPoints?: string;
      currentTitle?: string;
    };
    const productName = String(body.productName || '').trim();
    if (!productName) {
      res.status(400).json({ error: 'Product name is required to generate title variations.' });
      return;
    }
    const mp = body.marketplace === 'amazon' ? 'amazon' : 'flipkart';
    const categoryId = body.categoryId || detectCategoryFromText(productName);
    const { variations, usage } = await generateTitleVariations({
      marketplace: mp,
      productName,
      brand: String(body.brand || ''),
      categoryId,
      colour: body.colour,
      material: body.material,
      packQuantity: body.packQuantity,
      sellingPoints: body.sellingPoints,
      currentTitle: body.currentTitle,
    });

    const scored = variations.map((v) => {
      const seo = evaluateListingSeo(
        {
          sku: 'TITLE-TEST',
          productName,
          brand: String(body.brand || ''),
          categoryId,
          seoTitle: v.title,
          colour: body.colour || '',
          material: body.material || '',
        },
        mp,
      );
      return {
        ...v,
        charCount: v.title.length,
        titleScore: seo.breakdown.titleOptimisation,
      };
    });

    await logActivity(user.id, {
      action: 'Title A/B/C Variations Generated',
      entityType: 'ai',
      entityName: productName,
      details: `Generated ${scored.length} marketplace title options`,
      aiModel: usage.model,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      estimatedCostUsd: usage.estimatedCostUsd,
    });

    res.json({ variations: scored, usage });
  } catch (error) {
    console.error('Title variation error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Title generation failed' });
  }
});

// ==========================================
// 4. BULK LISTING AUTOMATION PROCESSOR
// ==========================================
app.post('/api/bulk/process', requireAuth, rateLimitAi, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const { filename, rows, columnMapping, useAiEnrichment, imageMapBySku } = req.body as {
      filename: string;
      rows: Array<Record<string, string>>;
      columnMapping: Record<string, string>;
      useAiEnrichment?: boolean;
      imageMapBySku?: Record<string, ProductImageRecord[]>;
    };

    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'No product rows provided for bulk processing.' });
      return;
    }
    if (rows.length > 500) {
      res.status(400).json({ error: 'Batch limit is 500 rows per run. Split larger catalogues into batches.' });
      return;
    }

    const existingProducts = await listProducts(user.id);
    const existingSkuSet = new Set(existingProducts.map((p) => p.sku.toLowerCase()));
    const batchSkuSet = new Set<string>();
    const duplicateSkus: string[] = [];
    const errors: Array<{
      rowIndex: number;
      sku: string;
      productName: string;
      error: string;
      rawRow: Record<string, string>;
    }> = [];
    const createdProducts = [];

    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;

    // Reverse map: internalField -> spreadsheetColumnHeader
    const getVal = (row: Record<string, string>, field: string) => {
      for (const [col, mapped] of Object.entries(columnMapping || {})) {
        if (mapped === field && row[col] !== undefined && String(row[col]).trim() !== '') {
          return String(row[col]).trim();
        }
      }
      return '';
    };

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rawSku = getVal(row, 'sku') || `BULK-${Date.now().toString(36).slice(-4).toUpperCase()}-${i + 1}`;
      const productName = getVal(row, 'productName') || getVal(row, 'seoTitle');
      const brand = getVal(row, 'brand') || user.settingsJson?.defaultBrand || '';

      if (!productName) {
        errors.push({
          rowIndex: i + 1,
          sku: rawSku,
          productName: '',
          error: 'Missing required Product Name or Title column.',
          rawRow: row,
        });
        continue;
      }

      if (existingSkuSet.has(rawSku.toLowerCase()) || batchSkuSet.has(rawSku.toLowerCase())) {
        duplicateSkus.push(rawSku);
      }
      batchSkuSet.add(rawSku.toLowerCase());

      try {
        const rawCategory = getVal(row, 'categoryId');
        const categoryId = FLIPKART_CATEGORIES.some((c) => c.id === rawCategory)
          ? rawCategory
          : detectCategoryFromText(`${productName} ${rawCategory}`);

        let seoTitle = getVal(row, 'seoTitle');
        let description = getVal(row, 'description');
        let keyFeatures = getVal(row, 'keyFeatures')
          ? getVal(row, 'keyFeatures')
              .split(/\||;|\n/)
              .map((s) => s.trim())
              .filter(Boolean)
          : [];
        let keywords = {
          primary: [] as string[],
          secondary: [] as string[],
          longTail: [] as string[],
          highIntent: [] as string[],
          synonyms: [] as string[],
          categoryTerms: [] as string[],
        };
        let specifications: Record<string, string> = {};
        let genericName = getVal(row, 'genericName');
        let netQuantity = getVal(row, 'netQuantity');
        let packageContents = getVal(row, 'packageContents');

        // Run AI enrichment if enabled (cap live AI calls per batch to 25 rows for snappy response; remaining rows get deterministic structuring)
        if (useAiEnrichment && i < 25) {
          const { listing, usage } = await generateFullListing({
            productName,
            brand,
            categoryId,
            colour: getVal(row, 'colour'),
            material: getVal(row, 'material'),
            dimensions: getVal(row, 'dimensions'),
            weight: getVal(row, 'weight'),
            packQuantity: getVal(row, 'packQuantity') || '1',
            existingDescription: description,
          });
          totalPromptTokens += usage.promptTokens;
          totalCompletionTokens += usage.completionTokens;
          seoTitle = seoTitle || listing.seoTitle || productName;
          description = description || listing.description || '';
          if (keyFeatures.length === 0) keyFeatures = listing.keyFeatures || [];
          keywords = listing.keywords || keywords;
          specifications = listing.specifications || {};
          genericName = genericName || listing.genericName || '';
          netQuantity = netQuantity || listing.netQuantity || `${getVal(row, 'packQuantity') || '1'} Unit`;
          packageContents = packageContents || listing.packageContents || `1 x ${productName}`;
        } else {
          seoTitle = seoTitle || `${brand ? `${brand} ` : ''}${productName}`.trim();
          const rawKw = getVal(row, 'searchKeywords');
          if (rawKw) {
            keywords.primary = rawKw
              .split(',')
              .map((k) => k.trim())
              .filter(Boolean);
          }
        }

        // Attach matched images from ZIP/file upload or CSV URL column
        const matchedImages: ProductImageRecord[] = [];
        const skuMatched = imageMapBySku?.[rawSku.toUpperCase()] || imageMapBySku?.[rawSku] || [];
        matchedImages.push(...skuMatched);

        const urlCols = ['mainImageUrl', 'otherImageUrl1', 'otherImageUrl2'];
        urlCols.forEach((colKey, idx) => {
          const u = getVal(row, colKey);
          if (u) {
            matchedImages.push({
              id: `bulk-img-${i}-${idx}`,
              url: u,
              filename: `${rawSku}_${idx + 1}.jpg`,
              alt: productName,
              status: 'unchecked',
              isPrimary: matchedImages.length === 0,
            });
          }
        });

        const created = await createProduct(
          user.id,
          {
            sku: rawSku,
            productName,
            brand,
            categoryId,
            genericName,
            modelName: getVal(row, 'modelName'),
            colour: getVal(row, 'colour'),
            material: getVal(row, 'material'),
            size: getVal(row, 'size'),
            dimensions: getVal(row, 'dimensions'),
            weight: getVal(row, 'weight'),
            packQuantity: getVal(row, 'packQuantity') || '1',
            netQuantity: netQuantity || '1 Unit',
            targetAudience: getVal(row, 'targetAudience'),
            manufacturerDetails: getVal(row, 'manufacturerDetails') || user.settingsJson?.defaultManufacturer || '',
            countryOfOrigin: getVal(row, 'countryOfOrigin') || user.settingsJson?.defaultCountryOfOrigin || 'India',
            packageContents: packageContents || `1 x ${productName}`,
            warranty: getVal(row, 'warranty') || 'Not Applicable',
            mrp: Number(getVal(row, 'mrp').replace(/[^0-9.]/g, '')) || 0,
            sellingPrice: Number(getVal(row, 'sellingPrice').replace(/[^0-9.]/g, '')) || 0,
            seoTitle,
            description,
            keyFeatures,
            keywords,
            specifications,
            images: matchedImages,
          },
          `Imported via bulk batch "${filename || 'spreadsheet'}"`,
        );

        createdProducts.push(created);
      } catch (rowErr) {
        errors.push({
          rowIndex: i + 1,
          sku: rawSku,
          productName,
          error: rowErr instanceof Error ? rowErr.message : 'Row processing failed',
          rawRow: row,
        });
      }
    }

    const job = await createBulkJob(user.id, {
      filename: filename || 'Bulk Import',
      status: errors.length === 0 ? 'completed' : createdProducts.length > 0 ? 'partial_failed' : 'failed',
      totalRows: rows.length,
      processedRows: rows.length,
      successRows: createdProducts.length,
      failedRows: errors.length,
      duplicateSkus: Array.from(new Set(duplicateSkus)),
      errorsJson: errors,
    });

    await logActivity(user.id, {
      action: 'Bulk Batch Processed',
      entityType: 'bulk',
      entityName: filename || 'Bulk Import',
      details: `${createdProducts.length}/${rows.length} listings created · ${errors.length} failed · ${duplicateSkus.length} duplicate SKU(s)`,
      aiModel: useAiEnrichment ? 'gemini-4-hydrogen' : '',
      promptTokens: totalPromptTokens,
      completionTokens: totalCompletionTokens,
      estimatedCostUsd: (totalPromptTokens * 0.00000015 + totalCompletionTokens * 0.0000006).toFixed(5),
    });

    res.json({
      job,
      createdProducts,
      duplicateSkus: Array.from(new Set(duplicateSkus)),
      errors,
    });
  } catch (error) {
    console.error('Bulk process error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Bulk processing failed' });
  }
});

// ==========================================
// 5. IMAGE UPLOADS, ZIP SKU MATCHING & URL CHECKER
// ==========================================
function extractSkuHintFromFilename(filename: string): string {
  const base = path.basename(filename, path.extname(filename));
  return base
    .replace(/(_main|_front|_back|_side|_\d+|-\d+|\s+\(\d+\))$/i, '')
    .trim()
    .toUpperCase();
}

app.post('/api/images/upload', requireAuth, upload.array('files', 50), async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      res.status(400).json({ error: 'No image or ZIP files uploaded.' });
      return;
    }

    const userFolder = `u_${user.id}`;
    const userDir = path.resolve(UPLOADS_ROOT, userFolder);
    if (!userDir.startsWith(UPLOADS_ROOT + path.sep)) {
      res.status(400).json({ error: 'Invalid upload directory' });
      return;
    }
    fs.mkdirSync(userDir, { recursive: true });

    const savedImages: Array<ProductImageRecord & { matchedSkuHint: string }> = [];
    const allowedExts = new Set(['.jpg', '.jpeg', '.png', '.webp']);

    const persistImageBuffer = (origName: string, buf: Buffer) => {
      const ext = path.extname(origName).toLowerCase() || '.jpg';
      if (!allowedExts.has(ext)) return;
      if (buf.length > 10 * 1024 * 1024) return;

      const cleanBase = path
        .basename(origName, ext)
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 48);
      const uniqueName = `${cleanBase}_${crypto.randomBytes(4).toString('hex')}${ext}`;
      const targetPath = path.resolve(userDir, uniqueName);
      if (!targetPath.startsWith(userDir + path.sep)) return;

      fs.writeFileSync(targetPath, buf);
      savedImages.push({
        id: `up-${crypto.randomBytes(5).toString('hex')}`,
        url: `/uploads/${userFolder}/${uniqueName}`,
        filename: path.basename(origName),
        alt: cleanBase.replace(/_/g, ' '),
        status: 'valid',
        sizeKb: Math.max(1, Math.round(buf.length / 1024)),
        matchedSkuHint: extractSkuHintFromFilename(origName),
        lastCheckedAt: new Date().toISOString(),
      });
    };

    for (const file of files) {
      const ext = path.extname(file.originalname).toLowerCase();
      if (ext === '.zip' || file.mimetype === 'application/zip') {
        const zip = await JSZip.loadAsync(file.buffer);
        for (const [entryPath, zipEntry] of Object.entries(zip.files)) {
          if (zipEntry.dir || entryPath.startsWith('__MACOSX')) continue;
          const entryBuf = await zipEntry.async('nodebuffer');
          persistImageBuffer(path.basename(entryPath), entryBuf);
        }
      } else {
        persistImageBuffer(file.originalname, file.buffer);
      }
    }

    res.json({ images: savedImages });
  } catch (error) {
    console.error('Image upload error:', error);
    res.status(500).json({ error: error instanceof Error ? error.message : 'Image upload failed' });
  }
});

app.post('/api/images/check-urls', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { urls } = req.body as { urls: string[] };
    if (!Array.isArray(urls) || urls.length === 0) {
      res.status(400).json({ error: 'Provide at least one image URL.' });
      return;
    }

    const results = await Promise.all(
      urls.slice(0, 30).map(async (rawUrl) => {
        const url = String(rawUrl || '').trim();
        if (!url) return { url, status: 'broken' as const, httpStatus: 0, note: 'Empty URL' };

        // Local workspace assets & uploads
        if (url.startsWith('/src/assets/images/') || url.startsWith('/uploads/')) {
          const cleanRel = url.replace(/^\//, '');
          const resolved = path.resolve(process.cwd(), cleanRel);
          const inAssets = resolved.startsWith(path.resolve(process.cwd(), 'src/assets/images') + path.sep);
          const inUploads = resolved.startsWith(UPLOADS_ROOT + path.sep);
          if ((inAssets || inUploads) && fs.existsSync(resolved)) {
            const stat = fs.statSync(resolved);
            return {
              url,
              status: 'valid' as const,
              httpStatus: 200,
              sizeKb: Math.max(1, Math.round(stat.size / 1024)),
              note: 'Hosted asset verified',
            };
          }
          return { url, status: 'broken' as const, httpStatus: 404, note: 'Local asset not found' };
        }

        try {
          const safeUrl = await assertSafePublicUrl(url);
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000);
          const resp = await fetch(safeUrl.toString(), { method: 'HEAD', signal: controller.signal });
          clearTimeout(timer);
          const ct = resp.headers.get('content-type') || '';
          const len = Number(resp.headers.get('content-length') || 0);
          if (resp.ok && (ct.startsWith('image/') || !ct)) {
            return {
              url,
              status: 'valid' as const,
              httpStatus: resp.status,
              sizeKb: len > 0 ? Math.round(len / 1024) : undefined,
              note: `Reachable (${ct || 'image'})`,
            };
          }
          return {
            url,
            status: 'broken' as const,
            httpStatus: resp.status,
            note: resp.ok ? `Unexpected content type: ${ct}` : `HTTP ${resp.status}`,
          };
        } catch (err) {
          return {
            url,
            status: 'broken' as const,
            httpStatus: 0,
            note: err instanceof Error ? err.message : 'Unreachable URL',
          };
        }
      }),
    );

    res.json({ results });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'URL verification failed' });
  }
});

// ==========================================
// 6. TEMPLATES & SETTINGS
// ==========================================
app.get('/api/templates', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const templates = await listTemplates(user.id);
    res.json({ templates });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load templates' });
  }
});

app.post('/api/templates', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const { name, templateType, categoryId, headersJson, mappingJson, structureJson } = req.body;
    if (!name?.trim()) {
      res.status(400).json({ error: 'Template name is required.' });
      return;
    }
    const created = await createTemplate(user.id, {
      name: String(name).trim(),
      templateType: String(templateType || 'flipkart_sheet'),
      categoryId: String(categoryId || 'general_merchandise'),
      headersJson: Array.isArray(headersJson) ? headersJson : [],
      mappingJson: mappingJson && typeof mappingJson === 'object' ? mappingJson : {},
      structureJson: structureJson && typeof structureJson === 'object' ? structureJson : {},
    });
    await logActivity(user.id, {
      action: 'Template Saved',
      entityType: 'template',
      entityName: created.name,
      details: `${created.headersJson?.length || 0} mapped columns`,
    });
    res.status(201).json({ template: created });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save template' });
  }
});

app.delete('/api/templates/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const id = Number(req.params['id']);
    const deleted = await deleteTemplate(user.id, id);
    if (!deleted) {
      res.status(404).json({ error: 'Template not found' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to delete template' });
  }
});

app.put('/api/settings', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await resolveCurrentUser(req);
    const nextSettings = {
      ...(user.settingsJson || {}),
      ...(req.body || {}),
    };
    const updated = await updateUserSettings(user.id, nextSettings);
    res.json({ settings: updated.settingsJson });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save settings' });
  }
});

// ==========================================
// 7. VITE DEV MIDDLEWARE / PRODUCTION STATIC
// ==========================================
async function startServer() {
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LISTING GENIUS AI running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
