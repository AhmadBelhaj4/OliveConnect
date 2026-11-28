import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from '../lib/utils';
import type { SelectOption } from './SearchableSelect';

interface SearchableMultiSelectProps {
  options: SelectOption[];
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  max?: number;
  isLoading?: boolean;
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
}

const MAX_RENDERED = 100;

function normalizeText(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function SearchableMultiSelect({
  options,
  value,
  onChange,
  placeholder = 'Rechercher et sélectionner…',
  max,
  isLoading = false,
  disabled = false,
  id,
  'aria-label': ariaLabel,
}: SearchableMultiSelectProps) {
  const generatedId = useId();
  const listboxId = `${id ?? generatedId}-listbox`;
  const triggerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 });

  const optionMap = useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);

  const filtered = useMemo(() => {
    const q = normalizeText(query.trim());
    if (!q) return options;
    return options.filter((o) => normalizeText(`${o.label} ${o.description ?? ''}`).includes(q));
  }, [options, query]);

  const visible = useMemo(() => filtered.slice(0, MAX_RENDERED), [filtered]);
  const atLimit = max !== undefined && value.length >= max;

  const updatePos = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    setPos({ top: rect.bottom + 4, left: rect.left, width: rect.width });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePos();
    window.addEventListener('scroll', updatePos, true);
    window.addEventListener('resize', updatePos);
    return () => {
      window.removeEventListener('scroll', updatePos, true);
      window.removeEventListener('resize', updatePos);
    };
  }, [open, updatePos]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        (!dropdownRef.current || !dropdownRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  const toggleValue = (opt: SelectOption) => {
    if (opt.disabled) return;
    if (value.includes(opt.value)) {
      onChange(value.filter((v) => v !== opt.value));
    } else if (!atLimit) {
      onChange([...value, opt.value]);
    }
  };

  const selectAllFiltered = () => {
    const next = [...value];
    for (const opt of filtered) {
      if (opt.disabled || next.includes(opt.value)) continue;
      if (max !== undefined && next.length >= max) break;
      next.push(opt.value);
    }
    onChange(next);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (e.key === 'Escape') {
      setOpen(false);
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
      if (target) toggleValue(target);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div className="relative w-full space-y-1.5">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((v) => {
            const opt = optionMap.get(v);
            return (
              <span
                key={v}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-olive-600/15 text-olive-900 text-xs font-medium"
              >
                <span>{opt?.label ?? v}</span>
                {opt?.badge && (
                  <span className="px-1 rounded text-[10px] font-bold bg-red-100 text-red-700">{opt.badge}</span>
                )}
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => onChange(value.filter((x) => x !== v))}
                    aria-label={`Retirer ${opt?.label ?? v}`}
                    className="p-0.5 rounded hover:bg-olive-900/15 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}

      <div
        ref={triggerRef}
        className={cn(
          'flex items-center gap-1.5 min-h-10 px-3 rounded-lg glass-strong text-sm text-olive-900',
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
          value={query}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className="w-full min-w-0 bg-transparent outline-none text-sm text-olive-900 placeholder:text-olive-700/60"
        />
        {max !== undefined && (
          <span className={cn('text-[11px] tabnum shrink-0', atLimit ? 'text-[#b45309] font-semibold' : 'text-olive-700/70')}>
            {value.length} / {max}
          </span>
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

      {open &&
        createPortal(
          <div
            ref={dropdownRef}
            id={listboxId}
            role="listbox"
            aria-multiselectable="true"
            style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width, zIndex: 35 }}
            className="max-h-60 overflow-y-auto rounded-xl bg-white/95 backdrop-blur-md border border-olive-900/15 shadow-xl py-1"
          >
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-olive-900/10 text-[11px]">
              <button
                type="button"
                onClick={selectAllFiltered}
                className="text-olive-700 hover:text-olive-900 font-semibold cursor-pointer"
              >
                Tout sélectionner (filtrés)
              </button>
              {value.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="text-[#b33a3a] hover:underline font-medium cursor-pointer"
                >
                  Effacer
                </button>
              )}
            </div>

            {isLoading ? (
              <div className="px-3 py-2.5 text-xs text-olive-700/70">Chargement…</div>
            ) : visible.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-olive-700/70">Aucun résultat</div>
            ) : (
              <>
                {visible.map((opt, idx) => {
                  const isSelected = value.includes(opt.value);
                  const isBlocked = Boolean(opt.disabled) || (!isSelected && atLimit);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={isBlocked}
                      onClick={() => toggleValue(opt)}
                      className={cn(
                        'w-full text-left px-3 py-2 min-h-10 flex items-center justify-between gap-2 text-xs transition-colors',
                        isBlocked
                          ? 'opacity-50 cursor-not-allowed'
                          : idx === activeIndex
                            ? 'bg-olive-600/15 text-olive-900 cursor-pointer'
                            : 'hover:bg-olive-600/10 text-olive-900 cursor-pointer',
                        isSelected && 'bg-olive-600/10 font-medium',
                      )}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={cn(
                            'h-4 w-4 rounded border grid place-items-center shrink-0',
                            isSelected ? 'bg-olive-600 border-olive-600 text-white' : 'border-olive-900/25',
                          )}
                        >
                          {isSelected && <Check className="h-3 w-3" />}
                        </span>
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
                      </div>
                      {opt.hint && <span className="text-[10px] text-[#b45309] shrink-0">{opt.hint}</span>}
                    </button>
                  );
                })}
                {filtered.length > MAX_RENDERED && (
                  <div className="px-3 py-1.5 text-[11px] text-olive-700/75 border-t border-olive-900/10">
                    Affinez la recherche ({filtered.length - MAX_RENDERED} autres)
                  </div>
                )}
              </>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
