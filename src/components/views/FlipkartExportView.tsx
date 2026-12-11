import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Save,
  Upload,
  XCircle,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { downloadCsvText, downloadTsvText, downloadXlsxBytes } from '../../lib/utils.ts';
import {
  autoMapTemplateHeaders,
  buildExportRows,
  generateCsvString,
  generateImageUrlReportCsv,
  generateValidationErrorReportCsv,
  generateWorkbookBuffer,
  INTERNAL_FIELD_LABELS,
  parseSpreadsheetHeadersAndRows,
} from '../../shared/flipkartExport.ts';
import {
  AMAZON_FIELD_LABELS,
  AMAZON_STANDARD_HEADERS,
  autoMapAmazonHeaders,
  buildAmazonExportRows,
  generateAmazonTsvString,
  generateAmazonWorkbookBuffer,
} from '../../shared/amazonExport.ts';
import { evaluateListingQuality } from '../../shared/seoEngine.ts';
import { FLIPKART_CATEGORIES, getCategorySchema } from '../../shared/categories.ts';
import type { MarketplaceId } from '../../shared/marketplace.ts';
import type { ProductRecord, TemplateRecord } from '../../types/app.ts';

interface FlipkartExportViewProps {
  marketplace?: MarketplaceId;
  products: ProductRecord[];
  templates: TemplateRecord[];
  onRefresh: () => Promise<void>;
}

export function FlipkartExportView({
  marketplace = 'flipkart',
  products,
  templates,
  onRefresh,
}: FlipkartExportViewProps) {
  const [exportMp, setExportMp] = useState<MarketplaceId>(marketplace);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<number[]>(() => products.map((p) => p.id));
  const [activeTemplateName, setActiveTemplateName] = useState<string>(() =>
    marketplace === 'amazon'
      ? 'Amazon India Seller Central Standard Flat-File'
      : 'Starter Configurable Sheet',
  );
  const [isUploadedOfficialTemplate, setIsUploadedOfficialTemplate] = useState(false);
  const [headers, setHeaders] = useState<string[]>(() =>
    marketplace === 'amazon' ? AMAZON_STANDARD_HEADERS : FLIPKART_CATEGORIES[0].starterTemplateHeaders,
  );
  const [mapping, setMapping] = useState<Record<string, string>>(() =>
    marketplace === 'amazon'
      ? autoMapAmazonHeaders(AMAZON_STANDARD_HEADERS, FLIPKART_CATEGORIES[0].id)
      : autoMapTemplateHeaders(FLIPKART_CATEGORIES[0].starterTemplateHeaders, FLIPKART_CATEGORIES[0].id),
  );
  const [sheetName, setSheetName] = useState(() =>
    marketplace === 'amazon' ? 'Template' : 'Flipkart Listing',
  );
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const isAmazon = exportMp === 'amazon';

  const switchExportMarketplace = (nextMp: MarketplaceId) => {
    setExportMp(nextMp);
    setIsUploadedOfficialTemplate(false);
    const catId = selectedCategory !== 'all' ? selectedCategory : FLIPKART_CATEGORIES[0].id;
    const schema = getCategorySchema(catId);
    if (nextMp === 'amazon') {
      setHeaders(AMAZON_STANDARD_HEADERS);
      setMapping(autoMapAmazonHeaders(AMAZON_STANDARD_HEADERS, catId));
      setActiveTemplateName('Amazon India Seller Central Standard Flat-File');
      setSheetName('Template');
    } else {
      setHeaders(schema.starterTemplateHeaders);
      setMapping(autoMapTemplateHeaders(schema.starterTemplateHeaders, catId));
      setActiveTemplateName(`${schema.name} — Starter Configurable Sheet`);
      setSheetName('Flipkart Listing');
    }
    setFeedback(null);
  };

  useEffect(() => {
    if (marketplace !== exportMp) {
      switchExportMarketplace(marketplace);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marketplace]);

  const filteredProducts = useMemo(() => {
    if (selectedCategory === 'all') return products;
    return products.filter((p) => p.categoryId === selectedCategory);
  }, [products, selectedCategory]);

  const exportProducts = useMemo(() => {
    const idSet = new Set(selectedIds);
    return filteredProducts.filter((p) => idSet.has(p.id));
  }, [filteredProducts, selectedIds]);

  const evaluatedStatusById = useMemo(() => {
    const map = new Map<number, 'PASS' | 'WARNING' | 'ERROR'>();
    for (const p of products) {
      map.set(p.id, evaluateListingQuality(p, exportMp).status);
    }
    return map;
  }, [products, exportMp]);

  const validationStats = useMemo(() => {
    let pass = 0;
    let warn = 0;
    let err = 0;
    for (const p of exportProducts) {
      const st = evaluatedStatusById.get(p.id) || p.qualityStatus;
      if (st === 'PASS') pass += 1;
      else if (st === 'ERROR') err += 1;
      else warn += 1;
    }
    return { pass, warn, err };
  }, [exportProducts, evaluatedStatusById]);

  const activeCategorySchema = useMemo(() => {
    const catId =
      selectedCategory !== 'all' ? selectedCategory : exportProducts[0]?.categoryId || 'cosmetic_puffs_sponges';
    return getCategorySchema(catId);
  }, [selectedCategory, exportProducts]);

  const handleUploadOfficialTemplate = async (file: File | undefined) => {
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      const parsed = await parseSpreadsheetHeadersAndRows(buffer);
      if (parsed.headers.length === 0) {
        setFeedback('No column headers detected in uploaded file.');
        return;
      }
      const catId = selectedCategory !== 'all' ? selectedCategory : activeCategorySchema.id;
      setHeaders(parsed.headers);
      setSheetName(parsed.sheetName || (isAmazon ? 'Template' : 'Flipkart Listing'));
      setMapping(
        isAmazon
          ? autoMapAmazonHeaders(parsed.headers, catId)
          : autoMapTemplateHeaders(parsed.headers, catId),
      );
      setActiveTemplateName(file.name);
      setIsUploadedOfficialTemplate(true);
      setFeedback(
        `Imported exact headers (${parsed.headers.length} columns) from "${file.name}". Review automatic ${isAmazon ? 'Amazon Seller Central' : 'Flipkart Seller Hub'} mappings below before downloading.`,
      );
    } catch {
      setFeedback(
        `Could not parse template file. Upload a valid ${isAmazon ? 'Amazon .xlsx, .csv, or .txt' : 'Flipkart .xlsx or .csv'} sheet.`,
      );
    }
  };

  const handleLoadSavedTemplate = (tplId: string) => {
    const tpl = templates.find((t) => String(t.id) === tplId);
    if (!tpl) return;
    const hdrs = tpl.headersJson || [];
    const looksAmazon =
      tpl.templateType.includes('amazon') ||
      hdrs.some((h) => ['item_sku', 'feed_product_type', 'generic_keywords'].includes(h.toLowerCase()));
    if (looksAmazon && !isAmazon) setExportMp('amazon');
    if (!looksAmazon && isAmazon) setExportMp('flipkart');

    setHeaders(hdrs);
    setMapping(
      tpl.mappingJson ||
        (looksAmazon
          ? autoMapAmazonHeaders(hdrs, tpl.categoryId)
          : autoMapTemplateHeaders(hdrs, tpl.categoryId)),
    );
    setActiveTemplateName(tpl.name);
    setIsUploadedOfficialTemplate(
      tpl.templateType === 'official_flipkart_upload' || tpl.templateType === 'official_amazon_upload',
    );
    setFeedback(`Loaded template "${tpl.name}" (${hdrs.length} columns).`);
  };

  const handleLoadCategoryStarter = (catId: string) => {
    setSelectedCategory(catId);
    if (catId !== 'all') {
      const schema = getCategorySchema(catId);
      if (isAmazon) {
        setHeaders(AMAZON_STANDARD_HEADERS);
        setMapping(autoMapAmazonHeaders(AMAZON_STANDARD_HEADERS, catId));
        setActiveTemplateName(`Amazon India (${schema.name}) — Standard Flat-File`);
      } else {
        setHeaders(schema.starterTemplateHeaders);
        setMapping(autoMapTemplateHeaders(schema.starterTemplateHeaders, catId));
        setActiveTemplateName(`${schema.name} — Starter Configurable Sheet`);
      }
      setIsUploadedOfficialTemplate(false);
    }
  };

  const handleSaveTemplate = async () => {
    setSavingTemplate(true);
    try {
      const templateType = isAmazon
        ? isUploadedOfficialTemplate
          ? 'official_amazon_upload'
          : 'amazon_flatfile'
        : isUploadedOfficialTemplate
          ? 'official_flipkart_upload'
          : 'flipkart_sheet';
      const resp = await authFetch('/api/templates', {
        method: 'POST',
        body: JSON.stringify({
          name: activeTemplateName,
          templateType,
          categoryId: activeCategorySchema.id,
          headersJson: headers,
          mappingJson: mapping,
        }),
      });
      if (!resp.ok) throw new Error('Failed to save template');
      await onRefresh();
      setFeedback(`Saved "${activeTemplateName}" to your Listing Templates library.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingTemplate(false);
    }
  };

  const buildRowsForActiveMp = (list: ProductRecord[], cols: string[]) => {
    return isAmazon
      ? buildAmazonExportRows(list, cols, mapping, window.location.origin)
      : buildExportRows(list, cols, mapping, window.location.origin);
  };

  const handleDownloadCsv = () => {
    if (exportProducts.length === 0) return;
    const rows = buildRowsForActiveMp(exportProducts, headers);
    const csv = generateCsvString(headers, rows);
    const prefix = isAmazon ? 'amazon-india-flatfile' : 'flipkart-export';
    downloadCsvText(csv, `${prefix}-${activeCategorySchema.id}-${Date.now()}.csv`);
    setFeedback(
      `Exported ${exportProducts.length} listing(s) as UTF-8 ${isAmazon ? 'Amazon Seller Central' : 'Flipkart'} CSV.`,
    );
  };

  const handleDownloadAmazonTsv = () => {
    if (exportProducts.length === 0) return;
    const rows = buildAmazonExportRows(exportProducts, headers, mapping, window.location.origin);
    const tsv = generateAmazonTsvString(headers, rows);
    downloadTsvText(tsv, `amazon-india-inventory-loader-${activeCategorySchema.id}-${Date.now()}.txt`);
    setFeedback(
      `Exported ${exportProducts.length} listing(s) as Amazon Seller Central tab-delimited flat-file (.txt).`,
    );
  };

  const handleDownloadXlsx = async () => {
    if (exportProducts.length === 0) return;
    const rows = buildRowsForActiveMp(exportProducts, headers);
    const bytes = isAmazon
      ? await generateAmazonWorkbookBuffer(headers, rows)
      : await generateWorkbookBuffer(headers, rows, sheetName);
    const prefix = isAmazon ? 'amazon-india-flatfile' : 'flipkart-export';
    downloadXlsxBytes(bytes, `${prefix}-${activeCategorySchema.id}-${Date.now()}.xlsx`);
    setFeedback(
      `Exported ${exportProducts.length} listing(s) as ${isAmazon ? 'Amazon Seller Central' : 'Flipkart'} Excel (.xlsx) workbook.`,
    );
  };

  const handleDownloadErrorReport = () => {
    const csv = generateValidationErrorReportCsv(exportProducts);
    downloadCsvText(csv, `${exportMp}-validation-error-report-${Date.now()}.csv`);
  };

  const handleDownloadImageReport = () => {
    const csv = generateImageUrlReportCsv(exportProducts, window.location.origin);
    downloadCsvText(csv, `${exportMp}-image-url-report-${Date.now()}.csv`);
  };

  const toggleAllVisible = () => {
    const visibleIds = filteredProducts.map((p) => p.id);
    const allSelected = visibleIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const previewRows = useMemo(() => {
    return buildRowsForActiveMp(exportProducts.slice(0, 3), headers.slice(0, 8));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportProducts, headers, mapping, isAmazon]);

  const fieldOptions = isAmazon ? AMAZON_FIELD_LABELS : INTERNAL_FIELD_LABELS;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            {isAmazon ? 'Amazon India Flat-File Export Engine' : 'Flipkart CSV / Excel Export Engine'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {isAmazon
              ? 'Export Seller Central flat-files (.xlsx, tab-delimited .txt, or .csv) with 5 bullet points, 250-byte generic_keywords, or upload your official category flat-file.'
              : 'Upload your exact official Flipkart Seller Hub template, verify field mappings and compliance, and download marketplace-ready files.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Marketplace Target Toggle */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => switchExportMarketplace('flipkart')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                !isAmazon
                  ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Flipkart Seller Hub
            </button>
            <button
              type="button"
              onClick={() => switchExportMarketplace('amazon')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                isAmazon
                  ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Amazon Seller Central
            </button>
          </div>

          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv,.txt,.tsv"
            className="hidden"
            onChange={(e) => void handleUploadOfficialTemplate(e.target.files?.[0])}
          />
          <button
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-4 h-4" />
            Upload Official {isAmazon ? 'Amazon' : 'Flipkart'} Template
          </button>
        </div>
      </div>

      {feedback && (
        <div className="px-4 py-3 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-sm text-blue-800 dark:text-blue-200 flex items-center justify-between">
          <span>{feedback}</span>
          <button onClick={() => setFeedback(null)} className="text-xs font-medium underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Template Source Transparency Banner */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <FileSpreadsheet className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span>Active Export Schema: {activeTemplateName}</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isUploadedOfficialTemplate
              ? `Preserving ${headers.length} exact column headers from your uploaded ${isAmazon ? 'Seller Central' : 'Seller Hub'} template without renaming or inventing columns.`
              : isAmazon
                ? `Using Amazon India Seller Central standard flat-file schema (${headers.length} columns, automatic 250-byte deduplicated generic_keywords & bullet_point1–5 mapping). Upload any category-specific Amazon .xlsx/.txt template above to preserve exact browse-node headers.`
                : `Using configurable starter schema (${headers.length} columns). For direct Flipkart Seller Hub bulk upload, upload your category's latest official Seller Hub XLSX/CSV template above.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedCategory}
            onChange={(e) => handleLoadCategoryStarter(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
          >
            <option value="all">All Categories ({products.length})</option>
            {FLIPKART_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          {templates.length > 0 && (
            <select
              defaultValue=""
              onChange={(e) => handleLoadSavedTemplate(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100"
            >
              <option value="" disabled>
                Load Saved Template...
              </option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}

          <button
            onClick={handleSaveTemplate}
            disabled={savingTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            {savingTemplate ? 'Saving...' : 'Save Mapping'}
          </button>
        </div>
      </div>

      {/* Pre-Export Validation Summary & Download Actions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-5 text-sm">
            <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {exportProducts.length} Selected SKUs ({isAmazon ? 'Amazon.in' : 'Flipkart'} Audit)
            </span>
            <span className="text-slate-300 dark:text-slate-700">|</span>
            <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium tabular-nums">
              <CheckCircle2 className="w-4 h-4" />
              {validationStats.pass} PASS
            </span>
            <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-medium tabular-nums">
              <AlertTriangle className="w-4 h-4" />
              {validationStats.warn} WARNING
            </span>
            <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400 font-medium tabular-nums">
              <XCircle className="w-4 h-4" />
              {validationStats.err} ERROR
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={handleDownloadXlsx}
              disabled={exportProducts.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-40 transition-opacity whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Download Excel (.xlsx)
            </button>
            {isAmazon && (
              <button
                onClick={handleDownloadAmazonTsv}
                disabled={exportProducts.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download Amazon Flat-File (.txt)
              </button>
            )}
            <button
              onClick={handleDownloadCsv}
              disabled={exportProducts.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Download UTF-8 CSV
            </button>
            <button
              onClick={handleDownloadErrorReport}
              disabled={exportProducts.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              Error Report (.csv)
            </button>
            <button
              onClick={handleDownloadImageReport}
              disabled={exportProducts.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
            >
              Image URL Report (.csv)
            </button>
          </div>
        </div>

        {/* Select Products to Export */}
        <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Select Listings for Export
            </span>
            <button
              onClick={toggleAllVisible}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Toggle All Visible
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
            {filteredProducts.map((p) => {
              const checked = selectedIds.includes(p.id);
              const liveStatus = evaluatedStatusById.get(p.id) || p.qualityStatus;
              return (
                <label
                  key={p.id}
                  className={`flex items-center gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                    checked
                      ? 'border-blue-500/60 bg-blue-50/40 dark:bg-blue-950/20'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedIds((prev) =>
                        prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id],
                      )
                    }
                    className="w-4 h-4 accent-blue-600 rounded"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                        {p.sku}
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          liveStatus === 'PASS'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : liveStatus === 'ERROR'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {liveStatus}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{p.productName}</div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      </div>

      {/* Column Mapping Studio */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {isAmazon ? 'Amazon Flat-File' : 'Flipkart Template'} Column Header Mapping ({headers.length} Columns)
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {Object.values(mapping).filter(Boolean).length} of {headers.length} columns mapped
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 max-h-80 overflow-y-auto pr-1">
          {headers.map((header) => (
            <div
              key={header}
              className="flex flex-col gap-1 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50"
            >
              <span className="text-xs font-mono font-medium text-slate-800 dark:text-slate-200 truncate" title={header}>
                {header}
              </span>
              <select
                value={mapping[header] || ''}
                onChange={(e) => setMapping((prev) => ({ ...prev, [header]: e.target.value }))}
                className="w-full px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
              >
                <option value="">— Leave Unmapped —</option>
                <optgroup label={isAmazon ? 'Amazon Seller Central Fields' : 'Core Listing Fields'}>
                  {fieldOptions.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={`Category Attributes (${activeCategorySchema.name})`}>
                  {activeCategorySchema.attributes.map((attr) => (
                    <option key={attr.key} value={`spec:${attr.key}`}>
                      Spec: {attr.label} {attr.mandatory ? '*' : ''}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
          ))}
        </div>
      </div>

      {/* Live Output Sheet Preview */}
      {previewRows.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Live {isAmazon ? 'Amazon Flat-File' : 'Flipkart Sheet'} Preview (First 3 SKUs · First 8 Columns)
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  {headers.slice(0, 8).map((h) => (
                    <th key={h} className="py-2 pr-4 font-mono font-medium whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {previewRows.map((row, idx) => (
                  <tr key={idx}>
                    {headers.slice(0, 8).map((h) => (
                      <td
                        key={h}
                        className="py-2.5 pr-4 text-slate-700 dark:text-slate-300 max-w-[200px] truncate"
                        title={row[h]}
                      >
                        {row[h] || '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
