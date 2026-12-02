import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, Circle, Clock, Inbox, MapPin, Trash2, TriangleAlert, X } from 'lucide-react';
import { ApiClientError, apiFetch } from '../../api/http';
import { GlassCard } from '../../components/GlassCard';
import { StatusBadge } from '../../components/StatusBadge';
import { alertPriorityStyles, alertStatusStyles, harvestStatusStyles } from '../_shared/statusStyles';
import { cn } from '../../lib/utils';
import type {
  AlertPriority,
  AlertType,
  FieldAlertResponse,
  HarvestRequestResponse,
  HarvestStatus,
  OrchardResponse,
  PageResponse,
} from '../../types/contract';

const STEP_INDEX: Record<HarvestStatus, number> = {
  SUBMITTED: 0,
  APPROVED: 1,
  REJECTED: 1,
  SCHEDULED: 2,
  IN_PROGRESS: 3,
  COMPLETED: 4,
  CANCELLED: 0,
};

function formatShortDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  return iso.slice(0, 10);
}

export function FarmerTrackingPage() {
  const qc = useQueryClient();
  const [orchardId, setOrchardId] = useState('');
  const [type, setType] = useState<AlertType>('PEST');
  const [priority, setPriority] = useState<AlertPriority>('HIGH');
  const [description, setDescription] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [harvestError, setHarvestError] = useState<string | null>(null);
  const [confirmDeleteRequestId, setConfirmDeleteRequestId] = useState<string | null>(null);
  const [harvestPage, setHarvestPage] = useState(0);
  const [alertSort, setAlertSort] = useState<'createdAt,desc' | 'createdAt,asc' | 'priority,asc' | 'priority,desc'>('createdAt,desc');
  const [alertStatusFilter, setAlertStatusFilter] = useState<'ALL' | 'UNRESOLVED' | 'RESOLVED'>('ALL');
  const [alertPriorityFilter, setAlertPriorityFilter] = useState<'ALL' | AlertPriority>('ALL');
  const [alertDateFrom, setAlertDateFrom] = useState('');
  const [alertDateTo, setAlertDateTo] = useState('');

  const orchardsQuery = useQuery({
    queryKey: ['orchards', 'mine'],
    queryFn: () => apiFetch<PageResponse<OrchardResponse>>('/orchards/mine'),
  });
  const harvestQuery = useQuery({
    queryKey: ['harvest-requests', 'mine', harvestPage],
    queryFn: () => apiFetch<PageResponse<HarvestRequestResponse>>(`/harvest-requests/mine?page=${harvestPage}&size=3`),
    refetchInterval: 30_000,
  });
  const alertsQuery = useQuery({
    queryKey: ['alerts', 'mine', alertSort, alertPriorityFilter],
    queryFn: () => {
      const params = new URLSearchParams({ size: '50', sort: alertSort });
      if (alertPriorityFilter !== 'ALL') params.set('priority', alertPriorityFilter);
      return apiFetch<PageResponse<FieldAlertResponse>>(`/alerts?${params.toString()}`);
    },
  });

  const filteredAlerts = useMemo(() => {
    const raw = alertsQuery.data?.content ?? [];
    return raw.filter((a) => {
      if (alertStatusFilter === 'UNRESOLVED' && (a.status === 'RESOLVED' || a.status === 'DISMISSED')) return false;
      if (alertStatusFilter === 'RESOLVED' && a.status !== 'RESOLVED' && a.status !== 'DISMISSED') return false;
      const createdDate = a.createdAt ? a.createdAt.slice(0, 10) : '';
      if (alertDateFrom && createdDate < alertDateFrom) return false;
      if (alertDateTo && createdDate > alertDateTo) return false;
      return true;
    });
  }, [alertsQuery.data, alertStatusFilter, alertDateFrom, alertDateTo]);

  const createAlert = useMutation({
    mutationFn: () => {
      const selected = orchardsQuery.data?.content.find((o) => o.id === orchardId);
      const location = selected?.location ?? { type: 'Point' as const, coordinates: [10.76, 34.73] as [number, number] };
      return apiFetch<FieldAlertResponse>('/alerts', {
        method: 'POST',
        body: JSON.stringify({ orchardId, type, description, location, priority }),
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setDescription('');
      qc.invalidateQueries({ queryKey: ['alerts', 'mine'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur alerte'),
  });

  const deleteRequest = useMutation({
    mutationFn: (id: string) => apiFetch<void>(`/harvest-requests/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setHarvestError(null);
      setConfirmDeleteRequestId(null);
      qc.invalidateQueries({ queryKey: ['harvest-requests', 'mine'] });
      qc.invalidateQueries({ queryKey: ['collection-requests'] });
      qc.invalidateQueries({ queryKey: ['orchards-map'] });
    },
    onError: (err) => {
      setConfirmDeleteRequestId(null);
      setHarvestError(err instanceof ApiClientError ? err.apiError.message : 'Erreur suppression demande');
    },
  });

  const selectedOrchard = orchardsQuery.data?.content.find((o) => o.id === orchardId);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Suivi pas-à-pas des demandes de récolte */}
      <GlassCard className="p-5 lg:col-span-12">
        <div className="flex items-center gap-2.5 mb-4">
          <div className="h-9 w-9 rounded-lg bg-olive-600/15 text-olive-700 grid place-items-center">
            <Inbox className="h-4 w-4" />
          </div>
          <div>
            <h1 className="font-display font-bold text-lg text-olive-900">
              Suivi de mes demandes ({harvestQuery.data?.totalElements ?? 0})
            </h1>
            <p className="text-xs text-olive-700/75">Avancement en temps réel de chaque demande de récolte</p>
          </div>
        </div>

        {harvestQuery.isLoading && <p className="text-sm text-olive-700/70">Chargement des demandes…</p>}
        {harvestError && (
          <div className="mb-3 px-3 py-2 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-xs font-medium">{harvestError}</div>
        )}
        {harvestQuery.data?.content.length === 0 && (
          <p className="text-sm text-olive-700/70">Aucune demande de récolte enregistrée.</p>
        )}

        <div className="space-y-3">
          {harvestQuery.data?.content.map((req) => {
            const currentIdx = STEP_INDEX[req.status];
            const isRejected = req.status === 'REJECTED';
            const isCancelled = req.status === 'CANCELLED';
            const steps = [
              { label: 'Soumise', date: formatShortDate(req.requestedAt) },
              {
                label: isRejected ? 'Rejetée' : 'Examinée',
                date: req.status !== 'SUBMITTED' ? formatShortDate(req.updatedAt) : null,
              },
              { label: 'Planifiée', date: formatShortDate(req.scheduledAt) },
              { label: 'En cours', date: null },
              { label: 'Terminée', date: formatShortDate(req.completedAt) },
            ];

            return (
              <div key={req.id} className="p-4 rounded-xl glass-subtle space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-display font-semibold text-sm text-olive-900">{req.orchardName}</span>
                    <span className="text-xs font-semibold text-olive-700 tabnum">{req.estimatedQuantityKg} kg</span>
                    {req.type === 'URGENT' && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-700 uppercase">
                        URGENT
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge style={harvestStatusStyles[req.status]} size="sm" />
                    {req.status === 'SUBMITTED' && (
                      confirmDeleteRequestId === req.id ? (
                        <span className="inline-flex items-center gap-1 text-xs">
                          <span className="text-[#b33a3a] font-medium">Supprimer ?</span>
                          <button
                            type="button"
                            onClick={() => deleteRequest.mutate(req.id)}
                            disabled={deleteRequest.isPending}
                            className="px-2 py-0.5 rounded bg-[#b33a3a] text-white font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Oui
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRequestId(null)}
                            className="px-2 py-0.5 rounded glass-strong text-olive-900 font-semibold cursor-pointer"
                          >
                            Non
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRequestId(req.id)}
                          title="Supprimer cette demande (tant qu'elle n'est pas approuvée)"
                          aria-label={`Supprimer la demande ${req.orchardName}`}
                          className="p-1 rounded hover:bg-[#fee2e2] text-olive-700/70 hover:text-[#b33a3a] transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )
                    )}
                  </div>
                </div>

                {!isCancelled ? (
                  <div className="grid grid-cols-5 gap-2 pt-1">
                    {steps.map((step, idx) => {
                      const isDone =
                        req.status === 'COMPLETED'
                          ? true
                          : !isRejected && idx < currentIdx;
                      const isCurrent =
                        req.status !== 'COMPLETED' && idx === currentIdx;
                      const isStepRejected = isRejected && idx === 1;

                      return (
                        <div key={step.label} className="flex flex-col items-center text-center relative">
                          {idx > 0 && (
                            <div
                              className={cn(
                                'hidden sm:block absolute top-3.5 right-1/2 w-full h-0.5 -z-0',
                                isDone || isCurrent ? 'bg-olive-600/50' : 'bg-olive-900/10',
                              )}
                            />
                          )}
                          <div
                            className={cn(
                              'relative z-10 h-7 w-7 rounded-full grid place-items-center text-xs font-bold transition-colors',
                              isStepRejected
                                ? 'bg-[#b33a3a] text-white'
                                : isDone
                                  ? 'bg-olive-600 text-cream-50'
                                  : isCurrent
                                    ? 'bg-ochre-500 text-cream-50 ring-2 ring-ochre-500/30'
                                    : 'bg-olive-900/10 text-olive-700/60',
                            )}
                          >
                            {isStepRejected ? (
                              <X className="h-3.5 w-3.5" />
                            ) : isDone ? (
                              <Check className="h-3.5 w-3.5" />
                            ) : isCurrent ? (
                              <Clock className="h-3.5 w-3.5" />
                            ) : (
                              <Circle className="h-3 w-3" />
                            )}
                          </div>
                          <span
                            className={cn(
                              'mt-1 text-[11px] font-medium leading-tight',
                              isStepRejected
                                ? 'text-[#b33a3a] font-semibold'
                                : isDone || isCurrent
                                  ? 'text-olive-900 font-semibold'
                                  : 'text-olive-700/60',
                            )}
                          >
                            {step.label}
                          </span>
                          {step.date && (
                            <span className="text-[10px] text-olive-700/70 tabnum">{step.date}</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-olive-700/80">Demande annulée.</p>
                )}

                {req.reviewNote && (
                  <p className="text-xs text-olive-800 bg-white/40 px-2.5 py-1.5 rounded-lg">
                    Note : {req.reviewNote}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {(harvestQuery.data?.totalPages ?? 0) > 1 && (
          <div className="flex items-center justify-between pt-3 mt-3 border-t border-olive-900/10">
            <span className="text-xs text-olive-700/70 tabnum">
              Page {harvestPage + 1} / {harvestQuery.data?.totalPages ?? 1} · {harvestQuery.data?.totalElements ?? 0} demande(s)
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setHarvestPage((p) => Math.max(0, p - 1))}
                disabled={harvestPage === 0}
                className="p-1.5 rounded-lg glass-subtle text-olive-800 disabled:opacity-30 hover:bg-olive-600/10 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setHarvestPage((p) => p + 1)}
                disabled={!harvestQuery.data || harvestPage >= harvestQuery.data.totalPages - 1}
                className="p-1.5 rounded-lg glass-subtle text-olive-800 disabled:opacity-30 hover:bg-olive-600/10 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </GlassCard>

      <GlassCard className="p-5 lg:col-span-5 self-start space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-[#fee2e2] text-[#b33a3a] grid place-items-center">
              <TriangleAlert className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display font-bold text-lg text-olive-900">Signaler une alerte terrain (F2)</h2>
              <p className="text-xs text-olive-700/75">Position préremplie depuis le verger sélectionné</p>
            </div>
          </div>

          {errorMsg && <div className="px-3 py-2 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-xs font-medium">{errorMsg}</div>}

          <div>
            <label className="block text-xs font-medium text-olive-800 mb-1">Verger concerné</label>
            <select value={orchardId} onChange={(e) => setOrchardId(e.target.value)} className="w-full h-9 px-3 rounded-lg glass-strong text-sm text-olive-900">
              <option value="">— Choisir un verger —</option>
              {orchardsQuery.data?.content.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            {selectedOrchard && (
              <div className="inline-flex items-center gap-1 mt-1 text-[11px] text-olive-700 tabnum">
                <MapPin className="h-3 w-3" /> [{selectedOrchard.location.coordinates[0]}, {selectedOrchard.location.coordinates[1]}]
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-olive-800 mb-1">Type</label>
              <select value={type} onChange={(e) => setType(e.target.value as AlertType)} className="w-full h-9 px-3 rounded-lg glass-strong text-sm text-olive-900">
                <option value="MATURITY">Maturité optimale</option>
                <option value="PEST">Ravageurs</option>
                <option value="RAIN">Pluie</option>
                <option value="OTHER">Autre</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-olive-800 mb-1">Priorité</label>
              <select value={priority} onChange={(e) => setPriority(e.target.value as AlertPriority)} className="w-full h-9 px-3 rounded-lg glass-strong text-sm text-olive-900">
                <option value="HIGH">Haute</option>
                <option value="MEDIUM">Moyenne</option>
                <option value="LOW">Basse</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-olive-800 mb-1">Description</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className="w-full p-2.5 rounded-lg glass-strong text-sm text-olive-900 outline-none" />
          </div>

          <button onClick={() => createAlert.mutate()} disabled={createAlert.isPending} className="px-4 h-9 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-semibold">
            Envoyer l&apos;alerte
          </button>
      </GlassCard>

      <GlassCard className="p-5 lg:col-span-7 self-start space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display font-semibold text-base text-olive-900">
            Mes alertes ({filteredAlerts.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={alertSort}
              onChange={(e) => setAlertSort(e.target.value as typeof alertSort)}
              aria-label="Trier les alertes"
              className="h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 outline-none"
            >
              <option value="createdAt,desc">Date : Récent → Ancien</option>
              <option value="createdAt,asc">Date : Ancien → Récent</option>
              <option value="priority,asc">Priorité : Haute → Basse</option>
              <option value="priority,desc">Priorité : Basse → Haute</option>
            </select>
            <select
              value={alertStatusFilter}
              onChange={(e) => setAlertStatusFilter(e.target.value as typeof alertStatusFilter)}
              aria-label="Filtrer par statut"
              className="h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 outline-none"
            >
              <option value="ALL">Tous les statuts</option>
              <option value="UNRESOLVED">Non résolues</option>
              <option value="RESOLVED">Résolues / Écartées</option>
            </select>
            <select
              value={alertPriorityFilter}
              onChange={(e) => setAlertPriorityFilter(e.target.value as typeof alertPriorityFilter)}
              aria-label="Filtrer par priorité"
              className="h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 outline-none"
            >
              <option value="ALL">Toutes priorités</option>
              <option value="HIGH">Haute</option>
              <option value="MEDIUM">Moyenne</option>
              <option value="LOW">Basse</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-olive-800">
          <span>Du</span>
          <input
            type="date"
            value={alertDateFrom}
            onChange={(e) => setAlertDateFrom(e.target.value)}
            className="h-7 px-2 rounded-lg glass-strong text-xs text-olive-900 outline-none"
          />
          <span>au</span>
          <input
            type="date"
            value={alertDateTo}
            onChange={(e) => setAlertDateTo(e.target.value)}
            className="h-7 px-2 rounded-lg glass-strong text-xs text-olive-900 outline-none"
          />
          {(alertDateFrom || alertDateTo || alertStatusFilter !== 'ALL' || alertPriorityFilter !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setAlertDateFrom('');
                setAlertDateTo('');
                setAlertStatusFilter('ALL');
                setAlertPriorityFilter('ALL');
              }}
              className="px-2 py-1 rounded-md glass-subtle text-[11px] font-medium hover:bg-olive-600/10 cursor-pointer"
            >
              Réinitialiser
            </button>
          )}
        </div>

        {filteredAlerts.length === 0 && (
          <p className="text-sm text-olive-700/70 py-2">Aucune alerte ne correspond aux filtres.</p>
        )}

        <div className="space-y-2.5">
          {filteredAlerts.map((a) => (
            <div key={a.id} className="p-3 rounded-xl glass-subtle space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <StatusBadge style={alertPriorityStyles[a.priority]} size="sm" />
                  <strong className="text-sm text-olive-900">{a.type}</strong>
                  <span className="text-[11px] text-olive-700/70 tabnum">
                    {a.createdAt ? a.createdAt.slice(0, 10) : ''}
                  </span>
                </div>
                <StatusBadge style={alertStatusStyles[a.status]} size="sm" />
              </div>
              <p className="text-xs text-olive-800">{a.description}</p>
              {a.resolutionNote && <p className="text-xs text-[#2e7d32] font-medium">Réponse : {a.resolutionNote}</p>}
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  );
}
