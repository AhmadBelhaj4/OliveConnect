import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Boxes,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  Truck,
  Users,
} from 'lucide-react';
import { ApiClientError, apiFetch } from '../../api/http';
import { GlassCard } from '../../components/GlassCard';
import { SearchableMultiSelect } from '../../components/SearchableMultiSelect';
import { SearchableSelect } from '../../components/SearchableSelect';
import { StatusBadge } from '../../components/StatusBadge';
import { resourceStatusStyles, tourStatusStyles } from '../_shared/statusStyles';
import { cn } from '../../lib/utils';
import type {
  BinResponse,
  PageResponse,
  ResourceAvailabilityResponse,
  ResourceStatus,
  TourResponse,
  VehicleResponse,
  VehicleType,
  WorkerResponse,
} from '../../types/contract';
import type { LeaderAvailabilityResponse } from '../../types/extensions';
import {
  binSchema,
  normalizeBinCode,
  normalizePhone,
  normalizeRegistration,
  vehicleSchema,
  WORKER_SKILLS,
  workerSchema,
  type BinFormValues,
  type VehicleFormValues,
  type WorkerFormValues,
} from './resourceSchemas';

const workerStatusStyles: Record<ResourceStatus, { label: string; bg: string; fg: string }> = {
  ...resourceStatusStyles,
  MAINTENANCE: { ...resourceStatusStyles.MAINTENANCE, label: 'Indisponible' },
};

type ResourceTab = 'ouvriers' | 'vehicules' | 'bennes' | 'calendrier';

const TABS: { id: ResourceTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'ouvriers', label: 'Ouvriers', icon: Users },
  { id: 'vehicules', label: 'Véhicules', icon: Truck },
  { id: 'bennes', label: 'Bennes', icon: Package },
  { id: 'calendrier', label: 'Calendrier tournées', icon: CalendarCheck },
];

export function ResourcesPage() {
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<ResourceTab>('ouvriers');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Search & server pagination per tab
  const [workerSearch, setWorkerSearch] = useState('');
  const [workerPage, setWorkerPage] = useState(0);
  const [vehicleSearch, setVehicleSearch] = useState('');
  const [vehiclePage, setVehiclePage] = useState(0);
  const [binSearch, setBinSearch] = useState('');
  const [binPage, setBinPage] = useState(0);

  // Edit / delete state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editStatus, setEditStatus] = useState<'AVAILABLE' | 'MAINTENANCE'>('AVAILABLE');
  const [editWorker, setEditWorker] = useState({ fullName: '', phone: '', skills: [] as string[] });
  const [editVehicle, setEditVehicle] = useState({ type: 'TRACTOR' as VehicleType, registration: '', capacityKg: '3000' });
  const [editBin, setEditBin] = useState({ code: '', capacityKg: '500' });
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Calendar state
  const [date, setDate] = useState(new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [calendarLeaderId, setCalendarLeaderId] = useState('');

  // Forms (R4)
  const workerForm = useForm<WorkerFormValues>({
    resolver: zodResolver(workerSchema),
    mode: 'onChange',
    defaultValues: { fullName: '', phone: '', skills: ['PICKING'] },
  });
  const vehicleForm = useForm<VehicleFormValues>({
    resolver: zodResolver(vehicleSchema),
    mode: 'onChange',
    defaultValues: { type: 'TRACTOR', registration: '', capacityKg: 3000 },
  });
  const binForm = useForm<BinFormValues>({
    resolver: zodResolver(binSchema),
    mode: 'onChange',
    defaultValues: { code: '', capacityKg: 500 },
  });

  // Queries
  const workersQuery = useQuery({
    queryKey: ['resources', 'workers', workerPage, workerSearch],
    queryFn: () =>
      apiFetch<PageResponse<WorkerResponse>>(
        `/resources/workers?page=${workerPage}&size=10${workerSearch.trim() ? `&q=${encodeURIComponent(workerSearch.trim())}` : ''}`,
      ),
  });
  const vehiclesQuery = useQuery({
    queryKey: ['resources', 'vehicles', vehiclePage, vehicleSearch],
    queryFn: () =>
      apiFetch<PageResponse<VehicleResponse>>(
        `/resources/vehicles?page=${vehiclePage}&size=10${vehicleSearch.trim() ? `&q=${encodeURIComponent(vehicleSearch.trim())}` : ''}`,
      ),
  });
  const binsQuery = useQuery({
    queryKey: ['resources', 'bins', binPage, binSearch],
    queryFn: () =>
      apiFetch<PageResponse<BinResponse>>(
        `/resources/bins?page=${binPage}&size=10${binSearch.trim() ? `&q=${encodeURIComponent(binSearch.trim())}` : ''}`,
      ),
  });
  const availQuery = useQuery({
    queryKey: ['availability', date],
    queryFn: () => apiFetch<ResourceAvailabilityResponse>(`/resources/availability?date=${date}`),
  });
  const leadersAvailQuery = useQuery({
    queryKey: ['leaders-availability', date],
    queryFn: () => apiFetch<LeaderAvailabilityResponse[]>(`/tours/leaders-availability?date=${date}`),
    enabled: activeTab === 'calendrier',
  });
  const calendarToursQuery = useQuery({
    queryKey: ['tours', 'calendar', date, calendarLeaderId],
    queryFn: () => {
      const qs = new URLSearchParams({ date, size: '50' });
      if (calendarLeaderId) qs.set('teamLeaderId', calendarLeaderId);
      return apiFetch<PageResponse<TourResponse>>(`/tours?${qs.toString()}`);
    },
    enabled: activeTab === 'calendrier',
  });

  // Create mutations
  const addWorker = useMutation({
    mutationFn: (v: WorkerFormValues) =>
      apiFetch<WorkerResponse>('/resources/workers', {
        method: 'POST',
        body: JSON.stringify({
          fullName: v.fullName.trim(),
          phone: normalizePhone(v.phone),
          skills: v.skills,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      workerForm.reset({ fullName: '', phone: '', skills: ['PICKING'] });
      qc.invalidateQueries({ queryKey: ['resources', 'workers'] });
      qc.invalidateQueries({ queryKey: ['availability', date] });
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        Object.entries(err.apiError.fieldErrors || {}).forEach(([k, msg]) => {
          if (k === 'fullName' || k === 'phone' || k === 'skills') {
            workerForm.setError(k, { message: msg });
          }
        });
        setErrorMsg(err.apiError.message);
      } else {
        setErrorMsg('Erreur ajout ouvrier');
      }
    },
  });

  const addVehicle = useMutation({
    mutationFn: (v: VehicleFormValues) =>
      apiFetch<VehicleResponse>('/resources/vehicles', {
        method: 'POST',
        body: JSON.stringify({
          type: v.type,
          registration: normalizeRegistration(v.registration),
          capacityKg: v.capacityKg,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      vehicleForm.reset({ type: 'TRACTOR', registration: '', capacityKg: 3000 });
      qc.invalidateQueries({ queryKey: ['resources', 'vehicles'] });
      qc.invalidateQueries({ queryKey: ['availability', date] });
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        Object.entries(err.apiError.fieldErrors || {}).forEach(([k, msg]) => {
          if (k === 'registration' || k === 'capacityKg' || k === 'type') {
            vehicleForm.setError(k, { message: msg });
          }
        });
        setErrorMsg(err.apiError.message);
      } else {
        setErrorMsg('Erreur ajout véhicule');
      }
    },
  });

  const addBin = useMutation({
    mutationFn: (v: BinFormValues) =>
      apiFetch<BinResponse>('/resources/bins', {
        method: 'POST',
        body: JSON.stringify({
          code: normalizeBinCode(v.code),
          capacityKg: v.capacityKg,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      binForm.reset({ code: '', capacityKg: 500 });
      qc.invalidateQueries({ queryKey: ['resources', 'bins'] });
      qc.invalidateQueries({ queryKey: ['availability', date] });
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        Object.entries(err.apiError.fieldErrors || {}).forEach(([k, msg]) => {
          if (k === 'code' || k === 'capacityKg') {
            binForm.setError(k, { message: msg });
          }
        });
        setErrorMsg(err.apiError.message);
      } else {
        setErrorMsg('Erreur ajout benne');
      }
    },
  });

  // Patch & Delete mutations (R8)
  const patchMutation = useMutation({
    mutationFn: ({ kind, id, body }: { kind: 'workers' | 'vehicles' | 'bins'; id: string; body: Record<string, unknown> }) =>
      apiFetch(`/resources/${kind}/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    onSuccess: (_, vars) => {
      setErrorMsg(null);
      setEditingId(null);
      qc.invalidateQueries({ queryKey: ['resources', vars.kind] });
      qc.invalidateQueries({ queryKey: ['availability', date] });
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        const details = Object.values(err.apiError.fieldErrors || {}).join(' · ');
        setErrorMsg(details ? `${err.apiError.message} (${details})` : err.apiError.message);
      } else {
        setErrorMsg('Erreur modification ressource');
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ({ kind, id }: { kind: 'workers' | 'vehicles' | 'bins'; id: string }) =>
      apiFetch<void>(`/resources/${kind}/${id}`, { method: 'DELETE' }),
    onSuccess: (_, vars) => {
      setErrorMsg(null);
      setDeleteConfirmId(null);
      qc.invalidateQueries({ queryKey: ['resources', vars.kind] });
      qc.invalidateQueries({ queryKey: ['availability', date] });
    },
    onError: (err) => {
      setDeleteConfirmId(null);
      setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur suppression ressource');
    },
  });

  const toursOnDate = (calendarToursQuery.data?.content ?? []).filter((t) => t.status !== 'CANCELLED');

  const toEditableStatus = (s: ResourceStatus): 'AVAILABLE' | 'MAINTENANCE' =>
    s === 'MAINTENANCE' ? 'MAINTENANCE' : 'AVAILABLE';

  return (
    <GlassCard className="p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-lg bg-olive-600/15 text-olive-700 grid place-items-center">
            <Boxes className="h-4 w-4" />
          </div>
          <div>
            <h1 className="font-display font-bold text-xl text-olive-900">Gestion des ressources &amp; calendrier</h1>
            <p className="text-xs text-olive-700/75">Ouvriers saisonniers, véhicules, bennes et calendrier des tournées</p>
          </div>
        </div>

        <div className="inline-flex flex-wrap rounded-lg glass-subtle p-0.5 gap-0.5">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTab(t.id);
                  setErrorMsg(null);
                  setEditingId(null);
                  setDeleteConfirmId(null);
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 h-8 text-xs font-medium rounded-md transition-colors cursor-pointer',
                  activeTab === t.id ? 'bg-olive-600 text-cream-50' : 'text-olive-700 hover:bg-olive-900/5',
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {errorMsg && (
        <div className="px-3.5 py-2.5 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-sm font-medium">{errorMsg}</div>
      )}

      {/* OUVRIERS */}
      {activeTab === 'ouvriers' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display font-semibold text-base text-olive-900">
              Ouvriers saisonniers ({workersQuery.data?.totalElements ?? 0})
            </h2>
            <div className="flex items-center gap-1.5 px-2.5 h-9 rounded-lg glass-strong">
              <Search className="h-3.5 w-3.5 text-olive-700/60" />
              <input
                placeholder="Rechercher nom / tél…"
                value={workerSearch}
                onChange={(e) => {
                  setWorkerSearch(e.target.value);
                  setWorkerPage(0);
                }}
                className="bg-transparent text-xs text-olive-900 outline-none w-44"
              />
            </div>
          </div>

          <form onSubmit={workerForm.handleSubmit((v) => addWorker.mutate(v))} className="p-3 rounded-xl glass-subtle space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <input
                  placeholder="Nom complet (ex. Ali Ben Salah)"
                  {...workerForm.register('fullName')}
                  className="w-full h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
                />
                {workerForm.formState.errors.fullName && (
                  <p className="text-[11px] text-[#b33a3a] mt-0.5">{workerForm.formState.errors.fullName.message}</p>
                )}
              </div>
              <div>
                <input
                  placeholder="Téléphone (+216 98 123 456)"
                  {...workerForm.register('phone', {
                    onBlur: (e) => workerForm.setValue('phone', normalizePhone(e.target.value), { shouldValidate: true }),
                  })}
                  className="w-full h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
                />
                {workerForm.formState.errors.phone && (
                  <p className="text-[11px] text-[#b33a3a] mt-0.5">{workerForm.formState.errors.phone.message}</p>
                )}
              </div>
              <div>
                <SearchableMultiSelect
                  id="worker-skills-select"
                  aria-label="Compétences"
                  placeholder="Compétences…"
                  options={WORKER_SKILLS}
                  value={workerForm.watch('skills')}
                  onChange={(val) => workerForm.setValue('skills', val, { shouldValidate: true })}
                />
                {workerForm.formState.errors.skills && (
                  <p className="text-[11px] text-[#b33a3a] mt-0.5">{workerForm.formState.errors.skills.message}</p>
                )}
              </div>
            </div>
            <button
              type="submit"
              disabled={!workerForm.formState.isValid || addWorker.isPending}
              className="inline-flex items-center gap-1 px-4 h-9 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-semibold disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            >
              <Plus className="h-3.5 w-3.5" /> Ajouter ouvrier
            </button>
          </form>

          <div className="space-y-2">
            {workersQuery.data?.content.map((w) => (
              <div key={w.id} className="p-3 rounded-xl glass-subtle space-y-2">
                {editingId === w.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={editWorker.fullName}
                      onChange={(e) => setEditWorker({ ...editWorker, fullName: e.target.value })}
                      className="flex-1 min-w-40 h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900"
                    />
                    <input
                      value={editWorker.phone}
                      onChange={(e) => setEditWorker({ ...editWorker, phone: e.target.value })}
                      className="w-36 h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900"
                    />
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as 'AVAILABLE' | 'MAINTENANCE')}
                      className="h-8 px-2 rounded-lg glass-strong text-xs text-olive-900"
                    >
                      <option value="AVAILABLE">Disponible</option>
                      <option value="MAINTENANCE">Indisponible</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        patchMutation.mutate({
                          kind: 'workers',
                          id: w.id,
                          body: {
                            fullName: editWorker.fullName.trim(),
                            phone: normalizePhone(editWorker.phone),
                            skills: editWorker.skills,
                            status: editStatus,
                          },
                        })
                      }
                      className="px-3 h-8 rounded-lg bg-olive-600 text-cream-50 text-xs font-semibold cursor-pointer"
                    >
                      Enregistrer
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-2.5 h-8 rounded-lg glass text-xs text-olive-800 cursor-pointer"
                    >
                      Annuler
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-sm text-olive-900">{w.fullName}</span>
                      <span className="text-xs text-olive-700/80 ml-2 tabnum">{w.phone}</span>
                      {w.skills.length > 0 && (
                        <span className="text-xs text-olive-700/80 ml-2">· {w.skills.join(', ')}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusBadge style={workerStatusStyles[w.status]} size="sm" />
                      <button
                        type="button"
                        aria-label="Modifier ouvrier"
                        onClick={() => {
                          setDeleteConfirmId(null);
                          setEditingId(w.id);
                          setEditStatus(toEditableStatus(w.status));
                          setEditWorker({ fullName: w.fullName, phone: w.phone, skills: w.skills });
                        }}
                        className="p-1.5 rounded-lg hover:bg-olive-900/10 text-olive-800 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {deleteConfirmId === w.id ? (
                        <div className="flex items-center gap-1 text-xs">
                          <button
                            type="button"
                            onClick={() => deleteMutation.mutate({ kind: 'workers', id: w.id })}
                            className="px-2 py-0.5 rounded bg-[#b33a3a] text-white font-semibold cursor-pointer"
                          >
                            Oui
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(null)}
                            className="px-2 py-0.5 rounded glass text-olive-800 cursor-pointer"
                          >
                            Non
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label="Supprimer ouvrier"
                          onClick={() => {
                            setEditingId(null);
                            setDeleteConfirmId(w.id);
                          }}
                          className="p-1.5 rounded-lg hover:bg-[#fee2e2] text-[#b33a3a] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <PaginationFooter page={workerPage} totalPages={workersQuery.data?.totalPages ?? 1} onPageChange={setWorkerPage} />
        </div>
      )}

      {/* VÉHICULES */}
      {activeTab === 'vehicules' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display font-semibold text-base text-olive-900">
              Véhicules ({vehiclesQuery.data?.totalElements ?? 0})
            </h2>
            <div className="flex items-center gap-1.5 px-2.5 h-9 rounded-lg glass-strong">
              <Search className="h-3.5 w-3.5 text-olive-700/60" />
              <input
                placeholder="Rechercher plaque…"
                value={vehicleSearch}
                onChange={(e) => {
                  setVehicleSearch(e.target.value);
                  setVehiclePage(0);
                }}
                className="bg-transparent text-xs text-olive-900 outline-none w-44"
              />
            </div>
          </div>

          <form onSubmit={vehicleForm.handleSubmit((v) => addVehicle.mutate(v))} className="p-3 rounded-xl glass-subtle space-y-2.5">
            <div className="flex flex-wrap gap-2 items-start">
              <select
                {...vehicleForm.register('type')}
                className="h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
              >
                <option value="TRACTOR">Tracteur</option>
                <option value="TRUCK">Camion</option>
              </select>
              <div className="flex-1 min-w-44">
                <input
                  placeholder="Immatriculation (ex. 123 TUN 4567)"
                  {...vehicleForm.register('registration', {
                    onBlur: (e) =>
                      vehicleForm.setValue('registration', normalizeRegistration(e.target.value), { shouldValidate: true }),
                  })}
                  className="w-full h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
                />
                {vehicleForm.formState.errors.registration && (
                  <p className="text-[11px] text-[#b33a3a] mt-0.5">{vehicleForm.formState.errors.registration.message}</p>
                )}
              </div>
              <div className="w-32">
                <input
                  type="number"
                  min={100}
                  max={30000}
                  step={1}
                  {...vehicleForm.register('capacityKg')}
                  className="w-full h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 tabnum outline-none"
                />
                {vehicleForm.formState.errors.capacityKg && (
                  <p className="text-[11px] text-[#b33a3a] mt-0.5">{vehicleForm.formState.errors.capacityKg.message}</p>
                )}
              </div>
              <button
                type="submit"
                disabled={!vehicleForm.formState.isValid || addVehicle.isPending}
                className="inline-flex items-center gap-1 px-4 h-9 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-semibold disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
              >
                <Plus className="h-3.5 w-3.5" /> Ajouter véhicule
              </button>
            </div>
          </form>

          <div className="space-y-2">
            {vehiclesQuery.data?.content.map((v) => (
              <div key={v.id} className="p-3 rounded-xl glass-subtle space-y-2">
                {editingId === v.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={editVehicle.type}
                      onChange={(e) => setEditVehicle({ ...editVehicle, type: e.target.value as VehicleType })}
                      className="h-8 px-2 rounded-lg glass-strong text-xs text-olive-900"
                    >
                      <option value="TRACTOR">Tracteur</option>
                      <option value="TRUCK">Camion</option>
                    </select>
                    <input
                      value={editVehicle.registration}
                      onChange={(e) => setEditVehicle({ ...editVehicle, registration: e.target.value })}
                      className="flex-1 min-w-36 h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900"
                    />
                    <input
                      type="number"
                      min={100}
                      max={30000}
                      step={1}
                      value={editVehicle.capacityKg}
                      onChange={(e) => setEditVehicle({ ...editVehicle, capacityKg: e.target.value })}
                      className="w-24 h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 tabnum"
                    />
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as 'AVAILABLE' | 'MAINTENANCE')}
                      className="h-8 px-2 rounded-lg glass-strong text-xs text-olive-900"
                    >
                      <option value="AVAILABLE">Disponible</option>
                      <option value="MAINTENANCE">Maintenance</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        patchMutation.mutate({
                          kind: 'vehicles',
                          id: v.id,
                          body: {
                            type: editVehicle.type,
                            registration: normalizeRegistration(editVehicle.registration),
                            capacityKg: Number(editVehicle.capacityKg),
                            status: editStatus,
                          },
                        })
                      }
                      className="px-3 h-8 rounded-lg bg-olive-600 text-cream-50 text-xs font-semibold cursor-pointer"
                    >
                      Enregistrer
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-2.5 h-8 rounded-lg glass text-xs text-olive-800 cursor-pointer"
                    >
                      Annuler
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-sm text-olive-900">{v.registration}</span>
                      <span className="text-xs text-olive-700/80 ml-2 tabnum">{v.type} · {v.capacityKg} kg</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusBadge style={resourceStatusStyles[v.status]} size="sm" />
                      <button
                        type="button"
                        aria-label="Modifier véhicule"
                        onClick={() => {
                          setDeleteConfirmId(null);
                          setEditingId(v.id);
                          setEditStatus(toEditableStatus(v.status));
                          setEditVehicle({
                            type: v.type,
                            registration: v.registration,
                            capacityKg: String(v.capacityKg),
                          });
                        }}
                        className="p-1.5 rounded-lg hover:bg-olive-900/10 text-olive-800 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {deleteConfirmId === v.id ? (
                        <div className="flex items-center gap-1 text-xs">
                          <button
                            type="button"
                            onClick={() => deleteMutation.mutate({ kind: 'vehicles', id: v.id })}
                            className="px-2 py-0.5 rounded bg-[#b33a3a] text-white font-semibold cursor-pointer"
                          >
                            Oui
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(null)}
                            className="px-2 py-0.5 rounded glass text-olive-800 cursor-pointer"
                          >
                            Non
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label="Supprimer véhicule"
                          onClick={() => {
                            setEditingId(null);
                            setDeleteConfirmId(v.id);
                          }}
                          className="p-1.5 rounded-lg hover:bg-[#fee2e2] text-[#b33a3a] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <PaginationFooter page={vehiclePage} totalPages={vehiclesQuery.data?.totalPages ?? 1} onPageChange={setVehiclePage} />
        </div>
      )}

      {/* BENNES */}
      {activeTab === 'bennes' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display font-semibold text-base text-olive-900">
              Bennes ({binsQuery.data?.totalElements ?? 0})
            </h2>
            <div className="flex items-center gap-1.5 px-2.5 h-9 rounded-lg glass-strong">
              <Search className="h-3.5 w-3.5 text-olive-700/60" />
              <input
                placeholder="Rechercher code benne…"
                value={binSearch}
                onChange={(e) => {
                  setBinSearch(e.target.value);
                  setBinPage(0);
                }}
                className="bg-transparent text-xs text-olive-900 outline-none w-44"
              />
            </div>
          </div>

          <form onSubmit={binForm.handleSubmit((v) => addBin.mutate(v))} className="p-3 rounded-xl glass-subtle space-y-2.5">
            <div className="flex flex-wrap gap-2 items-start">
              <div className="flex-1 min-w-44">
                <input
                  placeholder="Code benne (ex. BIN-001)"
                  {...binForm.register('code', {
                    onBlur: (e) => binForm.setValue('code', normalizeBinCode(e.target.value), { shouldValidate: true }),
                  })}
                  className="w-full h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none"
                />
                {binForm.formState.errors.code && (
                  <p className="text-[11px] text-[#b33a3a] mt-0.5">{binForm.formState.errors.code.message}</p>
                )}
              </div>
              <div className="w-32">
                <input
                  type="number"
                  min={50}
                  max={2000}
                  step={1}
                  {...binForm.register('capacityKg')}
                  className="w-full h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 tabnum outline-none"
                />
                {binForm.formState.errors.capacityKg && (
                  <p className="text-[11px] text-[#b33a3a] mt-0.5">{binForm.formState.errors.capacityKg.message}</p>
                )}
              </div>
              <button
                type="submit"
                disabled={!binForm.formState.isValid || addBin.isPending}
                className="inline-flex items-center gap-1 px-4 h-9 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-semibold disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
              >
                <Plus className="h-3.5 w-3.5" /> Ajouter benne
              </button>
            </div>
          </form>

          <div className="space-y-2">
            {binsQuery.data?.content.map((b) => (
              <div key={b.id} className="p-3 rounded-xl glass-subtle space-y-2">
                {editingId === b.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={editBin.code}
                      onChange={(e) => setEditBin({ ...editBin, code: e.target.value })}
                      className="flex-1 min-w-36 h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900"
                    />
                    <input
                      type="number"
                      min={50}
                      max={2000}
                      step={1}
                      value={editBin.capacityKg}
                      onChange={(e) => setEditBin({ ...editBin, capacityKg: e.target.value })}
                      className="w-24 h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 tabnum"
                    />
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as 'AVAILABLE' | 'MAINTENANCE')}
                      className="h-8 px-2 rounded-lg glass-strong text-xs text-olive-900"
                    >
                      <option value="AVAILABLE">Disponible</option>
                      <option value="MAINTENANCE">Maintenance</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        patchMutation.mutate({
                          kind: 'bins',
                          id: b.id,
                          body: {
                            code: normalizeBinCode(editBin.code),
                            capacityKg: Number(editBin.capacityKg),
                            status: editStatus,
                          },
                        })
                      }
                      className="px-3 h-8 rounded-lg bg-olive-600 text-cream-50 text-xs font-semibold cursor-pointer"
                    >
                      Enregistrer
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-2.5 h-8 rounded-lg glass text-xs text-olive-800 cursor-pointer"
                    >
                      Annuler
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-olive-900">{b.code}</span>
                      <span className="px-2 py-0.5 rounded-full bg-olive-600/10 text-olive-800 text-xs font-medium tabnum">
                        Capacité : {b.capacityKg} kg
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusBadge style={resourceStatusStyles[b.status]} size="sm" />
                      <button
                        type="button"
                        aria-label="Modifier benne"
                        onClick={() => {
                          setDeleteConfirmId(null);
                          setEditingId(b.id);
                          setEditStatus(toEditableStatus(b.status));
                          setEditBin({ code: b.code, capacityKg: String(b.capacityKg) });
                        }}
                        className="p-1.5 rounded-lg hover:bg-olive-900/10 text-olive-800 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {deleteConfirmId === b.id ? (
                        <div className="flex items-center gap-1 text-xs">
                          <button
                            type="button"
                            onClick={() => deleteMutation.mutate({ kind: 'bins', id: b.id })}
                            className="px-2 py-0.5 rounded bg-[#b33a3a] text-white font-semibold cursor-pointer"
                          >
                            Oui
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(null)}
                            className="px-2 py-0.5 rounded glass text-olive-800 cursor-pointer"
                          >
                            Non
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          aria-label="Supprimer benne"
                          onClick={() => {
                            setEditingId(null);
                            setDeleteConfirmId(b.id);
                          }}
                          className="p-1.5 rounded-lg hover:bg-[#fee2e2] text-[#b33a3a] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          <PaginationFooter page={binPage} totalPages={binsQuery.data?.totalPages ?? 1} onPageChange={setBinPage} />
        </div>
      )}

      {/* CALENDRIER (R6) */}
      {activeTab === 'calendrier' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label htmlFor="cal-date" className="block text-xs font-medium text-olive-800 mb-1">
                Date
              </label>
              <input
                id="cal-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full h-10 px-3 rounded-lg glass-strong text-xs text-olive-900"
              />
            </div>
            <div>
              <label htmlFor="cal-leader-filter" className="block text-xs font-medium text-olive-800 mb-1">
                Filtrer par chef d&apos;équipe
              </label>
              <SearchableSelect
                id="cal-leader-filter"
                aria-label="Filtrer par chef d'équipe"
                placeholder="Tous les chefs…"
                allowClear
                isLoading={leadersAvailQuery.isLoading}
                value={calendarLeaderId}
                onChange={setCalendarLeaderId}
                options={(leadersAvailQuery.data ?? []).map((l) => ({
                  value: l.leaderId,
                  label: l.fullName,
                  description: l.phone ?? undefined,
                  hint: l.busy ? 'Occupé ce jour' : 'Libre',
                }))}
              />
            </div>
          </div>

          {availQuery.data && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { label: 'Ouvriers libres', value: availQuery.data.workers.length },
                { label: 'Véhicules libres', value: availQuery.data.vehicles.length },
                { label: 'Bennes libres', value: availQuery.data.bins.length },
              ].map((kpi) => (
                <GlassCard key={kpi.label} variant="subtle" className="p-3.5">
                  <div className="text-xs text-olive-700/75">{kpi.label}</div>
                  <div className="font-display font-bold text-2xl text-olive-900 tabnum mt-0.5">{kpi.value}</div>
                </GlassCard>
              ))}
            </div>
          )}

          {leadersAvailQuery.data && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-olive-800">
                Disponibilité des chefs d&apos;équipe le {date}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {leadersAvailQuery.data.map((l) => (
                  <div key={l.leaderId} className="p-2.5 rounded-xl glass-subtle flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-olive-900 truncate">{l.fullName}</div>
                      {l.phone && <div className="text-[11px] text-olive-700/75 tabnum">{l.phone}</div>}
                    </div>
                    <span
                      className={cn(
                        'px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0',
                        l.busy ? 'bg-[#fef3c7] text-[#b45309]' : 'bg-[#d1fae5] text-[#1b5e20]',
                      )}
                    >
                      {l.busy ? 'Occupé' : 'Libre'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-olive-800">
              Tournées du {date} ({toursOnDate.length})
            </h3>
            {calendarToursQuery.isLoading && <p className="text-xs text-olive-700/70">Chargement des tournées…</p>}
            {!calendarToursQuery.isLoading && toursOnDate.length === 0 && (
              <p className="text-xs text-olive-700/70">Aucune tournée active à cette date pour ce filtre.</p>
            )}
            {toursOnDate.map((t) => (
              <div key={t.id} className="p-3 rounded-xl glass-subtle flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-sm text-olive-900 tabnum">{t.tourDate}</span>
                  <span className="text-xs text-olive-700/80 ml-2 tabnum">
                    {t.stops.length} arrêt(s) · {t.vehicleIds.length} véhicule(s) · {t.workerIds.length} ouvrier(s) · {t.binIds.length} benne(s)
                  </span>
                </div>
                <StatusBadge style={tourStatusStyles[t.status]} size="sm" />
              </div>
            ))}
          </div>
        </div>
      )}
    </GlassCard>
  );
}

function PaginationFooter({
  page,
  totalPages,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  onPageChange: (next: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="flex items-center justify-between pt-2 border-t border-olive-900/10">
      <button
        type="button"
        onClick={() => onPageChange(Math.max(0, page - 1))}
        disabled={page === 0}
        className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg glass-subtle text-xs font-semibold text-olive-900 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
      >
        <ChevronLeft className="h-3.5 w-3.5" /> Précédent
      </button>
      <span className="text-xs text-olive-800 font-medium tabnum">
        Page {page + 1} / {totalPages}
      </span>
      <button
        type="button"
        onClick={() => onPageChange(Math.min(totalPages - 1, page + 1))}
        disabled={page + 1 >= totalPages}
        className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg glass-subtle text-xs font-semibold text-olive-900 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
      >
        Suivant <ChevronRight className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
