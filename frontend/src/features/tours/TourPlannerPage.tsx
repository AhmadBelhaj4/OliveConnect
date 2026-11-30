import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertOctagon,
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Printer,
  Route,
  Trash2,
  X,
} from 'lucide-react';
import { ApiClientError, apiFetch } from '../../api/http';
import { GlassCard } from '../../components/GlassCard';
import { SearchableMultiSelect } from '../../components/SearchableMultiSelect';
import { SearchableSelect } from '../../components/SearchableSelect';
import { StatusBadge } from '../../components/StatusBadge';
import { TourRoadmapSheet } from '../../components/TourRoadmapSheet';
import { usePrintTour } from '../../hooks/usePrintTour';
import { useAuth } from '../auth/AuthContext';
import { tourStatusStyles } from '../_shared/statusStyles';
import type {
  HarvestRequestResponse,
  PageResponse,
  ResourceAvailabilityResponse,
  TourResponse,
  TourStatus,
} from '../../types/contract';
import type { LeaderAvailabilityResponse, TourDetailsResponse } from '../../types/extensions';

export function TourPlannerPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { user } = useAuth();
  const canPlan = user?.role === 'COLLECTION_MANAGER' || user?.role === 'ADMIN';
  const { printingTourId, tourToPrint, printError, printTour } = usePrintTour();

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
  const [detailsTourId, setDetailsTourId] = useState<string | null>(null);

  const approvedQuery = useQuery({
    queryKey: ['approved-requests'],
    queryFn: () => apiFetch<PageResponse<HarvestRequestResponse>>('/harvest-requests?status=APPROVED&size=100'),
    enabled: canPlan,
  });
  const availQuery = useQuery({
    queryKey: ['availability', tourDate],
    queryFn: () => apiFetch<ResourceAvailabilityResponse>(`/resources/availability?date=${tourDate}`),
    enabled: canPlan,
  });
  const leadersAvailQuery = useQuery({
    queryKey: ['leaders-availability', tourDate],
    queryFn: () => apiFetch<LeaderAvailabilityResponse[]>(`/tours/leaders-availability?date=${tourDate}`),
    enabled: canPlan,
  });
  const toursQuery = useQuery({
    queryKey: ['tours', toursPage, tourFilter],
    queryFn: () =>
      apiFetch<PageResponse<TourResponse>>(
        `/tours?page=${toursPage}&size=5${tourFilter !== 'ALL' ? `&status=${tourFilter}` : ''}`,
      ),
  });
  const detailsQuery = useQuery({
    queryKey: ['tour-details', detailsTourId],
    queryFn: () => apiFetch<TourDetailsResponse>(`/tours/${detailsTourId}/details`),
    enabled: Boolean(detailsTourId),
  });

  // Drop stale selections when tourDate / availability changes
  useEffect(() => {
    if (!availQuery.data) return;
    const availVehicles = new Set(availQuery.data.vehicles.map((v) => v.id));
    const availWorkers = new Set(availQuery.data.workers.map((w) => w.id));
    const availBins = new Set(availQuery.data.bins.map((b) => b.id));
    setSelectedVehicles((prev) => prev.filter((id) => availVehicles.has(id)));
    setSelectedWorkers((prev) => prev.filter((id) => availWorkers.has(id)));
    setSelectedBins((prev) => prev.filter((id) => availBins.has(id)));
  }, [availQuery.data]);

  useEffect(() => {
    if (!leadersAvailQuery.data || !teamLeaderId) return;
    const leader = leadersAvailQuery.data.find((l) => l.leaderId === teamLeaderId);
    if (!leader || leader.busy) {
      setTeamLeaderId('');
    }
  }, [leadersAvailQuery.data, teamLeaderId]);

  useEffect(() => {
    if (!detailsTourId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailsTourId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailsTourId]);

  const approvedMap = useMemo(
    () => new Map((approvedQuery.data?.content ?? []).map((r) => [r.id, r])),
    [approvedQuery.data],
  );

  const totalPlannedKg = useMemo(
    () => selectedRequests.reduce((sum, id) => sum + (approvedMap.get(id)?.estimatedQuantityKg ?? 0), 0),
    [selectedRequests, approvedMap],
  );

  const totalVehicleCapKg = useMemo(() => {
    const vMap = new Map((availQuery.data?.vehicles ?? []).map((v) => [v.id, v.capacityKg]));
    return selectedVehicles.reduce((sum, id) => sum + (vMap.get(id) ?? 0), 0);
  }, [selectedVehicles, availQuery.data]);

  const totalBinCapKg = useMemo(() => {
    const bMap = new Map((availQuery.data?.bins ?? []).map((b) => [b.id, b.capacityKg]));
    return selectedBins.reduce((sum, id) => sum + (bMap.get(id) ?? 0), 0);
  }, [selectedBins, availQuery.data]);

  const insufficientBins = selectedRequests.length > 0 && selectedRequests.length > selectedBins.length;

  const moveStop = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= selectedRequests.length) return;
    const next = [...selectedRequests];
    [next[index], next[target]] = [next[target], next[index]];
    setSelectedRequests(next);
  };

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
      qc.invalidateQueries({ queryKey: ['leaders-availability', tourDate] });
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
      setSelectedVehicles([]);
      setSelectedWorkers([]);
      setSelectedBins([]);
      setTeamLeaderId('');
      qc.invalidateQueries({ queryKey: ['tours'] });
      qc.invalidateQueries({ queryKey: ['approved-requests'] });
      qc.invalidateQueries({ queryKey: ['availability', tourDate] });
      qc.invalidateQueries({ queryKey: ['leaders-availability', tourDate] });
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        setConflictBanner({
          code: err.apiError.code,
          message: err.apiError.message,
          fields: err.apiError.fieldErrors || {},
        });
      }
    },
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {canPlan ? (
        <GlassCard className="p-5 lg:col-span-7 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-olive-600/15 text-olive-700 grid place-items-center">
              <Route className="h-4 w-4" />
            </div>
            <div>
              <h1 className="font-display font-bold text-xl text-olive-900">Planifier une tournée</h1>
              <p className="text-xs text-olive-700/75">Sélection filtrable des demandes, chef d&apos;équipe et ressources</p>
            </div>
          </div>

          {conflictBanner && (
            <div className="p-3.5 rounded-xl bg-[#fee2e2] border border-[#b33a3a]/25 text-[#b33a3a] space-y-1">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <AlertOctagon className="h-4 w-4 shrink-0" />
                {conflictBanner.code} — {conflictBanner.message}
              </div>
              {Object.entries(conflictBanner.fields).map(([k, v]) => (
                <div key={k} className="text-xs ml-6">
                  <strong>{k}</strong> : {v}
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="tour-date" className="block text-xs font-medium text-olive-800 mb-1">
                Date de la tournée
              </label>
              <input
                id="tour-date"
                type="date"
                value={tourDate}
                onChange={(e) => {
                  setTourDate(e.target.value);
                  setDraftTourId(null);
                }}
                className="w-full h-10 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
              />
            </div>
            <div>
              <label htmlFor="tour-leader-select" className="block text-xs font-medium text-olive-800 mb-1">
                Chef d&apos;équipe
              </label>
              <SearchableSelect
                id="tour-leader-select"
                aria-label="Chef d'équipe"
                placeholder="Rechercher un chef…"
                isLoading={leadersAvailQuery.isLoading}
                value={teamLeaderId}
                onChange={setTeamLeaderId}
                options={(leadersAvailQuery.data ?? []).map((l) => ({
                  value: l.leaderId,
                  label: l.fullName,
                  description: l.phone ?? undefined,
                  disabled: l.busy,
                  hint: l.busy ? 'Déjà affecté ce jour' : undefined,
                }))}
              />
            </div>
          </div>

          {/* 1. Demandes APPROVED */}
          <div className="p-3 rounded-xl glass-subtle space-y-2">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-olive-800">
                1. Demandes APPROVED ({approvedQuery.data?.totalElements ?? 0})
              </div>
              <p className="text-[11px] text-olive-700/75">Les vergers à récolter lors de cette tournée</p>
            </div>
            <SearchableMultiSelect
              id="picker-requests"
              aria-label="Demandes approuvées"
              placeholder="Rechercher un verger approuvé…"
              max={20}
              isLoading={approvedQuery.isLoading}
              value={selectedRequests}
              onChange={setSelectedRequests}
              options={(approvedQuery.data?.content ?? []).map((r) => ({
                value: r.id,
                label: r.orchardName,
                badge: r.type === 'URGENT' ? 'URGENT' : undefined,
                description: `${r.estimatedQuantityKg} kg · ${r.preferredDate}`,
              }))}
            />
            {selectedRequests.length > 0 && (
              <div className="space-y-1 pt-1">
                <div className="text-[11px] font-semibold text-olive-800">Ordre des arrêts (1..{selectedRequests.length}) :</div>
                {selectedRequests.map((id, idx) => {
                  const r = approvedMap.get(id);
                  return (
                    <div key={id} className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-white/50 text-xs">
                      <span className="truncate">
                        <strong className="tabnum">{idx + 1}.</strong> {r?.orchardName ?? id}{' '}
                        <span className="text-olive-700/80 tabnum">({r?.estimatedQuantityKg ?? 0} kg)</span>
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveStop(idx, -1)}
                          disabled={idx === 0}
                          aria-label="Monter l'arrêt"
                          className="p-1 rounded hover:bg-olive-900/10 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveStop(idx, 1)}
                          disabled={idx === selectedRequests.length - 1}
                          aria-label="Descendre l'arrêt"
                          className="p-1 rounded hover:bg-olive-900/10 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. Véhicules libres */}
          <div className="p-3 rounded-xl glass-subtle space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wide text-olive-800">
                  2. Véhicules libres ({availQuery.data?.vehicles.length ?? 0})
                </span>
                <p className="text-[11px] text-olive-700/75">Les camions/tracteurs qui transporteront les bennes</p>
              </div>
              {selectedRequests.length > 0 && (
                <span
                  className={`text-[11px] font-medium tabnum ${
                    totalVehicleCapKg < totalPlannedKg ? 'text-[#b45309]' : 'text-[#2e7d32]'
                  }`}
                >
                  Capacité : {totalVehicleCapKg} kg / Prévu : {totalPlannedKg} kg
                </span>
              )}
            </div>
            <SearchableMultiSelect
              id="picker-vehicles"
              aria-label="Véhicules libres"
              placeholder="Rechercher par immatriculation…"
              max={10}
              isLoading={availQuery.isLoading}
              value={selectedVehicles}
              onChange={setSelectedVehicles}
              options={(availQuery.data?.vehicles ?? []).map((v) => ({
                value: v.id,
                label: v.registration,
                description: `${v.type} · ${v.capacityKg} kg`,
              }))}
            />
          </div>

          {/* 3 & 4. Ouvriers + Bennes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-xl glass-subtle space-y-2">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-olive-800">
                  3. Ouvriers libres ({availQuery.data?.workers.length ?? 0})
                </div>
                <p className="text-[11px] text-olive-700/75">L&apos;équipe de cueillette</p>
              </div>
              <SearchableMultiSelect
                id="picker-workers"
                aria-label="Ouvriers libres"
                placeholder="Rechercher un ouvrier…"
                max={30}
                isLoading={availQuery.isLoading}
                value={selectedWorkers}
                onChange={setSelectedWorkers}
                options={(availQuery.data?.workers ?? []).map((w) => ({
                  value: w.id,
                  label: w.fullName,
                  description: `${w.skills.join(', ')} · ${w.phone}`,
                }))}
              />
            </div>

            <div className="p-3 rounded-xl glass-subtle space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-olive-800">
                    4. Bennes libres ({availQuery.data?.bins.length ?? 0})
                  </div>
                  <p className="text-[11px] text-olive-700/75">1 benne min. par arrêt</p>
                </div>
                {selectedRequests.length > 0 && (
                  <span
                    className={`text-[11px] font-medium tabnum ${
                      totalBinCapKg < totalPlannedKg ? 'text-[#b45309]' : 'text-[#2e7d32]'
                    }`}
                  >
                    {totalBinCapKg} / {totalPlannedKg} kg
                  </span>
                )}
              </div>
              <SearchableMultiSelect
                id="picker-bins"
                aria-label="Bennes libres"
                placeholder="Rechercher une benne…"
                max={20}
                isLoading={availQuery.isLoading}
                value={selectedBins}
                onChange={setSelectedBins}
                options={(availQuery.data?.bins ?? []).map((b) => ({
                  value: b.id,
                  label: b.code,
                  description: `${b.capacityKg} kg`,
                }))}
              />
            </div>
          </div>

          {insufficientBins && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#fef3c7] text-[#92400e] border border-[#f59e0b]/30 text-xs font-medium space-y-1">
              <div>
                ⚠️ Vous avez <strong>{selectedRequests.length}</strong> demande(s) sélectionnée(s) mais seulement{' '}
                <strong>{selectedBins.length}</strong> benne(s). Chaque arrêt nécessite au moins une benne.
              </div>
              <div className="text-[11px] opacity-90">
                {(availQuery.data?.bins.length ?? 0) === 0
                  ? 'Aucune benne libre à cette date : choisissez une autre date ou ajoutez/libérez des bennes dans Ressources.'
                  : 'Sélectionnez davantage de bennes ou réduisez le nombre de demandes.'}
              </div>
            </div>
          )}

          <button
            onClick={() => planMutation.mutate()}
            disabled={
              planMutation.isPending ||
              !teamLeaderId ||
              selectedRequests.length === 0 ||
              selectedVehicles.length === 0 ||
              selectedWorkers.length === 0 ||
              selectedBins.length === 0 ||
              insufficientBins
            }
            className="w-full h-10 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
          >
            {planMutation.isPending ? 'Planification…' : 'Créer & Planifier la tournée'}
          </button>
        </GlassCard>
      ) : (
        <div className="lg:col-span-12 px-4 py-2.5 rounded-xl glass-subtle text-xs text-olive-800 font-medium">
          Mode consultation ({user?.role}) — Seul le responsable collecte (<code>COLLECTION_MANAGER</code>) peut planifier ou annuler une tournée. Cliquez sur une tournée pour afficher ses détails.
        </div>
      )}

      {/* Liste des tournées */}
      <GlassCard className={`p-5 ${canPlan ? 'lg:col-span-5' : 'lg:col-span-12'} flex flex-col justify-between gap-4`}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display font-bold text-lg text-olive-900">
              Tournées ({toursQuery.data?.totalElements ?? 0})
            </h2>
            <select
              aria-label="Filtrer par statut"
              value={tourFilter}
              onChange={(e) => {
                setTourFilter(e.target.value as 'ALL' | TourStatus);
                setToursPage(0);
              }}
              className="h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 outline-none"
            >
              <option value="ALL">Tous statuts</option>
              <option value="PLANNED">Planifiées</option>
              <option value="IN_PROGRESS">En cours</option>
              <option value="COMPLETED">Terminées</option>
              <option value="DRAFT">Brouillons</option>
              <option value="CANCELLED">Annulées</option>
            </select>
          </div>

          {printError && (
            <div className="px-3 py-2 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-xs font-medium">{printError}</div>
          )}
          {toursQuery.isLoading && <p className="text-xs text-olive-700/70">Chargement…</p>}
          {toursQuery.data?.content.length === 0 && (
            <p className="text-xs text-olive-700/70">Aucune tournée pour ce filtre.</p>
          )}

          <div className="space-y-2.5">
            {toursQuery.data?.content.map((t) => (
              <GlassCard
                key={t.id}
                variant="subtle"
                role="button"
                tabIndex={0}
                onClick={() => setDetailsTourId(t.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setDetailsTourId(t.id);
                  }
                }}
                className="p-3.5 cursor-pointer hover:bg-white/70 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="font-display text-sm text-olive-900 tabnum">{t.tourDate}</strong>
                  <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <StatusBadge style={tourStatusStyles[t.status]} size="sm" />
                    {canPlan && (t.status === 'DRAFT' || t.status === 'PLANNED') && (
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

      {/* Modal Détails tournée (R9) */}
      {detailsTourId && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDetailsTourId(null)}
        >
          <GlassCard
            variant="strong"
            className="w-full max-w-3xl max-h-[88vh] overflow-y-auto p-5 space-y-4 bg-white/95"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-olive-900/10 pb-3">
              <div>
                <h2 className="font-display font-bold text-lg text-olive-900">
                  Détails de la tournée {detailsQuery.data ? `du ${detailsQuery.data.tourDate}` : ''}
                </h2>
                {detailsQuery.data && (
                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                    <StatusBadge style={tourStatusStyles[detailsQuery.data.status]} size="sm" />
                    <span className="text-xs text-olive-700/80 tabnum">
                      Prévu : {detailsQuery.data.totals.plannedKg} kg · Récolté : {detailsQuery.data.totals.actualKg} kg
                    </span>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                {detailsQuery.data && (
                  <button
                    type="button"
                    onClick={() => printTour(detailsQuery.data.id)}
                    disabled={printingTourId === detailsQuery.data.id}
                    className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    {printingTourId === detailsQuery.data.id ? 'Préparation…' : 'Imprimer la feuille de route'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailsTourId(null)}
                  aria-label="Fermer"
                  className="p-1.5 rounded-lg hover:bg-olive-900/10 text-olive-800 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {detailsQuery.isLoading && <p className="text-sm text-olive-700/75">Chargement des détails…</p>}
            {detailsQuery.isError && (
              <div className="px-3 py-2 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-xs font-medium">
                {detailsQuery.error instanceof ApiClientError
                  ? detailsQuery.error.apiError.message
                  : 'Impossible de charger les détails.'}
              </div>
            )}

            {detailsQuery.data && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl glass-subtle text-xs space-y-1">
                    <div className="font-bold uppercase text-olive-700">Chef d&apos;équipe</div>
                    <div className="text-olive-900 font-semibold">
                      {detailsQuery.data.teamLeader?.fullName ?? 'Non assigné'}
                    </div>
                    {detailsQuery.data.teamLeader?.phone && (
                      <div className="text-olive-700 tabnum">{detailsQuery.data.teamLeader.phone}</div>
                    )}
                  </div>
                  <div className="p-3 rounded-xl glass-subtle text-xs space-y-1">
                    <div className="font-bold uppercase text-olive-700">Capacités</div>
                    <div className="text-olive-900 tabnum">
                      Véhicules : <strong>{detailsQuery.data.totals.vehicleCapacityKg} kg</strong>
                    </div>
                    <div className="text-olive-900 tabnum">
                      Bennes : <strong>{detailsQuery.data.totals.binCapacityKg} kg</strong>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-xl glass-subtle space-y-1">
                    <div className="font-bold uppercase text-olive-700">
                      Véhicules ({detailsQuery.data.vehicles.length})
                    </div>
                    {detailsQuery.data.vehicles.map((v) => (
                      <div key={v.id} className="text-olive-900 tabnum">
                        {v.registration} ({v.capacityKg} kg)
                      </div>
                    ))}
                  </div>
                  <div className="p-3 rounded-xl glass-subtle space-y-1">
                    <div className="font-bold uppercase text-olive-700">
                      Ouvriers ({detailsQuery.data.workers.length})
                    </div>
                    {detailsQuery.data.workers.map((w) => (
                      <div key={w.id} className="text-olive-900">
                        {w.fullName} {w.phone ? `· ${w.phone}` : ''}
                      </div>
                    ))}
                  </div>
                  <div className="p-3 rounded-xl glass-subtle space-y-1">
                    <div className="font-bold uppercase text-olive-700">
                      Bennes ({detailsQuery.data.bins.length})
                    </div>
                    {detailsQuery.data.bins.map((b) => (
                      <div key={b.id} className="text-olive-900 tabnum">
                        {b.code} ({b.capacityKg} kg)
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase text-olive-700">
                    Arrêts ({detailsQuery.data.stops.length})
                  </div>
                  {detailsQuery.data.stops.map((s) => (
                    <div key={s.stopId} className="p-3 rounded-xl glass-subtle flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-semibold text-olive-900">
                          {s.sequence}. {s.orchardName}
                        </div>
                        <div className="text-olive-700/80">
                          Agriculteur : {s.farmerName} {s.farmerPhone ? `(${s.farmerPhone})` : ''} · Prévu :{' '}
                          <strong className="tabnum">{s.plannedQuantityKg} kg</strong>
                          {s.actualQuantityKg != null && (
                            <>
                              {' '}· Récolté : <strong className="text-[#1b5e20] tabnum">{s.actualQuantityKg} kg</strong>
                            </>
                          )}
                        </div>
                        {s.note && <div className="text-olive-700 italic mt-0.5">{s.note}</div>}
                      </div>
                      {s.location && (
                        <button
                          type="button"
                          onClick={() => {
                            const [lon, lat] = s.location!.coordinates;
                            setDetailsTourId(null);
                            navigate(
                              `/map?lat=${lat}&lon=${lon}&zoom=17&orchard=${encodeURIComponent(s.orchardId)}&label=${encodeURIComponent(s.orchardName)}`,
                            );
                          }}
                          className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg glass text-olive-900 font-medium hover:bg-olive-600/15 cursor-pointer"
                        >
                          <MapPin className="h-3 w-3" />
                          Voir sur la carte
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </GlassCard>
        </div>
      )}

      <TourRoadmapSheet tour={tourToPrint} />
    </div>
  );
}
