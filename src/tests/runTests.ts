import assert from 'node:assert/strict';
import { buildInitialSeedProducts } from '../shared/sampleData.ts';
import { detectCategoryFromText, getCategorySchema } from '../shared/categories.ts';
import {
  buildInteractiveSeoChecklist,
  evaluateListingSeo,
  insertKeywordIntoListing,
} from '../shared/seoEngine.ts';
import {
  autoMapTemplateHeaders,
  buildExportRows,
  generateCsvString,
  generateImageUrlReportCsv,
  generateValidationErrorReportCsv,
  generateWorkbookBuffer,
  parseSpreadsheetHeadersAndRows,
} from '../shared/flipkartExport.ts';
import { assertSafePublicUrl } from '../server/urlSafety.ts';
import {
  calculateFlipkartProfit,
  calculateMarketplaceProfit,
  parseWeightToGrams,
} from '../shared/profitCalculator.ts';
import { buildAmazonBackendSearchTerms } from '../shared/marketplace.ts';
import {
  AMAZON_STANDARD_HEADERS,
  autoMapAmazonHeaders,
  buildAmazonExportRows,
  generateAmazonTsvString,
  generateAmazonWorkbookBuffer,
} from '../shared/amazonExport.ts';

async function run() {
  let passed = 0;

  // Test 1: Sample seed products & deterministic SEO/Quality evaluation
  const samples = buildInitialSeedProducts();
  assert.equal(samples.length, 6, 'Expected 6 sample Flipkart SKUs');
  const puffProduct = samples.find((p) => p.sku === 'LG-PUFF-004')!;
  assert.ok(puffProduct.seoScore >= 85, `Expected high SEO score for LG-PUFF-004, got ${puffProduct.seoScore}`);
  assert.equal(puffProduct.qualityStatus, 'PASS', 'Expected LG-PUFF-004 to PASS QC');
  passed++;

  // Test 2: Quality Checker detects errors in flawed product LG-BRUSH-209
  const flawedProduct = samples.find((p) => p.sku === 'LG-BRUSH-209')!;
  assert.equal(flawedProduct.qualityStatus, 'ERROR', 'Flawed listing must return ERROR');
  const codes = flawedProduct.qualityReport.findings.map((f) => f.code);
  assert.ok(codes.includes('MISSING_GENERIC_NAME'), 'Must detect missing generic name');
  assert.ok(codes.includes('PRICE_EXCEEDS_MRP'), 'Must detect selling price > MRP');
  assert.ok(codes.includes('POLICY_RISK_CLAIMS'), 'Must detect prohibited promo claims');
  assert.ok(codes.includes('MISSING_IMAGES'), 'Must detect missing images');
  passed++;

  // Test 3: Smart Category Detection
  assert.equal(detectCategoryFromText('Teardrop Velvet Powder Puff & Beauty Sponge'), 'cosmetic_puffs_sponges');
  assert.equal(detectCategoryFromText('15% Vitamin C Face Serum 30ml'), 'beauty_personal_care');
  assert.equal(detectCategoryFromText('12 Jar Revolving Masala Spice Rack'), 'home_kitchen');
  assert.equal(detectCategoryFromText('7-in-1 Type-C HDMI USB Hub'), 'electronics_accessories');
  passed++;

  // Test 4: Real Flipkart Seller Hub template preservation & auto-mapping
  const customOfficialHeaders = [
    'Seller SKU ID',
    'Brand',
    'Product Title',
    'Sponge Type',
    'Latex Free',
    'Usage Type',
    'Generic Name',
    'Country of Origin',
    'MRP',
    'Your Selling Price',
    'Main Image URL',
    'Custom Unmapped Column XYZ',
  ];
  const mapping = autoMapTemplateHeaders(customOfficialHeaders, 'cosmetic_puffs_sponges');
  assert.equal(mapping['Seller SKU ID'], 'sku');
  assert.equal(mapping['Sponge Type'], 'spec:sponge_type');
  assert.equal(mapping['Latex Free'], 'spec:latex_free');
  assert.equal(mapping['Usage Type'], 'spec:application_type');
  assert.equal(mapping['Custom Unmapped Column XYZ'], '');

  const rows = buildExportRows([puffProduct], customOfficialHeaders, mapping, 'https://example.com');
  assert.equal(rows[0]['Seller SKU ID'], 'LG-PUFF-004');
  assert.equal(rows[0]['Latex Free'], 'Yes');
  assert.equal(rows[0]['Usage Type'], 'Wet & Dry');
  assert.ok(rows[0]['Main Image URL'].startsWith('https://example.com/src/assets/images/'));
  passed++;

  // Test 5: UTF-8 CSV & Excel (.xlsx) workbook export + roundtrip parsing
  const csv = generateCsvString(customOfficialHeaders, rows);
  assert.ok(csv.startsWith('\uFEFF'), 'CSV should include UTF-8 BOM for Excel');
  assert.ok(csv.includes('LG-PUFF-004'), 'CSV must contain SKU');

  const xlsxBytes = await generateWorkbookBuffer(customOfficialHeaders, rows, 'makeup_sponge');
  const parsedBack = await parseSpreadsheetHeadersAndRows(
    xlsxBytes.buffer.slice(xlsxBytes.byteOffset, xlsxBytes.byteOffset + xlsxBytes.byteLength) as ArrayBuffer,
  );
  assert.deepEqual(parsedBack.headers, customOfficialHeaders, 'XLSX must preserve exact Flipkart headers');
  assert.equal(parsedBack.rows[0]['Seller SKU ID'], 'LG-PUFF-004');
  assert.equal(parsedBack.rows[0]['Usage Type'], 'Wet & Dry');
  passed++;

  // Test 6: Validation Error Report & Image URL Audit Report
  const errCsv = generateValidationErrorReportCsv(samples);
  assert.ok(errCsv.includes('PRICE_EXCEEDS_MRP'), 'Error report must include error code');
  const imgCsv = generateImageUrlReportCsv(samples, 'https://example.com');
  assert.ok(imgCsv.includes('LG-PUFF-004'), 'Image report must include SKU');
  assert.ok(imgCsv.includes('MISSING'), 'Image report must flag SKUs missing images');
  passed++;

  // Test 7: SEO engine penalizes keyword stuffing & ALL-CAPS
  const stuffedEval = evaluateListingSeo({
    sku: 'TEST-1',
    productName: 'Sponge',
    brand: 'TestBrand',
    categoryId: 'cosmetic_puffs_sponges',
    seoTitle: 'SPONGE SPONGE SPONGE BEST SELLER FREE SHIPPING',
    description: 'Short',
    keyFeatures: [],
  });
  assert.ok(stuffedEval.seoScore < 45, `Stuffed ALL-CAPS listing must score low, got ${stuffedEval.seoScore}`);
  assert.ok(getCategorySchema('cosmetic_puffs_sponges').attributes.some((a) => a.mandatory));
  passed++;

  // Test 8: SSRF protection rejects internal / loopback / cloud metadata URLs
  for (const badUrl of [
    'http://127.0.0.1:3000/api/health',
    'http://localhost/admin',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/internal',
    'file:///etc/passwd',
    'javascript:alert(1)',
  ]) {
    await assert.rejects(() => assertSafePublicUrl(badUrl), `Must block unsafe URL: ${badUrl}`);
  }
  passed++;

  // Test 9: Flipkart unit profitability, net settlement, and break-even pricing engine
  assert.equal(parseWeightToGrams('1.5 kg'), 1500);
  assert.equal(parseWeightToGrams('250 g'), 250);
  const healthyProfit = calculateFlipkartProfit({
    sellingPrice: 999,
    mrp: 1699,
    unitCost: 300,
    categoryId: 'home_kitchen',
    weightGrams: 480,
    shippingZone: 'national',
  });
  assert.ok(healthyProfit.totalMarketplaceFees > 0, 'Marketplace fees + GST must be positive');
  assert.ok(healthyProfit.estimatedSettlement < 999, 'Settlement must deduct fees');
  assert.ok(healthyProfit.netProfit > 0 && healthyProfit.health === 'healthy', 'Healthy SKU must show positive margin');
  assert.ok(healthyProfit.breakEvenPrice < 999, 'Break-even price must be below profitable selling price');

  const lossCalc = calculateFlipkartProfit({
    sellingPrice: 199,
    mrp: 299,
    unitCost: 160,
    categoryId: 'fashion_accessories',
    weightGrams: 300,
    shippingZone: 'national',
  });
  assert.equal(lossCalc.health, 'loss', 'Underpriced SKU must flag loss health');
  passed++;

  // Test 10: Interactive SEO checklist & instant keyword insertion engine
  const checklistBefore = buildInteractiveSeoChecklist(flawedProduct, ['travel brush pouch']);
  assert.ok(checklistBefore.actionableCount >= 3, 'Flawed product should yield actionable SEO checklist items');
  assert.ok(
    checklistBefore.missingKeywords.some((k) => k.keyword === 'travel brush pouch'),
    'Custom injected keyword must appear in missing keywords matrix',
  );

  // Applying all checklist patches sequentially should strictly raise SEO score and clear policy issues
  let improved = { ...flawedProduct };
  for (const id of [
    'policy-clean-copy',
    'brand-in-title',
    'primary-kw-title',
    'keywords-in-desc',
    'keywords-in-features',
    'keyword-index-health',
  ]) {
    const step = buildInteractiveSeoChecklist(improved, ['travel brush pouch']).items.find(
      (i) => i.id === id && i.status === 'actionable' && i.patch,
    );
    if (step?.patch) {
      improved = { ...improved, ...step.patch };
    }
  }
  const afterScore = evaluateListingSeo(improved).seoScore;
  assert.ok(
    afterScore > flawedProduct.seoScore,
    `Interactive checklist fixes must raise SEO score (${flawedProduct.seoScore} -> ${afterScore})`,
  );

  const singleInsert = insertKeywordIntoListing(improved, 'vegan bristles', 'description');
  assert.equal(singleInsert.applied, true, 'Single keyword insertion into description must succeed');
  assert.ok(
    (singleInsert.patch.description || '').toLowerCase().includes('vegan bristles'),
    'Inserted keyword must appear in patched description',
  );
  // Duplicate insert should be safely skipped
  const dupInsert = insertKeywordIntoListing(
    { ...improved, ...singleInsert.patch },
    'vegan bristles',
    'description',
  );
  assert.equal(dupInsert.applied, false, 'Duplicate keyword insertion should be skipped safely');
  passed++;

  // Test 11: Amazon India compatibility (250-byte generic_keywords, flat-file TSV/XLSX, 200-char SEO, Easy Ship fees)
  const packedTerms = buildAmazonBackendSearchTerms([
    ['makeup sponge', 'beauty blender', 'makeup sponge'],
    ['latex free puff', 'velvet powder puff', 'liquid foundation applicator'],
    Array.from({ length: 40 }, (_, i) => `extra_keyword_token_${i}`),
  ]);
  assert.ok(packedTerms.byteLength > 0 && packedTerms.byteLength <= 250, `Amazon generic_keywords must be <=250 bytes, got ${packedTerms.byteLength}`);
  assert.ok(!packedTerms.terms.includes(','), 'Amazon backend search terms must be space-separated with no commas');
  assert.equal(
    packedTerms.terms.split(' ').filter((w) => w === 'makeup').length,
    1,
    'Amazon backend search terms must deduplicate repeated words',
  );

  const amzMapping = autoMapAmazonHeaders(AMAZON_STANDARD_HEADERS, 'cosmetic_puffs_sponges');
  assert.equal(amzMapping['item_sku'], 'sku');
  assert.equal(amzMapping['item_name'], 'seoTitle');
  assert.equal(amzMapping['bullet_point1'], 'bullet1');
  assert.equal(amzMapping['generic_keywords'], 'amazonBackendKeywords');

  const amzRows = buildAmazonExportRows([puffProduct], AMAZON_STANDARD_HEADERS, amzMapping, 'https://example.com');
  assert.equal(amzRows[0]['item_sku'], 'LG-PUFF-004');
  assert.ok(amzRows[0]['bullet_point1'].length > 5, 'Amazon export must map bullet_point1');
  assert.ok(amzRows[0]['generic_keywords'].length > 10, 'Amazon export must populate generic_keywords');

  const amzTsv = generateAmazonTsvString(AMAZON_STANDARD_HEADERS, amzRows);
  assert.ok(amzTsv.includes('\t') && amzTsv.includes('LG-PUFF-004'), 'Amazon TSV flat-file must be tab-delimited');

  const amzXlsx = await generateAmazonWorkbookBuffer(AMAZON_STANDARD_HEADERS, amzRows);
  const amzParsed = await parseSpreadsheetHeadersAndRows(
    amzXlsx.buffer.slice(amzXlsx.byteOffset, amzXlsx.byteOffset + amzXlsx.byteLength) as ArrayBuffer,
  );
  assert.deepEqual(amzParsed.headers, AMAZON_STANDARD_HEADERS, 'Amazon XLSX must preserve exact Seller Central headers');

  const longAmazonTitle =
    'VelvetBloom 6-Piece Hydrophilic Latex-Free Makeup Blender Sponge & Velvet Triangle Powder Puff Set with Hygienic Travel Storage Case for Liquid Foundation, Cream Contour & Setting Powder';
  assert.ok(longAmazonTitle.length > 120 && longAmazonTitle.length <= 200);
  const amzSeo = evaluateListingSeo({ ...puffProduct, seoTitle: longAmazonTitle }, 'amazon');
  assert.ok(amzSeo.seoScore >= 80, `Amazon 180-char title must score well on Amazon, got ${amzSeo.seoScore}`);
  const amzChecklist = buildInteractiveSeoChecklist(puffProduct, [], 'amazon');
  assert.ok(
    amzChecklist.items.some((i) => i.id === 'amazon-backend-bytes'),
    'Amazon checklist must include 250-byte generic_keywords check',
  );

  const amzProfit = calculateMarketplaceProfit({
    marketplace: 'amazon',
    sellingPrice: 999,
    mrp: 1699,
    unitCost: 300,
    categoryId: 'home_kitchen',
    weightGrams: 480,
    shippingZone: 'national',
  });
  assert.equal(amzProfit.marketplace, 'amazon');
  assert.equal(amzProfit.collectionFee, 0, 'Amazon India should not add separate Flipkart collection fee');
  assert.ok(amzProfit.totalMarketplaceFees > 0 && amzProfit.netProfit > 0, 'Amazon Easy Ship profit must calculate cleanly');
  passed++;

  console.log(`ALL ${passed} AUTOMATED WORKFLOW & SECURITY TESTS PASSED`);
}

run().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
