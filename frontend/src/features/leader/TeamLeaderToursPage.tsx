import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ChevronLeft, ChevronRight, Flag, Info, MapPin, Play, Printer, Route } from 'lucide-react';
import { ApiClientError, apiFetch } from '../../api/http';
import { GlassCard } from '../../components/GlassCard';
import { StatusBadge } from '../../components/StatusBadge';
import { TourRoadmapSheet } from '../../components/TourRoadmapSheet';
import { usePrintTour } from '../../hooks/usePrintTour';
import { tourStatusStyles } from '../_shared/statusStyles';
import type { OrchardMapFeatureCollection, PageResponse, TourResponse } from '../../types/contract';

export function TeamLeaderToursPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [qtyByStop, setQtyByStop] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toursPage, setToursPage] = useState(0);
  const { printingTourId, tourToPrint, printError, printTour } = usePrintTour();

  const toursQuery = useQuery({
    queryKey: ['leader-tours', toursPage],
    queryFn: () => apiFetch<PageResponse<TourResponse>>(`/tours?page=${toursPage}&size=5`),
  });

  const mapLookupQuery = useQuery({
    queryKey: ['orchards-map-lookup'],
    queryFn: () => apiFetch<OrchardMapFeatureCollection>('/orchards/map?bbox=-180,-90,180,90'),
    staleTime: 60_000,
  });

  const coordsByOrchardId = useMemo(() => {
    const map: Record<string, [number, number]> = {};
    for (const f of mapLookupQuery.data?.features ?? []) {
      map[f.properties.orchardId] = f.geometry.coordinates;
    }
    return map;
  }, [mapLookupQuery.data]);

  const openTourOnMap = (t: TourResponse, specificOrchardId?: string, specificName?: string) => {
    const targetStop = specificOrchardId
      ? t.stops.find((s) => s.orchardId === specificOrchardId)
      : t.stops[0];
    const orchardId = specificOrchardId ?? targetStop?.orchardId ?? '';
    const coords = orchardId ? coordsByOrchardId[orchardId] : undefined;
    const [lon, lat] = coords ?? [10.76, 34.73];
    const label = specificName ?? `Tournée ${t.tourDate}`;
    navigate(`/map?lat=${lat}&lon=${lon}&zoom=14&orchard=${encodeURIComponent(orchardId)}&label=${encodeURIComponent(label)}`);
  };

  const shouldIgnoreDblClick = (target: EventTarget | null) =>
    target instanceof HTMLElement && Boolean(target.closest('button, input, select, textarea, a'));

  const action = useMutation({
    mutationFn: ({ url, body }: { url: string; body?: unknown }) =>
      apiFetch<TourResponse>(url, { method: 'POST', body: body ? JSON.stringify(body) : undefined }),
    onSuccess: () => {
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ['leader-tours'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur tournée'),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2.5 flex-wrap">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-lg bg-olive-600/15 text-olive-700 grid place-items-center">
            <Route className="h-4 w-4" />
          </div>
          <div>
            <h1 className="font-display font-bold text-xl text-olive-900">
              Mes tournées assignées ({toursQuery.data?.totalElements ?? 0})
            </h1>
            <p className="text-xs text-olive-700/75">Double-clic sur une tournée ou un arrêt : voir sur la carte</p>
          </div>
        </div>
      </div>

      {(errorMsg || printError) && (
        <div className="px-3.5 py-2.5 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-sm font-medium">
          {errorMsg || printError}
        </div>
      )}
      {toursQuery.isLoading && <p className="text-sm text-olive-700/70">Chargement…</p>}
      {toursQuery.data?.content.length === 0 && <GlassCard className="p-5 text-sm text-olive-700">Aucune tournée assignée.</GlassCard>}

      {toursQuery.data?.content.map((t) => {
        const allStopsCompleted = t.stops.length > 0 && t.stops.every((s) => s.status === 'COMPLETED');
        return (
        <GlassCard
          key={t.id}
          hover
          title="Double-clic : voir sur la carte"
          onDoubleClick={(e) => {
            if (!shouldIgnoreDblClick(e.target)) openTourOnMap(t);
          }}
          className="p-5 space-y-4 cursor-pointer"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 select-none" style={{ touchAction: 'manipulation' }}>
            <div>
              <h2 className="font-display font-bold text-lg text-olive-900 tabnum">Tournée du {t.tourDate}</h2>
              <p className="text-xs text-olive-700/75 tabnum">{t.stops.length} arrêt(s) ordonné(s)</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openTourOnMap(t)}
                title="Voir sur la carte"
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg glass-subtle hover:bg-olive-600/15 text-olive-900 text-xs font-medium cursor-pointer"
              >
                <MapPin className="h-3.5 w-3.5" /> Carte
              </button>
              <button
                type="button"
                onClick={() => printTour(t.id)}
                disabled={printingTourId === t.id}
                title="Imprimer ou enregistrer en PDF"
                className="inline-flex items-center gap-1.5 px-3 h-8 rounded-lg glass-subtle hover:bg-olive-600/15 text-olive-800 text-xs font-semibold print:hidden transition-colors cursor-pointer disabled:opacity-60"
              >
                <Printer className="h-3.5 w-3.5 text-olive-700" />
                <span>{printingTourId === t.id ? 'Préparation…' : 'Feuille de route (PDF)'}</span>
              </button>
              <StatusBadge style={tourStatusStyles[t.status]} />
              {t.status === 'PLANNED' && (
                <button
                  onClick={() => action.mutate({ url: `/tours/${t.id}/start` })}
                  className="inline-flex items-center gap-1.5 px-3.5 h-8 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-semibold cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5" /> Démarrer
                </button>
              )}
              {t.status === 'IN_PROGRESS' && (
                <button
                  onClick={() => action.mutate({ url: `/tours/${t.id}/complete` })}
                  disabled={!allStopsCompleted || action.isPending}
                  title={
                    allStopsCompleted
                      ? 'Passe la tournée de En cours à Terminée'
                      : 'Validez tous les arrêts avant de clôturer la tournée'
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 h-8 rounded-lg bg-ochre-500 hover:bg-ochre-600 disabled:opacity-50 text-cream-50 text-xs font-semibold cursor-pointer disabled:cursor-not-allowed"
                >
                  <Flag className="h-3.5 w-3.5" /> Clôturer la tournée
                </button>
              )}
            </div>
          </div>

          <ol className="space-y-2.5">
            {t.stops.map((s) => (
              <li
                key={s.stopId}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (!shouldIgnoreDblClick(e.target)) openTourOnMap(t, s.orchardId, s.orchardName);
                }}
                className="p-3.5 rounded-xl glass-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <div className="h-7 w-7 rounded-full bg-olive-600/15 text-olive-800 font-display font-bold text-xs grid place-items-center shrink-0 tabnum">
                    {s.sequence}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-olive-900">{s.orchardName}</span>
                      <button
                        type="button"
                        onClick={() => openTourOnMap(t, s.orchardId, s.orchardName)}
                        title="Voir ce verger sur la carte"
                        className="p-1 rounded hover:bg-olive-600/15 text-olive-700 cursor-pointer"
                      >
                        <MapPin className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="text-xs text-olive-700/80 tabnum">
                      Prévu : <strong>{s.plannedQuantityKg} kg</strong>
                      {s.status === 'COMPLETED' && (
                        <> · Récolté : <strong className="text-[#1b5e20]">{s.actualQuantityKg} kg</strong></>
                      )}
                    </div>
                  </div>
                </div>

                {t.status === 'IN_PROGRESS' && s.status === 'PLANNED' ? (
                  <div className="flex flex-col items-end gap-1">
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        placeholder="Quantité (kg)"
                        value={qtyByStop[s.stopId] ?? String(s.plannedQuantityKg)}
                        onChange={(e) => setQtyByStop({ ...qtyByStop, [s.stopId]: e.target.value })}
                        className="w-28 h-8 px-2.5 rounded-lg glass-strong text-sm text-olive-900 tabnum outline-none"
                      />
                      <button
                        onClick={() =>
                          action.mutate({
                            url: `/tours/${t.id}/stops/${s.stopId}/complete`,
                            body: { actualQuantityKg: Number(qtyByStop[s.stopId] ?? s.plannedQuantityKg), note: null },
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 h-8 rounded-lg bg-olive-600 text-cream-50 text-xs font-medium cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Valider
                      </button>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[10px] text-olive-700/75">
                      <Info className="h-3 w-3 shrink-0" />
                      La quantité réelle est enregistrée et notifiée à l&apos;agriculteur (tout écart est toléré).
                    </span>
                  </div>
                ) : (
                  <span className="text-xs font-medium text-olive-700">{s.status}</span>
                )}
              </li>
            ))}
          </ol>
        </GlassCard>
        );
      })}

      {(toursQuery.data?.totalPages ?? 0) > 1 && (
        <GlassCard className="p-3.5 flex items-center justify-between">
          <span className="text-xs text-olive-700/70 tabnum">
            Page {toursPage + 1} / {toursQuery.data?.totalPages ?? 1} · {toursQuery.data?.totalElements ?? 0} tournée(s)
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setToursPage((p) => Math.max(0, p - 1))}
              disabled={toursPage === 0}
              className="p-1.5 rounded-lg glass-subtle text-olive-800 disabled:opacity-30 hover:bg-olive-600/10 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setToursPage((p) => p + 1)}
              disabled={!toursQuery.data || toursPage >= toursQuery.data.totalPages - 1}
              className="p-1.5 rounded-lg glass-subtle text-olive-800 disabled:opacity-30 hover:bg-olive-600/10 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </GlassCard>
      )}
      <TourRoadmapSheet tour={tourToPrint} />
    </div>
  );
}
