import { useState } from 'react';
import { Check, Moon, Save, Sun } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type { UserSettingsRecord } from '../../db/schema.ts';

interface SettingsViewProps {
  userEmail: string;
  userRole: string;
  settings: UserSettingsRecord;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onSaved: () => Promise<void>;
}

export function SettingsView({
  userEmail,
  userRole,
  settings,
  darkMode,
  onToggleDarkMode,
  onSaved,
}: SettingsViewProps) {
  const [defaultBrand, setDefaultBrand] = useState(settings.defaultBrand || '');
  const [defaultManufacturer, setDefaultManufacturer] = useState(settings.defaultManufacturer || '');
  const [defaultCountryOfOrigin, setDefaultCountryOfOrigin] = useState(
    settings.defaultCountryOfOrigin || 'India',
  );
  const [minWidth, setMinWidth] = useState(settings.imageGuidelines?.minWidth || 500);
  const [minHeight, setMinHeight] = useState(settings.imageGuidelines?.minHeight || 500);
  const [maxFileSizeKb, setMaxFileSizeKb] = useState(settings.imageGuidelines?.maxFileSizeKb || 5120);
  const [requireWhiteBackground, setRequireWhiteBackground] = useState(
    settings.imageGuidelines?.requireWhiteBackground ?? true,
  );
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    setSavedToast(false);
    try {
      const resp = await authFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          defaultBrand,
          defaultManufacturer,
          defaultCountryOfOrigin,
          imageGuidelines: {
            minWidth: Number(minWidth) || 500,
            minHeight: Number(minHeight) || 500,
            maxFileSizeKb: Number(maxFileSizeKb) || 5120,
            requireWhiteBackground,
            allowedRatios: ['1:1', '4:5', '3:4'],
          },
        }),
      });
      if (resp.ok) {
        await onSaved();
        setSavedToast(true);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Workspace Settings
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Configure default Legal Metrology seller details, marketplace image guidelines, and display preferences.
        </p>
      </div>

      {/* Account & Theme */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">{userEmail}</div>
          <div className="text-xs text-slate-500 mt-0.5">
            Role: {userRole} · Authenticated via Google Sign-In · Cloud SQL PostgreSQL persistence active
          </div>
        </div>
        <button
          onClick={onToggleDarkMode}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          {darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        </button>
      </div>

      {/* Seller Defaults */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Default Seller & Legal Metrology Details
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Default Brand Name
            </label>
            <input
              value={defaultBrand}
              onChange={(e) => setDefaultBrand(e.target.value)}
              placeholder="Pre-filled in AI Generator & Bulk imports"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Default Country of Origin
            </label>
            <input
              value={defaultCountryOfOrigin}
              onChange={(e) => setDefaultCountryOfOrigin(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Default Manufacturer / Packer Name & Address
            </label>
            <input
              value={defaultManufacturer}
              onChange={(e) => setDefaultManufacturer(e.target.value)}
              placeholder="Company Name, Street Address, City, State, PIN Code"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>
      </div>

      {/* Configurable Image Guidelines */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Configurable Marketplace Image Guidelines
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Minimum Width (px)
            </label>
            <input
              type="number"
              value={minWidth}
              onChange={(e) => setMinWidth(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Minimum Height (px)
            </label>
            <input
              type="number"
              value={minHeight}
              onChange={(e) => setMinHeight(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Max Image Size (KB)
            </label>
            <input
              type="number"
              value={maxFileSizeKb}
              onChange={(e) => setMaxFileSizeKb(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={requireWhiteBackground}
            onChange={(e) => setRequireWhiteBackground(e.target.checked)}
            className="w-4 h-4 accent-blue-600 rounded"
          />
          Enforce pure white (#FFFFFF) primary product studio background check in Image Studio
        </label>
      </div>

      <div className="flex items-center gap-3">
        <button
          onClick={() => void handleSave()}
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          {saving ? 'Saving...' : 'Save Workspace Settings'}
        </button>
        {savedToast && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <Check className="w-4 h-4" /> Settings saved
          </span>
        )}
      </div>
    </div>
  );
}
