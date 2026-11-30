import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, Inbox, MapPin, Search, X } from 'lucide-react';
import { ApiClientError, apiFetch } from '../../api/http';
import { GlassCard } from '../../components/GlassCard';
import { StatusBadge } from '../../components/StatusBadge';
import { harvestStatusStyles } from '../_shared/statusStyles';
import { cn } from '../../lib/utils';
import type { HarvestRequestResponse, HarvestStatus, HarvestType, OrchardResponse, PageResponse } from '../../types/contract';

const FILTERS: { value: HarvestStatus | ''; label: string }[] = [
  { value: 'SUBMITTED', label: 'À traiter' },
  { value: 'APPROVED', label: 'Approuvées' },
  { value: 'SCHEDULED', label: 'Planifiées' },
  { value: 'IN_PROGRESS', label: 'En cours' },
  { value: 'COMPLETED', label: 'Terminées' },
  { value: '', label: 'Toutes' },
];

type SortOption =
  | 'preferredDate_asc'
  | 'preferredDate_desc'
  | 'requestedAt_desc'
  | 'requestedAt_asc'
  | 'priority_urgent'
  | 'priority_planned'
  | 'mass_desc'
  | 'mass_asc';

export function CollectionRequestsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [statusFilter, setStatusFilter] = useState<HarvestStatus | ''>('SUBMITTED');
  const [sortBy, setSortBy] = useState<SortOption>('preferredDate_asc');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | HarvestType>('ALL');
  const [searchOrchard, setSearchOrchard] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [minMass, setMinMass] = useState('');
  const [maxMass, setMaxMass] = useState('');
  const [page, setPage] = useState(0);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [locatingId, setLocatingId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['collection-requests', statusFilter],
    queryFn: () => {
      const params = new URLSearchParams({ size: '200' });
      if (statusFilter) params.set('status', statusFilter);
      return apiFetch<PageResponse<HarvestRequestResponse>>(`/harvest-requests?${params.toString()}`);
    },
  });

  const filteredAndSorted = useMemo(() => {
    const raw = query.data?.content ?? [];
    const q = searchOrchard.trim().toLowerCase();
    const minKg = minMass !== '' ? Number(minMass) : null;
    const maxKg = maxMass !== '' ? Number(maxMass) : null;

    const filtered = raw.filter((r) => {
      if (priorityFilter !== 'ALL' && r.type !== priorityFilter) return false;
      if (q && !r.orchardName.toLowerCase().includes(q)) return false;
      if (dateFrom && r.preferredDate < dateFrom) return false;
      if (dateTo && r.preferredDate > dateTo) return false;
      if (minKg !== null && Number.isFinite(minKg) && r.estimatedQuantityKg < minKg) return false;
      if (maxKg !== null && Number.isFinite(maxKg) && r.estimatedQuantityKg > maxKg) return false;
      return true;
    });

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'preferredDate_asc':
          return a.preferredDate.localeCompare(b.preferredDate);
        case 'preferredDate_desc':
          return b.preferredDate.localeCompare(a.preferredDate);
        case 'requestedAt_desc':
          return (b.requestedAt ?? '').localeCompare(a.requestedAt ?? '');
        case 'requestedAt_asc':
          return (a.requestedAt ?? '').localeCompare(b.requestedAt ?? '');
        case 'priority_urgent':
          if (a.type === b.type) return a.preferredDate.localeCompare(b.preferredDate);
          return a.type === 'URGENT' ? -1 : 1;
        case 'priority_planned':
          if (a.type === b.type) return a.preferredDate.localeCompare(b.preferredDate);
          return a.type === 'PLANNED' ? -1 : 1;
        case 'mass_desc':
          return b.estimatedQuantityKg - a.estimatedQuantityKg;
        case 'mass_asc':
          return a.estimatedQuantityKg - b.estimatedQuantityKg;
        default:
          return 0;
      }
    });
  }, [query.data, priorityFilter, searchOrchard, dateFrom, dateTo, minMass, maxMass, sortBy]);

  const PAGE_SIZE = 6;
  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pagedRequests = filteredAndSorted.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const hasActiveFilters =
    priorityFilter !== 'ALL' || Boolean(searchOrchard.trim()) || Boolean(dateFrom) || Boolean(dateTo) || Boolean(minMass) || Boolean(maxMass);

  const reviewMutation = useMutation({
    mutationFn: ({ id, decision, reason }: { id: string; decision: 'APPROVE' | 'REJECT'; reason: string | null }) =>
      apiFetch<HarvestRequestResponse>(`/harvest-requests/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, reason }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setRejectId(null);
      setRejectReason('');
      qc.invalidateQueries({ queryKey: ['collection-requests'] });
      qc.invalidateQueries({ queryKey: ['approved-requests'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur lors de la revue'),
  });

  const openOrchardOnMap = async (r: HarvestRequestResponse) => {
    setErrorMsg(null);
    setLocatingId(r.id);
    try {
      const orchard = await apiFetch<OrchardResponse>(`/orchards/${r.orchardId}`);
      const [lon, lat] = orchard.location.coordinates;
      navigate(
        `/map?lat=${lat}&lon=${lon}&zoom=17&orchard=${encodeURIComponent(r.orchardId)}&label=${encodeURIComponent(r.orchardName)}`,
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Impossible de localiser ce verger.');
    } finally {
      setLocatingId(null);
    }
  };

  const shouldIgnoreDblClick = (target: EventTarget | null) =>
    target instanceof HTMLElement && Boolean(target.closest('button, input, select, textarea, a'));

  return (
    <GlassCard className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-lg bg-olive-600/15 text-olive-700 grid place-items-center">
            <Inbox className="h-4 w-4" />
          </div>
          <div>
            <h1 className="font-display font-bold text-xl text-olive-900">File des demandes de récolte</h1>
            <p className="text-xs text-olive-700/75 tabnum">
              {filteredAndSorted.length} demande(s) affichée(s) · Double-clic : voir sur la carte
            </p>
          </div>
        </div>

        <div className="inline-flex flex-wrap rounded-lg glass-subtle p-0.5 gap-0.5">
          {FILTERS.map((f) => (
            <button
              key={f.label}
              onClick={() => { setStatusFilter(f.value); setPage(0); }}
              className={cn(
                'px-3 h-8 text-xs font-medium rounded-md transition-colors cursor-pointer',
                statusFilter === f.value ? 'bg-olive-600 text-cream-50' : 'text-olive-700 hover:bg-olive-900/5',
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Barre de tri et filtres avancés */}
      <div className="p-3 rounded-xl glass-subtle mb-4 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 px-2.5 h-8 rounded-lg glass-strong flex-1 min-w-44">
            <Search className="h-3.5 w-3.5 text-olive-700 shrink-0" />
            <input
              type="text"
              value={searchOrchard}
              onChange={(e) => { setSearchOrchard(e.target.value); setPage(0); }}
              placeholder="Rechercher un verger…"
              className="bg-transparent text-xs text-olive-900 outline-none w-full"
            />
          </div>

          <select
            value={sortBy}
            onChange={(e) => { setSortBy(e.target.value as SortOption); setPage(0); }}
            aria-label="Trier les demandes"
            className="h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 outline-none"
          >
            <option value="preferredDate_asc">Date souhaitée (proche → loin)</option>
            <option value="preferredDate_desc">Date souhaitée (loin → proche)</option>
            <option value="requestedAt_desc">Création (récente → ancienne)</option>
            <option value="requestedAt_asc">Création (ancienne → récente)</option>
            <option value="priority_urgent">Priorité (URGENT d&apos;abord)</option>
            <option value="priority_planned">Priorité (Planifiée d&apos;abord)</option>
            <option value="mass_desc">Masse (élevée → faible)</option>
            <option value="mass_asc">Masse (faible → élevée)</option>
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => { setPriorityFilter(e.target.value as 'ALL' | HarvestType); setPage(0); }}
            aria-label="Filtrer par priorité"
            className="h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 outline-none"
          >
            <option value="ALL">Toutes priorités</option>
            <option value="URGENT">URGENT uniquement</option>
            <option value="PLANNED">Planifiées uniquement</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-olive-800">
          <span>Date :</span>
          <input
            type="date"
            aria-label="Date souhaitée minimum"
            value={dateFrom}
            onChange={(e) => { setDateFrom(e.target.value); setPage(0); }}
            className="h-7 px-2 rounded-lg glass-strong text-xs text-olive-900 outline-none"
          />
          <span>→</span>
          <input
            type="date"
            aria-label="Date souhaitée maximum"
            value={dateTo}
            onChange={(e) => { setDateTo(e.target.value); setPage(0); }}
            className="h-7 px-2 rounded-lg glass-strong text-xs text-olive-900 outline-none"
          />
          <span className="ml-1">Masse (kg) :</span>
          <input
            type="number"
            min={0}
            placeholder="Min"
            aria-label="Masse minimum en kg"
            value={minMass}
            onChange={(e) => { setMinMass(e.target.value); setPage(0); }}
            className="w-20 h-7 px-2 rounded-lg glass-strong text-xs text-olive-900 tabnum outline-none"
          />
          <span>–</span>
          <input
            type="number"
            min={0}
            placeholder="Max"
            aria-label="Masse maximum en kg"
            value={maxMass}
            onChange={(e) => { setMaxMass(e.target.value); setPage(0); }}
            className="w-20 h-7 px-2 rounded-lg glass-strong text-xs text-olive-900 tabnum outline-none"
          />
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setPriorityFilter('ALL');
                setSearchOrchard('');
                setDateFrom('');
                setDateTo('');
                setMinMass('');
                setMaxMass('');
                setPage(0);
              }}
              className="px-2.5 h-7 rounded-lg glass-strong text-[11px] font-semibold text-[#b33a3a] hover:bg-[#fee2e2] cursor-pointer"
            >
              Réinitialiser
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-sm font-medium">{errorMsg}</div>
      )}
      {query.isLoading && <p className="text-sm text-olive-700/70">Chargement de la file…</p>}
      {!query.isLoading && filteredAndSorted.length === 0 && (
        <p className="text-sm text-olive-700/70">Aucune demande pour ce filtre.</p>
      )}

      <div className="space-y-3">
        {pagedRequests.map((r) => (
          <GlassCard
            key={r.id}
            variant="subtle"
            hover
            title="Double-clic : voir sur la carte"
            onDoubleClick={(e) => {
              if (!shouldIgnoreDblClick(e.target)) void openOrchardOnMap(r);
            }}
            className="p-4 cursor-pointer"
          >
            <div className="flex flex-wrap items-start justify-between gap-2 select-none" style={{ touchAction: 'manipulation' }}>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-display font-semibold text-base text-olive-900">{r.orchardName}</span>
                  <span className="text-sm font-semibold text-olive-700 tabnum">{r.estimatedQuantityKg} kg</span>
                  {r.type === 'URGENT' && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-ochre-100 text-ochre-700">
                      URGENT
                    </span>
                  )}
                </div>
                <p className="text-xs text-olive-700/80 mt-0.5 tabnum">
                  Date souhaitée : <strong>{r.preferredDate}</strong>
                  {r.urgencyReason ? ` · Motif : ${r.urgencyReason}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void openOrchardOnMap(r)}
                  disabled={locatingId === r.id}
                  title="Voir sur la carte"
                  aria-label="Voir sur la carte"
                  className="inline-flex items-center gap-1 px-2 h-7 rounded-lg glass text-[11px] font-medium text-olive-900 hover:bg-olive-600/15 cursor-pointer disabled:opacity-50"
                >
                  <MapPin className="h-3 w-3" /> {locatingId === r.id ? '…' : 'Carte'}
                </button>
                <StatusBadge style={harvestStatusStyles[r.status]} />
              </div>
            </div>

            {r.status === 'SUBMITTED' && (
              <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-olive-900/10">
                <button
                  onClick={() => reviewMutation.mutate({ id: r.id, decision: 'APPROVE', reason: null })}
                  disabled={reviewMutation.isPending}
                  className="inline-flex items-center gap-1.5 px-3.5 h-8 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-medium transition-colors"
                >
                  <Check className="h-3.5 w-3.5" /> Approuver
                </button>
                <button
                  onClick={() => setRejectId(rejectId === r.id ? null : r.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 h-8 rounded-lg glass-subtle hover:bg-[#fee2e2] text-[#b33a3a] text-xs font-medium transition-colors"
                >
                  <X className="h-3.5 w-3.5" /> Rejeter
                </button>
              </div>
            )}

            {rejectId === r.id && (
              <div className="flex flex-col sm:flex-row gap-2 mt-3">
                <input
                  placeholder="Motif obligatoire du rejet…"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  className="flex-1 h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none placeholder:text-olive-700/50"
                />
                <button
                  onClick={() => reviewMutation.mutate({ id: r.id, decision: 'REJECT', reason: rejectReason })}
                  className="px-4 h-9 rounded-lg bg-[#b33a3a] text-white text-xs font-semibold"
                >
                  Confirmer le rejet
                </button>
              </div>
            )}
          </GlassCard>
        ))}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-3 mt-4 border-t border-olive-900/10">
          <span className="text-xs text-olive-700/70 tabnum">
            Page {safePage + 1} / {totalPages} · {filteredAndSorted.length} demande(s)
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={safePage === 0}
              className="p-1.5 rounded-lg glass-subtle text-olive-800 disabled:opacity-30 hover:bg-olive-600/10 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={safePage >= totalPages - 1}
              className="p-1.5 rounded-lg glass-subtle text-olive-800 disabled:opacity-30 hover:bg-olive-600/10 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </GlassCard>
  );
}
