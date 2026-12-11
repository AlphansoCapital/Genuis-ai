import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CornerDownLeft,
  MessageSquare,
  Moon,
  Package,
  Search,
  Sparkles,
  Sun,
  Wrench,
  X,
} from 'lucide-react';
import type { NavSectionId, ProductRecord } from '../types/app.ts';
import type { MarketplaceId } from '../shared/marketplace.ts';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  navItems: Array<{ id: NavSectionId; label: string; group: string }>;
  products: ProductRecord[];
  darkMode: boolean;
  marketplace: MarketplaceId;
  onNavigate: (tab: NavSectionId) => void;
  onInspectProduct: (product: ProductRecord) => void;
  onOpenCopilot: () => void;
  onToggleDarkMode: () => void;
  onToggleMarketplace: () => void;
  onRunAutoFixAll: () => void;
}

interface PaletteRow {
  id: string;
  section: 'Quick Actions' | 'Workspaces' | 'Catalogue SKUs';
  title: string;
  subtitle: string;
  meta?: string;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
  navItems,
  products,
  darkMode,
  marketplace,
  onNavigate,
  onInspectProduct,
  onOpenCopilot,
  onToggleDarkMode,
  onToggleMarketplace,
  onRunAutoFixAll,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const rows = useMemo<PaletteRow[]>(() => {
    const q = query.trim().toLowerCase();

    const quickActions: PaletteRow[] = [
      {
        id: 'act-marketplace',
        section: 'Quick Actions',
        title: marketplace === 'flipkart' ? 'Switch Workspace to Amazon India (amazon.in)' : 'Switch Workspace to Flipkart India',
        subtitle:
          marketplace === 'flipkart'
            ? 'Enable 200-char titles, 5 About-this-item bullets, 250-byte generic_keywords & Seller Central flat-files'
            : 'Enable Flipkart category title limits, Seller Hub schemas & Flipkart fee calculator',
        onSelect: () => {
          onToggleMarketplace();
          onClose();
        },
      },
      {
        id: 'act-new-listing',
        section: 'Quick Actions',
        title: `Create New ${marketplace === 'amazon' ? 'Amazon' : 'Flipkart'} AI Listing`,
        subtitle: 'Open Vision + SEO listing generator',
        onSelect: () => {
          onNavigate('generator');
          onClose();
        },
      },
      {
        id: 'act-auto-fix',
        section: 'Quick Actions',
        title: 'Auto-Fix All Safe Catalogue Issues',
        subtitle: 'Apply deterministic quality fixes to SKUs with warnings or errors',
        onSelect: () => {
          onRunAutoFixAll();
          onClose();
        },
      },
      {
        id: 'act-copilot',
        section: 'Quick Actions',
        title: 'Open AI Listing Copilot',
        subtitle: 'Chat and apply controlled edits to any SKU',
        onSelect: () => {
          onOpenCopilot();
          onClose();
        },
      },
      {
        id: 'act-export',
        section: 'Quick Actions',
        title: marketplace === 'amazon' ? 'Export Amazon Seller Central Flat-File' : 'Export Flipkart Ready Sheet',
        subtitle:
          marketplace === 'amazon'
            ? 'Jump to Amazon XLSX / TSV / CSV flat-file mapping & export'
            : 'Jump to Flipkart CSV / XLSX template mapping & export',
        onSelect: () => {
          onNavigate('flipkart_export');
          onClose();
        },
      },
      {
        id: 'act-theme',
        section: 'Quick Actions',
        title: darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        subtitle: 'Toggle dashboard appearance',
        onSelect: () => {
          onToggleDarkMode();
          onClose();
        },
      },
    ];

    const workspaceRows: PaletteRow[] = navItems.map((n) => ({
      id: `nav-${n.id}`,
      section: 'Workspaces',
      title: n.label,
      subtitle: `${n.group} workspace`,
      onSelect: () => {
        onNavigate(n.id);
        onClose();
      },
    }));

    const skuRows: PaletteRow[] = products.map((p) => ({
      id: `sku-${p.id}`,
      section: 'Catalogue SKUs',
      title: `${p.sku} — ${p.productName}`,
      subtitle: `${p.brand || 'Unbranded'} · ${p.seoTitle || 'Draft listing'}`,
      meta: `SEO ${p.seoScore} · ${p.qualityStatus}`,
      onSelect: () => {
        onInspectProduct(p);
        onClose();
      },
    }));

    const all = [...quickActions, ...skuRows, ...workspaceRows];
    if (!q) {
      return [...quickActions, ...skuRows.slice(0, 6), ...workspaceRows.slice(0, 6)];
    }
    return all
      .filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.subtitle.toLowerCase().includes(q) ||
          (r.meta || '').toLowerCase().includes(q),
      )
      .slice(0, 14);
  }, [
    query,
    navItems,
    products,
    darkMode,
    marketplace,
    onNavigate,
    onInspectProduct,
    onOpenCopilot,
    onToggleDarkMode,
    onToggleMarketplace,
    onRunAutoFixAll,
    onClose,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (rows.length > 0 ? (prev + 1) % rows.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (rows.length > 0 ? (prev - 1 + rows.length) % rows.length : 0));
      } else if (e.key === 'Enter' && rows[activeIndex]) {
        e.preventDefault();
        rows[activeIndex].onSelect();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, rows, activeIndex, onClose]);

  if (!open) return null;

  const sections: Array<PaletteRow['section']> = ['Quick Actions', 'Catalogue SKUs', 'Workspaces'];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-slate-950/55 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search SKUs, workspaces, or run an instant action..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            aria-label="Close command palette"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[58vh] overflow-y-auto py-2">
          {rows.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              No matching SKUs, workspaces, or commands for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            sections.map((sec) => {
              const items = rows.filter((r) => r.section === sec);
              if (items.length === 0) return null;
              return (
                <div key={sec} className="mb-2 last:mb-0">
                  <div className="px-4 py-1.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                    {sec}
                  </div>
                  {items.map((item) => {
                    const globalIdx = rows.indexOf(item);
                    const isSelected = globalIdx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setActiveIndex(globalIdx)}
                        onClick={item.onSelect}
                        className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                          isSelected
                            ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-200'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {item.id === 'act-new-listing' ? (
                            <Sparkles className="w-4 h-4 shrink-0 text-blue-600 dark:text-blue-400" />
                          ) : item.id === 'act-auto-fix' ? (
                            <Wrench className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                          ) : item.id === 'act-copilot' ? (
                            <MessageSquare className="w-4 h-4 shrink-0" />
                          ) : item.id === 'act-theme' ? (
                            darkMode ? (
                              <Sun className="w-4 h-4 shrink-0" />
                            ) : (
                              <Moon className="w-4 h-4 shrink-0" />
                            )
                          ) : item.section === 'Catalogue SKUs' ? (
                            <Package className="w-4 h-4 shrink-0 text-slate-400" />
                          ) : (
                            <ArrowRight className="w-4 h-4 shrink-0 text-slate-400" />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">{item.title}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {item.subtitle}
                            </div>
                          </div>
                        </div>
                        {item.meta && (
                          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                            {item.meta}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex items-center justify-between text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span className="inline-flex items-center gap-1">
              <CornerDownLeft className="w-3 h-3" /> Open
            </span>
            <span>Esc Close</span>
          </div>
          <span className="font-mono">⌘K / Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
