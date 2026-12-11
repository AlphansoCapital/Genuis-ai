import { useState } from 'react';
import { Check, MessageSquare, Send, Sparkles, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { ProductRecord } from '../types/app.ts';

interface CopilotMessage {
  role: 'user' | 'assistant';
  text: string;
  proposal?: {
    changeSummary?: string;
    proposedSeoTitle?: string;
    proposedDescription?: string;
    proposedKeyFeatures?: string[];
    proposedGenericName?: string;
    proposedPackageContents?: string;
    applied?: boolean;
  };
}

interface CopilotDrawerProps {
  open: boolean;
  onClose: () => void;
  products: ProductRecord[];
  onApplied: () => Promise<void>;
}

export function CopilotDrawer({ open, onClose, products, onApplied }: CopilotDrawerProps) {
  const [selectedProductId, setSelectedProductId] = useState<string>(
    products[0] ? String(products[0].id) : '',
  );
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<CopilotMessage[]>([
    {
      role: 'assistant',
      text: 'Hi! Select any catalogue SKU above and ask me to audit compliance, shorten a title under Flipkart limits, remove policy risks, or propose controlled edits you can apply in one click.',
    },
  ]);

  if (!open) return null;

  const selectedProduct = products.find((p) => String(p.id) === selectedProductId) || products[0] || null;

  const handleSend = async (customPrompt?: string) => {
    const text = (customPrompt ?? input).trim();
    if (!text || sending) return;
    setInput('');
    const nextHistory = [...messages, { role: 'user' as const, text }];
    setMessages(nextHistory);
    setSending(true);

    try {
      const resp = await authFetch('/api/ai/copilot', {
        method: 'POST',
        body: JSON.stringify({
          message: text,
          productId: selectedProduct?.id || null,
          history: nextHistory.map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Copilot failed');
      const cop = data.copilot;
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: cop.reply || 'Here is my recommendation.',
          proposal: cop.hasProposedChanges
            ? {
                changeSummary: cop.changeSummary || 'Controlled edit from AI Listing Copilot',
                proposedSeoTitle: cop.proposedSeoTitle || undefined,
                proposedDescription: cop.proposedDescription || undefined,
                proposedKeyFeatures:
                  Array.isArray(cop.proposedKeyFeatures) && cop.proposedKeyFeatures.length > 0
                    ? cop.proposedKeyFeatures
                    : undefined,
                proposedGenericName: cop.proposedGenericName || undefined,
                proposedPackageContents: cop.proposedPackageContents || undefined,
              }
            : undefined,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Unable to reach AI Copilot right now.',
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleApplyProposal = async (msgIndex: number) => {
    const msg = messages[msgIndex];
    if (!msg?.proposal || !selectedProduct) return;
    const patch: Record<string, unknown> = {
      changeSummary: msg.proposal.changeSummary || 'Applied AI Listing Copilot edit',
    };
    if (msg.proposal.proposedSeoTitle) patch.seoTitle = msg.proposal.proposedSeoTitle;
    if (msg.proposal.proposedDescription) patch.description = msg.proposal.proposedDescription;
    if (msg.proposal.proposedKeyFeatures) patch.keyFeatures = msg.proposal.proposedKeyFeatures;
    if (msg.proposal.proposedGenericName) patch.genericName = msg.proposal.proposedGenericName;
    if (msg.proposal.proposedPackageContents) patch.packageContents = msg.proposal.proposedPackageContents;

    const resp = await authFetch(`/api/products/${selectedProduct.id}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
    if (resp.ok) {
      await onApplied();
      setMessages((prev) =>
        prev.map((m, idx) =>
          idx === msgIndex && m.proposal ? { ...m, proposal: { ...m.proposal, applied: true } } : m,
        ),
      );
    }
  };

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">AI Listing Copilot</h2>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          aria-label="Close Copilot"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Selected Product Context */}
      <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-2">
        <label className="block text-[11px] font-medium text-slate-500">Active Product Context</label>
        <select
          value={selectedProduct ? String(selectedProduct.id) : ''}
          onChange={(e) => setSelectedProductId(e.target.value)}
          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
        >
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.sku} ({p.qualityStatus}) — {p.productName.slice(0, 34)}
            </option>
          ))}
        </select>
        <div className="flex flex-wrap gap-1.5">
          {[
            'Fix policy & compliance issues',
            'Shorten title cleanly under 115 chars',
            'Upgrade bullet highlights',
          ].map((prompt) => (
            <button
              key={prompt}
              onClick={() => void handleSend(prompt)}
              disabled={sending}
              className="text-[11px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-blue-500 transition-colors"
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {messages.map((m, idx) => (
          <div key={idx} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
            <div
              className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                m.role === 'user'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
              }`}
            >
              {m.text}
            </div>

            {m.proposal && (
              <div className="mt-2 w-full rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/30 p-3.5 space-y-2 text-xs">
                <div className="font-semibold text-blue-800 dark:text-blue-300">
                  Proposed Edit — {selectedProduct?.sku}
                </div>
                {m.proposal.proposedSeoTitle && (
                  <div>
                    <span className="text-[11px] text-slate-500">Title: </span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {m.proposal.proposedSeoTitle}
                    </span>
                  </div>
                )}
                {m.proposal.proposedDescription && (
                  <div className="text-slate-700 dark:text-slate-300 line-clamp-3">
                    <span className="text-[11px] text-slate-500">Description: </span>
                    {m.proposal.proposedDescription}
                  </div>
                )}
                {m.proposal.proposedKeyFeatures && (
                  <div className="text-slate-700 dark:text-slate-300">
                    <span className="text-[11px] text-slate-500">
                      Features ({m.proposal.proposedKeyFeatures.length}):{' '}
                    </span>
                    {m.proposal.proposedKeyFeatures[0]}...
                  </div>
                )}
                <button
                  onClick={() => void handleApplyProposal(idx)}
                  disabled={m.proposal.applied}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:bg-emerald-600 transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  {m.proposal.applied ? 'Applied & Version Saved' : 'Apply Controlled Edit'}
                </button>
              </div>
            )}
          </div>
        ))}
        {sending && (
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <MessageSquare className="w-3.5 h-3.5 animate-pulse" />
            Analyzing listing...
          </div>
        )}
      </div>

      {/* Input */}
      <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void handleSend()}
          placeholder="Ask Copilot to edit or audit this SKU..."
          className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        />
        <button
          onClick={() => void handleSend()}
          disabled={sending || !input.trim()}
          className="p-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40"
          aria-label="Send message"
        >
          <Send className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
