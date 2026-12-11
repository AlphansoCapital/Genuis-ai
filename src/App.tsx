import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Image as ImageIcon,
  Layers,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Package,
  Radar,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
} from 'lucide-react';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase.ts';
import type { MarketplaceId } from './shared/marketplace.ts';
import type { NavSectionId, ProductRecord, WorkspaceBootstrap } from './types/app.ts';
import { OverviewView } from './components/views/OverviewView.tsx';
import { AiGeneratorView } from './components/views/AiGeneratorView.tsx';
import { BulkCreatorView } from './components/views/BulkCreatorView.tsx';
import { CatalogueView } from './components/views/CatalogueView.tsx';
import { KeywordResearchView } from './components/views/KeywordResearchView.tsx';
import { CompetitorIntelView } from './components/views/CompetitorIntelView.tsx';
import { ImageStudioView } from './components/views/ImageStudioView.tsx';
import { SeoOptimizerView } from './components/views/SeoOptimizerView.tsx';
import { QualityCheckerView } from './components/views/QualityCheckerView.tsx';
import { FlipkartExportView } from './components/views/FlipkartExportView.tsx';
import { TemplatesView } from './components/views/TemplatesView.tsx';
import { AnalyticsView } from './components/views/AnalyticsView.tsx';
import { IntegrationsView } from './components/views/IntegrationsView.tsx';
import { SettingsView } from './components/views/SettingsView.tsx';
import { CopilotDrawer } from './components/CopilotDrawer.tsx';
import { CommandPalette } from './components/CommandPalette.tsx';
import { ToastStack, type ToastItem } from './components/ui/ToastStack.tsx';

const NAV_ITEMS: Array<{
  id: NavSectionId;
  label: string;
  group: 'Core' | 'Intelligence' | 'Operations' | 'System';
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Overview', group: 'Core', icon: LayoutDashboard },
  { id: 'generator', label: 'AI Listing Generator', group: 'Core', icon: Sparkles },
  { id: 'bulk', label: 'Bulk Listing Creator', group: 'Core', icon: Layers },
  { id: 'catalogue', label: 'Product Catalogue', group: 'Core', icon: Package },
  { id: 'keywords', label: 'Keyword Research', group: 'Intelligence', icon: Search },
  { id: 'competitors', label: 'Competitor Intelligence', group: 'Intelligence', icon: Radar },
  { id: 'seo_optimizer', label: 'Listing SEO Optimizer', group: 'Intelligence', icon: TrendingUp },
  { id: 'quality_checker', label: 'Listing Quality Checker', group: 'Operations', icon: ShieldCheck },
  { id: 'image_studio', label: 'Image Studio', group: 'Operations', icon: ImageIcon },
  { id: 'flipkart_export', label: 'Marketplace Export', group: 'Operations', icon: Download },
  { id: 'templates', label: 'Listing Templates', group: 'Operations', icon: FileSpreadsheet },
  { id: 'analytics', label: 'Analytics', group: 'System', icon: BarChart3 },
  { id: 'integrations', label: 'Integrations', group: 'System', icon: Link2 },
  { id: 'settings', label: 'Settings', group: 'System', icon: Settings },
];

export default function App() {
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [workspace, setWorkspace] = useState<WorkspaceBootstrap | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavSectionId>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [fixingAll, setFixingAll] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [editTarget, setEditTarget] = useState<ProductRecord | null>(null);

  const pushToast = useCallback((tone: ToastItem['tone'], title: string, detail?: string) => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, title, detail }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('lg_theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [marketplace, setMarketplace] = useState<MarketplaceId>(() => {
    try {
      return localStorage.getItem('lg_marketplace') === 'amazon' ? 'amazon' : 'flipkart';
    } catch {
      return 'flipkart';
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('lg_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage failure
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem('lg_marketplace', marketplace);
    } catch {
      // ignore storage failure
    }
  }, [marketplace]);

  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, []);

  const fetchBootstrap = useCallback(async () => {
    setLoadingWorkspace(true);
    setLoadError(null);
    try {
      const resp = await authFetch('/api/bootstrap');
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Failed to load seller workspace');
      setWorkspace(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load workspace');
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFbUser(user);
      setAuthReady(true);
      if (user) {
        void fetchBootstrap();
      } else {
        setWorkspace(null);
      }
    });
    return () => unsub();
  }, [fetchBootstrap]);

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled or failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleInspectProduct = (product: ProductRecord) => {
    setEditTarget(product);
    setActiveTab('catalogue');
  };

  const handleAutoFixAllSafe = useCallback(async () => {
    if (!workspace) return;
    const targets = workspace.products.filter((p) => p.qualityStatus !== 'PASS');
    if (targets.length === 0) {
      pushToast('info', 'All SKUs Clean', 'Every listing in your catalogue already passes quality checks.');
      return;
    }
    setFixingAll(true);
    try {
      const resp = await authFetch('/api/products/bulk-update', {
        method: 'POST',
        body: JSON.stringify({
          ids: targets.map((t) => t.id),
          action: 'apply_safe_fixes',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Auto-fix failed');
      await fetchBootstrap();
      pushToast(
        'success',
        `Auto-Fixed ${data.updatedCount || 0} Listing(s)`,
        'Applied deterministic Flipkart quality & compliance fixes and saved version history.',
      );
    } catch (err) {
      pushToast('error', 'Auto-Fix Error', err instanceof Error ? err.message : 'Unable to run auto-fix');
    } finally {
      setFixingAll(false);
    }
  }, [workspace, fetchBootstrap, pushToast]);

  // Loading auth state
  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-sm text-slate-500">Initializing LISTING GENIUS AI...</div>
      </div>
    );
  }

  // Authoritative Seller Sign-In Screen
  if (!fbUser) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
        <header className="flex items-center justify-between gap-8 px-6 lg:px-10 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0">
            LISTING GENIUS AI
          </span>
          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => setDarkMode((d) => !d)}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Toggle theme"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center space-y-6 pr-0 lg:pr-6">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                  Flipkart &amp; Amazon India Listing Automation
                </p>
                <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50 leading-tight">
                  Create. Optimise. List. Dominate.
                </h1>
                <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                  Turn raw product photos and spreadsheets into compliant, high-converting Flipkart and Amazon.in catalogues with Seller Hub &amp; Seller Central flat-file mapping, AI vision extraction, and pre-export quality validation.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                {[
                  ['Flipkart & Amazon Template Mapping', 'Upload official Seller Hub or Amazon Seller Central flat-files and export XLSX, TSV, or UTF-8 CSV without inventing headers.'],
                  ['AI Vision & Dual-Channel SEO', 'Extract visually verifiable specs from photos, pack 250-byte Amazon backend keywords, and audit 6-factor SEO readiness.'],
                  ['One-Click Bulk Automation', 'Process CSV/Excel catalogues with ZIP SKU image matching and failed-row preservation.'],
                  ['Studio Image Processing', 'Pure white studio framing, marketplace aspect ratios, and broken image URL verification.'],
                ].map(([title, desc]) => (
                  <div key={title} className="space-y-1">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span>{title}</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{desc}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 flex flex-col justify-between space-y-6">
              <div className="space-y-2">
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50">Sign in to your Seller Workspace</h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Your product catalogue, listing versions, Flipkart templates, and competitor reports are persisted securely in PostgreSQL.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2 py-2">
                <img
                  src="/src/assets/images/product_makeup_sponges_1796918570054.jpg"
                  alt="Sample Makeup Sponge Product"
                  className="aspect-square rounded-lg border border-slate-200 dark:border-slate-800 object-contain bg-white p-1"
                />
                <img
                  src="/src/assets/images/product_spice_rack_1796918571234.jpg"
                  alt="Sample Spice Rack Product"
                  className="aspect-square rounded-lg border border-slate-200 dark:border-slate-800 object-contain bg-white p-1"
                />
                <img
                  src="/src/assets/images/product_usb_hub_1796918570942.jpg"
                  alt="Sample USB-C Hub Product"
                  className="aspect-square rounded-lg border border-slate-200 dark:border-slate-800 object-contain bg-white p-1"
                />
              </div>

              {authError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                  {authError}
                </div>
              )}

              <div className="space-y-3">
                <button
                  onClick={() => void handleSignIn()}
                  disabled={signingIn}
                  className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm transition-colors disabled:opacity-50"
                >
                  {signingIn ? 'Opening Google Sign-In...' : 'Continue with Google'}
                </button>
                <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
                  Pre-loaded with 6 real multi-category Flipkart sample SKUs so you can test SEO fixes and CSV/XLSX export immediately.
                </p>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];
  const groups: Array<'Core' | 'Intelligence' | 'Operations' | 'System'> = [
    'Core',
    'Intelligence',
    'Operations',
    'System',
  ];

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Collapsible Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-all duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        } ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
          {!sidebarCollapsed ? (
            <button
              onClick={() => setActiveTab('overview')}
              className="font-display text-sm font-extrabold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap truncate"
            >
              LISTING GENIUS AI
            </button>
          ) : (
            <button
              onClick={() => setActiveTab('overview')}
              className="font-display text-sm font-extrabold text-blue-600 mx-auto"
              title="LISTING GENIUS AI"
            >
              LG
            </button>
          )}
          <button
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="hidden lg:inline-flex p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Toggle sidebar"
          >
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {/* Global Marketplace Switcher */}
        <div className="px-2.5 pt-3 pb-1 shrink-0">
          {!sidebarCollapsed ? (
            <div className="space-y-1">
              <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Active Marketplace
              </div>
              <div className="grid grid-cols-2 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70">
                <button
                  type="button"
                  onClick={() => {
                    setMarketplace('flipkart');
                    pushToast('info', 'Flipkart India Mode', 'Using Flipkart category limits, Seller Hub schemas & fee slabs.');
                  }}
                  className={`py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    marketplace === 'flipkart'
                      ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Flipkart
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMarketplace('amazon');
                    pushToast('info', 'Amazon India Mode', 'Using 200-char titles, 5 bullets, 250B generic_keywords & Seller Central flat-files.');
                  }}
                  className={`py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    marketplace === 'amazon'
                      ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Amazon.in
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setMarketplace((m) => (m === 'flipkart' ? 'amazon' : 'flipkart'))}
              title={`Active: ${marketplace === 'amazon' ? 'Amazon India' : 'Flipkart India'} — Click to switch`}
              className={`w-full py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                marketplace === 'amazon'
                  ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                  : 'border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
              }`}
            >
              {marketplace === 'amazon' ? 'AMZ' : 'FK'}
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto py-2 px-2.5 space-y-4">
          {groups.map((grp) => (
            <div key={grp} className="space-y-0.5">
              {!sidebarCollapsed && (
                <div className="px-2.5 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                  {grp}
                </div>
              )}
              {NAV_ITEMS.filter((item) => item.group === grp).map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                const errorCount = workspace
                  ? workspace.products.filter((p) => p.qualityStatus === 'ERROR').length
                  : 0;
                const totalCount = workspace ? workspace.products.length : 0;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    title={sidebarCollapsed ? item.label : undefined}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors ${
                      active
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      {!sidebarCollapsed && <span className="truncate whitespace-nowrap">{item.label}</span>}
                    </span>
                    {!sidebarCollapsed && item.id === 'catalogue' && totalCount > 0 && (
                      <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                        {totalCount}
                      </span>
                    )}
                    {!sidebarCollapsed && item.id === 'quality_checker' && errorCount > 0 && (
                      <span className="text-[11px] font-mono font-semibold tabular-nums text-red-600 dark:text-red-400">
                        {errorCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 shrink-0">
          {!sidebarCollapsed ? (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {fbUser.displayName || fbUser.email?.split('@')[0]}
                </div>
                <div className="text-[11px] text-slate-500 truncate">{fbUser.email}</div>
              </div>
              <button
                onClick={() => void logOut()}
                className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                title="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              onClick={() => void logOut()}
              className="w-full flex justify-center p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, clean utility actions on right */}
        <header className="sticky top-0 z-30 h-14 px-4 lg:px-8 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 truncate">
              <span className="hidden sm:inline font-medium text-slate-700 dark:text-slate-300">
                {marketplace === 'amazon' ? 'Amazon.in' : 'Flipkart'}
              </span>
              <span className="hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activeNavMeta.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 text-xs text-slate-500 dark:text-slate-400 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 hover:text-slate-800 dark:hover:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700 transition-colors whitespace-nowrap shrink-0"
              title="Open Command Palette (Cmd+K / Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Quick jump...</span>
              <span className="font-mono text-[11px] text-slate-400 pl-1">⌘K</span>
            </button>

            <button
              onClick={() => setDarkMode((d) => !d)}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Toggle theme"
              title="Toggle Light / Dark Mode"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              onClick={() => setCopilotOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              AI Copilot
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 lg:p-8 max-w-[1440px] w-full mx-auto">
          {loadError && (
            <div className="mb-6 p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-4">
              <span>{loadError}</span>
              <button
                onClick={() => void fetchBootstrap()}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white"
              >
                Retry
              </button>
            </div>
          )}

          {loadingWorkspace && !workspace ? (
            <div className="space-y-4 py-8">
              <div className="h-8 w-64 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
              <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="h-24 bg-slate-200 dark:bg-slate-800 rounded-xl animate-pulse" />
                ))}
              </div>
              <div className="h-72 bg-slate-200 dark:bg-slate-800 rounded-xl animate-pulse" />
            </div>
          ) : workspace ? (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeTab === 'overview' && (
                  <OverviewView
                    products={workspace.products}
                    bulkJobs={workspace.bulkJobs}
                    activityLogs={workspace.activityLogs}
                    onNavigate={setActiveTab}
                    onInspectProduct={handleInspectProduct}
                    onAutoFixAll={handleAutoFixAllSafe}
                    fixingAll={fixingAll}
                  />
                )}
                {activeTab === 'generator' && (
                  <AiGeneratorView
                    marketplace={marketplace}
                    settings={workspace.user.settings}
                    onSaved={fetchBootstrap}
                    onNotify={pushToast}
                  />
                )}
                {activeTab === 'bulk' && (
                  <BulkCreatorView
                    bulkJobs={workspace.bulkJobs}
                    onBatchComplete={fetchBootstrap}
                    onNavigate={setActiveTab}
                  />
                )}
                {activeTab === 'catalogue' && (
                  <CatalogueView
                    products={workspace.products}
                    onRefresh={fetchBootstrap}
                    initialEditProduct={editTarget}
                    onClearInitialEdit={() => setEditTarget(null)}
                  />
                )}
                {activeTab === 'keywords' && (
                  <KeywordResearchView
                    marketplace={marketplace}
                    products={workspace.products}
                    onRefresh={fetchBootstrap}
                  />
                )}
                {activeTab === 'competitors' && (
                  <CompetitorIntelView
                    marketplace={marketplace}
                    products={workspace.products}
                    reports={workspace.competitorReports}
                    onRefresh={fetchBootstrap}
                  />
                )}
                {activeTab === 'image_studio' && (
                  <ImageStudioView
                    products={workspace.products}
                    settings={workspace.user.settings}
                    onProductsChanged={fetchBootstrap}
                  />
                )}
                {activeTab === 'seo_optimizer' && (
                  <SeoOptimizerView
                    marketplace={marketplace}
                    products={workspace.products}
                    competitorReports={workspace.competitorReports}
                    onRefresh={fetchBootstrap}
                    onNotify={pushToast}
                  />
                )}
                {activeTab === 'quality_checker' && (
                  <QualityCheckerView
                    marketplace={marketplace}
                    products={workspace.products}
                    onRefresh={fetchBootstrap}
                    onOpenEdit={handleInspectProduct}
                  />
                )}
                {activeTab === 'flipkart_export' && (
                  <FlipkartExportView
                    marketplace={marketplace}
                    products={workspace.products}
                    templates={workspace.templates}
                    onRefresh={fetchBootstrap}
                  />
                )}
                {activeTab === 'templates' && (
                  <TemplatesView
                    templates={workspace.templates}
                    onRefresh={fetchBootstrap}
                    onNavigate={setActiveTab}
                  />
                )}
                {activeTab === 'analytics' && (
                  <AnalyticsView
                    marketplace={marketplace}
                    products={workspace.products}
                    activityLogs={workspace.activityLogs}
                    aiUsage={workspace.aiUsage}
                  />
                )}
                {activeTab === 'integrations' && (
                  <IntegrationsView
                    marketplace={marketplace}
                    products={workspace.products}
                    integrationsStatus={workspace.integrationsStatus}
                    onNavigate={setActiveTab}
                    onInspectProduct={handleInspectProduct}
                  />
                )}
                {activeTab === 'settings' && (
                  <SettingsView
                    userEmail={workspace.user.email}
                    userRole={workspace.user.role}
                    settings={workspace.user.settings}
                    darkMode={darkMode}
                    onToggleDarkMode={() => setDarkMode((d) => !d)}
                    onSaved={fetchBootstrap}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          ) : null}
        </main>
      </div>

      {/* AI Listing Copilot Drawer */}
      {workspace && (
        <CopilotDrawer
          open={copilotOpen}
          onClose={() => setCopilotOpen(false)}
          products={workspace.products}
          onApplied={fetchBootstrap}
        />
      )}

      {/* Global Cmd+K Command Palette */}
      {workspace && (
        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          navItems={NAV_ITEMS}
          products={workspace.products}
          darkMode={darkMode}
          marketplace={marketplace}
          onNavigate={setActiveTab}
          onInspectProduct={handleInspectProduct}
          onOpenCopilot={() => setCopilotOpen(true)}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
          onToggleMarketplace={() => setMarketplace((m) => (m === 'flipkart' ? 'amazon' : 'flipkart'))}
          onRunAutoFixAll={() => void handleAutoFixAllSafe()}
        />
      )}

      {/* Global Toast Notifications */}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
