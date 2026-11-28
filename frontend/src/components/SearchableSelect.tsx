import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { cn } from '../lib/utils';

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
  disabled?: boolean;
  hint?: string;
}

interface SearchableSelectProps {
  options: SelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  isLoading?: boolean;
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
  allowClear?: boolean;
}

const MAX_RENDERED = 100;

function normalizeText(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = 'Rechercher…',
  isLoading = false,
  disabled = false,
  id,
  'aria-label': ariaLabel,
  allowClear = false,
}: SearchableSelectProps) {
  const generatedId = useId();
  const listboxId = `${id ?? generatedId}-listbox`;
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const selected = useMemo(() => options.find((o) => o.value === value) ?? null, [options, value]);

  const filtered = useMemo(() => {
    const q = normalizeText(query.trim());
    if (!q) return options;
    return options.filter((o) => normalizeText(`${o.label} ${o.description ?? ''}`).includes(q));
  }, [options, query]);

  const visible = useMemo(() => filtered.slice(0, MAX_RENDERED), [filtered]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  const selectOption = (opt: SelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    setQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      else setActiveIndex((i) => Math.min(visible.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && open) {
      e.preventDefault();
      const target = visible[activeIndex];
      if (target && !target.disabled) selectOption(target);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div
        className={cn(
          'flex items-center gap-1.5 min-h-10 px-3 rounded-lg glass-strong text-sm text-olive-900 transition-colors',
          disabled && 'opacity-50 pointer-events-none',
        )}
      >
        <Search className="h-3.5 w-3.5 text-olive-700/60 shrink-0" />
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-label={ariaLabel}
          disabled={disabled}
          value={open ? query : (selected?.label ?? '')}
          placeholder={selected ? selected.label : placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className="w-full min-w-0 bg-transparent outline-none text-sm text-olive-900 placeholder:text-olive-700/60"
        />
        {allowClear && value && !disabled && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
              setQuery('');
            }}
            aria-label="Effacer la sélection"
            className="p-1 rounded hover:bg-olive-900/10 text-olive-700 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setOpen((o) => !o)}
          className="p-1 text-olive-700/70 cursor-pointer"
          aria-label="Ouvrir la liste"
        >
          <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
        </button>
      </div>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 mt-1 z-30 max-h-60 overflow-y-auto rounded-xl bg-white/95 backdrop-blur-md border border-olive-900/15 shadow-lg py-1"
        >
          {isLoading ? (
            <div className="px-3 py-2.5 text-xs text-olive-700/70">Chargement…</div>
          ) : visible.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-olive-700/70">Aucun résultat</div>
          ) : (
            <>
              {visible.map((opt, idx) => (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={opt.value === value}
                  disabled={opt.disabled}
                  onClick={() => selectOption(opt)}
                  className={cn(
                    'w-full text-left px-3 py-2 min-h-10 flex items-center justify-between gap-2 text-xs transition-colors',
                    opt.disabled
                      ? 'opacity-50 cursor-not-allowed bg-olive-900/5'
                      : idx === activeIndex
                        ? 'bg-olive-600/15 text-olive-900 cursor-pointer'
                        : 'hover:bg-olive-600/10 text-olive-900 cursor-pointer',
                    opt.value === value && 'font-semibold bg-olive-600/10',
                  )}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="truncate">{opt.label}</span>
                      {opt.badge && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-700">
                          {opt.badge}
                        </span>
                      )}
                    </div>
                    {opt.description && (
                      <div className="text-[11px] text-olive-700/75 truncate tabnum">{opt.description}</div>
                    )}
                  </div>
                  {opt.hint && (
                    <span className="text-[10px] text-[#b45309] shrink-0 font-medium">{opt.hint}</span>
                  )}
                </button>
              ))}
              {filtered.length > MAX_RENDERED && (
                <div className="px-3 py-1.5 text-[11px] text-olive-700/75 border-t border-olive-900/10">
                  Affinez la recherche ({filtered.length - MAX_RENDERED} autres)
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
