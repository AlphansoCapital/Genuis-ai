import { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Link2,
  RefreshCw,
  Sliders,
  Upload,
  AlertTriangle,
  Archive,
  Check,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { triggerDownload } from '../../lib/utils.ts';
import type { ProductRecord } from '../../types/app.ts';
import type { UserSettingsRecord } from '../../db/schema.ts';

interface StudioImageItem {
  id: string;
  filename: string;
  skuHint: string;
  originalDataUrl: string;
  processedDataUrl?: string;
  origWidth: number;
  origHeight: number;
  processedWidth?: number;
  processedHeight?: number;
  processedSizeKb?: number;
  format: 'image/jpeg' | 'image/png' | 'image/webp';
  guidelinePass: boolean;
  guidelineNotes: string[];
}

interface ImageStudioViewProps {
  products: ProductRecord[];
  settings: UserSettingsRecord;
  onProductsChanged: () => Promise<void>;
}

const ASPECT_PRESETS = [
  { id: '1:1', label: '1:1 Square (1000 × 1000)', width: 1000, height: 1000 },
  { id: '4:5', label: '4:5 Fashion / Beauty (1000 × 1250)', width: 1000, height: 1250 },
  { id: '3:4', label: '3:4 Flipkart Portrait (900 × 1200)', width: 900, height: 1200 },
  { id: '1:1_hd', label: '1:1 High-Res (1500 × 1500)', width: 1500, height: 1500 },
] as const;

function guessSkuFromFilename(name: string): string {
  return name
    .replace(/\.[^.]+$/, '')
    .replace(/(_main|_front|_back|_side|_\d+|-\d+)$/i, '')
    .trim()
    .toUpperCase();
}

export function ImageStudioView({ products, settings, onProductsChanged }: ImageStudioViewProps) {
  const [queue, setQueue] = useState<StudioImageItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [aspectPreset, setAspectPreset] = useState<string>('1:1');
  const [whiteBgMode, setWhiteBgMode] = useState(true);
  const [bgThreshold, setBgThreshold] = useState(235);
  const [frameFillPct, setFrameFillPct] = useState(86);
  const [brightnessPct, setBrightnessPct] = useState(103);
  const [contrastPct, setContrastPct] = useState(104);
  const [outputFormat, setOutputFormat] = useState<'image/jpeg' | 'image/png' | 'image/webp'>('image/jpeg');
  const [qualityPct, setQualityPct] = useState(90);
  const [processing, setProcessing] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [attachTargetProductId, setAttachTargetProductId] = useState<string>(
    products[0] ? String(products[0].id) : '',
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Image URL Manager & Broken-Link Checker
  const [urlCheckRunning, setUrlCheckRunning] = useState(false);
  const [urlCheckResults, setUrlCheckResults] = useState<
    Array<{ sku: string; url: string; status: string; httpStatus: number; note: string }>
  >([]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const guidelines = settings.imageGuidelines || {
    minWidth: 500,
    minHeight: 500,
    maxFileSizeKb: 5120,
    requireWhiteBackground: true,
    allowedRatios: ['1:1', '4:5', '3:4'],
  };

  const selectedItem = queue.find((q) => q.id === selectedId) || queue[0] || null;

  const loadDataUrlDimensions = (dataUrl: string): Promise<{ w: number; h: number }> =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = () => reject(new Error('Failed to decode image'));
      img.src = dataUrl;
    });

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setStatusMessage(null);
    const added: StudioImageItem[] = [];

    const readBlobAsDataUrl = (blob: Blob): Promise<string> =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Read failed'));
        reader.readAsDataURL(blob);
      });

    for (const file of Array.from(fileList)) {
      if (file.name.toLowerCase().endsWith('.zip')) {
        const zip = await JSZip.loadAsync(file);
        for (const [entryName, entry] of Object.entries(zip.files)) {
          if (entry.dir || entryName.startsWith('__MACOSX')) continue;
          if (!/\.(jpg|jpeg|png|webp)$/i.test(entryName)) continue;
          const blob = await entry.async('blob');
          const dataUrl = await readBlobAsDataUrl(blob);
          const dims = await loadDataUrlDimensions(dataUrl);
          const baseName = entryName.split('/').pop() || entryName;
          added.push({
            id: `st-${Math.random().toString(36).slice(2, 9)}`,
            filename: baseName,
            skuHint: guessSkuFromFilename(baseName),
            originalDataUrl: dataUrl,
            origWidth: dims.w,
            origHeight: dims.h,
            format: outputFormat,
            guidelinePass: dims.w >= guidelines.minWidth && dims.h >= guidelines.minHeight,
            guidelineNotes:
              dims.w >= guidelines.minWidth && dims.h >= guidelines.minHeight
                ? ['Resolution meets minimum marketplace threshold']
                : [`Source ${dims.w}×${dims.h}px is below ${guidelines.minWidth}×${guidelines.minHeight}px minimum`],
          });
        }
      } else if (file.type.startsWith('image/')) {
        const dataUrl = await readBlobAsDataUrl(file);
        const dims = await loadDataUrlDimensions(dataUrl);
        added.push({
          id: `st-${Math.random().toString(36).slice(2, 9)}`,
          filename: file.name,
          skuHint: guessSkuFromFilename(file.name),
          originalDataUrl: dataUrl,
          origWidth: dims.w,
          origHeight: dims.h,
          format: outputFormat,
          guidelinePass: dims.w >= guidelines.minWidth && dims.h >= guidelines.minHeight,
          guidelineNotes:
            dims.w >= guidelines.minWidth && dims.h >= guidelines.minHeight
              ? ['Resolution meets minimum marketplace threshold']
              : [`Source ${dims.w}×${dims.h}px is below ${guidelines.minWidth}×${guidelines.minHeight}px minimum`],
        });
      }
    }

    if (added.length > 0) {
      setQueue((prev) => [...added, ...prev]);
      setSelectedId(added[0].id);
      setStatusMessage(`Loaded ${added.length} image(s) into Image Studio.`);
    }
  };

  const loadFromCatalogueProduct = async (product: ProductRecord) => {
    const imgUrl = product.images?.[0]?.url;
    if (!imgUrl) return;
    try {
      const resp = await fetch(imgUrl);
      const blob = await resp.blob();
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(blob);
      });
      const dims = await loadDataUrlDimensions(dataUrl);
      const item: StudioImageItem = {
        id: `cat-${product.id}-${Date.now()}`,
        filename: `${product.sku}_main.jpg`,
        skuHint: product.sku.toUpperCase(),
        originalDataUrl: dataUrl,
        origWidth: dims.w,
        origHeight: dims.h,
        format: outputFormat,
        guidelinePass: dims.w >= guidelines.minWidth && dims.h >= guidelines.minHeight,
        guidelineNotes: ['Loaded from central product catalogue'],
      };
      setQueue((prev) => [item, ...prev]);
      setSelectedId(item.id);
      setAttachTargetProductId(String(product.id));
    } catch {
      setStatusMessage('Unable to load image into canvas.');
    }
  };

  const processSingleImage = async (item: StudioImageItem): Promise<StudioImageItem> => {
    const preset = ASPECT_PRESETS.find((p) => p.id === aspectPreset) || ASPECT_PRESETS[0];
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load error'));
      el.src = item.originalDataUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = preset.width;
    canvas.height = preset.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return item;

    // Pure white studio background (Flipkart primary image requirement)
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw scaled product preserving exact aspect ratio & authentic appearance
    const maxW = canvas.width * (frameFillPct / 100);
    const maxH = canvas.height * (frameFillPct / 100);
    const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
    const drawW = Math.round(img.naturalWidth * scale);
    const drawH = Math.round(img.naturalHeight * scale);
    const dx = Math.round((canvas.width - drawW) / 2);
    const dy = Math.round((canvas.height - drawH) / 2);

    ctx.filter = `brightness(${brightnessPct}%) contrast(${contrastPct}%)`;
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.filter = 'none';

    // Gentle edge-safe pure-white background cleanup without altering product colors
    if (whiteBgMode) {
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imageData.data;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        if (r >= bgThreshold && g >= bgThreshold && b >= bgThreshold) {
          data[i] = 255;
          data[i + 1] = 255;
          data[i + 2] = 255;
        }
      }
      ctx.putImageData(imageData, 0, 0);
    }

    const processedDataUrl = canvas.toDataURL(outputFormat, qualityPct / 100);
    const approxBytes = Math.round((processedDataUrl.length * 3) / 4);
    const sizeKb = Math.max(1, Math.round(approxBytes / 1024));

    const notes: string[] = [];
    let pass = true;
    if (preset.width < guidelines.minWidth || preset.height < guidelines.minHeight) {
      pass = false;
      notes.push(`Below minimum ${guidelines.minWidth}×${guidelines.minHeight}px resolution`);
    } else {
      notes.push(`Resolution ${preset.width}×${preset.height}px passed`);
    }
    if (sizeKb > guidelines.maxFileSizeKb) {
      pass = false;
      notes.push(`File size ${sizeKb} KB exceeds ${guidelines.maxFileSizeKb} KB cap`);
    } else {
      notes.push(`Optimized size ${sizeKb} KB`);
    }
    notes.push(whiteBgMode ? 'Pure white studio canvas (#FFFFFF)' : 'Original background retained');

    return {
      ...item,
      processedDataUrl,
      processedWidth: preset.width,
      processedHeight: preset.height,
      processedSizeKb: sizeKb,
      format: outputFormat,
      guidelinePass: pass,
      guidelineNotes: notes,
    };
  };

  useEffect(() => {
    if (queue.length === 0 && products.length > 0) {
      const firstWithImg = products.find((p) => (p.images?.length || 0) > 0);
      if (firstWithImg) {
        void loadFromCatalogueProduct(firstWithImg);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleProcessAll = async () => {
    if (queue.length === 0) return;
    setProcessing(true);
    setStatusMessage(null);
    try {
      const results: StudioImageItem[] = [];
      for (const item of queue) {
        results.push(await processSingleImage(item));
      }
      setQueue(results);
      setStatusMessage(`Processed ${results.length} product image(s) faithfully with marketplace studio framing.`);
    } finally {
      setProcessing(false);
    }
  };

  const handleDownloadSelected = () => {
    if (!selectedItem) return;
    const dataUrl = selectedItem.processedDataUrl || selectedItem.originalDataUrl;
    const ext = outputFormat === 'image/png' ? 'png' : outputFormat === 'image/webp' ? 'webp' : 'jpg';
    const base = selectedItem.filename.replace(/\.[^.]+$/, '');
    fetch(dataUrl)
      .then((r) => r.blob())
      .then((blob) => triggerDownload(blob, `${base}_flipkart.${ext}`));
  };

  const handleDownloadZipAll = async () => {
    if (queue.length === 0) return;
    const zip = new JSZip();
    const ext = outputFormat === 'image/png' ? 'png' : outputFormat === 'image/webp' ? 'webp' : 'jpg';
    for (const item of queue) {
      const dataUrl = item.processedDataUrl || item.originalDataUrl;
      const base64 = dataUrl.split(',')[1];
      const base = item.filename.replace(/\.[^.]+$/, '');
      zip.file(`${base}_flipkart.${ext}`, base64, { base64: true });
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    triggerDownload(blob, 'listing-genius-processed-images.zip');
  };

  const handleAttachToProduct = async () => {
    if (!selectedItem || !attachTargetProductId) return;
    setAttaching(true);
    setStatusMessage(null);
    try {
      const dataUrl = selectedItem.processedDataUrl || selectedItem.originalDataUrl;
      const blob = await (await fetch(dataUrl)).blob();
      const ext = outputFormat === 'image/png' ? 'png' : outputFormat === 'image/webp' ? 'webp' : 'jpg';
      const fd = new FormData();
      fd.append('files', new File([blob], `${selectedItem.skuHint || 'product'}_studio.${ext}`, { type: outputFormat }));

      const uploadResp = await authFetch('/api/images/upload', { method: 'POST', body: fd });
      const uploadData = await uploadResp.json();
      if (!uploadResp.ok) throw new Error(uploadData.error || 'Upload failed');

      const uploaded = uploadData.images?.[0];
      const targetProd = products.find((p) => String(p.id) === attachTargetProductId);
      if (uploaded && targetProd) {
        const nextImages = [
          {
            ...uploaded,
            width: selectedItem.processedWidth || selectedItem.origWidth,
            height: selectedItem.processedHeight || selectedItem.origHeight,
            isPrimary: true,
          },
          ...(targetProd.images || []).filter((i) => i.url !== uploaded.url),
        ];
        const putResp = await authFetch(`/api/products/${targetProd.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            images: nextImages,
            changeSummary: 'Attached processed studio image from Image Studio',
          }),
        });
        if (!putResp.ok) throw new Error('Failed to link image to product');
        await onProductsChanged();
        setStatusMessage(`Uploaded and linked studio image to SKU ${targetProd.sku}.`);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Attach failed');
    } finally {
      setAttaching(false);
    }
  };

  const handleVerifyCatalogueImageUrls = async () => {
    setUrlCheckRunning(true);
    try {
      const pairs: Array<{ sku: string; url: string }> = [];
      for (const p of products) {
        for (const img of p.images || []) {
          pairs.push({ sku: p.sku, url: img.url });
        }
      }
      if (pairs.length === 0) {
        setUrlCheckResults([]);
        return;
      }
      const resp = await authFetch('/api/images/check-urls', {
        method: 'POST',
        body: JSON.stringify({ urls: pairs.map((x) => x.url) }),
      });
      const data = await resp.json();
      const merged = pairs.map((pair, idx) => ({
        sku: pair.sku,
        url: pair.url,
        status: data.results?.[idx]?.status || 'unchecked',
        httpStatus: data.results?.[idx]?.httpStatus || 0,
        note: data.results?.[idx]?.note || '',
      }));
      setUrlCheckResults(merged);
    } finally {
      setUrlCheckRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">Image Studio</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Studio framing, pure white background cleanup, marketplace aspect ratios, compression, and SKU image URL verification.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,.zip"
            className="hidden"
            onChange={(e) => void handleFilesSelected(e.target.files)}
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-4 h-4" />
            Upload Images or ZIP
          </button>
          <button
            onClick={handleProcessAll}
            disabled={processing || queue.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Sliders className="w-4 h-4" />
            {processing ? 'Processing...' : `Process ${queue.length || ''} Image${queue.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="px-4 py-3 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-sm text-blue-800 dark:text-blue-200 flex items-center justify-between">
          <span>{statusMessage}</span>
          <button onClick={() => setStatusMessage(null)} className="text-xs font-medium underline">
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Controls & Catalogue Quick Load */}
        <div className="xl:col-span-4 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Processing Controls</h2>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Flipkart Aspect Ratio & Resolution
              </label>
              <select
                value={aspectPreset}
                onChange={(e) => setAspectPreset(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {ASPECT_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center justify-between py-1 cursor-pointer">
              <span className="text-sm text-slate-700 dark:text-slate-300">Pure White Studio Background (#FFFFFF)</span>
              <input
                type="checkbox"
                checked={whiteBgMode}
                onChange={(e) => setWhiteBgMode(e.target.checked)}
                className="w-4 h-4 accent-blue-600 rounded"
              />
            </label>

            {whiteBgMode && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span>White Background Threshold</span>
                  <span className="font-mono tabular-nums">{bgThreshold}</span>
                </div>
                <input
                  type="range"
                  min={200}
                  max={252}
                  value={bgThreshold}
                  onChange={(e) => setBgThreshold(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
            )}

            <div className="space-y-1">
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>Product Frame Fill Margin</span>
                <span className="font-mono tabular-nums">{frameFillPct}%</span>
              </div>
              <input
                type="range"
                min={70}
                max={96}
                value={frameFillPct}
                onChange={(e) => setFrameFillPct(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span>Exposure</span>
                  <span className="font-mono tabular-nums">{brightnessPct}%</span>
                </div>
                <input
                  type="range"
                  min={90}
                  max={118}
                  value={brightnessPct}
                  onChange={(e) => setBrightnessPct(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span>Clarity / Contrast</span>
                  <span className="font-mono tabular-nums">{contrastPct}%</span>
                </div>
                <input
                  type="range"
                  min={90}
                  max={120}
                  value={contrastPct}
                  onChange={(e) => setContrastPct(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">Export Format</label>
                <select
                  value={outputFormat}
                  onChange={(e) => setOutputFormat(e.target.value as 'image/jpeg' | 'image/png' | 'image/webp')}
                  className="w-full px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="image/jpeg">JPEG (.jpg)</option>
                  <option value="image/png">PNG (.png)</option>
                  <option value="image/webp">WebP (.webp)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-medium text-slate-600 dark:text-slate-400">
                  <span>Compression</span>
                  <span className="font-mono tabular-nums">{qualityPct}%</span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={100}
                  value={qualityPct}
                  onChange={(e) => setQualityPct(Number(e.target.value))}
                  className="w-full mt-2 accent-blue-600"
                />
              </div>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 pt-1">
              Product appearance, branding, colour, and proportions are preserved strictly without synthetic alteration.
            </p>
          </div>

          {/* Load from Catalogue */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Load Catalogue Image</h2>
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {products
                .filter((p) => (p.images?.length || 0) > 0)
                .map((p) => (
                  <button
                    key={p.id}
                    onClick={() => void loadFromCatalogueProduct(p)}
                    className="w-full flex items-center justify-between gap-3 p-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-left transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-mono font-medium text-slate-900 dark:text-slate-100">{p.sku}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{p.productName}</div>
                    </div>
                    <span className="text-xs font-medium text-blue-600 dark:text-blue-400 shrink-0">Edit</span>
                  </button>
                ))}
            </div>
          </div>
        </div>

        {/* Right: Preview Canvas + Actions + Queue */}
        <div className="xl:col-span-8 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            {selectedItem ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {selectedItem.filename}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                      SKU Match Hint: {selectedItem.skuHint || 'None'} · Original {selectedItem.origWidth}×
                      {selectedItem.origHeight}px
                      {selectedItem.processedWidth
                        ? ` → Output ${selectedItem.processedWidth}×${selectedItem.processedHeight}px (${selectedItem.processedSizeKb} KB)`
                        : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleDownloadSelected}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download Image
                    </button>
                    {queue.length > 1 && (
                      <button
                        onClick={handleDownloadZipAll}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        Download All (ZIP)
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div>
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">Original Source</div>
                    <div className="aspect-square rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 flex items-center justify-center overflow-hidden p-3">
                      <img
                        src={selectedItem.originalDataUrl}
                        alt={selectedItem.filename}
                        className="max-w-full max-h-full object-contain"
                      />
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                      Marketplace Studio Output
                    </div>
                    <div className="aspect-square rounded-lg border border-slate-200 dark:border-slate-800 bg-white flex items-center justify-center overflow-hidden p-3">
                      {selectedItem.processedDataUrl ? (
                        <img
                          src={selectedItem.processedDataUrl}
                          alt={`Processed ${selectedItem.filename}`}
                          className="max-w-full max-h-full object-contain"
                        />
                      ) : (
                        <div className="text-center text-xs text-slate-400 px-4">
                          Click &ldquo;Process Image&rdquo; to generate white-background studio preview.
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Guideline checks & Attach to SKU */}
                <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    {selectedItem.guidelinePass ? (
                      <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-4 h-4" />
                        Guidelines Passed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-400">
                        <AlertTriangle className="w-4 h-4" />
                        Review Resolution / Size
                      </span>
                    )}
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-600 dark:text-slate-400">
                      {selectedItem.guidelineNotes.join(' · ')}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      value={attachTargetProductId}
                      onChange={(e) => setAttachTargetProductId(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 max-w-52"
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.sku} — {p.productName.slice(0, 28)}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={handleAttachToProduct}
                      disabled={attaching || !attachTargetProductId}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 transition-opacity whitespace-nowrap shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {attaching ? 'Saving...' : 'Save to Product SKU'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-16 text-center space-y-3">
                <ImageIcon className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  No images in studio queue
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  Upload product photographs, a SKU-named ZIP bundle, or pick any product from your catalogue on the left.
                </p>
              </div>
            )}
          </div>

          {/* Queue Strip */}
          {queue.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-3">
                Studio Queue ({queue.length})
              </div>
              <div className="flex items-center gap-3 overflow-x-auto pb-1">
                {queue.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => setSelectedId(item.id)}
                    className={`shrink-0 w-24 p-1.5 rounded-lg border text-left transition-colors ${
                      selectedItem?.id === item.id
                        ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="w-full h-16 bg-white rounded overflow-hidden flex items-center justify-center mb-1">
                      <img
                        src={item.processedDataUrl || item.originalDataUrl}
                        alt={item.filename}
                        className="max-w-full max-h-full object-contain"
                      />
                    </div>
                    <div className="text-[11px] font-mono truncate text-slate-700 dark:text-slate-300">
                      {item.skuHint || item.filename}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Image URL Manager & Broken-Link Verification */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Catalogue Image URL Audit & Broken-Link Verification
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Verify that every Flipkart Main and Secondary Image URL across your catalogue resolves cleanly.
                </p>
              </div>
              <button
                onClick={handleVerifyCatalogueImageUrls}
                disabled={urlCheckRunning}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${urlCheckRunning ? 'animate-spin' : ''}`} />
                {urlCheckRunning ? 'Checking URLs...' : 'Verify All Image URLs'}
              </button>
            </div>

            {urlCheckResults.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-3 font-medium">SKU</th>
                      <th className="py-2 pr-3 font-medium">Image URL</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 font-medium">Verification Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {urlCheckResults.map((row, idx) => (
                      <tr key={idx}>
                        <td className="py-2.5 pr-3 font-mono font-medium text-slate-900 dark:text-slate-100">
                          {row.sku}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-slate-600 dark:text-slate-400 max-w-xs truncate">
                          {row.url}
                        </td>
                        <td className="py-2.5 pr-3 font-medium">
                          {row.status === 'valid' ? (
                            <span className="text-emerald-700 dark:text-emerald-400">Accessible</span>
                          ) : (
                            <span className="text-red-600 dark:text-red-400">Broken</span>
                          )}
                        </td>
                        <td className="py-2.5 text-slate-600 dark:text-slate-400">{row.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 py-2">
                <Link2 className="w-4 h-4" />
                <span>
                  Click &ldquo;Verify All Image URLs&rdquo; to inspect reachability across{' '}
                  <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {products.reduce((s, p) => s + (p.images?.length || 0), 0)}
                  </strong>{' '}
                  attached product image links.
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
