import { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileWarning,
  Link2,
  Upload,
} from 'lucide-react';
import { parseSpreadsheetHeadersAndRows } from '../../shared/flipkartExport.ts';
import type { MarketplaceId } from '../../shared/marketplace.ts';
import type { NavSectionId, ProductRecord } from '../../types/app.ts';

interface IntegrationsViewProps {
  marketplace?: MarketplaceId;
  products: ProductRecord[];
  integrationsStatus: {
    geminiConfigured: boolean;
    flipkartApiConfigured: boolean;
    amazonSpApiConfigured?: boolean;
    openaiConfigured: boolean;
  };
  onNavigate: (tab: NavSectionId) => void;
  onInspectProduct: (product: ProductRecord) => void;
}

interface ParsedRejectionRow {
  sku: string;
  errorReason: string;
  matchedProduct: ProductRecord | null;
}

export function IntegrationsView({
  marketplace = 'flipkart',
  products,
  integrationsStatus,
  onNavigate,
  onInspectProduct,
}: IntegrationsViewProps) {
  const [rejections, setRejections] = useState<ParsedRejectionRow[]>([]);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleImportErrorReport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const parsed = await parseSpreadsheetHeadersAndRows(buf);
      const skuCol =
        parsed.headers.find((h) => /(item_sku|seller-sku|sku)/i.test(h)) || parsed.headers[0];
      const errCol =
        parsed.headers.find((h) => /(error|reason|remark|qc|issue|message|explanation)/i.test(h)) ||
        parsed.headers[parsed.headers.length - 1];

      const mapped: ParsedRejectionRow[] = parsed.rows.map((r) => {
        const skuVal = (r[skuCol] || '').trim();
        const reasonVal = (r[errCol] || 'Unspecified marketplace validation message').trim();
        const found = products.find((p) => p.sku.toLowerCase() === skuVal.toLowerCase()) || null;
        return { sku: skuVal, errorReason: reasonVal, matchedProduct: found };
      });
      setRejections(mapped);
      setImportMsg(`Imported ${mapped.length} marketplace error row(s) from "${file.name}".`);
    } catch {
      setImportMsg('Unable to parse error report file. Upload a valid CSV, TSV/TXT, or Excel sheet.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Flipkart Seller Hub &amp; Amazon Seller Central Integrations
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Dual-marketplace connector architecture supporting Flipkart Seller APIs, Amazon India SP-API, guided flat-file workflows, and error/processing report remediation.
        </p>
      </div>

      {/* Amazon India Seller Central & SP-API Adapter Card (prioritized at top when Amazon mode active) */}
      <div
        className={`bg-white dark:bg-slate-900 border rounded-xl p-6 space-y-5 ${
          marketplace === 'amazon'
            ? 'border-amber-400/70 dark:border-amber-700/70'
            : 'border-slate-200 dark:border-slate-800'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Amazon India (Seller Central &amp; SP-API)
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
              Full Seller Central flat-file export (.xlsx, tab-delimited .txt, and .csv) with 200-char titles, 5 About-this-item bullets, and 250-byte deduplicated <span className="font-mono">generic_keywords</span>. Direct SP-API Listings Items push activates when LWA credentials are configured server-side.
            </p>
          </div>
          <div className="text-xs font-semibold">
            {integrationsStatus.amazonSpApiConfigured ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" /> SP-API Credentials Detected
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                <AlertTriangle className="w-4 h-4" /> Flat-File Workflow Active
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          <div className="space-y-2.5">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">
              Guided Amazon Seller Central Flat-File Workflow (Ready Now)
            </h3>
            <ol className="space-y-2 text-slate-600 dark:text-slate-400 list-decimal pl-4 leading-relaxed">
              <li>Switch the workspace switcher to <strong>Amazon.in</strong> or select Amazon Seller Central inside <strong>Marketplace Export</strong>.</li>
              <li>Optionally upload your exact category spreadsheet from Seller Central → Catalogue → Add Products via Upload.</li>
              <li>Audit 200-char titles, 5 bullets, and 250-byte <span className="font-mono">generic_keywords</span> in <strong>SEO Optimizer</strong> &amp; <strong>Quality Checker</strong>.</li>
              <li>Download the populated <strong>.xlsx</strong> or tab-delimited <strong>.txt</strong> inventory loader file and upload into Seller Central.</li>
              <li>If Seller Central returns a Processing Summary report with SKU errors, import it below for one-click fixes.</li>
            </ol>
            <button
              onClick={() => onNavigate('flipkart_export')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline pt-1"
            >
              Open Amazon Flat-File Export Engine
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2.5">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">
              Enabling Authorized Direct Amazon SP-API Sync
            </h3>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              To enable direct Listings Items API pushes, pricing updates, and feed status polling for <span className="font-mono">A21TJRUUN4KGV</span> (Amazon.in), register a Login with Amazon (LWA) app in Seller Central Developer Console and set these server secrets:
            </p>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-300 space-y-1">
              <div>AMAZON_SP_CLIENT_ID=&lt;your-lwa-client-id&gt;</div>
              <div>AMAZON_SP_CLIENT_SECRET=&lt;your-lwa-client-secret&gt;</div>
              <div>AMAZON_SP_REFRESH_TOKEN=&lt;your-seller-refresh-token&gt;</div>
            </div>
            <p className="text-[11px] text-slate-500">
              Listings are never marked live on Amazon without verified Seller Central confirmation.
            </p>
          </div>
        </div>
      </div>

      {/* Flipkart Seller Hub Adapter Card */}
      <div
        className={`bg-white dark:bg-slate-900 border rounded-xl p-6 space-y-5 ${
          marketplace === 'flipkart'
            ? 'border-blue-400/70 dark:border-blue-700/70'
            : 'border-slate-200 dark:border-slate-800'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Flipkart Seller Hub API Adapter
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
              Direct catalogue sync, listing creation/updates, inventory sync, and live QC status tracking require authorized Flipkart Seller API credentials configured on the server. Listings are never marked published without real marketplace confirmation.
            </p>
          </div>
          <div className="text-xs font-semibold">
            {integrationsStatus.flipkartApiConfigured ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" /> Server Credentials Detected
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                <AlertTriangle className="w-4 h-4" /> Manual Template Workflow Active
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          <div className="space-y-2.5">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">
              Guided Manual Seller Hub Workflow (Ready Now)
            </h3>
            <ol className="space-y-2 text-slate-600 dark:text-slate-400 list-decimal pl-4 leading-relaxed">
              <li>Download your category&apos;s latest listing template from Flipkart Seller Hub → Add Listings in Bulk.</li>
              <li>Upload that exact template inside <strong>Marketplace Export</strong> to preserve every column header.</li>
              <li>Run the pre-export <strong>Quality Checker</strong> to clear mandatory field &amp; image URL errors.</li>
              <li>Download the populated <strong>.xlsx</strong> or UTF-8 <strong>.csv</strong> and upload directly into Seller Hub.</li>
              <li>If Seller Hub returns any QC rejection rows, import the rejection sheet below for one-click fixes.</li>
            </ol>
            <button
              onClick={() => onNavigate('flipkart_export')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline pt-1"
            >
              Open Flipkart CSV / XLSX Export Engine
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2.5">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">
              Enabling Authorized Direct Flipkart API Sync
            </h3>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              To activate direct OAuth 2.0 listing push &amp; inventory sync via Flipkart Seller APIs, register an authorized app on the Flipkart Seller API Developer Portal and set these server environment secrets:
            </p>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-700 dark:text-slate-300 space-y-1">
              <div>FLIPKART_APP_ID=&lt;your-authorized-app-id&gt;</div>
              <div>FLIPKART_APP_SECRET=&lt;your-authorized-app-secret&gt;</div>
            </div>
            <p className="text-[11px] text-slate-500">
              Secrets remain strictly server-side and are never stored in browser code.
            </p>
          </div>
        </div>
      </div>

      {/* Unified Seller Hub / Amazon Processing Error Report Importer */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <FileWarning className="w-4 h-4 text-amber-600" />
              Import Flipkart QC Rejection / Amazon Processing Error Report
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload a Flipkart Seller Hub QC sheet or Amazon Seller Central Processing Report (.csv / .xlsx / .txt) to automatically match failed SKUs back to your catalogue for immediate correction.
            </p>
          </div>
          <div>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.xlsx,.xls,.txt,.tsv"
              className="hidden"
              onChange={(e) => void handleImportErrorReport(e.target.files?.[0])}
            />
            <button
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Upload className="w-3.5 h-3.5" />
              Import Error Sheet
            </button>
          </div>
        </div>

        {importMsg && <div className="text-xs text-blue-700 dark:text-blue-400 font-medium">{importMsg}</div>}

        {rejections.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-4 font-medium">SKU</th>
                  <th className="py-2 pr-4 font-medium">Marketplace Error / QC Remark</th>
                  <th className="py-2 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {rejections.map((r, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 pr-4 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {r.sku}
                    </td>
                    <td className="py-2.5 pr-4 text-red-600 dark:text-red-400">{r.errorReason}</td>
                    <td className="py-2.5 text-right">
                      {r.matchedProduct ? (
                        <button
                          onClick={() => onInspectProduct(r.matchedProduct!)}
                          className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Fix SKU in Editor
                        </button>
                      ) : (
                        <span className="text-slate-400">Not in catalogue</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Multi-Marketplace Modular Architecture */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
          Additional Indian Marketplace Adapters
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {[
            {
              name: 'Meesho Supplier Panel',
              desc: 'Category-agnostic attribute dictionary and white-background Image Studio presets support Meesho catalog specs.',
              state: 'Adapter interface ready',
            },
            {
              name: 'Myntra Partner Portal',
              desc: '4:5 vertical fashion aspect ratio preset and structured fashion attribute schemas ready for Myntra onboarding.',
              state: 'Adapter interface ready',
            },
          ].map((m) => (
            <div key={m.name} className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="font-semibold text-slate-900 dark:text-slate-100">{m.name}</div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{m.desc}</p>
              <div className="text-[11px] font-mono text-slate-500 pt-1">{m.state}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
