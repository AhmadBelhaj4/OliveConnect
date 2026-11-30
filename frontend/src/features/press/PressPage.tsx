import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, ClipboardCheck, Factory, Trash2 } from 'lucide-react';
import { ApiClientError, apiFetch } from '../../api/http';
import { GlassCard } from '../../components/GlassCard';
import { SearchableSelect } from '../../components/SearchableSelect';
import { StatusBadge } from '../../components/StatusBadge';
import { useAuth } from '../auth/AuthContext';
import { qualityGradeStyles, tourStatusStyles } from '../_shared/statusStyles';
import { cn } from '../../lib/utils';
import type {
  BinResponse,
  PageResponse,
  PressReceptionResponse,
  PressResponse,
  QualityGrade,
  TourResponse,
} from '../../types/contract';

const QUALITY_OPTIONS: { grade: QualityGrade; title: string; subtitle: string }[] = [
  { grade: 'A', title: 'Grade A', subtitle: 'Extra vierge · olives saines' },
  { grade: 'B', title: 'Grade B', subtitle: 'Vierge · qualité standard' },
  { grade: 'C', title: 'Grade C', subtitle: 'Courante · récolte tardive' },
];

export function PressPage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const canManagePress = user?.role === 'PRESS_MANAGER' || user?.role === 'ADMIN';
  const isAdmin = user?.role === 'ADMIN';

  const [pressId, setPressId] = useState('');
  const [tourId, setTourId] = useState('');
  const [binId, setBinId] = useState('');
  const [weightKg, setWeightKg] = useState('450');
  const [qualityGrade, setQualityGrade] = useState<QualityGrade>('A');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [historyPage, setHistoryPage] = useState(0);
  const [pressPage, setPressPage] = useState(0);
  const [pressSort, setPressSort] = useState<'name' | 'capacity_desc' | 'pct_desc'>('name');
  const [pressFilter, setPressFilter] = useState('');
  const [confirmDeletePressId, setConfirmDeletePressId] = useState<string | null>(null);
  const [confirmDeleteReceptionId, setConfirmDeleteReceptionId] = useState<string | null>(null);
  const [capacityDraft, setCapacityDraft] = useState<Record<string, string>>({});
  const [capacityError, setCapacityError] = useState<Record<string, string>>({});

  const pressesQuery = useQuery({
    queryKey: ['presses'],
    queryFn: () => apiFetch<PageResponse<PressResponse>>('/presses?size=100'),
  });
  const receptionsQuery = useQuery({
    queryKey: ['press-receptions', historyPage],
    queryFn: () => apiFetch<PageResponse<PressReceptionResponse>>(`/press-receptions?page=${historyPage}&size=5`),
  });
  const allReceptionsQuery = useQuery({
    queryKey: ['press-receptions', 'all-for-dedup'],
    queryFn: () => apiFetch<PageResponse<PressReceptionResponse>>('/press-receptions?size=100'),
    enabled: canManagePress,
  });
  const toursQuery = useQuery({
    queryKey: ['tours-for-press'],
    queryFn: () => apiFetch<PageResponse<TourResponse>>('/tours?size=100'),
  });
  const binsQuery = useQuery({
    queryKey: ['bins-for-press'],
    queryFn: () => apiFetch<PageResponse<BinResponse>>('/resources/bins?size=100'),
  });

  const pressMap = useMemo(
    () => new Map((pressesQuery.data?.content ?? []).map((p) => [p.id, p])),
    [pressesQuery.data],
  );
  const tourMap = useMemo(
    () => new Map((toursQuery.data?.content ?? []).map((t) => [t.id, t])),
    [toursQuery.data],
  );
  const binMap = useMemo(
    () => new Map((binsQuery.data?.content ?? []).map((b) => [b.id, b])),
    [binsQuery.data],
  );

  const eligibleTours = useMemo(
    () => (toursQuery.data?.content ?? []).filter((t) => t.status === 'IN_PROGRESS' || t.status === 'COMPLETED'),
    [toursQuery.data],
  );

  const receivedPairs = useMemo(() => {
    const set = new Set<string>();
    const list = allReceptionsQuery.data?.content ?? receptionsQuery.data?.content ?? [];
    for (const r of list) set.add(`${r.tourId}:${r.binId}`);
    return set;
  }, [allReceptionsQuery.data, receptionsQuery.data]);

  const selectedPress = pressMap.get(pressId);
  const selectedTour = tourMap.get(tourId);
  const selectedBin = binMap.get(binId);

  const tourBins = useMemo(() => {
    if (!selectedTour) return [];
    return selectedTour.binIds.map(
      (id) => binMap.get(id) ?? { id, code: `Benne (${id.slice(-6)})`, capacityKg: 0, status: 'AVAILABLE' as const },
    );
  }, [selectedTour, binMap]);

  const receivedCount = tourBins.filter((b) => receivedPairs.has(`${tourId}:${b.id}`)).length;

  const handleTourChange = (newTourId: string) => {
    setTourId(newTourId);
    setSuccessMsg(null);
    const tour = tourMap.get(newTourId);
    if (!tour) {
      setBinId('');
      return;
    }
    const remaining = tour.binIds.filter((id) => !receivedPairs.has(`${newTourId}:${id}`));
    setBinId(remaining.length === 1 ? remaining[0] : '');
  };

  const numericWeight = Number(weightKg);
  const maxBinCap = selectedBin?.capacityKg ?? 0;
  const weightInvalid =
    !weightKg || !Number.isFinite(numericWeight) || numericWeight <= 0 || (maxBinCap > 0 && numericWeight > maxBinCap);

  const currentStep = !pressId ? 1 : !tourId ? 2 : !binId ? 3 : 4;

  const recordMutation = useMutation({
    mutationFn: () =>
      apiFetch<PressReceptionResponse>('/press-receptions', {
        method: 'POST',
        body: JSON.stringify({
          tourId,
          binId,
          pressId,
          weightKg: numericWeight,
          qualityGrade,
          notes: notes.trim() || null,
          receivedAt: null,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg(`Réception enregistrée (${numericWeight} kg · Grade ${qualityGrade}).`);
      setNotes('');
      setBinId('');
      qc.invalidateQueries({ queryKey: ['press-receptions'] });
    },
    onError: (err) => {
      setSuccessMsg(null);
      if (err instanceof ApiClientError) {
        if (err.apiError.code === 'DUPLICATE_RESOURCE') {
          setErrorMsg('Cette benne a déjà été réceptionnée pour cette tournée.');
        } else {
          setErrorMsg(err.apiError.message);
        }
      } else {
        setErrorMsg('Erreur lors de la réception.');
      }
    },
  });

  const capacityMutation = useMutation({
    mutationFn: ({ id, availableCapacityKg }: { id: string; availableCapacityKg: number }) =>
      apiFetch<PressResponse>(`/presses/${id}/capacity`, {
        method: 'PATCH',
        body: JSON.stringify({ availableCapacityKg }),
      }),
    onSuccess: (_, vars) => {
      setErrorMsg(null);
      setCapacityError((prev) => ({ ...prev, [vars.id]: '' }));
      qc.invalidateQueries({ queryKey: ['presses'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur capacité'),
  });

  const handleSaveCapacity = (p: PressResponse) => {
    const raw = capacityDraft[p.id] ?? String(p.availableCapacityKg);
    const val = Number(raw);
    if (!Number.isInteger(val) || val < 0 || val > p.dailyCapacityKg) {
      setCapacityError((prev) => ({
        ...prev,
        [p.id]: `Entier entre 0 et ${p.dailyCapacityKg} kg requis`,
      }));
      return;
    }
    capacityMutation.mutate({ id: p.id, availableCapacityKg: val });
  };

  const deletePressMutation = useMutation({
    mutationFn: (id: string) => apiFetch<void>(`/presses/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setConfirmDeletePressId(null);
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ['presses'] });
    },
    onError: (err) => {
      setConfirmDeletePressId(null);
      setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur suppression pressoir');
    },
  });

  const deleteReceptionMutation = useMutation({
    mutationFn: (id: string) => apiFetch<void>(`/press-receptions/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setConfirmDeleteReceptionId(null);
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ['press-receptions'] });
    },
    onError: (err) => {
      setConfirmDeleteReceptionId(null);
      setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur suppression réception');
    },
  });

  const sortedFilteredPresses = useMemo(() => {
    const q = pressFilter.trim().toLowerCase();
    const list = (pressesQuery.data?.content ?? []).filter((p) =>
      !q || p.name.toLowerCase().includes(q),
    );
    return [...list].sort((a, b) => {
      if (pressSort === 'capacity_desc') return b.availableCapacityKg - a.availableCapacityKg;
      if (pressSort === 'pct_desc') {
        const pctA = a.dailyCapacityKg ? a.availableCapacityKg / a.dailyCapacityKg : 0;
        const pctB = b.dailyCapacityKg ? b.availableCapacityKg / b.dailyCapacityKg : 0;
        return pctB - pctA;
      }
      return a.name.localeCompare(b.name);
    });
  }, [pressesQuery.data, pressFilter, pressSort]);

  const PRESS_PAGE_SIZE = 2;
  const pressTotalPages = Math.max(1, Math.ceil(sortedFilteredPresses.length / PRESS_PAGE_SIZE));
  const safePressPage = Math.min(pressPage, pressTotalPages - 1);
  const pagedPresses = sortedFilteredPresses.slice(
    safePressPage * PRESS_PAGE_SIZE,
    safePressPage * PRESS_PAGE_SIZE + PRESS_PAGE_SIZE,
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {canManagePress && (
        <GlassCard className="p-5 lg:col-span-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-lg bg-olive-600/15 text-olive-700 grid place-items-center">
                <ClipboardCheck className="h-4 w-4" />
              </div>
              <div>
                <h1 className="font-display font-bold text-lg text-olive-900">Enregistrer une réception</h1>
                <p className="text-xs text-olive-700/75">Assistant guidé en 4 étapes</p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full glass-subtle text-xs font-semibold text-olive-900 tabnum">
              Étape {currentStep} / 4
            </span>
          </div>

          {errorMsg && (
            <div className="px-3 py-2 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-xs font-medium">{errorMsg}</div>
          )}
          {successMsg && (
            <div className="px-3 py-2 rounded-lg bg-[#d1f0d3] text-[#1b5e20] text-xs font-medium">{successMsg}</div>
          )}

          {/* Étape 1 : Pressoir */}
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wide text-olive-800">1. Choisir le pressoir</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {pressesQuery.data?.content.map((p) => {
                const pct = Math.round((p.availableCapacityKg / p.dailyCapacityKg) * 100);
                const selected = p.id === pressId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPressId(p.id)}
                    className={cn(
                      'p-3 rounded-xl text-left transition-all cursor-pointer border',
                      selected
                        ? 'bg-olive-600/15 border-olive-600 shadow-sm'
                        : 'glass-subtle border-transparent hover:bg-white/70',
                    )}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold text-xs text-olive-900">{p.name}</span>
                      {selected && <Check className="h-3.5 w-3.5 text-olive-700" />}
                    </div>
                    <div className="h-1.5 rounded-full bg-olive-900/10 overflow-hidden my-1.5">
                      <div className="h-full bg-olive-600" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="text-[11px] text-olive-700/80 tabnum">
                      {p.availableCapacityKg.toLocaleString('fr-FR')} / {p.dailyCapacityKg.toLocaleString('fr-FR')} kg ({pct}%)
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Étape 2 : Tournée */}
          <div className="space-y-1.5">
            <label htmlFor="press-tour-select" className="block text-xs font-bold uppercase tracking-wide text-olive-800">
              2. Sélectionner la tournée
            </label>
            {eligibleTours.length === 0 && !toursQuery.isLoading ? (
              <p className="text-xs text-[#b45309] p-2.5 rounded-lg bg-[#fef3c7]">
                Aucune tournée éligible : une tournée doit être démarrée (En cours) ou clôturée (Terminée) pour être réceptionnée.
              </p>
            ) : (
              <SearchableSelect
                id="press-tour-select"
                aria-label="Sélectionner la tournée"
                placeholder="Rechercher une tournée…"
                isLoading={toursQuery.isLoading}
                value={tourId}
                onChange={handleTourChange}
                options={eligibleTours.map((t) => {
                  const plannedKg = t.stops.reduce((s, st) => s + (st.plannedQuantityKg ?? 0), 0);
                  const stLabel = tourStatusStyles[t.status]?.label ?? t.status;
                  return {
                    value: t.id,
                    label: `${t.tourDate} · ${stLabel}`,
                    description: `${t.stops.length} arrêt(s) · ${t.binIds.length} benne(s) · ${plannedKg} kg prévus`,
                  };
                })}
              />
            )}
          </div>

          {/* Étape 3 : Benne */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-olive-800">3. Choisir la benne</span>
              {selectedTour && (
                <span className="text-[11px] text-olive-700 font-medium tabnum">
                  {receivedCount} / {tourBins.length} bennes réceptionnées
                </span>
              )}
            </div>
            {!selectedTour ? (
              <p className="text-xs text-olive-700/70">Sélectionnez d&apos;abord une tournée.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {tourBins.map((b) => {
                  const alreadyDone = receivedPairs.has(`${tourId}:${b.id}`);
                  const selected = b.id === binId;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      disabled={alreadyDone}
                      onClick={() => {
                        setBinId(b.id);
                        if (b.capacityKg > 0 && Number(weightKg) > b.capacityKg) {
                          setWeightKg(String(b.capacityKg));
                        }
                      }}
                      className={cn(
                        'p-2.5 rounded-xl text-left border text-xs transition-all',
                        alreadyDone
                          ? 'opacity-50 cursor-not-allowed bg-olive-900/5 border-transparent'
                          : selected
                            ? 'bg-olive-600/15 border-olive-600 cursor-pointer'
                            : 'glass-subtle border-transparent hover:bg-white/70 cursor-pointer',
                      )}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <strong className="text-olive-900">{b.code}</strong>
                        <span className="text-olive-700/80 tabnum">{b.capacityKg ? `${b.capacityKg} kg` : ''}</span>
                      </div>
                      {alreadyDone && <div className="text-[11px] text-[#1b5e20] font-medium mt-0.5">✓ déjà réceptionnée</div>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Étape 4 : Pesée & qualité */}
          <div className="space-y-3 pt-2 border-t border-olive-900/10">
            <div className="text-xs font-bold uppercase tracking-wide text-olive-800">4. Pesée &amp; qualité</div>
            <div>
              <label htmlFor="press-weight" className="block text-xs font-medium text-olive-800 mb-1">
                Poids mesuré (kg) {maxBinCap > 0 ? `(max ${maxBinCap} kg)` : ''}
              </label>
              <input
                id="press-weight"
                type="number"
                step="0.1"
                min="0.1"
                max={maxBinCap > 0 ? maxBinCap : undefined}
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                className="w-full h-10 px-3 rounded-lg glass-strong text-sm text-olive-900 tabnum outline-none"
              />
              {weightKg && weightInvalid && (
                <p className="text-[11px] text-[#b33a3a] mt-0.5">
                  {maxBinCap > 0 && numericWeight > maxBinCap
                    ? `Le poids dépasse la capacité de la benne (${maxBinCap} kg).`
                    : 'Poids strictement positif requis.'}
                </p>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {QUALITY_OPTIONS.map((q) => (
                <button
                  key={q.grade}
                  type="button"
                  onClick={() => setQualityGrade(q.grade)}
                  className={cn(
                    'p-2.5 rounded-xl border text-left transition-all cursor-pointer',
                    qualityGrade === q.grade
                      ? 'bg-olive-600 text-cream-50 border-olive-600'
                      : 'glass-subtle text-olive-900 border-transparent hover:bg-white/70',
                  )}
                >
                  <div className="font-bold text-xs">{q.title}</div>
                  <div className={cn('text-[10px] leading-tight mt-0.5', qualityGrade === q.grade ? 'text-cream-100' : 'text-olive-700/80')}>
                    {q.subtitle}
                  </div>
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="press-notes" className="block text-xs font-medium text-olive-800 mb-1">
                Notes (optionnel)
              </label>
              <input
                id="press-notes"
                placeholder="Ex. olives propres, faible acidité…"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
              />
            </div>

            {selectedPress && !weightInvalid && (
              <div className="p-2.5 rounded-lg glass-subtle text-xs text-olive-800 tabnum">
                Aperçu capacité pressoir (informatif) :{' '}
                <strong>{selectedPress.availableCapacityKg.toLocaleString('fr-FR')} kg</strong> →{' '}
                <strong>{Math.max(0, selectedPress.availableCapacityKg - numericWeight).toLocaleString('fr-FR')} kg</strong>
              </div>
            )}

            <button
              type="button"
              onClick={() => recordMutation.mutate()}
              disabled={recordMutation.isPending || !pressId || !tourId || !binId || weightInvalid}
              className="w-full h-10 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-sm font-semibold disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            >
              {recordMutation.isPending ? 'Enregistrement…' : 'Confirmer la réception'}
            </button>
          </div>
        </GlassCard>
      )}

      <div className={`${canManagePress ? 'lg:col-span-6' : 'lg:col-span-12'} space-y-4`}>
        {!canManagePress && (
          <div className="px-4 py-2.5 rounded-xl glass-subtle text-xs text-olive-800 font-medium">
            Mode consultation ({user?.role}) — Seul le responsable pressoir (<code>PRESS_MANAGER</code>) peut enregistrer une réception ou modifier les capacités.
          </div>
        )}

        <GlassCard className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Factory className="h-4 w-4 text-olive-700" />
              <h2 className="font-display font-semibold text-base text-olive-900">
                Capacité des pressoirs ({sortedFilteredPresses.length})
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={pressFilter}
                onChange={(e) => { setPressFilter(e.target.value); setPressPage(0); }}
                placeholder="Filtrer par nom…"
                className="h-8 w-36 px-2.5 rounded-lg glass-strong text-xs text-olive-900 outline-none"
              />
              <select
                value={pressSort}
                onChange={(e) => { setPressSort(e.target.value as typeof pressSort); setPressPage(0); }}
                aria-label="Trier les pressoirs"
                className="h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 outline-none"
              >
                <option value="name">Nom (A → Z)</option>
                <option value="capacity_desc">Capacité dispo (décroiss.)</option>
                <option value="pct_desc">Taux dispo (%)</option>
              </select>
            </div>
          </div>
          <div className="space-y-3">
            {pagedPresses.map((p) => {
              const pct = Math.round((p.availableCapacityKg / p.dailyCapacityKg) * 100);
              return (
                <div key={p.id} className="p-3.5 rounded-xl glass-subtle space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-olive-900">{p.name}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-olive-700/80 tabnum">
                        <strong>{p.availableCapacityKg.toLocaleString('fr-FR')}</strong> / {p.dailyCapacityKg.toLocaleString('fr-FR')} kg ({pct} %)
                      </span>
                      {isAdmin && (
                        confirmDeletePressId === p.id ? (
                          <span className="inline-flex items-center gap-1 text-xs">
                            <button
                              type="button"
                              onClick={() => deletePressMutation.mutate(p.id)}
                              disabled={deletePressMutation.isPending}
                              className="px-2 py-0.5 rounded bg-[#b33a3a] text-white font-semibold cursor-pointer"
                            >
                              Oui
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePressId(null)}
                              className="px-2 py-0.5 rounded glass-strong text-olive-900 font-semibold cursor-pointer"
                            >
                              Non
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePressId(p.id)}
                            title="Supprimer ce pressoir"
                            className="p-1 rounded hover:bg-[#fee2e2] text-olive-700/70 hover:text-[#b33a3a] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                  <div className="h-2 rounded-full bg-olive-900/10 overflow-hidden">
                    <div className="h-full rounded-full bg-olive-600 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                  {canManagePress && (
                    <div className="pt-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <label htmlFor={`cap-${p.id}`} className="text-[11px] text-olive-800 font-medium">
                          Ajuster la capacité disponible :
                        </label>
                        <input
                          id={`cap-${p.id}`}
                          type="number"
                          min={0}
                          max={p.dailyCapacityKg}
                          step={1}
                          value={capacityDraft[p.id] ?? String(p.availableCapacityKg)}
                          onChange={(e) => setCapacityDraft({ ...capacityDraft, [p.id]: e.target.value })}
                          className="w-28 h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 tabnum outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveCapacity(p)}
                          disabled={capacityMutation.isPending}
                          className="px-3 h-8 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Enregistrer
                        </button>
                      </div>
                      {capacityError[p.id] && (
                        <p className="text-[11px] text-[#b33a3a]">{capacityError[p.id]}</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {pressTotalPages > 1 && (
            <div className="flex items-center justify-between pt-2 border-t border-olive-900/10">
              <button
                type="button"
                onClick={() => setPressPage((p) => Math.max(0, p - 1))}
                disabled={safePressPage === 0}
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg glass-subtle text-xs font-semibold text-olive-900 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Précédent
              </button>
              <span className="text-xs text-olive-800 tabnum">
                Page {safePressPage + 1} / {pressTotalPages}
              </span>
              <button
                type="button"
                onClick={() => setPressPage((p) => Math.min(pressTotalPages - 1, p + 1))}
                disabled={safePressPage + 1 >= pressTotalPages}
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg glass-subtle text-xs font-semibold text-olive-900 disabled:opacity-40 cursor-pointer"
              >
                Suivant <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </GlassCard>

        <GlassCard className="p-5 space-y-3">
          <h2 className="font-display font-semibold text-base text-olive-900">
            Historique des réceptions ({receptionsQuery.data?.totalElements ?? 0})
          </h2>
          {errorMsg && (
            <div className="px-3 py-2 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-xs font-medium">{errorMsg}</div>
          )}
          {receptionsQuery.data?.content.length === 0 && (
            <p className="text-xs text-olive-700/70">Aucune réception enregistrée.</p>
          )}
          <div className="space-y-2">
            {receptionsQuery.data?.content.map((r) => {
              const pressName = pressMap.get(r.pressId)?.name ?? '(inconnu)';
              const binCode = binMap.get(r.binId)?.code ?? '(inconnu)';
              const tourDate = tourMap.get(r.tourId)?.tourDate ?? '(inconnu)';
              return (
                <div key={r.id} className="p-3 rounded-xl glass-subtle flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <div className="font-semibold text-olive-900 tabnum">
                      {r.weightKg} kg · Benne {binCode} · {pressName}
                    </div>
                    <div className="text-olive-700/80 tabnum">
                      Tournée {tourDate} · {r.receivedAt ? r.receivedAt.slice(0, 16).replace('T', ' ') : '—'}
                    </div>
                    {r.notes && <div className="text-olive-700 italic">{r.notes}</div>}
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge style={qualityGradeStyles[r.qualityGrade]} size="sm" />
                    {canManagePress && (
                      confirmDeleteReceptionId === r.id ? (
                        <span className="inline-flex items-center gap-1">
                          <span className="text-[11px] text-[#b33a3a] font-medium">Supprimer ?</span>
                          <button
                            type="button"
                            onClick={() => deleteReceptionMutation.mutate(r.id)}
                            disabled={deleteReceptionMutation.isPending}
                            className="px-2 py-0.5 rounded bg-[#b33a3a] text-white font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Oui
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteReceptionId(null)}
                            className="px-2 py-0.5 rounded glass-strong text-olive-900 font-semibold cursor-pointer"
                          >
                            Non
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteReceptionId(r.id)}
                          title="Supprimer cette réception"
                          className="p-1 rounded hover:bg-[#fee2e2] text-olive-700/70 hover:text-[#b33a3a] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {(receptionsQuery.data?.totalPages ?? 0) > 1 && (
            <div className="flex items-center justify-between pt-2 border-t border-olive-900/10">
              <button
                type="button"
                onClick={() => setHistoryPage((p) => Math.max(0, p - 1))}
                disabled={historyPage === 0}
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg glass-subtle text-xs font-semibold text-olive-900 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Précédent
              </button>
              <span className="text-xs text-olive-800 tabnum">
                Page {historyPage + 1} / {receptionsQuery.data?.totalPages ?? 1}
              </span>
              <button
                type="button"
                onClick={() => setHistoryPage((p) => Math.min((receptionsQuery.data?.totalPages ?? 1) - 1, p + 1))}
                disabled={historyPage + 1 >= (receptionsQuery.data?.totalPages ?? 1)}
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg glass-subtle text-xs font-semibold text-olive-900 disabled:opacity-40 cursor-pointer"
              >
                Suivant <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
