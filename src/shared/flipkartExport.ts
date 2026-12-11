import { buildXlsxBytes, parseSpreadsheetMatrix } from './spreadsheet.ts';
import { getCategorySchema } from './categories.ts';
import { evaluateListingQuality, type ProductListingInput } from './seoEngine.ts';

export type InternalFieldKey =
  | 'sku'
  | 'brand'
  | 'seoTitle'
  | 'productName'
  | 'modelName'
  | 'genericName'
  | 'colour'
  | 'material'
  | 'size'
  | 'dimensions'
  | 'weight'
  | 'packQuantity'
  | 'netQuantity'
  | 'targetAudience'
  | 'packageContents'
  | 'manufacturerDetails'
  | 'countryOfOrigin'
  | 'warranty'
  | 'complianceDeclarations'
  | 'mrp'
  | 'sellingPrice'
  | 'description'
  | 'keyFeatures'
  | 'searchKeywords'
  | 'mainImageUrl'
  | 'otherImageUrl1'
  | 'otherImageUrl2'
  | 'otherImageUrl3'
  | 'otherImageUrl4'
  | `spec:${string}`;

export const INTERNAL_FIELD_LABELS: Array<{ key: InternalFieldKey; label: string }> = [
  { key: 'sku', label: 'Seller SKU ID' },
  { key: 'brand', label: 'Brand' },
  { key: 'seoTitle', label: 'SEO Product Title' },
  { key: 'productName', label: 'Base Product Name' },
  { key: 'modelName', label: 'Model Name / Number' },
  { key: 'genericName', label: 'Generic Name' },
  { key: 'colour', label: 'Colour' },
  { key: 'material', label: 'Material' },
  { key: 'size', label: 'Size' },
  { key: 'dimensions', label: 'Dimensions (L x W x H)' },
  { key: 'weight', label: 'Weight' },
  { key: 'packQuantity', label: 'Pack Quantity' },
  { key: 'netQuantity', label: 'Net Quantity' },
  { key: 'targetAudience', label: 'Target Audience / Ideal For' },
  { key: 'packageContents', label: 'Sales Package / Contents' },
  { key: 'manufacturerDetails', label: 'Manufacturer / Packer Details' },
  { key: 'countryOfOrigin', label: 'Country of Origin' },
  { key: 'warranty', label: 'Warranty Summary' },
  { key: 'complianceDeclarations', label: 'Compliance Declarations' },
  { key: 'mrp', label: 'MRP (INR)' },
  { key: 'sellingPrice', label: 'Selling Price (INR)' },
  { key: 'description', label: 'Product Description' },
  { key: 'keyFeatures', label: 'Key Features (Bullet List)' },
  { key: 'searchKeywords', label: 'Search Keywords (Comma-separated)' },
  { key: 'mainImageUrl', label: 'Main Image URL' },
  { key: 'otherImageUrl1', label: 'Other Image URL 1' },
  { key: 'otherImageUrl2', label: 'Other Image URL 2' },
  { key: 'otherImageUrl3', label: 'Other Image URL 3' },
  { key: 'otherImageUrl4', label: 'Other Image URL 4' },
];

/**
 * Automatically maps arbitrary official Flipkart Seller Hub template headers
 * to internal Listing Genius AI product fields & category specifications,
 * preserving the uploaded template's exact header strings untouched.
 */
export function autoMapTemplateHeaders(
  headers: string[],
  categoryId: string,
): Record<string, string> {
  const schema = getCategorySchema(categoryId);
  const mapping: Record<string, string> = {};

  for (const header of headers) {
    const h = header.trim().toLowerCase();
    if (!h) continue;

    // 1. Check category-specific attribute aliases: exact match pass first
    let matchedSpec = false;
    for (const attr of schema.attributes) {
      const aliases = [attr.label, attr.key.replace(/_/g, ' '), ...attr.flipkartHeaderAliases].map((a) =>
        a.toLowerCase(),
      );
      if (aliases.some((alias) => h === alias)) {
        mapping[header] = `spec:${attr.key}`;
        matchedSpec = true;
        break;
      }
    }
    if (matchedSpec) continue;

    // 1b. Substring alias pass only for specific multi-char aliases (>= 5 chars)
    for (const attr of schema.attributes) {
      const aliases = [attr.label, attr.key.replace(/_/g, ' '), ...attr.flipkartHeaderAliases]
        .map((a) => a.toLowerCase())
        .filter((a) => a.length >= 5);
      if (aliases.some((alias) => h.includes(alias))) {
        mapping[header] = `spec:${attr.key}`;
        matchedSpec = true;
        break;
      }
    }
    if (matchedSpec) continue;

    // 2. Match standard Flipkart Seller Hub column conventions
    if (/(seller\s*sku|sku\s*id|^sku$)/.test(h)) mapping[header] = 'sku';
    else if (/^brand/.test(h)) mapping[header] = 'brand';
    else if (/(product\s*title|listing\s*title|^title$)/.test(h)) mapping[header] = 'seoTitle';
    else if (/(model\s*name|model\s*number|model\s*id)/.test(h)) mapping[header] = 'modelName';
    else if (/(generic\s*name)/.test(h)) mapping[header] = 'genericName';
    else if (/(^color$|^colour$|brand\s*color|shade)/.test(h)) mapping[header] = 'colour';
    else if (/(^material$|primary\s*material)/.test(h)) mapping[header] = 'material';
    else if (/(^size$)/.test(h)) mapping[header] = 'size';
    else if (/(dimension|length\s*x\s*width)/.test(h)) mapping[header] = 'dimensions';
    else if (/(^weight$|product\s*weight|net\s*weight)/.test(h)) mapping[header] = 'weight';
    else if (/(pack\s*of|pack\s*quantity)/.test(h)) mapping[header] = 'packQuantity';
    else if (/(net\s*quantity|net\s*contents)/.test(h)) mapping[header] = 'netQuantity';
    else if (/(ideal\s*for|target\s*audience|gender)/.test(h)) mapping[header] = 'targetAudience';
    else if (/(sales\s*package|package\s*contents|in\s*the\s*box)/.test(h)) mapping[header] = 'packageContents';
    else if (/(manufacturer|packer|importer)/.test(h)) mapping[header] = 'manufacturerDetails';
    else if (/(country\s*of\s*origin|origin\s*country)/.test(h)) mapping[header] = 'countryOfOrigin';
    else if (/(warranty)/.test(h)) mapping[header] = 'warranty';
    else if (/(compliance|declaration|certification|hsn)/.test(h)) mapping[header] = 'complianceDeclarations';
    else if (/(^mrp$|maximum\s*retail\s*price)/.test(h)) mapping[header] = 'mrp';
    else if (/(selling\s*price|your\s*selling\s*price|flipkart\s*price|^price$)/.test(h)) mapping[header] = 'sellingPrice';
    else if (/(description|product\s*description)/.test(h)) mapping[header] = 'description';
    else if (/(key\s*feature|highlight|bullet)/.test(h)) mapping[header] = 'keyFeatures';
    else if (/(search\s*keyword|keyword|search\s*term)/.test(h)) mapping[header] = 'searchKeywords';
    else if (/(main\s*image|image\s*url\s*1$|primary\s*image|^image\s*url$)/.test(h)) mapping[header] = 'mainImageUrl';
    else if (/(other\s*image\s*url\s*1|image\s*url\s*2)/.test(h)) mapping[header] = 'otherImageUrl1';
    else if (/(other\s*image\s*url\s*2|image\s*url\s*3)/.test(h)) mapping[header] = 'otherImageUrl2';
    else if (/(other\s*image\s*url\s*3|image\s*url\s*4)/.test(h)) mapping[header] = 'otherImageUrl3';
    else if (/(other\s*image\s*url\s*4|image\s*url\s*5)/.test(h)) mapping[header] = 'otherImageUrl4';
    else if (/(product\s*name|item\s*name)/.test(h)) mapping[header] = 'productName';
    else mapping[header] = '';
  }

  return mapping;
}

export function resolveFieldValue(
  product: ProductListingInput,
  fieldKey: string,
  originBaseUrl = '',
): string {
  if (!fieldKey) return '';
  if (fieldKey.startsWith('spec:')) {
    const specKey = fieldKey.slice(5);
    return product.specifications?.[specKey] || '';
  }

  const resolveUrl = (url?: string) => {
    if (!url) return '';
    if (url.startsWith('http://') || url.startsWith('https://')) return url;
    if (originBaseUrl && url.startsWith('/')) return `${originBaseUrl.replace(/\/$/, '')}${url}`;
    return url;
  };

  const images = product.images || [];

  switch (fieldKey) {
    case 'sku':
      return product.sku || '';
    case 'brand':
      return product.brand || '';
    case 'seoTitle':
      return product.seoTitle || product.productName || '';
    case 'productName':
      return product.productName || '';
    case 'modelName':
      return product.modelName || '';
    case 'genericName':
      return product.genericName || '';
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
    case 'packageContents':
      return product.packageContents || '';
    case 'manufacturerDetails':
      return product.manufacturerDetails || '';
    case 'countryOfOrigin':
      return product.countryOfOrigin || 'India';
    case 'warranty':
      return product.warranty || '';
    case 'complianceDeclarations':
      return product.complianceDeclarations || '';
    case 'mrp':
      return product.mrp ? String(product.mrp) : '';
    case 'sellingPrice':
      return product.sellingPrice ? String(product.sellingPrice) : '';
    case 'description':
      return product.description || '';
    case 'keyFeatures':
      return (product.keyFeatures || []).join(' | ');
    case 'searchKeywords': {
      const kw = product.keywords;
      if (!kw) return '';
      const combined = Array.from(
        new Set([
          ...(kw.primary || []),
          ...(kw.secondary || []),
          ...(kw.longTail || []),
          ...(kw.highIntent || []),
          ...(kw.categoryTerms || []),
        ]),
      );
      return combined.slice(0, 20).join(', ');
    }
    case 'mainImageUrl':
      return resolveUrl(images[0]?.url);
    case 'otherImageUrl1':
      return resolveUrl(images[1]?.url);
    case 'otherImageUrl2':
      return resolveUrl(images[2]?.url);
    case 'otherImageUrl3':
      return resolveUrl(images[3]?.url);
    case 'otherImageUrl4':
      return resolveUrl(images[4]?.url);
    default:
      return '';
  }
}

export function buildExportRows(
  products: ProductListingInput[],
  headers: string[],
  mapping: Record<string, string>,
  originBaseUrl = '',
): Array<Record<string, string>> {
  return products.map((product) => {
    const row: Record<string, string> = {};
    for (const header of headers) {
      row[header] = resolveFieldValue(product, mapping[header] || '', originBaseUrl);
    }
    return row;
  });
}

function escapeCsvCell(value: string): string {
  const safe = String(value ?? '');
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function generateCsvString(headers: string[], rows: Array<Record<string, string>>): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => headers.map((h) => escapeCsvCell(row[h] || '')).join(','));
  return '\uFEFF' + [headerLine, ...dataLines].join('\r\n');
}

export async function generateWorkbookBuffer(
  headers: string[],
  rows: Array<Record<string, string>>,
  sheetName = 'Flipkart Listing',
): Promise<Uint8Array> {
  return await buildXlsxBytes(headers, rows, sheetName);
}

export function generateValidationErrorReportCsv(products: ProductListingInput[]): string {
  const headers = [
    'Seller SKU ID',
    'Product Name',
    'Quality Status',
    'Severity',
    'Error Code',
    'Field',
    'Issue Description',
    'Suggested Fix',
  ];
  const rows: Array<Record<string, string>> = [];
  for (const p of products) {
    const report = evaluateListingQuality(p);
    if (report.findings.length === 0) {
      rows.push({
        'Seller SKU ID': p.sku,
        'Product Name': p.productName,
        'Quality Status': 'PASS',
        Severity: 'NONE',
        'Error Code': 'READY',
        Field: '-',
        'Issue Description': 'Ready for Flipkart export',
        'Suggested Fix': '-',
      });
    } else {
      for (const f of report.findings) {
        rows.push({
          'Seller SKU ID': p.sku,
          'Product Name': p.productName,
          'Quality Status': report.status,
          Severity: f.severity,
          'Error Code': f.code,
          Field: f.field,
          'Issue Description': f.message,
          'Suggested Fix': f.suggestedValue || 'Review and update manually',
        });
      }
    }
  }
  return generateCsvString(headers, rows);
}

export function generateImageUrlReportCsv(
  products: ProductListingInput[],
  originBaseUrl = '',
): string {
  const headers = [
    'Seller SKU ID',
    'Product Name',
    'Image Slot',
    'Filename',
    'Image URL',
    'Verification Status',
    'Dimensions',
  ];
  const rows: Array<Record<string, string>> = [];
  for (const p of products) {
    const imgs = p.images || [];
    if (imgs.length === 0) {
      rows.push({
        'Seller SKU ID': p.sku,
        'Product Name': p.productName,
        'Image Slot': 'Main Image',
        Filename: 'MISSING',
        'Image URL': '',
        'Verification Status': 'MISSING',
        Dimensions: '-',
      });
    } else {
      imgs.forEach((img, idx) => {
        const fullUrl =
          img.url.startsWith('http') || !originBaseUrl
            ? img.url
            : `${originBaseUrl.replace(/\/$/, '')}${img.url}`;
        rows.push({
          'Seller SKU ID': p.sku,
          'Product Name': p.productName,
          'Image Slot': idx === 0 ? 'Main Image' : `Other Image ${idx}`,
          Filename: img.filename || `image_${idx + 1}.jpg`,
          'Image URL': fullUrl,
          'Verification Status': img.status.toUpperCase(),
          Dimensions: img.width && img.height ? `${img.width}x${img.height}` : 'Unmeasured',
        });
      });
    }
  }
  return generateCsvString(headers, rows);
}

export async function parseSpreadsheetHeadersAndRows(buffer: ArrayBuffer): Promise<{
  sheetName: string;
  headers: string[];
  rows: Array<Record<string, string>>;
}> {
  const { sheetName, matrix } = await parseSpreadsheetMatrix(buffer);
  if (matrix.length === 0) {
    return { sheetName, headers: [], rows: [] };
  }

  // Pick the first row with at least 3 non-empty cells as header row (handles Flipkart instruction rows)
  let headerRowIndex = 0;
  for (let i = 0; i < Math.min(matrix.length, 6); i++) {
    const nonEmpty = (matrix[i] || []).filter((cell) => String(cell ?? '').trim().length > 0);
    if (nonEmpty.length >= 3) {
      headerRowIndex = i;
      break;
    }
  }

  const headers = (matrix[headerRowIndex] || [])
    .map((h) => String(h ?? '').trim())
    .filter(Boolean);

  const rows: Array<Record<string, string>> = [];
  for (let r = headerRowIndex + 1; r < matrix.length; r++) {
    const rawRow = matrix[r] || [];
    const obj: Record<string, string> = {};
    let hasValue = false;
    headers.forEach((header, idx) => {
      const val = String(rawRow[idx] ?? '').trim();
      if (val) hasValue = true;
      obj[header] = val;
    });
    if (hasValue) rows.push(obj);
  }

  return { sheetName, headers, rows };
}
