import { getCategorySchema } from './categories.ts';
import { buildAmazonBackendSearchTerms } from './marketplace.ts';
import { buildXlsxBytes } from './spreadsheet.ts';
import type { ProductListingInput } from './seoEngine.ts';

/**
 * Official Amazon India Seller Central Flat-File template headers & field mappings.
 * Supports uploading any custom Amazon Seller Central category flat-file while preserving
 * exact column names, or exporting directly with Amazon's standard inventory loader schema.
 */

const AMAZON_FEED_TYPE_BY_CATEGORY: Record<string, { feedProductType: string; itemType: string }> = {
  cosmetic_puffs_sponges: { feedProductType: 'beauty', itemType: 'makeup-sponges' },
  beauty_personal_care: { feedProductType: 'beauty', itemType: 'facial-serums' },
  makeup_accessories: { feedProductType: 'beauty', itemType: 'makeup-brushes' },
  home_kitchen: { feedProductType: 'kitchen', itemType: 'spice-racks' },
  fashion_accessories: { feedProductType: 'jewelry', itemType: 'jewelry-boxes' },
  electronics_accessories: { feedProductType: 'ce', itemType: 'usb-hubs' },
  general_merchandise: { feedProductType: 'home', itemType: 'home-storage-organizers' },
};

export const AMAZON_STANDARD_HEADERS: string[] = [
  'feed_product_type',
  'item_sku',
  'brand_name',
  'item_name',
  'external_product_id',
  'external_product_id_type',
  'item_type',
  'manufacturer',
  'model',
  'standard_price',
  'list_price',
  'quantity',
  'main_image_url',
  'other_image_url1',
  'other_image_url2',
  'other_image_url3',
  'other_image_url4',
  'product_description',
  'bullet_point1',
  'bullet_point2',
  'bullet_point3',
  'bullet_point4',
  'bullet_point5',
  'generic_keywords',
  'color_name',
  'material_type',
  'size_name',
  'item_dimensions',
  'item_weight',
  'number_of_items',
  'unit_count',
  'included_components',
  'country_of_origin',
  'warranty_description',
  'target_audience_keywords',
  'generic_name',
];

export const AMAZON_FIELD_LABELS: Array<{ key: string; label: string }> = [
  { key: 'amazonFeedProductType', label: 'Feed Product Type (feed_product_type)' },
  { key: 'sku', label: 'Seller SKU (item_sku)' },
  { key: 'brand', label: 'Brand Name (brand_name)' },
  { key: 'seoTitle', label: 'Product Title (item_name · 200 chars)' },
  { key: 'amazonExternalIdType', label: 'Product ID Type (GTIN_EXEMPT)' },
  { key: 'amazonItemType', label: 'Item Type Keyword (item_type)' },
  { key: 'manufacturerDetails', label: 'Manufacturer (manufacturer)' },
  { key: 'modelName', label: 'Model Number (model)' },
  { key: 'sellingPrice', label: 'Your Price (standard_price)' },
  { key: 'mrp', label: 'MRP / List Price (list_price)' },
  { key: 'amazonDefaultQty', label: 'Inventory Quantity (quantity)' },
  { key: 'description', label: 'Product Description (product_description)' },
  { key: 'bullet1', label: 'About This Item — Bullet 1 (bullet_point1)' },
  { key: 'bullet2', label: 'About This Item — Bullet 2 (bullet_point2)' },
  { key: 'bullet3', label: 'About This Item — Bullet 3 (bullet_point3)' },
  { key: 'bullet4', label: 'About This Item — Bullet 4 (bullet_point4)' },
  { key: 'bullet5', label: 'About This Item — Bullet 5 (bullet_point5)' },
  { key: 'amazonBackendKeywords', label: 'Backend Search Terms (generic_keywords · 250B)' },
  { key: 'colour', label: 'Color Name (color_name)' },
  { key: 'material', label: 'Material Type (material_type)' },
  { key: 'size', label: 'Size Name (size_name)' },
  { key: 'dimensions', label: 'Item Dimensions (item_dimensions)' },
  { key: 'weight', label: 'Item Weight (item_weight)' },
  { key: 'packQuantity', label: 'Number of Items (number_of_items)' },
  { key: 'netQuantity', label: 'Unit Count (unit_count)' },
  { key: 'packageContents', label: 'Included Components (included_components)' },
  { key: 'countryOfOrigin', label: 'Country of Origin (country_of_origin)' },
  { key: 'warranty', label: 'Warranty Description (warranty_description)' },
  { key: 'targetAudience', label: 'Target Audience (target_audience_keywords)' },
  { key: 'genericName', label: 'Generic Name (generic_name)' },
  { key: 'mainImageUrl', label: 'Main Image URL (main_image_url)' },
  { key: 'otherImageUrl1', label: 'Other Image URL 1 (other_image_url1)' },
  { key: 'otherImageUrl2', label: 'Other Image URL 2 (other_image_url2)' },
  { key: 'otherImageUrl3', label: 'Other Image URL 3 (other_image_url3)' },
  { key: 'otherImageUrl4', label: 'Other Image URL 4 (other_image_url4)' },
];

const AMAZON_HEADER_ALIASES: Record<string, string[]> = {
  sku: ['item_sku', 'seller-sku', 'seller sku', 'sku'],
  brand: ['brand_name', 'brand'],
  seoTitle: ['item_name', 'product title', 'title'],
  productName: ['product_name', 'item_name'],
  genericName: ['generic_name', 'item_type_name', 'generic name'],
  modelName: ['model', 'model_number', 'part_number', 'model_name'],
  manufacturerDetails: ['manufacturer', 'manufacturer_details', 'packer_contact_information'],
  mrp: ['list_price', 'maximum_retail_price', 'mrp'],
  sellingPrice: ['standard_price', 'your_price', 'sale_price', 'price'],
  description: ['product_description', 'description'],
  bullet1: ['bullet_point1', 'bullet point 1', 'key_product_features1'],
  bullet2: ['bullet_point2', 'bullet point 2', 'key_product_features2'],
  bullet3: ['bullet_point3', 'bullet point 3', 'key_product_features3'],
  bullet4: ['bullet_point4', 'bullet point 4', 'key_product_features4'],
  bullet5: ['bullet_point5', 'bullet point 5', 'key_product_features5'],
  amazonBackendKeywords: ['generic_keywords', 'search_terms', 'backend keywords', 'generic_keywords1'],
  colour: ['color_name', 'color_map', 'colour', 'color'],
  material: ['material_type', 'material_composition', 'material'],
  size: ['size_name', 'size_map', 'size'],
  dimensions: ['item_dimensions', 'item_length_width_height', 'dimensions'],
  weight: ['item_weight', 'package_weight', 'weight'],
  packQuantity: ['number_of_items', 'item_package_quantity', 'pack_quantity'],
  netQuantity: ['unit_count', 'net_quantity', 'net_content_count'],
  packageContents: ['included_components', 'package_contents', 'in_the_box'],
  countryOfOrigin: ['country_of_origin', 'country of origin'],
  warranty: ['warranty_description', 'warranty'],
  targetAudience: ['target_audience_keywords', 'target_gender', 'department_name'],
  mainImageUrl: ['main_image_url', 'main image url'],
  otherImageUrl1: ['other_image_url1', 'other image url 1'],
  otherImageUrl2: ['other_image_url2', 'other image url 2'],
  otherImageUrl3: ['other_image_url3', 'other image url 3'],
  otherImageUrl4: ['other_image_url4', 'other image url 4'],
  amazonFeedProductType: ['feed_product_type'],
  amazonItemType: ['item_type', 'recommended_browse_nodes'],
  amazonDefaultQty: ['quantity'],
  amazonExternalIdType: ['external_product_id_type'],
};

export function autoMapAmazonHeaders(headers: string[], categoryId: string): Record<string, string> {
  const schema = getCategorySchema(categoryId);
  const mapping: Record<string, string> = {};

  for (const header of headers) {
    const norm = header.trim().toLowerCase().replace(/[^a-z0-9_\s-]/g, '');
    let matchedField = '';

    // Pass 1: exact alias match
    for (const [fieldKey, aliases] of Object.entries(AMAZON_HEADER_ALIASES)) {
      if (aliases.some((a) => a.toLowerCase() === norm)) {
        matchedField = fieldKey;
        break;
      }
    }

    // Pass 2: category attribute exact match
    if (!matchedField) {
      for (const attr of schema.attributes) {
        const candidates = [attr.key, attr.label, ...attr.flipkartHeaderAliases];
        if (candidates.some((a) => a.toLowerCase().replace(/[^a-z0-9_\s-]/g, '') === norm)) {
          matchedField = `spec:${attr.key}`;
          break;
        }
      }
    }

    // Pass 3: substring match for aliases >= 5 chars
    if (!matchedField) {
      for (const [fieldKey, aliases] of Object.entries(AMAZON_HEADER_ALIASES)) {
        if (aliases.some((a) => a.length >= 5 && norm.includes(a.toLowerCase()))) {
          matchedField = fieldKey;
          break;
        }
      }
    }

    mapping[header] = matchedField;
  }

  return mapping;
}

export function resolveAmazonFieldValue(
  product: ProductListingInput,
  fieldKey: string,
  baseUrl = '',
): string {
  const toPublicUrl = (url?: string) => {
    if (!url) return '';
    if (url.startsWith('http://') || url.startsWith('https://')) return url;
    if (baseUrl && url.startsWith('/')) return `${baseUrl.replace(/\/$/, '')}${url}`;
    return url;
  };

  if (fieldKey.startsWith('spec:')) {
    const specKey = fieldKey.slice('spec:'.length);
    return product.specifications?.[specKey] || '';
  }

  const images = (product.images || []).filter((i) => i.url && i.status !== 'broken');
  const features = (product.keyFeatures || []).filter(Boolean);
  const meta = AMAZON_FEED_TYPE_BY_CATEGORY[product.categoryId] || AMAZON_FEED_TYPE_BY_CATEGORY.general_merchandise;

  switch (fieldKey) {
    case 'amazonFeedProductType':
      return meta.feedProductType;
    case 'amazonItemType':
      return meta.itemType;
    case 'amazonDefaultQty':
      return '50';
    case 'amazonExternalIdType':
      return 'GTIN_EXEMPT';
    case 'sku':
      return product.sku || '';
    case 'brand':
      return product.brand || '';
    case 'seoTitle':
      return (product.seoTitle || product.productName || '').slice(0, 200);
    case 'productName':
      return product.productName || '';
    case 'genericName':
      return product.genericName || '';
    case 'modelName':
      return product.modelName || '';
    case 'colour':
      return product.colour || '';
    case 'material':
      return product.material || '';
    case 'size':
      return product.size || '';
    case 'dimensions':
      return product.dimensions || '';
    case 'weight':
      return product.weight || '';
    case 'packQuantity':
      return product.packQuantity || '1';
    case 'netQuantity':
      return product.netQuantity || '';
    case 'targetAudience':
      return product.targetAudience || '';
    case 'manufacturerDetails':
      return product.manufacturerDetails || '';
    case 'countryOfOrigin':
      return product.countryOfOrigin || 'India';
    case 'packageContents':
      return product.packageContents || '';
    case 'warranty':
      return product.warranty || 'Not Applicable';
    case 'mrp':
      return product.mrp ? String(product.mrp) : '';
    case 'sellingPrice':
      return product.sellingPrice ? String(product.sellingPrice) : '';
    case 'description':
      return product.description || '';
    case 'bullet1':
      return features[0] || '';
    case 'bullet2':
      return features[1] || '';
    case 'bullet3':
      return features[2] || '';
    case 'bullet4':
      return features[3] || '';
    case 'bullet5':
      return features[4] || '';
    case 'amazonBackendKeywords': {
      const kw = product.keywords;
      return buildAmazonBackendSearchTerms([
        kw?.primary,
        kw?.highIntent,
        kw?.longTail,
        kw?.secondary,
        kw?.synonyms,
        kw?.categoryTerms,
      ]).terms;
    }
    case 'mainImageUrl':
      return toPublicUrl(images[0]?.url);
    case 'otherImageUrl1':
      return toPublicUrl(images[1]?.url);
    case 'otherImageUrl2':
      return toPublicUrl(images[2]?.url);
    case 'otherImageUrl3':
      return toPublicUrl(images[3]?.url);
    case 'otherImageUrl4':
      return toPublicUrl(images[4]?.url);
    default:
      return '';
  }
}

export function buildAmazonExportRows(
  products: ProductListingInput[],
  headers: string[],
  columnMapping: Record<string, string>,
  baseUrl = '',
): Array<Record<string, string>> {
  return products.map((product) => {
    const row: Record<string, string> = {};
    for (const header of headers) {
      const mapped = columnMapping[header];
      row[header] = mapped ? resolveAmazonFieldValue(product, mapped, baseUrl) : '';
    }
    return row;
  });
}

export function generateAmazonTsvString(headers: string[], rows: Array<Record<string, string>>): string {
  const cleanCell = (val: string) => String(val ?? '').replace(/\t|\r|\n/g, ' ').trim();
  const lines = [
    headers.map(cleanCell).join('\t'),
    ...rows.map((r) => headers.map((h) => cleanCell(r[h] || '')).join('\t')),
  ];
  return lines.join('\r\n');
}

export async function generateAmazonWorkbookBuffer(
  headers: string[],
  rows: Array<Record<string, string>>,
): Promise<Uint8Array> {
  return buildXlsxBytes(headers, rows, 'Template');
}
