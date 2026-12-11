import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  activityLogs,
  bulkJobs,
  competitorReports,
  listingTemplates,
  products,
  productVersions,
  users,
  type ProductImageRecord,
  type ProductKeywordsRecord,
  type UserSettingsRecord,
} from './schema.ts';
import { buildInitialSeedProducts } from '../shared/sampleData.ts';
import {
  evaluateListingQuality,
  evaluateListingSeo,
  type ProductListingInput,
} from '../shared/seoEngine.ts';
import { FLIPKART_CATEGORIES, autoMapTemplateHeaders } from '../shared/categories_export_bridge.ts';

function dbErr(context: string, error: unknown): never {
  console.error(`[DB] ${context}:`, error);
  throw new Error('Database operation failed. Please try again.', { cause: error });
}

export async function getOrCreateUser(uid: string, email: string, displayName = '') {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName,
        settingsJson: {
          defaultBrand: '',
          defaultCountryOfOrigin: 'India',
          aiProvider: 'gemini',
          aiModel: 'gemini-4-hydrogen',
          marketplaceTarget: 'flipkart',
          imageGuidelines: {
            minWidth: 500,
            minHeight: 500,
            maxFileSizeKb: 5120,
            requireWhiteBackground: true,
            allowedRatios: ['1:1', '4:5', '3:4'],
          },
        },
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, displayName: displayName || undefined },
      })
      .returning();
    return result[0];
  } catch (error) {
    dbErr('getOrCreateUser', error);
  }
}

export async function ensureStarterWorkspaceData(userId: number) {
  try {
    const existing = await db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.userId, userId))
      .limit(1);

    if (existing.length > 0) return;

    const seeded = buildInitialSeedProducts();
    for (const item of seeded) {
      const [inserted] = await db
        .insert(products)
        .values({
          userId,
          sku: item.sku,
          productName: item.productName,
          brand: item.brand,
          categoryId: item.categoryId,
          genericName: item.genericName || '',
          modelName: item.modelName || '',
          colour: item.colour || '',
          material: item.material || '',
          size: item.size || '',
          dimensions: item.dimensions || '',
          weight: item.weight || '',
          packQuantity: item.packQuantity || '1',
          netQuantity: item.netQuantity || '',
          targetAudience: item.targetAudience || '',
          manufacturerDetails: item.manufacturerDetails || '',
          countryOfOrigin: item.countryOfOrigin || 'India',
          packageContents: item.packageContents || '',
          warranty: item.warranty || 'Not Applicable',
          complianceDeclarations: item.complianceDeclarations || '',
          mrp: item.mrp || 0,
          sellingPrice: item.sellingPrice || 0,
          seoTitle: item.seoTitle || '',
          description: item.description || '',
          keyFeatures: item.keyFeatures || [],
          keywords: item.keywords || {
            primary: [],
            secondary: [],
            longTail: [],
            highIntent: [],
            synonyms: [],
            categoryTerms: [],
          },
          specifications: item.specifications || {},
          images: item.images || [],
          seoScore: item.seoScore,
          seoBreakdown: item.seoBreakdown,
          qualityScore: item.qualityScore,
          qualityStatus: item.qualityStatus,
          qualityReport: item.qualityReport,
          exportStatus: item.exportStatus,
          versionNumber: 1,
        })
        .returning();

      await db.insert(productVersions).values({
        productId: inserted.id,
        userId,
        versionNumber: 1,
        changeSummary: 'Initial catalogue entry created',
        snapshotJson: inserted as unknown as Record<string, unknown>,
        seoScore: inserted.seoScore,
      });
    }

    // Seed reusable category listing templates
    const starterCats = FLIPKART_CATEGORIES.slice(0, 4);
    for (const cat of starterCats) {
      await db.insert(listingTemplates).values({
        userId,
        name: `${cat.name} — Starter Flipkart Sheet`,
        templateType: 'flipkart_sheet',
        categoryId: cat.id,
        headersJson: cat.starterTemplateHeaders,
        mappingJson: autoMapTemplateHeaders(cat.starterTemplateHeaders, cat.id),
        structureJson: {
          titlePattern: '{Brand} {ProductName} ({Colour}, Pack of {PackQuantity})',
          featureCount: 6,
          tone: 'Benefit-focused marketplace prose',
        },
      });
    }

    await db.insert(activityLogs).values({
      userId,
      action: 'Workspace Initialized',
      entityType: 'catalogue',
      entityName: '6 Sample Flipkart SKUs',
      details: 'Loaded sample multi-category catalogue and starter Flipkart templates for immediate workflow testing.',
      aiModel: '',
      promptTokens: 0,
      completionTokens: 0,
      estimatedCostUsd: '0.0000',
    });
  } catch (error) {
    dbErr('ensureStarterWorkspaceData', error);
  }
}

export async function listProducts(userId: number) {
  try {
    return await db
      .select()
      .from(products)
      .where(eq(products.userId, userId))
      .orderBy(desc(products.updatedAt));
  } catch (error) {
    dbErr('listProducts', error);
  }
}

export async function getProductById(userId: number, productId: number) {
  try {
    const rows = await db
      .select()
      .from(products)
      .where(and(eq(products.id, productId), eq(products.userId, userId)))
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    dbErr('getProductById', error);
  }
}

export async function createProduct(
  userId: number,
  input: ProductListingInput & { exportStatus?: string },
  changeSummary = 'Listing created',
) {
  try {
    const seo = evaluateListingSeo(input);
    const quality = evaluateListingQuality(input);
    const derivedExportStatus =
      input.exportStatus ||
      (quality.status === 'ERROR' ? 'needs_correction' : quality.status === 'PASS' ? 'ready' : 'draft');

    const [created] = await db
      .insert(products)
      .values({
        userId,
        sku: input.sku.trim(),
        productName: input.productName.trim(),
        brand: (input.brand || '').trim(),
        categoryId: input.categoryId || 'general_merchandise',
        genericName: input.genericName || '',
        modelName: input.modelName || '',
        colour: input.colour || '',
        material: input.material || '',
        size: input.size || '',
        dimensions: input.dimensions || '',
        weight: input.weight || '',
        packQuantity: input.packQuantity || '1',
        netQuantity: input.netQuantity || '',
        targetAudience: input.targetAudience || '',
        manufacturerDetails: input.manufacturerDetails || '',
        countryOfOrigin: input.countryOfOrigin || 'India',
        packageContents: input.packageContents || '',
        warranty: input.warranty || 'Not Applicable',
        complianceDeclarations: input.complianceDeclarations || '',
        mrp: Number(input.mrp) || 0,
        sellingPrice: Number(input.sellingPrice) || 0,
        seoTitle: input.seoTitle || '',
        description: input.description || '',
        keyFeatures: input.keyFeatures || [],
        keywords: (input.keywords || {
          primary: [],
          secondary: [],
          longTail: [],
          highIntent: [],
          synonyms: [],
          categoryTerms: [],
        }) as ProductKeywordsRecord,
        specifications: input.specifications || {},
        images: (input.images || []) as ProductImageRecord[],
        seoScore: seo.seoScore,
        seoBreakdown: seo.breakdown,
        qualityScore: quality.score,
        qualityStatus: quality.status,
        qualityReport: quality,
        exportStatus: derivedExportStatus,
        versionNumber: 1,
      })
      .returning();

    await db.insert(productVersions).values({
      productId: created.id,
      userId,
      versionNumber: 1,
      changeSummary,
      snapshotJson: created as unknown as Record<string, unknown>,
      seoScore: created.seoScore,
    });

    return created;
  } catch (error) {
    dbErr('createProduct', error);
  }
}

export async function updateProduct(
  userId: number,
  productId: number,
  patch: Partial<ProductListingInput> & { exportStatus?: string },
  changeSummary = 'Updated listing fields',
) {
  try {
    const existing = await getProductById(userId, productId);
    if (!existing) return null;

    const merged: ProductListingInput = {
      sku: patch.sku ?? existing.sku,
      productName: patch.productName ?? existing.productName,
      brand: patch.brand ?? existing.brand,
      categoryId: patch.categoryId ?? existing.categoryId,
      genericName: patch.genericName ?? existing.genericName,
      modelName: patch.modelName ?? existing.modelName,
      colour: patch.colour ?? existing.colour,
      material: patch.material ?? existing.material,
      size: patch.size ?? existing.size,
      dimensions: patch.dimensions ?? existing.dimensions,
      weight: patch.weight ?? existing.weight,
      packQuantity: patch.packQuantity ?? existing.packQuantity,
      netQuantity: patch.netQuantity ?? existing.netQuantity,
      targetAudience: patch.targetAudience ?? existing.targetAudience,
      manufacturerDetails: patch.manufacturerDetails ?? existing.manufacturerDetails,
      countryOfOrigin: patch.countryOfOrigin ?? existing.countryOfOrigin,
      packageContents: patch.packageContents ?? existing.packageContents,
      warranty: patch.warranty ?? existing.warranty,
      complianceDeclarations: patch.complianceDeclarations ?? existing.complianceDeclarations,
      mrp: patch.mrp !== undefined ? Number(patch.mrp) : existing.mrp,
      sellingPrice: patch.sellingPrice !== undefined ? Number(patch.sellingPrice) : existing.sellingPrice,
      seoTitle: patch.seoTitle ?? existing.seoTitle,
      description: patch.description ?? existing.description,
      keyFeatures: patch.keyFeatures ?? existing.keyFeatures,
      keywords: patch.keywords ?? existing.keywords,
      specifications: patch.specifications ?? existing.specifications,
      images: patch.images ?? existing.images,
    };

    const seo = evaluateListingSeo(merged);
    const quality = evaluateListingQuality(merged);
    const nextVersion = (existing.versionNumber || 1) + 1;

    const exportStatus =
      patch.exportStatus ||
      (quality.status === 'ERROR'
        ? 'needs_correction'
        : quality.status === 'PASS'
          ? 'ready'
          : existing.exportStatus === 'exported'
            ? 'ready'
            : 'draft');

    const [updated] = await db
      .update(products)
      .set({
        sku: merged.sku,
        productName: merged.productName,
        brand: merged.brand,
        categoryId: merged.categoryId,
        genericName: merged.genericName || '',
        modelName: merged.modelName || '',
        colour: merged.colour || '',
        material: merged.material || '',
        size: merged.size || '',
        dimensions: merged.dimensions || '',
        weight: merged.weight || '',
        packQuantity: merged.packQuantity || '1',
        netQuantity: merged.netQuantity || '',
        targetAudience: merged.targetAudience || '',
        manufacturerDetails: merged.manufacturerDetails || '',
        countryOfOrigin: merged.countryOfOrigin || 'India',
        packageContents: merged.packageContents || '',
        warranty: merged.warranty || 'Not Applicable',
        complianceDeclarations: merged.complianceDeclarations || '',
        mrp: merged.mrp || 0,
        sellingPrice: merged.sellingPrice || 0,
        seoTitle: merged.seoTitle || '',
        description: merged.description || '',
        keyFeatures: merged.keyFeatures || [],
        keywords: merged.keywords || existing.keywords,
        specifications: merged.specifications || {},
        images: merged.images || [],
        seoScore: seo.seoScore,
        seoBreakdown: seo.breakdown,
        qualityScore: quality.score,
        qualityStatus: quality.status,
        qualityReport: quality,
        exportStatus,
        versionNumber: nextVersion,
        updatedAt: new Date(),
      })
      .where(and(eq(products.id, productId), eq(products.userId, userId)))
      .returning();

    await db.insert(productVersions).values({
      productId,
      userId,
      versionNumber: nextVersion,
      changeSummary,
      snapshotJson: updated as unknown as Record<string, unknown>,
      seoScore: updated.seoScore,
    });

    return updated;
  } catch (error) {
    dbErr('updateProduct', error);
  }
}

export async function deleteProduct(userId: number, productId: number) {
  try {
    const deleted = await db
      .delete(products)
      .where(and(eq(products.id, productId), eq(products.userId, userId)))
      .returning({ id: products.id, sku: products.sku });
    return deleted[0] || null;
  } catch (error) {
    dbErr('deleteProduct', error);
  }
}

export async function listProductVersions(userId: number, productId: number) {
  try {
    return await db
      .select()
      .from(productVersions)
      .where(and(eq(productVersions.productId, productId), eq(productVersions.userId, userId)))
      .orderBy(desc(productVersions.versionNumber));
  } catch (error) {
    dbErr('listProductVersions', error);
  }
}

export async function restoreProductVersion(userId: number, productId: number, versionId: number) {
  try {
    const rows = await db
      .select()
      .from(productVersions)
      .where(
        and(
          eq(productVersions.id, versionId),
          eq(productVersions.productId, productId),
          eq(productVersions.userId, userId),
        ),
      )
      .limit(1);
    const version = rows[0];
    if (!version) return null;

    const snap = version.snapshotJson as unknown as ProductListingInput;
    return await updateProduct(
      userId,
      productId,
      {
        sku: snap.sku,
        productName: snap.productName,
        brand: snap.brand,
        categoryId: snap.categoryId,
        genericName: snap.genericName,
        modelName: snap.modelName,
        colour: snap.colour,
        material: snap.material,
        size: snap.size,
        dimensions: snap.dimensions,
        weight: snap.weight,
        packQuantity: snap.packQuantity,
        netQuantity: snap.netQuantity,
        targetAudience: snap.targetAudience,
        manufacturerDetails: snap.manufacturerDetails,
        countryOfOrigin: snap.countryOfOrigin,
        packageContents: snap.packageContents,
        warranty: snap.warranty,
        complianceDeclarations: snap.complianceDeclarations,
        mrp: snap.mrp,
        sellingPrice: snap.sellingPrice,
        seoTitle: snap.seoTitle,
        description: snap.description,
        keyFeatures: snap.keyFeatures,
        keywords: snap.keywords,
        specifications: snap.specifications,
        images: snap.images,
      },
      `Restored to version v${version.versionNumber}`,
    );
  } catch (error) {
    dbErr('restoreProductVersion', error);
  }
}

export async function logActivity(
  userId: number,
  entry: {
    action: string;
    entityType?: string;
    entityName?: string;
    details?: string;
    aiModel?: string;
    promptTokens?: number;
    completionTokens?: number;
    estimatedCostUsd?: string;
  },
) {
  try {
    await db.insert(activityLogs).values({
      userId,
      action: entry.action,
      entityType: entry.entityType || 'product',
      entityName: entry.entityName || '',
      details: entry.details || '',
      aiModel: entry.aiModel || '',
      promptTokens: entry.promptTokens || 0,
      completionTokens: entry.completionTokens || 0,
      estimatedCostUsd: entry.estimatedCostUsd || '0.0000',
    });
  } catch (error) {
    console.error('[DB] logActivity non-fatal error:', error);
  }
}

export async function listTemplates(userId: number) {
  try {
    return await db
      .select()
      .from(listingTemplates)
      .where(eq(listingTemplates.userId, userId))
      .orderBy(desc(listingTemplates.createdAt));
  } catch (error) {
    dbErr('listTemplates', error);
  }
}

export async function createTemplate(
  userId: number,
  data: {
    name: string;
    templateType: string;
    categoryId: string;
    headersJson: string[];
    mappingJson: Record<string, string>;
    structureJson?: Record<string, unknown>;
  },
) {
  try {
    const [created] = await db
      .insert(listingTemplates)
      .values({
        userId,
        name: data.name,
        templateType: data.templateType,
        categoryId: data.categoryId,
        headersJson: data.headersJson,
        mappingJson: data.mappingJson,
        structureJson: data.structureJson || {},
      })
      .returning();
    return created;
  } catch (error) {
    dbErr('createTemplate', error);
  }
}

export async function deleteTemplate(userId: number, templateId: number) {
  try {
    const [deleted] = await db
      .delete(listingTemplates)
      .where(and(eq(listingTemplates.id, templateId), eq(listingTemplates.userId, userId)))
      .returning({ id: listingTemplates.id });
    return deleted || null;
  } catch (error) {
    dbErr('deleteTemplate', error);
  }
}

export async function listBulkJobs(userId: number) {
  try {
    return await db
      .select()
      .from(bulkJobs)
      .where(eq(bulkJobs.userId, userId))
      .orderBy(desc(bulkJobs.createdAt))
      .limit(25);
  } catch (error) {
    dbErr('listBulkJobs', error);
  }
}

export async function createBulkJob(
  userId: number,
  job: {
    filename: string;
    status: string;
    totalRows: number;
    processedRows: number;
    successRows: number;
    failedRows: number;
    duplicateSkus: string[];
    errorsJson: Array<{
      rowIndex: number;
      sku: string;
      productName: string;
      error: string;
      rawRow: Record<string, string>;
    }>;
  },
) {
  try {
    const [created] = await db
      .insert(bulkJobs)
      .values({ userId, ...job })
      .returning();
    return created;
  } catch (error) {
    dbErr('createBulkJob', error);
  }
}

export async function listActivityLogs(userId: number) {
  try {
    return await db
      .select()
      .from(activityLogs)
      .where(eq(activityLogs.userId, userId))
      .orderBy(desc(activityLogs.createdAt))
      .limit(40);
  } catch (error) {
    dbErr('listActivityLogs', error);
  }
}

export async function listCompetitorReports(userId: number) {
  try {
    return await db
      .select()
      .from(competitorReports)
      .where(eq(competitorReports.userId, userId))
      .orderBy(desc(competitorReports.createdAt))
      .limit(20);
  } catch (error) {
    dbErr('listCompetitorReports', error);
  }
}

export async function saveCompetitorReport(
  userId: number,
  data: {
    productId?: number | null;
    competitorUrl?: string;
    competitorTitle: string;
    categoryId: string;
    analysisJson: Record<string, unknown>;
  },
) {
  try {
    const [saved] = await db
      .insert(competitorReports)
      .values({
        userId,
        productId: data.productId || null,
        competitorUrl: data.competitorUrl || '',
        competitorTitle: data.competitorTitle,
        categoryId: data.categoryId,
        analysisJson: data.analysisJson,
      })
      .returning();
    return saved;
  } catch (error) {
    dbErr('saveCompetitorReport', error);
  }
}

export async function updateUserSettings(userId: number, settings: UserSettingsRecord) {
  try {
    const [updated] = await db
      .update(users)
      .set({ settingsJson: settings })
      .where(eq(users.id, userId))
      .returning();
    return updated;
  } catch (error) {
    dbErr('updateUserSettings', error);
  }
}
