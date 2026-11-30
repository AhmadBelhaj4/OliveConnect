import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpDown, ChevronLeft, ChevronRight, MapPin, TriangleAlert } from 'lucide-react';
import { ApiClientError, apiFetch } from '../../api/http';
import { GlassCard } from '../../components/GlassCard';
import { StatusBadge } from '../../components/StatusBadge';
import { alertPriorityStyles, alertStatusStyles } from '../_shared/statusStyles';
import { cn } from '../../lib/utils';
import type { FieldAlertResponse, PageResponse } from '../../types/contract';

export function AlertsQueuePage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [alertPage, setAlertPage] = useState(0);
  const [showOnlyOpen, setShowOnlyOpen] = useState(false);
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');

  const alertsQuery = useQuery({
    queryKey: ['alerts-queue', alertPage, showOnlyOpen, sortDir],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(alertPage),
        size: '5',
        sort: `createdAt,${sortDir}`,
      });
      if (showOnlyOpen) params.set('status', 'OPEN');
      return apiFetch<PageResponse<FieldAlertResponse>>(`/alerts?${params.toString()}`);
    },
  });

  const mutateAlert = useMutation({
    mutationFn: ({ url, body }: { url: string; body?: unknown }) =>
      apiFetch<FieldAlertResponse>(url, { method: 'POST', body: body ? JSON.stringify(body) : undefined }),
    onSuccess: () => {
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ['alerts-queue'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur alerte'),
  });

  const openOnMap = (a: FieldAlertResponse) => {
    const [lon, lat] = a.location.coordinates;
    const label = `${a.type} — ${a.description.slice(0, 40)}`;
    navigate(`/map?lat=${lat}&lon=${lon}&zoom=17&orchard=${encodeURIComponent(a.orchardId)}&label=${encodeURIComponent(label)}`);
  };

  const shouldIgnoreDblClick = (target: EventTarget | null) =>
    target instanceof HTMLElement && Boolean(target.closest('button, input, select, textarea, a'));

  return (
    <GlassCard className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-lg bg-[#fee2e2] text-[#b33a3a] grid place-items-center">
            <TriangleAlert className="h-4 w-4" />
          </div>
          <div>
            <h1 className="font-display font-bold text-xl text-olive-900">
              File des alertes terrain ({alertsQuery.data?.totalElements ?? 0})
            </h1>
            <p className="text-xs text-olive-700/75">Triées par date · Double-clic : voir sur la carte</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-0.5 rounded-lg glass-subtle">
            <button
              type="button"
              onClick={() => { setShowOnlyOpen(false); setAlertPage(0); }}
              className={cn(
                'px-3 h-7 rounded-md text-xs font-semibold transition-colors cursor-pointer',
                !showOnlyOpen ? 'bg-olive-600 text-cream-50' : 'text-olive-800 hover:bg-olive-600/10',
              )}
            >
              Toutes
            </button>
            <button
              type="button"
              onClick={() => { setShowOnlyOpen(true); setAlertPage(0); }}
              className={cn(
                'px-3 h-7 rounded-md text-xs font-semibold transition-colors cursor-pointer',
                showOnlyOpen ? 'bg-olive-600 text-cream-50' : 'text-olive-800 hover:bg-olive-600/10',
              )}
            >
              Non résolues
            </button>
          </div>

          <button
            type="button"
            onClick={() => { setSortDir((d) => (d === 'desc' ? 'asc' : 'desc')); setAlertPage(0); }}
            className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg glass-subtle hover:bg-olive-600/10 text-xs font-semibold text-olive-900 cursor-pointer"
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            {sortDir === 'desc' ? 'Récent → Ancien' : 'Ancien → Récent'}
          </button>
        </div>
      </div>

      {errorMsg && <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-sm font-medium">{errorMsg}</div>}

      <div className="space-y-3">
        {alertsQuery.data?.content.map((a) => (
          <GlassCard
            key={a.id}
            variant="subtle"
            hover
            title="Double-clic : voir sur la carte"
            onDoubleClick={(e) => {
              if (!shouldIgnoreDblClick(e.target)) openOnMap(a);
            }}
            className="p-4 space-y-2 cursor-pointer"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 select-none" style={{ touchAction: 'manipulation' }}>
              <div className="flex items-center gap-2">
                <StatusBadge style={alertPriorityStyles[a.priority]} size="sm" />
                <strong className="font-display text-sm text-olive-900">{a.type}</strong>
                <span className="inline-flex items-center gap-1 text-xs text-olive-700/75 tabnum">
                  <MapPin className="h-3 w-3" /> [{a.location.coordinates[0]}, {a.location.coordinates[1]}]
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openOnMap(a)}
                  title="Voir sur la carte"
                  aria-label="Voir sur la carte"
                  className="inline-flex items-center gap-1 px-2 h-7 rounded-lg glass text-[11px] font-medium text-olive-900 hover:bg-olive-600/15 cursor-pointer"
                >
                  <MapPin className="h-3 w-3" /> Carte
                </button>
                <StatusBadge style={alertStatusStyles[a.status]} size="sm" />
              </div>
            </div>

            <p className="text-sm text-olive-900">{a.description}</p>

            {a.status === 'OPEN' && (
              <div className="flex flex-wrap gap-2 pt-2 border-t border-olive-900/10">
                <button
                  onClick={() => mutateAlert.mutate({ url: `/alerts/${a.id}/acknowledge` })}
                  className="px-3.5 h-8 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-medium"
                >
                  Prendre en charge
                </button>
                <input
                  placeholder="Motif pour écarter…"
                  value={noteById[a.id] ?? ''}
                  onChange={(e) => setNoteById({ ...noteById, [a.id]: e.target.value })}
                  className="flex-1 min-w-44 h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 outline-none"
                />
                <button
                  onClick={() => mutateAlert.mutate({ url: `/alerts/${a.id}/dismiss`, body: { reason: noteById[a.id] ?? '' } })}
                  className="px-3 h-8 rounded-lg glass text-xs font-medium text-olive-800"
                >
                  Écarter
                </button>
              </div>
            )}

            {a.status === 'ACKNOWLEDGED' && (
              <div className="flex flex-wrap gap-2 pt-2 border-t border-olive-900/10">
                <input
                  placeholder="Note de résolution obligatoire…"
                  value={noteById[a.id] ?? ''}
                  onChange={(e) => setNoteById({ ...noteById, [a.id]: e.target.value })}
                  className="flex-1 min-w-48 h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 outline-none"
                />
                <button
                  onClick={() => mutateAlert.mutate({ url: `/alerts/${a.id}/resolve`, body: { note: noteById[a.id] ?? '' } })}
                  className="px-3.5 h-8 rounded-lg bg-[#2e7d32] text-white text-xs font-semibold"
                >
                  Résoudre
                </button>
              </div>
            )}
          </GlassCard>
        ))}
      </div>

      {(alertsQuery.data?.totalPages ?? 0) > 1 && (
        <div className="flex items-center justify-between pt-3 mt-4 border-t border-olive-900/10">
          <span className="text-xs text-olive-700/70 tabnum">
            Page {alertPage + 1} / {alertsQuery.data?.totalPages ?? 1} · {alertsQuery.data?.totalElements ?? 0} alerte(s)
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setAlertPage((p) => Math.max(0, p - 1))}
              disabled={alertPage === 0}
              className="p-1.5 rounded-lg glass-subtle text-olive-800 disabled:opacity-30 hover:bg-olive-600/10 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setAlertPage((p) => p + 1)}
              disabled={!alertsQuery.data || alertPage >= alertsQuery.data.totalPages - 1}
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
