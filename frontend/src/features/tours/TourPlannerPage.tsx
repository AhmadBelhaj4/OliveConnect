import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertOctagon, ChevronLeft, ChevronRight, Package, Route, Trash2, Truck, Users } from 'lucide-react';
import { ApiClientError, apiFetch } from '../../api/http';
import { GlassCard } from '../../components/GlassCard';
import { StatusBadge } from '../../components/StatusBadge';
import { tourStatusStyles } from '../_shared/statusStyles';
import type {
  HarvestRequestResponse,
  PageResponse,
  ResourceAvailabilityResponse,
  TourResponse,
  TourStatus,
  UserResponse,
} from '../../types/contract';

export function TourPlannerPage() {
  const qc = useQueryClient();
  const [tourDate, setTourDate] = useState(new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [teamLeaderId, setTeamLeaderId] = useState('');
  const [selectedRequests, setSelectedRequests] = useState<string[]>([]);
  const [selectedVehicles, setSelectedVehicles] = useState<string[]>([]);
  const [selectedWorkers, setSelectedWorkers] = useState<string[]>([]);
  const [selectedBins, setSelectedBins] = useState<string[]>([]);
  const [conflictBanner, setConflictBanner] = useState<{ code: string; message: string; fields: Record<string, string> } | null>(null);
  const [cancelConfirmId, setCancelConfirmId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [draftTourId, setDraftTourId] = useState<string | null>(null);
  const [toursPage, setToursPage] = useState(0);
  const [tourFilter, setTourFilter] = useState<'ALL' | TourStatus>('ALL');

  const approvedQuery = useQuery({
    queryKey: ['approved-requests'],
    queryFn: () => apiFetch<PageResponse<HarvestRequestResponse>>('/harvest-requests?status=APPROVED'),
  });
  const availQuery = useQuery({
    queryKey: ['availability', tourDate],
    queryFn: () => apiFetch<ResourceAvailabilityResponse>(`/resources/availability?date=${tourDate}`),
  });
  const toursQuery = useQuery({
    queryKey: ['tours', toursPage, tourFilter],
    queryFn: () =>
      apiFetch<PageResponse<TourResponse>>(
        `/tours?page=${toursPage}&size=5${tourFilter !== 'ALL' ? `&status=${tourFilter}` : ''}`,
      ),
  });
  const teamLeadersQuery = useQuery({
    queryKey: ['team-leaders'],
    queryFn: () => apiFetch<UserResponse[]>('/users/team-leaders'),
  });

  const toggle = (list: string[], id: string, setter: (v: string[]) => void) =>
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const cancelMutation = useMutation({
    mutationFn: (tourId: string) =>
      apiFetch<TourResponse>(`/tours/${tourId}/cancel`, { method: 'POST' }),
    onSuccess: (_, tourId) => {
      setCancelConfirmId(null);
      setConflictBanner(null);
      if (tourId === draftTourId) setDraftTourId(null);
      qc.invalidateQueries({ queryKey: ['tours'] });
      qc.invalidateQueries({ queryKey: ['approved-requests'] });
      qc.invalidateQueries({ queryKey: ['availability', tourDate] });
    },
    onError: (err) => {
      setCancelConfirmId(null);
      if (err instanceof ApiClientError) {
        setConflictBanner({ code: err.apiError.code, message: err.apiError.message, fields: err.apiError.fieldErrors || {} });
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (tourId: string) =>
      apiFetch<void>(`/tours/${tourId}`, { method: 'DELETE' }),
    onSuccess: (_, tourId) => {
      setDeleteConfirmId(null);
      setConflictBanner(null);
      if (tourId === draftTourId) setDraftTourId(null);
      qc.invalidateQueries({ queryKey: ['tours'] });
    },
    onError: (err) => {
      setDeleteConfirmId(null);
      if (err instanceof ApiClientError) {
        setConflictBanner({ code: err.apiError.code, message: err.apiError.message, fields: err.apiError.fieldErrors || {} });
      }
    },
  });

  const planMutation = useMutation({
    mutationFn: async () => {
      let id = draftTourId;
      if (!id) {
        const draft = await apiFetch<TourResponse>('/tours', { method: 'POST', body: JSON.stringify({ tourDate }) });
        id = draft.id;
        setDraftTourId(id);
      }
      return apiFetch<TourResponse>(`/tours/${id}/plan`, {
        method: 'POST',
        body: JSON.stringify({
          teamLeaderId,
          vehicleIds: selectedVehicles,
          workerIds: selectedWorkers,
          binIds: selectedBins,
          stops: selectedRequests.map((reqId, i) => ({ harvestRequestId: reqId, sequence: i + 1 })),
        }),
      });
    },
    onSuccess: () => {
      setConflictBanner(null);
      setDraftTourId(null);
      setSelectedRequests([]);
      qc.invalidateQueries({ queryKey: ['tours'] });
      qc.invalidateQueries({ queryKey: ['approved-requests'] });
      qc.invalidateQueries({ queryKey: ['availability', tourDate] });
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        if (err.apiError.status === 404) setDraftTourId(null);
        setConflictBanner({ code: err.apiError.code, message: err.apiError.message, fields: err.apiError.fieldErrors || {} });
      }
    },
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <GlassCard className="p-5 lg:col-span-7 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-lg bg-olive-600/15 text-olive-700 grid place-items-center">
            <Route className="h-4 w-4" />
          </div>
          <div>
            <h1 className="font-display font-bold text-xl text-olive-900">Planificateur de tournée</h1>
            <p className="text-xs text-olive-700/75">Vérification temps réel des disponibilités dans MongoDB</p>
          </div>
        </div>

        {/* Bandeau 409 RESOURCE_CONFLICT — preuve visuelle Scénario D */}
        {conflictBanner && (
          <div className="p-3.5 rounded-xl bg-[#fee2e2] border border-[#b33a3a]/30 text-[#b33a3a] text-sm">
            <div className="flex items-center gap-2 font-semibold">
              <AlertOctagon className="h-4 w-4 shrink-0" />
              <span>{conflictBanner.code} — {conflictBanner.message}</span>
            </div>
            {Object.keys(conflictBanner.fields).length > 0 && (
              <ul className="mt-1.5 ml-6 list-disc text-xs space-y-0.5">
                {Object.entries(conflictBanner.fields).map(([k, v]) => (
                  <li key={k}><code className="font-semibold">{k}</code> : {v}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="tourDate" className="block text-xs font-medium text-olive-800 mb-1">Date de tournée</label>
            <input
              id="tourDate"
              type="date"
              value={tourDate}
              onChange={(e) => {
                setTourDate(e.target.value);
                setDraftTourId(null);
              }}
              className="w-full h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
            />
          </div>
          <div>
            <label htmlFor="leaderId" className="block text-xs font-medium text-olive-800 mb-1">Chef d&apos;équipe</label>
            <select
              id="leaderId"
              value={teamLeaderId}
              onChange={(e) => setTeamLeaderId(e.target.value)}
              className="w-full h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
            >
              <option value="">— Sélectionner un chef d&apos;équipe —</option>
              {teamLeadersQuery.data?.filter((u) => u.active).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 1. Demandes APPROVED */}
        <div className="p-3 rounded-xl glass-subtle space-y-1.5">
          <div className="text-xs font-semibold uppercase tracking-wide text-olive-800">
            1. Demandes APPROVED ({approvedQuery.data?.totalElements ?? 0})
          </div>
          {approvedQuery.data?.content.map((r) => (
            <label key={r.id} className="flex items-center gap-2 text-sm text-olive-900 cursor-pointer">
              <input type="checkbox" checked={selectedRequests.includes(r.id)} onChange={() => toggle(selectedRequests, r.id, setSelectedRequests)} />
              <span className="font-medium">{r.orchardName}</span>
              {r.type === 'URGENT' && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-700 uppercase tracking-wide">
                  URGENT
                </span>
              )}
              <span className="text-xs text-olive-700 tabnum">({r.estimatedQuantityKg} kg · {r.preferredDate})</span>
            </label>
          ))}
        </div>

        {/* 2. Véhicules libres */}
        <div className="p-3 rounded-xl glass-subtle space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-olive-800">
            <Truck className="h-3.5 w-3.5" /> 2. Véhicules libres le {tourDate}
          </div>
          <div className="flex flex-wrap gap-2">
            {availQuery.data?.vehicles.map((v) => (
              <label key={v.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg glass text-xs cursor-pointer">
                <input type="checkbox" checked={selectedVehicles.includes(v.id)} onChange={() => toggle(selectedVehicles, v.id, setSelectedVehicles)} />
                <span>{v.registration} ({v.capacityKg} kg)</span>
              </label>
            ))}
          </div>
        </div>

        {/* 3 & 4. Ouvriers + Bennes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3 rounded-xl glass-subtle space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-olive-800">
              <Users className="h-3.5 w-3.5" /> 3. Ouvriers libres
            </div>
            <div className="flex flex-wrap gap-1.5">
              {availQuery.data?.workers.slice(0, 10).map((w) => (
                <label key={w.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md glass text-xs cursor-pointer">
                  <input type="checkbox" checked={selectedWorkers.includes(w.id)} onChange={() => toggle(selectedWorkers, w.id, setSelectedWorkers)} />
                  <span>{w.fullName}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="p-3 rounded-xl glass-subtle space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-olive-800">
              <Package className="h-3.5 w-3.5" /> 4. Bennes libres
            </div>
            <div className="flex flex-wrap gap-1.5">
              {availQuery.data?.bins.slice(0, 10).map((b) => (
                <label key={b.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md glass text-xs cursor-pointer">
                  <input type="checkbox" checked={selectedBins.includes(b.id)} onChange={() => toggle(selectedBins, b.id, setSelectedBins)} />
                  <span>{b.code}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {(selectedRequests.length === 0 || selectedVehicles.length === 0 || selectedWorkers.length === 0 || selectedBins.length === 0 || !teamLeaderId.trim()) && !planMutation.isPending && (
          <p className="text-xs text-olive-700/70">
            Sélectionnez au moins une demande, un véhicule, un ouvrier, une benne et un chef d&apos;équipe pour planifier.
          </p>
        )}

        <button
          onClick={() => planMutation.mutate()}
          disabled={
            planMutation.isPending ||
            selectedRequests.length === 0 ||
            selectedVehicles.length === 0 ||
            selectedWorkers.length === 0 ||
            selectedBins.length === 0 ||
            !teamLeaderId.trim()
          }
          className="w-full sm:w-auto px-5 h-10 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer disabled:cursor-not-allowed"
        >
          {planMutation.isPending ? 'Planification…' : 'Créer et planifier la tournée'}
        </button>
      </GlassCard>

      <GlassCard className="p-5 lg:col-span-5 flex flex-col justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="font-display font-semibold text-base text-olive-900">
              Tournées ({toursQuery.data?.totalElements ?? 0})
            </h2>
            <select
              aria-label="Filtrer les tournées par statut"
              value={tourFilter}
              onChange={(e) => {
                setTourFilter(e.target.value as 'ALL' | TourStatus);
                setToursPage(0);
              }}
              className="h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 outline-none"
            >
              <option value="ALL">Tous les statuts</option>
              <option value="PLANNED">Planifiées</option>
              <option value="IN_PROGRESS">En cours</option>
              <option value="COMPLETED">Terminées</option>
              <option value="DRAFT">Brouillons</option>
              <option value="CANCELLED">Annulées</option>
            </select>
          </div>

          {toursQuery.isLoading && (
            <p className="text-xs text-olive-700/70">Chargement des tournées…</p>
          )}
          {!toursQuery.isLoading && (toursQuery.data?.content.length ?? 0) === 0 && (
            <p className="text-xs text-olive-700/70 py-4 text-center">Aucune tournée pour ce filtre.</p>
          )}

          <div className="space-y-2.5">
            {toursQuery.data?.content.map((t) => (
              <GlassCard key={t.id} variant="subtle" hover className="p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-olive-900 tabnum">Tournée du {t.tourDate}</span>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge style={tourStatusStyles[t.status]} size="sm" />
                    {(t.status === 'DRAFT' || t.status === 'PLANNED') && (
                      cancelConfirmId === t.id ? (
                        <div className="flex items-center gap-1">
                          <span className="text-[11px] text-[#b33a3a]">Annuler ?</span>
                          <button
                            onClick={() => cancelMutation.mutate(t.id)}
                            disabled={cancelMutation.isPending}
                            className="px-2 py-0.5 rounded text-xs font-semibold bg-[#b33a3a] text-white disabled:opacity-60 cursor-pointer"
                          >
                            Oui
                          </button>
                          <button
                            onClick={() => setCancelConfirmId(null)}
                            className="px-2 py-0.5 rounded text-xs font-semibold bg-white/60 text-olive-800 cursor-pointer"
                          >
                            Non
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => {
                            setDeleteConfirmId(null);
                            setCancelConfirmId(t.id);
                          }}
                          className="px-2 py-0.5 rounded text-xs font-medium text-[#b33a3a] hover:bg-[#fee2e2] transition-colors cursor-pointer"
                        >
                          Annuler
                        </button>
                      )
                    )}
                    {(t.status === 'DRAFT' || t.status === 'CANCELLED') && (
                      deleteConfirmId === t.id ? (
                        <div className="flex items-center gap-1">
                          <span className="text-[11px] text-[#b33a3a]">Suppr. ?</span>
                          <button
                            onClick={() => deleteMutation.mutate(t.id)}
                            disabled={deleteMutation.isPending}
                            className="px-2 py-0.5 rounded text-xs font-semibold bg-[#b33a3a] text-white disabled:opacity-60 cursor-pointer"
                          >
                            Oui
                          </button>
                          <button
                            onClick={() => setDeleteConfirmId(null)}
                            className="px-2 py-0.5 rounded text-xs font-semibold bg-white/60 text-olive-800 cursor-pointer"
                          >
                            Non
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          title="Supprimer cette tournée"
                          aria-label="Supprimer cette tournée"
                          onClick={() => {
                            setCancelConfirmId(null);
                            setDeleteConfirmId(t.id);
                          }}
                          className="p-1 rounded text-[#b33a3a] hover:bg-[#fee2e2] transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )
                    )}
                  </div>
                </div>
                <p className="text-xs text-olive-700/80 mt-1 tabnum">
                  {t.stops.length} arrêt(s) · {t.vehicleIds.length} véhicule(s) · {t.workerIds.length} ouvrier(s) · {t.binIds.length} benne(s)
                </p>
              </GlassCard>
            ))}
          </div>
        </div>

        {(toursQuery.data?.totalPages ?? 0) > 1 && (
          <div className="flex items-center justify-between pt-3 border-t border-olive-900/10">
            <button
              type="button"
              onClick={() => setToursPage((p) => Math.max(0, p - 1))}
              disabled={toursPage === 0}
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg glass-subtle text-xs font-semibold text-olive-900 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Précédent
            </button>
            <span className="text-xs text-olive-800 font-medium tabnum">
              Page {toursPage + 1} / {toursQuery.data?.totalPages ?? 1}
            </span>
            <button
              type="button"
              onClick={() => setToursPage((p) => Math.min((toursQuery.data?.totalPages ?? 1) - 1, p + 1))}
              disabled={toursPage + 1 >= (toursQuery.data?.totalPages ?? 1)}
              className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg glass-subtle text-xs font-semibold text-olive-900 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              Suivant
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </GlassCard>
    </div>
  );
}
