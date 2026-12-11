import { useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Copy,
  Eye,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  detectCategoryFromText,
  FLIPKART_CATEGORIES,
  getCategorySchema,
} from '../../shared/categories.ts';
import { evaluateListingQuality, evaluateListingSeo } from '../../shared/seoEngine.ts';
import {
  calculateMarketplaceProfit,
  parseWeightToGrams,
  type ShippingZone,
} from '../../shared/profitCalculator.ts';
import {
  buildAmazonBackendSearchTerms,
  getMarketplaceProfile,
  type MarketplaceId,
} from '../../shared/marketplace.ts';
import { FlipkartPreviewCard } from '../ui/FlipkartPreviewCard.tsx';
import type { ProductImageRecord, ProductKeywordsRecord, UserSettingsRecord } from '../../db/schema.ts';

interface AiGeneratorViewProps {
  marketplace?: MarketplaceId;
  settings: UserSettingsRecord;
  onSaved: () => Promise<void>;
  onNotify?: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

interface TitleVariation {
  angle: string;
  title: string;
  rationale: string;
  charCount: number;
  titleScore: number;
}

interface VisionResult {
  productType?: string;
  suggestedCategoryId?: string;
  colour?: string;
  shape?: string;
  material?: string;
  packagingInfo?: string;
  visibleCharacteristics?: string[];
  useCases?: string[];
  visibleSpecifications?: string[];
  cautionNotes?: string;
}

export function AiGeneratorView({
  marketplace = 'flipkart',
  settings,
  onSaved,
  onNotify,
}: AiGeneratorViewProps) {
  const isAmazon = marketplace === 'amazon';
  const mpProfile = getMarketplaceProfile(marketplace);
  // Input state
  const [sku, setSku] = useState(`LG-${Math.floor(1000 + Math.random() * 9000)}`);
  const [productName, setProductName] = useState('');
  const [brand, setBrand] = useState(settings.defaultBrand || '');
  const [categoryId, setCategoryId] = useState('cosmetic_puffs_sponges');
  const [colour, setColour] = useState('');
  const [material, setMaterial] = useState('');
  const [dimensions, setDimensions] = useState('');
  const [weight, setWeight] = useState('');
  const [packQuantity, setPackQuantity] = useState('1');
  const [targetAudience, setTargetAudience] = useState('');
  const [sellingPoints, setSellingPoints] = useState('');
  const [competitorNotes, setCompetitorNotes] = useState('');
  const [existingDescription, setExistingDescription] = useState('');
  const [mrp, setMrp] = useState('799');
  const [sellingPrice, setSellingPrice] = useState('449');
  const [unitCost, setUnitCost] = useState('155');
  const [shippingZone, setShippingZone] = useState<ShippingZone>('national');
  const [manufacturerDetails, setManufacturerDetails] = useState(settings.defaultManufacturer || '');
  const [countryOfOrigin, setCountryOfOrigin] = useState(settings.defaultCountryOfOrigin || 'India');
  const [warranty, setWarranty] = useState('Not Applicable');
  const [imageUrlInput, setImageUrlInput] = useState('');

  // Uploaded / URL images
  const [images, setImages] = useState<Array<ProductImageRecord & { base64?: string; mimeType?: string }>>([]);
  const [visionResult, setVisionResult] = useState<VisionResult | null>(null);

  // Generated / editable output fields
  const [seoTitle, setSeoTitle] = useState('');
  const [description, setDescription] = useState('');
  const [genericName, setGenericName] = useState('');
  const [modelName, setModelName] = useState('');
  const [netQuantity, setNetQuantity] = useState('1 Unit');
  const [packageContents, setPackageContents] = useState('');
  const [complianceDeclarations, setComplianceDeclarations] = useState('');
  const [keyFeatures, setKeyFeatures] = useState<string[]>([]);
  const [keywords, setKeywords] = useState<ProductKeywordsRecord>({
    primary: [],
    secondary: [],
    longTail: [],
    highIntent: [],
    synonyms: [],
    categoryTerms: [],
  });
  const [specifications, setSpecifications] = useState<Record<string, string>>({});

  // Title A/B/C variations & UI state
  const [titleVariations, setTitleVariations] = useState<TitleVariation[]>([]);
  const [loadingVariations, setLoadingVariations] = useState(false);
  const [showLivePreview, setShowLivePreview] = useState(true);

  // Loading & feedback
  const [analyzingImages, setAnalyzingImages] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const schema = getCategorySchema(categoryId);
  const titleCharCap = isAmazon ? mpProfile.titleLimitDefault : schema.titleCharLimit;

  const liveProfit = useMemo(
    () =>
      calculateMarketplaceProfit({
        marketplace,
        sellingPrice: Number(sellingPrice) || 0,
        mrp: Number(mrp) || 0,
        unitCost: Number(unitCost) || 0,
        categoryId,
        weightGrams: parseWeightToGrams(weight),
        shippingZone,
      }),
    [marketplace, sellingPrice, mrp, unitCost, categoryId, weight, shippingZone],
  );

  const peerProfit = useMemo(
    () =>
      calculateMarketplaceProfit({
        marketplace: isAmazon ? 'flipkart' : 'amazon',
        sellingPrice: Number(sellingPrice) || 0,
        mrp: Number(mrp) || 0,
        unitCost: Number(unitCost) || 0,
        categoryId,
        weightGrams: parseWeightToGrams(weight),
        shippingZone,
      }),
    [isAmazon, sellingPrice, mrp, unitCost, categoryId, weight, shippingZone],
  );

  const amazonBackendPreview = useMemo(
    () =>
      buildAmazonBackendSearchTerms([
        keywords.primary,
        keywords.highIntent,
        keywords.longTail,
        keywords.secondary,
        keywords.synonyms,
        keywords.categoryTerms,
      ]),
    [keywords],
  );

  const liveEval = useMemo(() => {
    const payload = {
      sku,
      productName: productName || seoTitle,
      brand,
      categoryId,
      genericName,
      modelName,
      colour,
      material,
      dimensions,
      weight,
      packQuantity,
      netQuantity,
      targetAudience,
      manufacturerDetails,
      countryOfOrigin,
      packageContents,
      warranty,
      complianceDeclarations,
      mrp: Number(mrp) || 0,
      sellingPrice: Number(sellingPrice) || 0,
      seoTitle,
      description,
      keyFeatures,
      keywords,
      specifications,
      images,
    };
    return {
      seo: evaluateListingSeo(payload, marketplace),
      quality: evaluateListingQuality(payload, marketplace),
    };
  }, [
    marketplace,
    sku,
    productName,
    brand,
    categoryId,
    genericName,
    modelName,
    colour,
    material,
    dimensions,
    weight,
    packQuantity,
    netQuantity,
    targetAudience,
    manufacturerDetails,
    countryOfOrigin,
    packageContents,
    warranty,
    complianceDeclarations,
    mrp,
    sellingPrice,
    seoTitle,
    description,
    keyFeatures,
    keywords,
    specifications,
    images,
  ]);

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    const fd = new FormData();
    const localBase64s: Array<{ filename: string; base64: string; mimeType: string }> = [];

    for (const file of Array.from(fileList).slice(0, 6)) {
      if (!file.type.startsWith('image/')) continue;
      fd.append('files', file);
      const b64 = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsDataURL(file);
      });
      localBase64s.push({ filename: file.name, base64: b64, mimeType: file.type });
    }

    try {
      const resp = await authFetch('/api/images/upload', { method: 'POST', body: fd });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Image upload failed');

      const merged = (data.images || []).map((img: ProductImageRecord, idx: number) => ({
        ...img,
        base64: localBase64s[idx]?.base64,
        mimeType: localBase64s[idx]?.mimeType,
      }));
      setImages((prev) => [...prev, ...merged]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload error');
    }
  };

  const handleAddImageUrl = () => {
    const trimmed = imageUrlInput.trim();
    if (!trimmed) return;
    setImages((prev) => [
      ...prev,
      {
        id: `url-${Date.now()}`,
        url: trimmed,
        filename: trimmed.split('/').pop() || 'external-image.jpg',
        alt: productName || 'Product image',
        status: 'unchecked',
        isPrimary: prev.length === 0,
      },
    ]);
    setImageUrlInput('');
  };

  const handleAnalyzeImages = async () => {
    const analyzable = images.filter((i) => i.base64);
    if (analyzable.length === 0) {
      setErrorMsg('Upload at least one local product photograph to run AI Vision analysis.');
      return;
    }
    setAnalyzingImages(true);
    setErrorMsg(null);
    try {
      const resp = await authFetch('/api/ai/analyze-images', {
        method: 'POST',
        body: JSON.stringify({
          productName,
          images: analyzable.map((i) => ({
            base64: i.base64,
            mimeType: i.mimeType || 'image/jpeg',
            filename: i.filename,
          })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Vision analysis failed');

      const v: VisionResult = data.analysis;
      setVisionResult(v);
      if (v.productType && !productName) setProductName(v.productType);
      if (v.suggestedCategoryId && FLIPKART_CATEGORIES.some((c) => c.id === v.suggestedCategoryId)) {
        setCategoryId(v.suggestedCategoryId);
      }
      if (v.colour && !colour) setColour(v.colour);
      if (v.material && v.material !== 'Not visually verifiable' && !material) {
        setMaterial(v.material);
      }
      if (v.visibleCharacteristics?.length && !sellingPoints) {
        setSellingPoints(v.visibleCharacteristics.join('; '));
      }
      setSuccessMsg('AI Vision analysis completed using only visually verifiable product attributes.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Vision analysis failed');
    } finally {
      setAnalyzingImages(false);
    }
  };

  const handleGenerateListing = async () => {
    if (!productName.trim()) {
      setErrorMsg('Enter a product name (or upload an image and run AI Vision first).');
      return;
    }
    setGenerating(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const resp = await authFetch('/api/ai/generate-listing', {
        method: 'POST',
        body: JSON.stringify({
          marketplace,
          sku,
          productName,
          brand,
          categoryId,
          colour,
          material,
          dimensions,
          weight,
          packQuantity,
          targetAudience,
          sellingPoints,
          competitorNotes,
          existingDescription,
          manufacturerDetails,
          countryOfOrigin,
          mrp: Number(mrp) || 0,
          sellingPrice: Number(sellingPrice) || 0,
          visionAnalysis: visionResult,
          images: images.map(({ base64: _b, mimeType: _m, ...rest }) => rest),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Listing generation failed');

      const gen = data.listing;
      if (gen.detectedCategoryId && FLIPKART_CATEGORIES.some((c) => c.id === gen.detectedCategoryId)) {
        setCategoryId(gen.detectedCategoryId);
      }
      setSeoTitle(gen.seoTitle || '');
      setDescription(gen.description || '');
      setGenericName(gen.genericName || '');
      setModelName(gen.modelName || `${(brand || 'SKU').slice(0, 3).toUpperCase()}-${sku.slice(-4)}`);
      setNetQuantity(gen.netQuantity || `${packQuantity || '1'} Unit`);
      setPackageContents(gen.packageContents || `${packQuantity || '1'} x ${productName}`);
      if (gen.targetAudience) setTargetAudience(gen.targetAudience);
      setComplianceDeclarations(gen.complianceDeclarations || '');
      setKeyFeatures(Array.isArray(gen.keyFeatures) ? gen.keyFeatures : []);
      if (gen.keywords) setKeywords(gen.keywords);
      if (gen.specifications) setSpecifications(gen.specifications);

      setSuccessMsg(
        `Generated complete ${isAmazon ? 'Amazon India' : 'Flipkart'} listing! Review and edit any field below, then save to your catalogue.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Generation failed');
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveToCatalogue = async () => {
    if (!productName.trim() || !sku.trim()) {
      setErrorMsg('SKU and Product Name are required before saving.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const cleanImages = images.map(({ base64: _b, mimeType: _m, ...rest }) => rest);
      const resp = await authFetch('/api/products', {
        method: 'POST',
        body: JSON.stringify({
          sku: sku.trim(),
          productName: productName.trim(),
          brand: brand.trim(),
          categoryId,
          genericName,
          modelName,
          colour,
          material,
          dimensions,
          weight,
          packQuantity,
          netQuantity,
          targetAudience,
          manufacturerDetails,
          countryOfOrigin,
          packageContents,
          warranty,
          complianceDeclarations,
          mrp: Number(mrp) || 0,
          sellingPrice: Number(sellingPrice) || 0,
          seoTitle,
          description,
          keyFeatures: keyFeatures.filter((f) => f.trim().length > 0),
          keywords,
          specifications,
          images: cleanImages,
          changeSummary: 'Created via AI Listing Generator',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to save product');
      await onSaved();
      setSuccessMsg(`Saved SKU ${data.product.sku} to PostgreSQL catalogue (SEO Score: ${data.product.seoScore}/100).`);
      setSku(`LG-${Math.floor(1000 + Math.random() * 9000)}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateTitleVariations = async () => {
    if (!productName.trim()) {
      setErrorMsg('Enter a product name first to generate A/B/C Flipkart title variations.');
      return;
    }
    setLoadingVariations(true);
    setErrorMsg(null);
    try {
      const resp = await authFetch('/api/ai/title-variations', {
        method: 'POST',
        body: JSON.stringify({
          marketplace,
          productName,
          brand,
          categoryId,
          colour,
          material,
          packQuantity,
          sellingPoints,
          currentTitle: seoTitle,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Title variation generation failed');
      setTitleVariations(data.variations || []);
      onNotify?.('success', 'Generated 3 A/B/C Title Angles', 'Click any variation card to apply it immediately.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate title variations');
    } finally {
      setLoadingVariations(false);
    }
  };

  const handleCopyFullListing = async () => {
    const allKws = [
      ...(keywords.primary || []),
      ...(keywords.secondary || []),
      ...(keywords.highIntent || []),
    ].join(', ');
    const text = [
      `SKU: ${sku}`,
      `TITLE: ${seoTitle || productName}`,
      `BRAND: ${brand}`,
      `PRICE: ₹${sellingPrice} (MRP ₹${mrp})`,
      '',
      'DESCRIPTION:',
      description || '—',
      '',
      'KEY FEATURES:',
      ...keyFeatures.filter(Boolean).map((f) => `• ${f}`),
      '',
      `SEARCH KEYWORDS: ${allKws || '—'}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      onNotify?.('success', 'Listing Copied', 'Title, description, highlights, and keywords copied to clipboard.');
    } catch {
      setSuccessMsg('Listing text ready — use Ctrl+C / Cmd+C to copy.');
    }
  };

  const handleLoadPreset = (preset: 'beauty' | 'kitchen' | 'electronics') => {
    setTitleVariations([]);
    if (preset === 'beauty') {
      setSku(`LG-PUFF-${Math.floor(200 + Math.random() * 799)}`);
      setProductName('Velvet Triangle Powder Puff & Soft Makeup Blender Sponge 6-Piece Set');
      setBrand('VelvetBloom');
      setCategoryId('cosmetic_puffs_sponges');
      setColour('Pastel Pink & Ivory');
      setMaterial('Hydrophilic Latex-Free Polyurethane Foam & Cotton Velvet');
      setDimensions('15 x 10 x 5 cm');
      setWeight('95 g');
      setPackQuantity('6');
      setTargetAudience('Women & Professional Makeup Artists');
      setSellingPoints(
        'Washable, wet and dry application, satin finger ribbon, includes hygienic storage pouch, streak-free under-eye setting',
      );
      setMrp('749');
      setSellingPrice('379');
      setUnitCost('115');
      setManufacturerDetails('VelvetBloom Cosmetics Pvt. Ltd., Gurugram, Haryana');
      setImages([
        {
          id: 'demo-img-1',
          url: '/src/assets/images/product_makeup_sponges_1796918570054.jpg',
          filename: 'velvetbloom_puffs_main.jpg',
          alt: 'VelvetBloom makeup sponge and powder puff set',
          status: 'valid',
          isPrimary: true,
        },
      ]);
    } else if (preset === 'kitchen') {
      setSku(`LG-SPICE-${Math.floor(200 + Math.random() * 799)}`);
      setProductName('360-Degree Revolving Stainless Steel Masala & Spice Rack Set with 16 Jars');
      setBrand('HearthCraft');
      setCategoryId('home_kitchen');
      setColour('Brushed Silver & Matte Black');
      setMaterial('304 Stainless Steel & Food-Grade Clear Glass Jars');
      setDimensions('19 x 19 x 28 cm');
      setWeight('1450 g');
      setPackQuantity('16');
      setTargetAudience('Home Kitchens & Housewarming Gifting');
      setSellingPoints(
        'Smooth 360-degree rotating carousel base, airtight rust-proof sifter lids, BPA-free glass jars, saves countertop space',
      );
      setMrp('1999');
      setSellingPrice('1199');
      setUnitCost('540');
      setManufacturerDetails('HearthCraft Homewares India Pvt. Ltd., Rajkot, Gujarat');
      setImages([
        {
          id: 'demo-img-2',
          url: '/src/assets/images/product_spice_rack_1796918571234.jpg',
          filename: 'hearthcraft_spice_rack_main.jpg',
          alt: 'HearthCraft revolving spice rack',
          status: 'valid',
          isPrimary: true,
        },
      ]);
    } else {
      setSku(`LG-HUB-${Math.floor(200 + Math.random() * 799)}`);
      setProductName('8-in-1 Aluminum USB-C Hub with 4K HDMI, 100W PD Fast Charging & SD Card Reader');
      setBrand('VoltEdge');
      setCategoryId('electronics_accessories');
      setColour('Space Grey');
      setMaterial('CNC Anodized Aluminum Alloy & Braided Nylon Cable');
      setDimensions('11.5 x 4.4 x 1.5 cm');
      setWeight('125 g');
      setPackQuantity('1');
      setTargetAudience('Laptop Users, Creators & Remote Professionals');
      setSellingPoints(
        '4K@60Hz HDMI display output, 100W USB-C Power Delivery pass-through, 5Gbps USB 3.0 ports, Gigabit Ethernet, plug-and-play for MacBook and Windows',
      );
      setMrp('3499');
      setSellingPrice('1899');
      setUnitCost('780');
      setManufacturerDetails('VoltEdge Peripherals India Pvt. Ltd., Bengaluru, Karnataka');
      setImages([
        {
          id: 'demo-img-3',
          url: '/src/assets/images/product_usb_hub_1796918570942.jpg',
          filename: 'voltedge_usbc_hub_main.jpg',
          alt: 'VoltEdge 8-in-1 USB-C Hub',
          status: 'valid',
          isPrimary: true,
        },
      ]);
    }
    onNotify?.('info', 'Preset Loaded', 'Click "One-Click Generate Listing" to run AI creation.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            AI Listing Generator ({isAmazon ? 'Amazon India' : 'Flipkart'})
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {isAmazon
              ? 'Upload product photos for AI vision extraction and generate Amazon.in 200-char titles, 5 About-this-item bullets, 250-byte generic_keywords, and Seller Central attributes.'
              : 'Upload product photos for AI vision recognition and generate marketplace-compliant Flipkart titles, descriptions, keywords, and category attributes.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => handleLoadPreset('beauty')}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Beauty Preset
            </button>
            <button
              type="button"
              onClick={() => handleLoadPreset('kitchen')}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Kitchen Preset
            </button>
            <button
              type="button"
              onClick={() => handleLoadPreset('electronics')}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Tech Preset
            </button>
          </div>
          <button
            onClick={handleGenerateListing}
            disabled={generating}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-4 h-4" />
            {generating ? 'Generating Listing...' : 'One-Click Generate Listing'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="px-4 py-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="px-4 py-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between">
          <span>{successMsg}</span>
          <button onClick={() => setSuccessMsg(null)} className="text-xs font-medium underline">
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Product Inputs + Image Vision */}
        <div className="xl:col-span-5 space-y-5">
          {/* Product Photographs & Vision Recognition */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                1. Product Images & AI Vision
              </h2>
              <button
                onClick={handleAnalyzeImages}
                disabled={analyzingImages || images.filter((i) => i.base64).length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-40 transition-opacity whitespace-nowrap shrink-0"
              >
                <Eye className="w-3.5 h-3.5" />
                {analyzingImages ? 'Analyzing...' : 'Analyze Photos with AI'}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleUploadFiles(e.target.files)}
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload Photos
              </button>
              <input
                type="url"
                placeholder="Or paste public image URL..."
                value={imageUrlInput}
                onChange={(e) => setImageUrlInput(e.target.value)}
                className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <button
                onClick={handleAddImageUrl}
                className="px-2.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Add
              </button>
            </div>

            {images.length > 0 ? (
              <div className="grid grid-cols-4 gap-2">
                {images.map((img, idx) => (
                  <div
                    key={img.id}
                    className="relative group aspect-square rounded-lg border border-slate-200 dark:border-slate-800 bg-white overflow-hidden flex items-center justify-center p-1"
                  >
                    <img
                      src={img.base64 || img.url}
                      alt={img.alt}
                      referrerPolicy="no-referrer"
                      className="max-w-full max-h-full object-contain"
                    />
                    <button
                      onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-1 right-1 p-1 rounded bg-slate-900/75 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                      title="Remove image"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-5 px-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
                <Camera className="w-5 h-5 mx-auto mb-1 text-slate-400" />
                Upload one or more product photos so AI Vision can extract visible shape, colour, packaging, and category.
              </div>
            )}

            {visionResult && (
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  AI Vision Findings (Visually Verifiable Only)
                </div>
                <div className="text-slate-600 dark:text-slate-400">
                  Type: <strong className="text-slate-900 dark:text-slate-100">{visionResult.productType}</strong> · Colour:{' '}
                  <strong className="text-slate-900 dark:text-slate-100">{visionResult.colour}</strong> · Shape:{' '}
                  <strong className="text-slate-900 dark:text-slate-100">{visionResult.shape}</strong>
                </div>
                <div className="text-slate-600 dark:text-slate-400">
                  Material: {visionResult.material} · Packaging: {visionResult.packagingInfo}
                </div>
                {visionResult.cautionNotes && (
                  <div className="text-amber-700 dark:text-amber-400">{visionResult.cautionNotes}</div>
                )}
              </div>
            )}
          </div>

          {/* Core Seller Inputs */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              2. Basic Product Details
            </h2>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Seller SKU ID *
                </label>
                <input
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Brand Name *
                </label>
                <input
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="e.g. VelvetBloom"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Product Name *
                </label>
                <button
                  type="button"
                  onClick={() => setCategoryId(detectCategoryFromText(productName))}
                  className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Auto-detect category
                </button>
              </div>
              <input
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="e.g. 4-Piece Latex-Free Makeup Blender Sponge Set with Case"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {isAmazon ? 'Amazon / Catalogue Product Category' : 'Flipkart Product Category'}
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                {FLIPKART_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (Max Title {isAmazon ? 200 : c.titleCharLimit} chars)
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Colour</label>
                <input
                  value={colour}
                  onChange={(e) => setColour(e.target.value)}
                  placeholder="Rose Pink, Cream"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Material</label>
                <input
                  value={material}
                  onChange={(e) => setMaterial(e.target.value)}
                  placeholder="Latex-Free PU Foam"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Dimensions (L x W x H)
                </label>
                <input
                  value={dimensions}
                  onChange={(e) => setDimensions(e.target.value)}
                  placeholder="14 x 8 x 6 cm"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Weight</label>
                <input
                  value={weight}
                  onChange={(e) => setWeight(e.target.value)}
                  placeholder="110 g"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Pack Qty</label>
                <input
                  value={packQuantity}
                  onChange={(e) => setPackQuantity(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Target Audience
                </label>
                <input
                  value={targetAudience}
                  onChange={(e) => setTargetAudience(e.target.value)}
                  placeholder="Women & Makeup Artists"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">MRP (₹)</label>
                <input
                  type="number"
                  value={mrp}
                  onChange={(e) => setMrp(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Selling Price (₹)
                </label>
                <input
                  type="number"
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Main Selling Points
              </label>
              <textarea
                rows={2}
                value={sellingPoints}
                onChange={(e) => setSellingPoints(e.target.value)}
                placeholder="Key differentiators, usage benefits, included accessories..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Competitor Links / Existing Description (Optional)
              </label>
              <textarea
                rows={2}
                value={existingDescription || competitorNotes}
                onChange={(e) => {
                  setExistingDescription(e.target.value);
                  setCompetitorNotes(e.target.value);
                }}
                placeholder="Paste existing product description or competitor highlights to outperform..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Editable Generated Listing + Live SEO Score */}
        <div className="xl:col-span-7 space-y-5">
          {/* Live Score Banner */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-6">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Live SEO Score</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                  {liveEval.seo.seoScore}
                  <span className="text-xs font-normal text-slate-400">/100</span>
                </div>
              </div>
              <div className="h-9 w-px bg-slate-200 dark:bg-slate-800" />
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Quality Check</div>
                <div
                  className={`text-sm font-bold mt-1 ${
                    liveEval.quality.status === 'PASS'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : liveEval.quality.status === 'ERROR'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {liveEval.quality.status} ({liveEval.quality.errorCount} err · {liveEval.quality.warningCount} warn)
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyFullListing()}
                disabled={!productName.trim() && !seoTitle.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy All
              </button>
              <button
                type="button"
                onClick={() => setShowLivePreview((s) => !s)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Eye className="w-3.5 h-3.5" />
                {showLivePreview ? 'Hide Preview' : `${isAmazon ? 'Amazon' : 'Flipkart'} Preview`}
              </button>
              <button
                onClick={handleSaveToCatalogue}
                disabled={saving || !productName.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-40 transition-opacity whitespace-nowrap shrink-0"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Saving...' : 'Save to Catalogue'}
              </button>
            </div>
          </div>

          {/* Live Unit Profitability & Settlement Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {isAmazon ? 'Amazon India (Easy Ship)' : 'Flipkart'} Unit Margin &amp; Net Settlement Estimator
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Reference estimate ({liveProfit.commissionRatePct}% referral + closing + {shippingZone} shipping + 18% GST) ·{' '}
                  <span className="font-mono text-slate-700 dark:text-slate-300">
                    {isAmazon ? 'Flipkart' : 'Amazon.in'} net: {peerProfit.netProfit >= 0 ? '+' : ''}₹
                    {peerProfit.netProfit.toFixed(0)} ({peerProfit.netMarginPct}%)
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-[11px] text-slate-500">Unit Cost (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={unitCost}
                  onChange={(e) => setUnitCost(e.target.value)}
                  className="w-20 px-2 py-1 text-xs font-mono tabular-nums rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <select
                  value={shippingZone}
                  onChange={(e) => setShippingZone(e.target.value as ShippingZone)}
                  className="px-2 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="local">Local</option>
                  <option value="zonal">Zonal</option>
                  <option value="national">National</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs font-mono tabular-nums">
              <div>
                <div className="text-[11px] font-sans text-slate-500">Est. Fees + GST</div>
                <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  ₹{liveProfit.totalMarketplaceFees.toFixed(0)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-slate-500">Bank Settlement</div>
                <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  ₹{liveProfit.estimatedSettlement.toFixed(0)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-slate-500">Net Profit / Unit</div>
                <div
                  className={`font-bold mt-0.5 ${
                    liveProfit.health === 'healthy'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : liveProfit.health === 'tight'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {liveProfit.netProfit >= 0 ? '+' : ''}₹{liveProfit.netProfit.toFixed(0)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-slate-500">Net Margin</div>
                <div
                  className={`font-bold mt-0.5 ${
                    liveProfit.health === 'healthy'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : liveProfit.health === 'tight'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {liveProfit.netMarginPct}%
                </div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-slate-500">Break-Even Price</div>
                <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  ₹{liveProfit.breakEvenPrice}
                </div>
              </div>
            </div>
          </div>

          {/* Live Shopper Simulator */}
          {showLivePreview && (
            <FlipkartPreviewCard
              marketplace={marketplace}
              product={{
                brand,
                productName,
                seoTitle,
                description,
                categoryId,
                mrp: Number(mrp) || 0,
                sellingPrice: Number(sellingPrice) || 0,
                colour,
                material,
                netQuantity,
                packageContents,
                warranty,
                countryOfOrigin,
                keyFeatures,
                keywords,
                specifications,
                images,
              }}
              defaultMode="mobile"
              compact
            />
          )}

          {/* Editable Generated Output */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
            {/* A. SEO Title + A/B/C Variation Lab */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  A. SEO Product Title ({isAmazon ? 'Amazon item_name' : 'Flipkart Title'})
                </label>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void handleGenerateTitleVariations()}
                    disabled={loadingVariations || !productName.trim()}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-40"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    {loadingVariations ? 'Generating A/B/C...' : 'Generate 3 Title Angles'}
                  </button>
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      seoTitle.length > titleCharCap
                        ? 'text-red-600 dark:text-red-400 font-semibold'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {seoTitle.length} / {titleCharCap} chars
                  </span>
                </div>
              </div>
              <input
                value={seoTitle}
                onChange={(e) => setSeoTitle(e.target.value)}
                placeholder={`Click 'One-Click Generate Listing' or type your ${isAmazon ? 'Amazon.in' : 'Flipkart'} SEO title...`}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              {titleVariations.length > 0 && (
                <div className="grid grid-cols-1 gap-2 pt-1">
                  {titleVariations.map((v, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setSeoTitle(v.title);
                        onNotify?.('success', 'Title Applied', `Switched to "${v.angle}" variation.`);
                      }}
                      className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-blue-500 dark:hover:border-blue-500 transition-colors space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-blue-700 dark:text-blue-400">{v.angle}</span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {v.charCount} chars · Title Score {v.titleScore}/100
                        </span>
                      </div>
                      <div className="text-xs font-medium text-slate-900 dark:text-slate-100">{v.title}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{v.rationale}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* B. Product Description */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  B. Product Description
                </label>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {description.length} chars
                </span>
              </div>
              <textarea
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Customer-benefit focused, marketplace-compliant prose..."
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            {/* C. Key Features */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  C. {isAmazon ? 'About This Item Bullets' : 'Key Features'} ({keyFeatures.length} · target{' '}
                  {isAmazon ? '5 bullets' : '5–10 highlights'})
                </label>
                <button
                  type="button"
                  onClick={() => setKeyFeatures((prev) => [...prev, ''])}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Feature
                </button>
              </div>
              <div className="space-y-2">
                {keyFeatures.map((feat, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <span className="text-xs font-mono text-slate-400 w-5">{idx + 1}.</span>
                    <input
                      value={feat}
                      onChange={(e) =>
                        setKeyFeatures((prev) => prev.map((f, i) => (i === idx ? e.target.value : f)))
                      }
                      className="flex-1 px-3 py-1.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => setKeyFeatures((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                {keyFeatures.length === 0 && (
                  <p className="text-xs text-slate-400">No features generated yet.</p>
                )}
              </div>
            </div>

            {/* D. Search Keywords */}
            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                D. Search Keywords (Comma-separated, editable)
              </label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(
                  [
                    ['primary', 'Primary Keywords'],
                    ['secondary', 'Secondary Keywords'],
                    ['longTail', 'Long-Tail Keywords'],
                    ['highIntent', 'High-Intent Purchase Terms'],
                    ['synonyms', 'Relevant Synonyms'],
                    ['categoryTerms', 'Category Search Terms'],
                  ] as const
                ).map(([key, label]) => (
                  <div key={key}>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      {label}
                    </label>
                    <input
                      value={(keywords[key] || []).join(', ')}
                      onChange={(e) =>
                        setKeywords((prev) => ({
                          ...prev,
                          [key]: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                ))}
              </div>
              {isAmazon && (
                <div className="p-3 rounded-lg bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/60 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      Auto-Packed Amazon Backend Search Terms (<span className="font-mono font-normal">generic_keywords</span>)
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-amber-800 dark:text-amber-300">
                      {amazonBackendPreview.byteLength} / 250 bytes ({amazonBackendPreview.wordCount} deduplicated words)
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-slate-700 dark:text-slate-300 break-words">
                    {amazonBackendPreview.terms || 'Generate or add keywords above to auto-pack Amazon generic_keywords.'}
                  </p>
                </div>
              )}
            </div>

            {/* E. Category-Specific Product Specifications */}
            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  E. {isAmazon ? 'Amazon & Category' : 'Flipkart Category'} Specifications ({schema.name})
                </label>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  * Mandatory for category completeness
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {schema.attributes.map((attr) => (
                  <div key={attr.key}>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      {attr.label} {attr.mandatory ? <span className="text-red-500">*</span> : ''}
                    </label>
                    {attr.allowedValues ? (
                      <select
                        value={specifications[attr.key] || ''}
                        onChange={(e) =>
                          setSpecifications((prev) => ({ ...prev, [attr.key]: e.target.value }))
                        }
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      >
                        <option value="">Select {attr.label}...</option>
                        {attr.allowedValues.map((val) => (
                          <option key={val} value={val}>
                            {val}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        value={specifications[attr.key] || ''}
                        placeholder={attr.formatHint || attr.recommendedValues?.[0] || ''}
                        onChange={(e) =>
                          setSpecifications((prev) => ({ ...prev, [attr.key]: e.target.value }))
                        }
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* F. Marketplace Compliance & Packaging Fields */}
            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                F. Marketplace & Legal Metrology Fields
              </label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Generic Name *</label>
                  <input
                    value={genericName}
                    onChange={(e) => setGenericName(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Model Name / ID</label>
                  <input
                    value={modelName}
                    onChange={(e) => setModelName(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Net Quantity *</label>
                  <input
                    value={netQuantity}
                    onChange={(e) => setNetQuantity(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Country of Origin *</label>
                  <input
                    value={countryOfOrigin}
                    onChange={(e) => setCountryOfOrigin(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] text-slate-500 mb-1">Sales Package / Package Contents *</label>
                  <input
                    value={packageContents}
                    onChange={(e) => setPackageContents(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] text-slate-500 mb-1">Manufacturer / Packer Details *</label>
                  <input
                    value={manufacturerDetails}
                    onChange={(e) => setManufacturerDetails(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Warranty</label>
                  <input
                    value={warranty}
                    onChange={(e) => setWarranty(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Compliance Declarations</label>
                  <input
                    value={complianceDeclarations}
                    onChange={(e) => setComplianceDeclarations(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>

            {liveEval.quality.findings.length > 0 && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Live Pre-Save Validation Checklist
                </div>
                {liveEval.quality.findings.slice(0, 6).map((f, idx) => (
                  <div key={idx} className="text-xs flex items-center gap-2">
                    <span
                      className={
                        f.severity === 'ERROR'
                          ? 'text-red-600 dark:text-red-400 font-semibold'
                          : 'text-amber-700 dark:text-amber-400 font-medium'
                      }
                    >
                      {f.severity}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-600 dark:text-slate-400">{f.message}</span>
                  </div>
                ))}
              </div>
            )}
            {liveEval.quality.findings.length === 0 && seoTitle && (
              <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 font-medium pt-2">
                <CheckCircle2 className="w-4 h-4" /> All mandatory fields and SEO compliance checks passed.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
