import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, Circle, Clock, Inbox, MapPin, Trash2, TriangleAlert, X } from 'lucide-react';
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
  NotificationResponse,
  NotificationType,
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

function NotificationIcon({ type }: { type: NotificationType }) {
  if (type === 'REQUEST_APPROVED' || type === 'COLLECTION_COMPLETED' || type === 'ALERT_RESOLVED') {
    return (
      <div className="h-8 w-8 rounded-md bg-[#d1f0d3] text-[#2e7d32] grid place-items-center shrink-0">
        <Check className="h-4 w-4" />
      </div>
    );
  }
  if (type === 'REQUEST_REJECTED' || type === 'ALERT_DISMISSED') {
    return (
      <div className="h-8 w-8 rounded-md bg-[#fee2e2] text-[#b33a3a] grid place-items-center shrink-0">
        <X className="h-4 w-4" />
      </div>
    );
  }
  return (
    <div className="h-8 w-8 rounded-md bg-olive-600/15 text-olive-700 grid place-items-center shrink-0">
      <Bell className="h-4 w-4" />
    </div>
  );
}

export function FarmerTrackingPage() {
  const qc = useQueryClient();
  const [orchardId, setOrchardId] = useState('');
  const [type, setType] = useState<AlertType>('PEST');
  const [priority, setPriority] = useState<AlertPriority>('HIGH');
  const [description, setDescription] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteScope, setConfirmDeleteScope] = useState<'read' | 'all' | null>(null);

  const orchardsQuery = useQuery({
    queryKey: ['orchards', 'mine'],
    queryFn: () => apiFetch<PageResponse<OrchardResponse>>('/orchards/mine'),
  });
  const harvestQuery = useQuery({
    queryKey: ['harvest-requests', 'mine'],
    queryFn: () => apiFetch<PageResponse<HarvestRequestResponse>>('/harvest-requests/mine'),
    refetchInterval: 30_000,
  });
  const notifsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<PageResponse<NotificationResponse>>('/notifications'),
    refetchInterval: 30_000,
  });
  const alertsQuery = useQuery({
    queryKey: ['alerts', 'mine'],
    queryFn: () => apiFetch<PageResponse<FieldAlertResponse>>('/alerts'),
  });

  const markRead = useMutation({
    mutationFn: (id: string) => apiFetch<NotificationResponse>(`/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur notification'),
  });

  const deleteOneNotif = useMutation({
    mutationFn: (id: string) => apiFetch<void>(`/notifications/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur suppression notification'),
  });

  const deleteScopeNotifs = useMutation({
    mutationFn: (scope: 'read' | 'all') => apiFetch<void>(`/notifications?scope=${scope}`, { method: 'DELETE' }),
    onSuccess: () => {
      setErrorMsg(null);
      setConfirmDeleteScope(null);
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => {
      setConfirmDeleteScope(null);
      setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur suppression notifications');
    },
  });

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
                  <StatusBadge style={harvestStatusStyles[req.status]} size="sm" />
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
      </GlassCard>

      <div className="lg:col-span-6 space-y-4">
        <GlassCard className="p-5 space-y-3">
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

        <GlassCard className="p-5">
          <h2 className="font-display font-semibold text-base text-olive-900 mb-3">
            Mes alertes ({alertsQuery.data?.totalElements ?? 0})
          </h2>
          <div className="space-y-2.5">
            {alertsQuery.data?.content.map((a) => (
              <div key={a.id} className="p-3 rounded-xl glass-subtle space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <StatusBadge style={alertPriorityStyles[a.priority]} size="sm" />
                    <strong className="text-sm text-olive-900">{a.type}</strong>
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

      {/* Flux de notifications inspiré de ActivityFeed.tsx */}
      <GlassCard className="p-5 lg:col-span-6 self-start">
        {(() => {
          const items = notifsQuery.data?.content ?? [];
          const unreadCount = items.filter((n) => !n.readAt).length;
          const readCount = items.filter((n) => Boolean(n.readAt)).length;
          return (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-olive-700" />
                  <h2 className="font-display font-semibold text-base text-olive-900">
                    Mes notifications ({notifsQuery.data?.totalElements ?? 0})
                  </h2>
                  {unreadCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-olive-600 text-cream-50 tabnum">
                      {unreadCount} non lue{unreadCount > 1 ? 's' : ''}
                    </span>
                  )}
                </div>

                {items.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {confirmDeleteScope ? (
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-[#b33a3a] font-medium">
                          {confirmDeleteScope === 'read' ? 'Supprimer les lues ?' : 'Tout supprimer ?'}
                        </span>
                        <button
                          type="button"
                          onClick={() => deleteScopeNotifs.mutate(confirmDeleteScope)}
                          disabled={deleteScopeNotifs.isPending}
                          className="px-2 py-0.5 rounded bg-[#b33a3a] text-white font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Oui
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteScope(null)}
                          className="px-2 py-0.5 rounded glass-subtle text-olive-900 font-semibold cursor-pointer"
                        >
                          Non
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={readCount === 0}
                          onClick={() => setConfirmDeleteScope('read')}
                          className="px-2.5 py-1 rounded-lg glass-subtle text-[11px] font-medium text-olive-800 hover:bg-[#fee2e2] hover:text-[#b33a3a] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                        >
                          Supprimer les lues
                        </button>
                        <button
                          type="button"
                          disabled={items.length === 0}
                          onClick={() => setConfirmDeleteScope('all')}
                          className="px-2.5 py-1 rounded-lg glass-subtle text-[11px] font-medium text-[#b33a3a] hover:bg-[#fee2e2] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                        >
                          Tout supprimer
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              {items.length === 0 && <p className="text-sm text-olive-700/70">Aucune notification.</p>}
              <ol className="space-y-2 max-h-[28rem] overflow-y-auto pr-1">
                {items.map((n) => (
                  <li
                    key={n.id}
                    className={`p-2.5 rounded-xl flex items-start gap-2.5 transition-colors ${n.readAt ? 'glass-subtle' : 'glass-strong border-l-4 border-l-olive-600'}`}
                  >
                    <NotificationIcon type={n.type} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-olive-900 truncate">{n.type}</span>
                        <button
                          type="button"
                          onClick={() => deleteOneNotif.mutate(n.id)}
                          disabled={deleteOneNotif.isPending}
                          aria-label="Supprimer la notification"
                          title="Supprimer la notification"
                          className="p-1 rounded hover:bg-[#fee2e2] text-olive-700/70 hover:text-[#b33a3a] transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="text-xs text-olive-800 line-clamp-2">{n.message}</p>
                      <div className="flex items-center justify-between mt-1">
                        <span className="text-[11px] text-olive-700/70 tabnum">
                          {n.createdAt ? n.createdAt.slice(0, 16).replace('T', ' ') : '—'}
                        </span>
                        {!n.readAt && (
                          <button
                            onClick={() => markRead.mutate(n.id)}
                            className="px-2 py-0.5 rounded-md bg-olive-600/15 text-olive-900 text-[11px] font-medium hover:bg-olive-600 hover:text-cream-50 cursor-pointer"
                          >
                            Marquer lu
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </>
          );
        })()}
      </GlassCard>
    </div>
  );
}
