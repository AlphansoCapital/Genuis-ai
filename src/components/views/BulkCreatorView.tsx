import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Play,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { downloadSampleBulkImportWorkbook } from '../../lib/utils.ts';
import {
  autoMapTemplateHeaders,
  INTERNAL_FIELD_LABELS,
  parseSpreadsheetHeadersAndRows,
} from '../../shared/flipkartExport.ts';
import type { BulkJobRecord, NavSectionId } from '../../types/app.ts';
import type { ProductImageRecord } from '../../db/schema.ts';

interface BulkCreatorViewProps {
  bulkJobs: BulkJobRecord[];
  onBatchComplete: () => Promise<void>;
  onNavigate: (tab: NavSectionId) => void;
}

export function BulkCreatorView({ bulkJobs, onBatchComplete, onNavigate }: BulkCreatorViewProps) {
  const [filename, setFilename] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Array<Record<string, string>>>([]);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [useAiEnrichment, setUseAiEnrichment] = useState(true);
  const [imageMapBySku, setImageMapBySku] = useState<Record<string, ProductImageRecord[]>>({});
  const [uploadedImageCount, setUploadedImageCount] = useState(0);

  const [processing, setProcessing] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [lastResult, setLastResult] = useState<{
    successCount: number;
    failedCount: number;
    duplicateSkus: string[];
    errors: Array<{
      rowIndex: number;
      sku: string;
      productName: string;
      error: string;
      rawRow: Record<string, string>;
    }>;
  } | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const sheetInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const handleSpreadsheetUpload = async (file: File | undefined) => {
    if (!file) return;
    setStatusMsg(null);
    setLastResult(null);
    try {
      const buf = await file.arrayBuffer();
      const parsed = await parseSpreadsheetHeadersAndRows(buf);
      if (parsed.headers.length === 0 || parsed.rows.length === 0) {
        setStatusMsg('Uploaded file contains no product rows.');
        return;
      }
      setFilename(file.name);
      setHeaders(parsed.headers);
      setRows(parsed.rows);
      const autoMap = autoMapTemplateHeaders(parsed.headers, 'general_merchandise');
      // Add direct match for Category column
      for (const h of parsed.headers) {
        if (/^category/i.test(h)) autoMap[h] = 'categoryId';
      }
      setColumnMapping(autoMap);
      setStatusMsg(`Loaded ${parsed.rows.length} product row(s) from "${file.name}". Review column mappings below.`);
    } catch {
      setStatusMsg('Unable to parse spreadsheet. Upload a valid .xlsx or .csv file.');
    }
  };

  const handleUploadBulkImages = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const fd = new FormData();
    for (const f of Array.from(fileList)) {
      fd.append('files', f);
    }
    try {
      const resp = await authFetch('/api/images/upload', { method: 'POST', body: fd });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Image upload failed');

      const map: Record<string, ProductImageRecord[]> = { ...imageMapBySku };
      let added = 0;
      for (const img of data.images || []) {
        const key = String(img.matchedSkuHint || '').toUpperCase();
        if (!key) continue;
        if (!map[key]) map[key] = [];
        map[key].push(img);
        added += 1;
      }
      setImageMapBySku(map);
      setUploadedImageCount((prev) => prev + added);
      setStatusMsg(`Matched ${added} uploaded/ZIP image(s) to SKU prefixes automatically.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Bulk image upload failed');
    }
  };

  const runBatchRows = async (targetRows: Array<Record<string, string>>, label: string) => {
    if (targetRows.length === 0) return;
    setProcessing(true);
    setProgressPct(18);
    setStatusMsg(null);
    const timer = setInterval(() => {
      setProgressPct((prev) => (prev < 88 ? prev + 8 : prev));
    }, 800);

    try {
      const resp = await authFetch('/api/bulk/process', {
        method: 'POST',
        body: JSON.stringify({
          filename: label,
          rows: targetRows,
          columnMapping,
          useAiEnrichment,
          imageMapBySku,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Bulk processing failed');

      setProgressPct(100);
      setLastResult({
        successCount: data.createdProducts?.length || 0,
        failedCount: data.errors?.length || 0,
        duplicateSkus: data.duplicateSkus || [],
        errors: data.errors || [],
      });
      await onBatchComplete();
      setStatusMsg(
        `Batch complete: ${data.createdProducts?.length || 0} listings generated and saved to your PostgreSQL catalogue.`,
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Batch error (your uploaded rows remain intact for retry).');
    } finally {
      clearInterval(timer);
      setProcessing(false);
    }
  };

  const handleRetryFailed = () => {
    if (!lastResult || lastResult.errors.length === 0) return;
    const retryRows = lastResult.errors.map((e) => e.rawRow);
    void runBatchRows(retryRows, `${filename || 'batch'} (Retry)`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Bulk Listing Creator
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Upload Excel or CSV spreadsheets plus SKU-named image ZIPs to auto-generate SEO titles, descriptions, keywords, attributes, and quality scores in one click.
          </p>
        </div>
        <button
          onClick={downloadSampleBulkImportWorkbook}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          Download Sample 5-SKU Excel (.xlsx)
        </button>
      </div>

      {statusMsg && (
        <div className="px-4 py-3 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-sm text-blue-800 dark:text-blue-200 flex items-center justify-between">
          <span>{statusMsg}</span>
          <button onClick={() => setStatusMsg(null)} className="text-xs font-medium underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Upload Dropzones */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              1. Upload Product Spreadsheet (CSV / XLSX)
            </h2>
            <span className="text-xs text-slate-500 font-mono">Up to 500 rows/batch</span>
          </div>
          <input
            ref={sheetInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => void handleSpreadsheetUpload(e.target.files?.[0])}
          />
          <button
            onClick={() => sheetInputRef.current?.click()}
            className="w-full py-7 px-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors flex flex-col items-center justify-center gap-2"
          >
            <FileSpreadsheet className="w-7 h-7 text-blue-600 dark:text-blue-400" />
            <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
              {filename ? `${filename} (${rows.length} rows ready)` : 'Click to upload Excel (.xlsx) or CSV'}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Columns are auto-mapped to SKU, Brand, Product Name, MRP, Price, and Image URLs
            </span>
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              2. Upload Product Images or ZIP Archive (Optional)
            </h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {uploadedImageCount} SKU-matched
            </span>
          </div>
          <input
            ref={imageInputRef}
            type="file"
            multiple
            accept="image/*,.zip"
            className="hidden"
            onChange={(e) => void handleUploadBulkImages(e.target.files)}
          />
          <button
            onClick={() => imageInputRef.current?.click()}
            className="w-full py-7 px-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors flex flex-col items-center justify-center gap-2"
          >
            <Archive className="w-7 h-7 text-slate-600 dark:text-slate-400" />
            <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
              Upload Multiple Images or ZIP Bundle
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Files named like <span className="font-mono">BLK-PUFF-101_1.jpg</span> auto-link to matching SKUs
            </span>
          </button>
        </div>
      </div>

      {/* Column Mapping & Launch Panel */}
      {rows.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                3. Verify Column Mapping & Run Batch ({rows.length} Products)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Every row is preserved safely in memory even if individual products fail validation.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useAiEnrichment}
                  onChange={(e) => setUseAiEnrichment(e.target.checked)}
                  className="w-4 h-4 accent-blue-600 rounded"
                />
                Generate AI SEO Titles, Descriptions, Keywords & Category Attributes
              </label>
              <button
                onClick={() => void runBatchRows(rows, filename)}
                disabled={processing}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4" />
                {processing ? 'Processing Batch...' : `Process ${rows.length} Products`}
              </button>
            </div>
          </div>

          {processing && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                <span>AI analyzing products, generating Flipkart SEO copy, and scoring compliance...</span>
                <span>{progressPct}%</span>
              </div>
              <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {headers.map((h) => (
              <div
                key={h}
                className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40"
              >
                <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate mb-1" title={h}>
                  {h}
                </div>
                <select
                  value={columnMapping[h] || ''}
                  onChange={(e) => setColumnMapping((prev) => ({ ...prev, [h]: e.target.value }))}
                  className="w-full px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                >
                  <option value="">— Ignore Column —</option>
                  <option value="categoryId">Product Category</option>
                  {INTERNAL_FIELD_LABELS.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Batch Result & Error Retry */}
      {lastResult && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-5 text-sm">
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                <CheckCircle2 className="w-4 h-4" />
                {lastResult.successCount} Listings Created
              </span>
              {lastResult.failedCount > 0 && (
                <span className="inline-flex items-center gap-1.5 font-semibold text-red-600 dark:text-red-400 tabular-nums">
                  <AlertTriangle className="w-4 h-4" />
                  {lastResult.failedCount} Failed Rows
                </span>
              )}
              {lastResult.duplicateSkus.length > 0 && (
                <span className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                  Duplicate SKUs detected: {lastResult.duplicateSkus.join(', ')}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              {lastResult.failedCount > 0 && (
                <button
                  onClick={handleRetryFailed}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry Failed Rows
                </button>
              )}
              <button
                onClick={() => onNavigate('flipkart_export')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90"
              >
                <Upload className="w-3.5 h-3.5" />
                Export Batch to Flipkart
              </button>
            </div>
          </div>

          {lastResult.errors.length > 0 && (
            <div className="overflow-x-auto border-t border-slate-200 dark:border-slate-800 pt-3">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <th className="py-2 pr-3 font-medium">Row #</th>
                    <th className="py-2 pr-3 font-medium">SKU</th>
                    <th className="py-2 pr-3 font-medium">Product Name</th>
                    <th className="py-2 font-medium">Failure Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lastResult.errors.map((err, i) => (
                    <tr key={i}>
                      <td className="py-2 pr-3 font-mono">{err.rowIndex}</td>
                      <td className="py-2 pr-3 font-mono">{err.sku}</td>
                      <td className="py-2 pr-3">{err.productName || '—'}</td>
                      <td className="py-2 text-red-600 dark:text-red-400">{err.error}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Bulk Job History */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Bulk Processing History ({bulkJobs.length})
        </h2>
        {bulkJobs.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-4 font-medium">Spreadsheet</th>
                  <th className="py-2 pr-4 font-medium text-right">Total</th>
                  <th className="py-2 pr-4 font-medium text-right">Succeeded</th>
                  <th className="py-2 pr-4 font-medium text-right">Failed</th>
                  <th className="py-2 pr-4 font-medium">Duplicates</th>
                  <th className="py-2 font-medium text-right">Processed At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {bulkJobs.map((job) => (
                  <tr key={job.id}>
                    <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">
                      {job.filename}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{job.totalRows}</td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {job.successRows}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                      {job.failedRows}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-slate-500">
                      {job.duplicateSkus?.length ? job.duplicateSkus.join(', ') : 'None'}
                    </td>
                    <td className="py-2.5 text-right font-mono text-slate-500">
                      {new Date(job.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Download the sample 5-SKU Excel workbook above and upload it to test end-to-end bulk automation.
          </p>
        )}
      </div>
    </div>
  );
}
