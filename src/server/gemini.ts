import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { getCategorySchema, FLIPKART_CATEGORIES } from '../shared/categories.ts';
import type { MarketplaceId } from '../shared/marketplace.ts';
import type { ProductListingInput } from '../shared/seoEngine.ts';

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
export const GEMINI_MODEL_CHAIN = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-4-carbon',
] as const;

function getClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured in the server environment. Configure it in Settings > Secrets.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface AiUsageMeta {
  model: string;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: string;
}

function extractUsage(
  model: string,
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number },
): AiUsageMeta {
  const promptTokens = usageMetadata?.promptTokenCount || 0;
  const completionTokens = usageMetadata?.candidatesTokenCount || 0;
  // Transparent approximate cost estimate (USD) based on standard flash-tier token rates
  const cost = (promptTokens * 0.00000015 + completionTokens * 0.0000006).toFixed(5);
  return {
    model,
    promptTokens,
    completionTokens,
    estimatedCostUsd: cost,
  };
}

function isRetryableOverload(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('fetch failed')
  );
}

async function generateWithModelFallback<T>(
  runner: (model: string) => Promise<T>,
): Promise<{ result: T; modelUsed: string }> {
  let lastError: unknown;
  for (const model of GEMINI_MODEL_CHAIN) {
    for (let attempt = 0; attempt <= 1; attempt++) {
      try {
        const result = await runner(model);
        return { result, modelUsed: model };
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('400')) {
          throw err;
        }
        if (isRetryableOverload(err)) {
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 450));
            continue;
          }
          // Move immediately to the next resilient fallback model
          break;
        }
        throw err;
      }
    }
  }
  throw lastError;
}

export async function analyzeProductImages(
  images: Array<{ base64: string; mimeType: string; filename?: string }>,
  hintName = '',
) {
  const ai = getClient();
  const categoryList = FLIPKART_CATEGORIES.map((c) => `${c.id}: ${c.name}`).join(', ');

  const parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }> = images.map((img) => ({
    inlineData: {
      mimeType: img.mimeType || 'image/jpeg',
      data: img.base64.replace(/^data:[^;]+;base64,/, ''),
    },
  }));

  parts.push({
    text: `You are an expert Flipkart marketplace product analyst. Inspect the provided product photograph(s) carefully.
Product hint (optional): ${hintName || 'None provided'}
Available Flipkart category IDs: ${categoryList}

CRITICAL ACCURACY RULE:
- Report ONLY visually observable facts from the image(s).
- NEVER invent hidden specifications, exact weights, exact dimensions, ingredients, or materials that cannot be reasonably supported visually.
- If material cannot be visually verified, return "Not visually verifiable".
- Provide practical product use cases, visible colour(s), visible shape, packaging details, and recommend the best matching category ID from the list above.`,
  });

  const { result: response, modelUsed } = await generateWithModelFallback((model) =>
    ai.models.generateContent({
      model,
      contents: { parts },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            productType: { type: Type.STRING },
            suggestedCategoryId: { type: Type.STRING },
            colour: { type: Type.STRING },
            shape: { type: Type.STRING },
            material: { type: Type.STRING },
            packagingInfo: { type: Type.STRING },
            visibleCharacteristics: { type: Type.ARRAY, items: { type: Type.STRING } },
            useCases: { type: Type.ARRAY, items: { type: Type.STRING } },
            visibleSpecifications: { type: Type.ARRAY, items: { type: Type.STRING } },
            cautionNotes: { type: Type.STRING },
          },
          required: [
            'productType',
            'suggestedCategoryId',
            'colour',
            'shape',
            'material',
            'packagingInfo',
            'visibleCharacteristics',
            'useCases',
            'visibleSpecifications',
          ],
        },
      },
    }),
  );

  const parsed = JSON.parse((response.text ?? '{}').trim());
  return {
    analysis: parsed,
    usage: extractUsage(modelUsed, response.usageMetadata),
  };
}

export async function generateFullListing(input: {
  marketplace?: MarketplaceId;
  productName: string;
  brand: string;
  categoryId?: string;
  colour?: string;
  material?: string;
  dimensions?: string;
  weight?: string;
  packQuantity?: string;
  targetAudience?: string;
  sellingPoints?: string;
  existingDescription?: string;
  competitorNotes?: string;
  visionAnalysis?: Record<string, unknown> | null;
}) {
  const ai = getClient();
  const isAmazon = input.marketplace === 'amazon';
  const marketplaceName = isAmazon ? 'Amazon India (amazon.in Seller Central)' : 'Flipkart India (Seller Hub)';
  const categoryList = FLIPKART_CATEGORIES.map((c) => `${c.id} (${c.name})`).join(', ');
  const schema = input.categoryId ? getCategorySchema(input.categoryId) : null;
  const titleMax = isAmazon ? 200 : schema ? schema.titleCharLimit : 120;
  const specDefs = schema
    ? schema.attributes
        .map(
          (a) =>
            `- key="${a.key}" (${a.label}, ${a.mandatory ? 'MANDATORY' : 'optional'}${a.allowedValues ? `, allowed: [${a.allowedValues.join(' | ')}]` : ''})`,
        )
        .join('\n')
    : 'Select the best category ID from the list and generate relevant attribute key-value pairs.';

  const prompt = `You are a senior ${marketplaceName} SEO copywriter and catalog specialist.
Create a complete, marketplace-compliant ${marketplaceName} product listing from the provided seller details.

STRICT ACCURACY & COMPLIANCE RULES:
1. NEVER fabricate unverifiable technical specifications, medical claims, certifications, or warranties not supported by the input.
2. NEVER use prohibited promotional phrases ("Best Seller", "100% Genuine", "Free Shipping", "Cheapest", "#1", "Amazon's Choice", ALL-CAPS shouting).
3. Respect title character limit: max ${titleMax} characters${isAmazon ? ' (target 120–185 chars with clear mobile-first front-loading inside first 80 chars)' : ''}. Natural language, no keyword stuffing, starts with Brand if provided.
4. ${isAmazon ? 'Generate exactly 5 high-converting Amazon "About this item" bullet points, each starting with a concise 2–4 word benefit header followed by a colon.' : 'Generate 6–8 benefit-focused Flipkart key feature highlights.'}
5. Generate realistic, distinct search keywords grouped into: primary, secondary, longTail, highIntent, synonyms, categoryTerms${isAmazon ? ' (optimized for Amazon 250-byte backend search terms)' : ''}.
6. Return category specifications as an array of { key, value } matching the category schema keys whenever possible.

Available categories: ${categoryList}
Selected category: ${input.categoryId || 'Auto-detect best match'}
Category attributes to fill when supported by product context:
${specDefs}

Seller input:
- Product Name: ${input.productName}
- Brand: ${input.brand || 'Generic'}
- Colour: ${input.colour || 'Not specified'}
- Material: ${input.material || 'Not specified'}
- Dimensions: ${input.dimensions || 'Not specified'}
- Weight: ${input.weight || 'Not specified'}
- Pack Quantity: ${input.packQuantity || '1'}
- Target Audience: ${input.targetAudience || 'General'}
- Main Selling Points: ${input.sellingPoints || 'None'}
- Existing Description: ${input.existingDescription || 'None'}
- Competitor Notes / Links: ${input.competitorNotes || 'None'}
- Visual Image Analysis: ${input.visionAnalysis ? JSON.stringify(input.visionAnalysis) : 'None'}`;

  const { result: response, modelUsed } = await generateWithModelFallback((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detectedCategoryId: { type: Type.STRING },
            seoTitle: { type: Type.STRING },
            description: { type: Type.STRING },
            genericName: { type: Type.STRING },
            modelName: { type: Type.STRING },
            netQuantity: { type: Type.STRING },
            packageContents: { type: Type.STRING },
            targetAudience: { type: Type.STRING },
            complianceDeclarations: { type: Type.STRING },
            keyFeatures: { type: Type.ARRAY, items: { type: Type.STRING } },
            keywords: {
              type: Type.OBJECT,
              properties: {
                primary: { type: Type.ARRAY, items: { type: Type.STRING } },
                secondary: { type: Type.ARRAY, items: { type: Type.STRING } },
                longTail: { type: Type.ARRAY, items: { type: Type.STRING } },
                highIntent: { type: Type.ARRAY, items: { type: Type.STRING } },
                synonyms: { type: Type.ARRAY, items: { type: Type.STRING } },
                categoryTerms: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['primary', 'secondary', 'longTail', 'highIntent', 'synonyms', 'categoryTerms'],
            },
            specifications: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  key: { type: Type.STRING },
                  value: { type: Type.STRING },
                },
                required: ['key', 'value'],
              },
            },
          },
          required: [
            'detectedCategoryId',
            'seoTitle',
            'description',
            'genericName',
            'netQuantity',
            'packageContents',
            'keyFeatures',
            'keywords',
            'specifications',
          ],
        },
      },
    }),
  );

  const raw = JSON.parse((response.text ?? '{}').trim());
  const specMap: Record<string, string> = {};
  if (Array.isArray(raw.specifications)) {
    for (const pair of raw.specifications) {
      if (pair?.key && pair?.value) {
        specMap[String(pair.key)] = String(pair.value);
      }
    }
  }

  return {
    listing: {
      ...raw,
      specifications: specMap,
    },
    usage: extractUsage(modelUsed, response.usageMetadata),
  };
}

export async function optimizeListingSeo(
  product: ProductListingInput,
  missingKeywords: string[] = [],
  tone = 'Clear, persuasive, marketplace-compliant',
  marketplace: MarketplaceId = 'flipkart',
) {
  const ai = getClient();
  const schema = getCategorySchema(product.categoryId);
  const isAmazon = marketplace === 'amazon';
  const titleMax = isAmazon ? 200 : schema.titleCharLimit;
  const marketplaceName = isAmazon ? 'Amazon India' : 'Flipkart';

  const prompt = `Optimise this ${marketplaceName} product listing for higher SEO clarity, natural keyword coverage, and zero policy risk.
Rules:
- Respect max title length: ${titleMax} characters.
- ${isAmazon ? 'Format keyFeatures as 5 punchy Amazon "About this item" bullets.' : 'Format keyFeatures as 5–8 scannable Flipkart highlights.'}
- Naturally inject missing relevant keywords where truthful: ${missingKeywords.join(', ') || 'Determine highest-relevance opportunities'}.
- Never invent product claims, certifications, or dimensions.
- Remove promotional clichés ("Best Seller", "100% Genuine", "Free Shipping", "Amazon's Choice") and keyword stuffing.
- Tone: ${tone}.

Current listing:
- Brand: ${product.brand}
- Product Name: ${product.productName}
- Category: ${schema.name}
- Current Title: ${product.seoTitle || ''}
- Current Description: ${product.description || ''}
- Current Features: ${JSON.stringify(product.keyFeatures || [])}
- Current Keywords: ${JSON.stringify(product.keywords || {})}`;

  const { result: response, modelUsed } = await generateWithModelFallback((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            seoTitle: { type: Type.STRING },
            description: { type: Type.STRING },
            keyFeatures: { type: Type.ARRAY, items: { type: Type.STRING } },
            injectedKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
            improvementsSummary: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['seoTitle', 'description', 'keyFeatures', 'injectedKeywords', 'improvementsSummary'],
        },
      },
    }),
  );

  return {
    optimized: JSON.parse((response.text ?? '{}').trim()),
    usage: extractUsage(modelUsed, response.usageMetadata),
  };
}

export async function researchKeywords(
  query: string,
  categoryId: string,
  existingListingText = '',
  marketplace: MarketplaceId = 'flipkart',
) {
  const ai = getClient();
  const schema = getCategorySchema(categoryId);
  const marketplaceName = marketplace === 'amazon' ? 'Amazon India' : 'Flipkart India';

  const prompt = `Perform ${marketplaceName} e-commerce keyword research and semantic clustering for:
Product / Seed Term: "${query}"
Category: ${schema.name}
Existing Listing Copy (optional, to flag coverage): "${existingListingText.slice(0, 800)}"

IMPORTANT TRANSPARENCY RULE:
Do NOT fabricate exact ${marketplaceName} internal search volume numbers or claim proprietary ranking algorithm access.
Instead, classify each keyword's estimated opportunity tier ("High", "Medium", "Niche"), shopper intent ("Transactional", "Attribute-Specific", "Comparison", "Gifting/Occasion"), and cluster group.`;

  const { result: response, modelUsed } = await generateWithModelFallback((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            primary: { type: Type.ARRAY, items: { type: Type.STRING } },
            secondary: { type: Type.ARRAY, items: { type: Type.STRING } },
            longTail: { type: Type.ARRAY, items: { type: Type.STRING } },
            highIntent: { type: Type.ARRAY, items: { type: Type.STRING } },
            synonyms: { type: Type.ARRAY, items: { type: Type.STRING } },
            categoryTerms: { type: Type.ARRAY, items: { type: Type.STRING } },
            clusters: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  clusterName: { type: Type.STRING },
                  intent: { type: Type.STRING },
                  estimatedOpportunity: { type: Type.STRING },
                  keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                  titleUsageTip: { type: Type.STRING },
                },
                required: ['clusterName', 'intent', 'estimatedOpportunity', 'keywords', 'titleUsageTip'],
              },
            },
          },
          required: ['primary', 'secondary', 'longTail', 'highIntent', 'synonyms', 'categoryTerms', 'clusters'],
        },
      },
    }),
  );

  return {
    research: JSON.parse((response.text ?? '{}').trim()),
    usage: extractUsage(modelUsed, response.usageMetadata),
  };
}

export async function analyzeCompetitorListing(input: {
  marketplace?: MarketplaceId;
  competitorTitle: string;
  competitorDescription: string;
  competitorPrice?: string;
  competitorUrl?: string;
  yourProduct?: ProductListingInput | null;
  categoryId: string;
  fetchedPublicMetadata?: string;
}) {
  const ai = getClient();
  const schema = getCategorySchema(input.categoryId);
  const marketplaceName = input.marketplace === 'amazon' ? 'Amazon India' : 'Flipkart';

  const prompt = `Conduct a rigorous ${marketplaceName} marketplace competitor listing comparison and gap analysis.
Category: ${schema.name}
Competitor URL (if provided): ${input.competitorUrl || 'None'}
Publicly accessible metadata extracted (if available): ${input.fetchedPublicMetadata || 'None'}
Competitor Title / Search Benchmark: ${input.competitorTitle}
Competitor Description / Features / Specs: ${input.competitorDescription || 'Not supplied; benchmark against category best practices for the stated product.'}
Competitor Price (if visible): ${input.competitorPrice || 'Not specified'}

Seller's Own Product:
${
  input.yourProduct
    ? JSON.stringify({
        sku: input.yourProduct.sku,
        brand: input.yourProduct.brand,
        seoTitle: input.yourProduct.seoTitle,
        description: input.yourProduct.description,
        keyFeatures: input.yourProduct.keyFeatures,
        sellingPrice: input.yourProduct.sellingPrice,
      })
    : 'No specific catalogue SKU selected; generate benchmark recommendations.'
}

Be honest and grounded: distinguish directly observed competitor patterns from AI-recommended differentiation opportunities.`;

  const { result: response, modelUsed } = await generateWithModelFallback((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            commonKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
            missingKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
            contentGaps: { type: Type.ARRAY, items: { type: Type.STRING } },
            differentiationOpportunities: { type: Type.ARRAY, items: { type: Type.STRING } },
            suggestedTitleImprovements: { type: Type.ARRAY, items: { type: Type.STRING } },
            suggestedFeatureImprovements: { type: Type.ARRAY, items: { type: Type.STRING } },
            pricingPositioningNote: { type: Type.STRING },
          },
          required: [
            'summary',
            'commonKeywords',
            'missingKeywords',
            'contentGaps',
            'differentiationOpportunities',
            'suggestedTitleImprovements',
            'suggestedFeatureImprovements',
            'pricingPositioningNote',
          ],
        },
      },
    }),
  );

  return {
    analysis: JSON.parse((response.text ?? '{}').trim()),
    usage: extractUsage(modelUsed, response.usageMetadata),
  };
}

export async function runListingCopilot(
  message: string,
  product: ProductListingInput | null,
  history: Array<{ role: 'user' | 'assistant'; text: string }> = [],
) {
  const ai = getClient();
  const recentHistory = history
    .slice(-6)
    .map((h) => `${h.role === 'user' ? 'Seller' : 'Copilot'}: ${h.text}`)
    .join('\n');

  const prompt = `You are the AI Listing Copilot inside LISTING GENIUS AI (a Flipkart Seller listing automation platform).
Answer the seller's question clearly and concisely.
If the seller asks to edit, rewrite, fix, or improve any part of their currently selected listing, propose exact controlled updates in "proposedChanges" so the seller can review and click "Apply" (never invent untruthful product specs). If no edit was requested, set hasProposedChanges to false and omit changes.

Selected Product Context:
${
  product
    ? JSON.stringify({
        sku: product.sku,
        brand: product.brand,
        productName: product.productName,
        categoryId: product.categoryId,
        seoTitle: product.seoTitle,
        description: product.description,
        keyFeatures: product.keyFeatures,
        genericName: product.genericName,
        packageContents: product.packageContents,
        specifications: product.specifications,
      })
    : 'No product currently selected.'
}

Conversation history:
${recentHistory || 'None'}

Seller's new message: ${message}`;

  const { result: response, modelUsed } = await generateWithModelFallback((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: { type: Type.STRING },
            hasProposedChanges: { type: Type.BOOLEAN },
            changeSummary: { type: Type.STRING },
            proposedSeoTitle: { type: Type.STRING },
            proposedDescription: { type: Type.STRING },
            proposedKeyFeatures: { type: Type.ARRAY, items: { type: Type.STRING } },
            proposedGenericName: { type: Type.STRING },
            proposedPackageContents: { type: Type.STRING },
          },
          required: ['reply', 'hasProposedChanges'],
        },
      },
    }),
  );

  return {
    result: JSON.parse((response.text ?? '{}').trim()),
    usage: extractUsage(modelUsed, response.usageMetadata),
  };
}

export async function generateTitleVariations(input: {
  marketplace?: MarketplaceId;
  productName: string;
  brand: string;
  categoryId: string;
  colour?: string;
  material?: string;
  packQuantity?: string;
  sellingPoints?: string;
  currentTitle?: string;
}) {
  const ai = getClient();
  const schema = getCategorySchema(input.categoryId);
  const isAmazon = input.marketplace === 'amazon';
  const titleMax = isAmazon ? 200 : schema.titleCharLimit;
  const mobileFold = isAmazon ? 80 : 60;
  const marketplaceName = isAmazon ? 'Amazon India' : 'Flipkart';

  const prompt = `Generate 3 distinct, high-performing ${marketplaceName} marketplace product title options for A/B/C testing.
Category: ${schema.name} (strict max ${titleMax} characters each).
Brand: ${input.brand || 'Generic'}
Product Name: ${input.productName}
Colour: ${input.colour || 'Not specified'}
Material: ${input.material || 'Not specified'}
Pack Quantity: ${input.packQuantity || '1'}
Key Selling Points: ${input.sellingPoints || 'None'}
Current Title: ${input.currentTitle || 'None'}

Create exactly 3 variations with different buyer psychology:
1. "Mobile-First Clarity": Front-loads core product + pack/colour inside the first ${mobileFold} characters so it never cuts off awkwardly on ${marketplaceName} mobile search.
2. "Search-Coverage Dense": Maximizes natural, non-stuffed buyer search phrases within the ${titleMax}-char budget.
3. "Benefit & Use-Case Led": Highlights the strongest tangible buyer benefit and use case clearly without promotional banned words.

NEVER use prohibited terms ("Best Seller", "100% Genuine", "Free Shipping", "Cheapest", "Amazon's Choice", ALL CAPS).`;

  const { result: response, modelUsed } = await generateWithModelFallback((model) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            variations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  angle: { type: Type.STRING },
                  title: { type: Type.STRING },
                  rationale: { type: Type.STRING },
                },
                required: ['angle', 'title', 'rationale'],
              },
            },
          },
          required: ['variations'],
        },
      },
    }),
  );

  return {
    variations: (JSON.parse((response.text ?? '{}').trim()).variations || []) as Array<{
      angle: string;
      title: string;
      rationale: string;
    }>,
    usage: extractUsage(modelUsed, response.usageMetadata),
  };
}
