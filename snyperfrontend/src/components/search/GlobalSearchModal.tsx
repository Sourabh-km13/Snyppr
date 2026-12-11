import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, FileText, ArrowRight, X } from 'lucide-react';
import { useUIStore } from '../../state/useUIStore';
import { searchPages } from './searchPages';

export const GlobalSearchModal: React.FC = () => {
  const { globalSearchOpen, setGlobalSearchOpen } = useUIStore();
  const [query, setQuery] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGlobalSearchOpen(false);
    };
    if (globalSearchOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [globalSearchOpen, setGlobalSearchOpen]);

  const q = query.trim();

  const matches = searchPages(q);

  if (!globalSearchOpen) return null;

  const handleSelect = (path: string) => {
    navigate(path);
    setGlobalSearchOpen(false);
    setQuery('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 bg-black/70 backdrop-blur-md animate-fade-in">
      <div className="w-full max-w-2xl bg-[var(--bg-surface-glass)] backdrop-blur-2xl border border-[var(--border-glass)] rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
        {/* Search Input Bar */}
        <div className="flex items-center px-5 py-4 border-b border-[var(--border-subtle)] gap-3">
          <Search className="w-5 h-5 text-[var(--brand-primary)]" />
          <input
            type="text"
            placeholder="Search pages..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
            className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none"
          />
          <button
            onClick={() => setGlobalSearchOpen(false)}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results Container */}
        <div className="p-4 overflow-y-auto space-y-4">
          {q.length < 2 ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)] space-y-2">
              <p>Type at least 2 characters to find a page.</p>
            </div>
          ) : (
            <>
              {matches.length > 0 && (
                <div>
                  <p className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-2 px-2">
                    Pages
                  </p>
                  <div className="space-y-1">
                    {matches.map((p) => (
                      <button
                        key={p.path}
                        onClick={() => handleSelect(p.path)}
                        className="w-full flex items-center justify-between p-3 rounded-2xl hover:bg-[var(--bg-secondary)] text-left transition-colors group"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-xl bg-[var(--brand-glow)] text-[var(--brand-primary)] flex items-center justify-center flex-shrink-0">
                            <FileText className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[var(--text-primary)] truncate">{p.label}</p>
                          </div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--brand-primary)] transition-colors flex-shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {matches.length === 0 && (
                <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                  No matches found for "{query}".
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
