import { useState } from 'react';
import { FileSpreadsheet, Plus, Trash2 } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { FLIPKART_CATEGORIES, getCategorySchema } from '../../shared/categories.ts';
import { autoMapTemplateHeaders } from '../../shared/flipkartExport.ts';
import type { NavSectionId, TemplateRecord } from '../../types/app.ts';

interface TemplatesViewProps {
  templates: TemplateRecord[];
  onRefresh: () => Promise<void>;
  onNavigate: (tab: NavSectionId) => void;
}

export function TemplatesView({ templates, onRefresh, onNavigate }: TemplatesViewProps) {
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState(FLIPKART_CATEGORIES[0].id);
  const [titlePattern, setTitlePattern] = useState('{Brand} {ProductName} ({Colour}, Pack of {PackQuantity})');
  const [inspectCategoryId, setInspectCategoryId] = useState(FLIPKART_CATEGORIES[0].id);
  const [saving, setSaving] = useState(false);

  const inspectedSchema = getCategorySchema(inspectCategoryId);

  const handleCreate = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      const schema = getCategorySchema(categoryId);
      const resp = await authFetch('/api/templates', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          templateType: 'listing_structure',
          categoryId,
          headersJson: schema.starterTemplateHeaders,
          mappingJson: autoMapTemplateHeaders(schema.starterTemplateHeaders, categoryId),
          structureJson: { titlePattern, featureCount: 6 },
        }),
      });
      if (resp.ok) {
        setName('');
        await onRefresh();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    const resp = await authFetch(`/api/templates/${id}`, { method: 'DELETE' });
    if (resp.ok) await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Listing Templates & Category Attribute Engine
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Manage reusable listing structures, saved Flipkart Seller Hub template mappings, and dynamic category schemas.
          </p>
        </div>
        <button
          onClick={() => onNavigate('flipkart_export')}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
        >
          <FileSpreadsheet className="w-4 h-4" />
          Upload Official Flipkart Sheet
        </button>
      </div>

      {/* Create Reusable Structure Template */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Create Reusable Listing Structure Template
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-500 mb-1">Template Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Beauty Combo High-Conversion"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-500 mb-1">Category</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {FLIPKART_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-500 mb-1">Title Pattern Formula</label>
            <input
              value={titlePattern}
              onChange={(e) => setTitlePattern(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="md:col-span-2">
            <button
              onClick={() => void handleCreate()}
              disabled={saving || !name.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-40"
            >
              <Plus className="w-4 h-4" />
              Save
            </button>
          </div>
        </div>
      </div>

      {/* Saved Templates Library */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Saved Templates ({templates.length})
        </h2>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {templates.map((tpl) => (
            <div key={tpl.id} className="py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">{tpl.name}</div>
                <div className="text-slate-500 mt-0.5 font-mono">
                  {getCategorySchema(tpl.categoryId).name} · {tpl.templateType.replace(/_/g, ' ')} ·{' '}
                  {tpl.headersJson?.length || 0} columns
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => onNavigate('flipkart_export')}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Use in Export
                </button>
                <button
                  onClick={() => void handleDelete(tpl.id)}
                  className="p-1.5 text-slate-400 hover:text-red-600"
                  title="Delete template"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Dynamic Category Attribute Schema Explorer */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Configurable Flipkart Category Attribute Schema
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Mandatory vs. optional rules, allowed enum values, and title length limits across all supported verticals.
            </p>
          </div>
          <select
            value={inspectCategoryId}
            onChange={(e) => setInspectCategoryId(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            {FLIPKART_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="text-xs text-slate-500 font-mono">
          Vertical: {inspectedSchema.vertical} · Max Title: {inspectedSchema.titleCharLimit} chars · Features:{' '}
          {inspectedSchema.minFeatures}–{inspectedSchema.maxFeatures} · Description:{' '}
          {inspectedSchema.descriptionMinChars}–{inspectedSchema.descriptionMaxChars} chars
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 pr-4 font-medium">Attribute</th>
                <th className="py-2 pr-4 font-medium">Requirement</th>
                <th className="py-2 pr-4 font-medium">Format / Type</th>
                <th className="py-2 pr-4 font-medium">Allowed / Recommended Values</th>
                <th className="py-2 font-medium">Seller Hub Header Aliases</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {inspectedSchema.attributes.map((attr) => (
                <tr key={attr.key}>
                  <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100">{attr.label}</td>
                  <td className="py-2.5 pr-4">
                    <span
                      className={
                        attr.mandatory
                          ? 'font-semibold text-red-600 dark:text-red-400'
                          : 'text-slate-500'
                      }
                    >
                      {attr.mandatory ? 'Mandatory' : 'Optional'}
                    </span>
                  </td>
                  <td className="py-2.5 pr-4 font-mono text-slate-500">{attr.dataType}</td>
                  <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-400">
                    {(attr.allowedValues || attr.recommendedValues || [attr.formatHint || 'Free text']).join(', ')}
                  </td>
                  <td className="py-2.5 font-mono text-slate-500">
                    {attr.flipkartHeaderAliases.join(' / ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
