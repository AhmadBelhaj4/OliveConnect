import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Crosshair, Map as MapIcon, MapPin, Pencil, Plus, TreePine, X } from 'lucide-react';
import { ApiClientError, apiFetch } from '../../api/http';
import { GlassCard } from '../../components/GlassCard';
import { MapPickerModal } from '../../components/MapPickerModal';
import { StatusBadge } from '../../components/StatusBadge';
import { maturityStyles } from '../_shared/statusStyles';
import type { MaturityStatus, OrchardCreateRequest, OrchardPatchRequest, OrchardResponse, PageResponse } from '../../types/contract';

const MATURITY_OPTIONS: { value: MaturityStatus; label: string }[] = [
  { value: 'UNKNOWN', label: 'Inconnue' },
  { value: 'IMMATURE', label: 'Immature' },
  { value: 'APPROACHING', label: 'En maturation' },
  { value: 'OPTIMAL', label: 'Optimale' },
  { value: 'OVERRIPE', label: 'Surmûre' },
];

const orchardSchema = z.object({
  name: z.string().trim().min(1, 'Obligatoire').max(100, '100 caractères maximum'),
  areaHectares: z.coerce.number().positive('Doit être > 0'),
  oliveVariety: z.string().trim().min(1, 'Obligatoire'),
  longitude: z.coerce.number().min(-180, 'Min -180').max(180, 'Max 180'),
  latitude: z.coerce.number().min(-90, 'Min -90').max(90, 'Max 90'),
  publicVisibility: z.boolean(),
});

type OrchardFormValues = z.infer<typeof orchardSchema>;

export function OrchardsPage() {
  const qc = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const [geoInfo, setGeoInfo] = useState<string | null>(null);
  const [mapPickerTarget, setMapPickerTarget] = useState<'create' | 'edit' | null>(null);
  const [editingOrchard, setEditingOrchard] = useState<OrchardResponse | null>(null);
  const [editForm, setEditForm] = useState<{
    name: string;
    areaHectares: string;
    oliveVariety: string;
    longitude: string;
    latitude: string;
    publicVisibility: boolean;
    maturityStatus: MaturityStatus;
  }>({
    name: '',
    areaHectares: '1',
    oliveVariety: 'Chemlali',
    longitude: '10.76',
    latitude: '34.73',
    publicVisibility: true,
    maturityStatus: 'UNKNOWN',
  });
  const [editError, setEditError] = useState<string | null>(null);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['orchards', 'mine'],
    queryFn: () => apiFetch<PageResponse<OrchardResponse>>('/orchards/mine'),
  });

  const { register, handleSubmit, setValue, getValues, setError, reset, formState: { errors } } = useForm<OrchardFormValues>({
    resolver: zodResolver(orchardSchema),
    defaultValues: {
      name: '', areaHectares: 4.2, oliveVariety: 'Chemlali',
      longitude: 10.76, latitude: 34.73, publicVisibility: true,
    },
  });

  const createMutation = useMutation({
    mutationFn: (payload: OrchardCreateRequest) =>
      apiFetch<OrchardResponse>('/orchards', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      setServerError(null);
      reset();
      qc.invalidateQueries({ queryKey: ['orchards'] });
    },
    onError: (err) => {
      if (err instanceof ApiClientError) {
        setServerError(err.apiError.message);
        Object.entries(err.apiError.fieldErrors).forEach(([field, msg]) => {
          if (field === 'location.coordinates') setError('longitude', { message: msg });
          else setError(field as keyof OrchardFormValues, { message: msg });
        });
      }
    },
  });

  const patchMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: OrchardPatchRequest }) =>
      apiFetch<OrchardResponse>(`/orchards/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
    onSuccess: () => {
      setEditError(null);
      setEditingOrchard(null);
      qc.invalidateQueries({ queryKey: ['orchards'] });
      qc.invalidateQueries({ queryKey: ['orchards-map'] });
    },
    onError: (err) => {
      setEditError(err instanceof ApiClientError ? err.apiError.message : 'Erreur modification verger');
    },
  });

  const startEdit = (o: OrchardResponse) => {
    setEditError(null);
    setEditingOrchard(o);
    setEditForm({
      name: o.name,
      areaHectares: String(o.areaHectares),
      oliveVariety: o.oliveVariety,
      longitude: String(o.location.coordinates[0]),
      latitude: String(o.location.coordinates[1]),
      publicVisibility: o.publicVisibility,
      maturityStatus: o.maturityStatus,
    });
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrchard) return;
    const area = Number(editForm.areaHectares);
    const lon = Number(editForm.longitude);
    const lat = Number(editForm.latitude);
    if (!editForm.name.trim() || !Number.isFinite(area) || area <= 0 || !Number.isFinite(lon) || !Number.isFinite(lat)) {
      setEditError('Vérifiez les champs du verger (nom, surface > 0, coordonnées valides).');
      return;
    }
    patchMutation.mutate({
      id: editingOrchard.id,
      payload: {
        name: editForm.name.trim(),
        areaHectares: area,
        oliveVariety: editForm.oliveVariety,
        location: { type: 'Point', coordinates: [lon, lat] },
        publicVisibility: editForm.publicVisibility,
        maturityStatus: editForm.maturityStatus,
      },
    });
  };

  const handleMyPosition = () => {
    if (!navigator.geolocation) {
      setGeoInfo('Géolocalisation non disponible sur ce navigateur.');
      return;
    }
    setGeoInfo('Acquisition GPS en cours…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setValue('longitude', Number(pos.coords.longitude.toFixed(5)));
        setValue('latitude', Number(pos.coords.latitude.toFixed(5)));
        setGeoInfo('Position GPS renseignée ([longitude, latitude]).');
      },
      () => setGeoInfo('Accès GPS refusé — coordonnées de Sfax conservées.'),
    );
  };

  const onSubmit = (v: OrchardFormValues) => {
    createMutation.mutate({
      name: v.name,
      areaHectares: v.areaHectares,
      oliveVariety: v.oliveVariety,
      location: { type: 'Point', coordinates: [v.longitude, v.latitude] }, // GeoJSON [lon, lat]
      publicVisibility: v.publicVisibility,
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <GlassCard className="p-5 lg:col-span-5 self-start space-y-3.5">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-lg bg-olive-600/15 text-olive-700 grid place-items-center">
            <Plus className="h-4 w-4" />
          </div>
          <div>
            <h1 className="font-display font-bold text-lg text-olive-900">Nouveau verger</h1>
            <p className="text-xs text-olive-700/75">Formulaire court avec géolocalisation</p>
          </div>
        </div>

        {serverError && <div className="px-3 py-2 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-xs font-medium">{serverError}</div>}

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-3">
          <div>
            <label htmlFor="name" className="block text-xs font-medium text-olive-800 mb-1">Nom du verger</label>
            <input id="name" {...register('name')} placeholder="Ex. North Orchard" className="w-full h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none" />
            {errors.name && <p className="text-xs text-[#b33a3a] mt-1">{errors.name.message}</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="areaHectares" className="block text-xs font-medium text-olive-800 mb-1">Surface (ha)</label>
              <input id="areaHectares" type="number" step="0.1" {...register('areaHectares')} className="w-full h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 tabnum outline-none" />
              {errors.areaHectares && <p className="text-xs text-[#b33a3a] mt-1">{errors.areaHectares.message}</p>}
            </div>
            <div>
              <label htmlFor="oliveVariety" className="block text-xs font-medium text-olive-800 mb-1">Variété</label>
              <select id="oliveVariety" {...register('oliveVariety')} className="w-full h-9 px-3 rounded-lg glass-strong text-sm text-olive-900 outline-none">
                <option value="Chemlali">Chemlali</option>
                <option value="Chetoui">Chetoui</option>
                <option value="Oueslati">Oueslati</option>
                <option value="Zalmati">Zalmati</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-olive-800 mb-1">Position GeoJSON [longitude, latitude]</label>
            <div className="flex flex-wrap gap-2">
              <input type="number" step="0.0001" aria-label="Longitude" {...register('longitude')} className="flex-1 min-w-24 h-9 px-2.5 rounded-lg glass-strong text-sm text-olive-900 tabnum outline-none" />
              <input type="number" step="0.0001" aria-label="Latitude" {...register('latitude')} className="flex-1 min-w-24 h-9 px-2.5 rounded-lg glass-strong text-sm text-olive-900 tabnum outline-none" />
              <button
                type="button"
                onClick={handleMyPosition}
                className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg glass-subtle hover:bg-olive-600/15 text-olive-900 text-xs font-medium cursor-pointer"
              >
                <Crosshair className="h-3.5 w-3.5" /> Ma position
              </button>
              <button
                type="button"
                onClick={() => setMapPickerTarget('create')}
                className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg glass-subtle hover:bg-olive-600/15 text-olive-900 text-xs font-medium cursor-pointer"
              >
                <MapIcon className="h-3.5 w-3.5" /> Choisir sur la carte
              </button>
            </div>
            {geoInfo && <p className="text-[11px] text-olive-700/80 mt-1">{geoInfo}</p>}
            {errors.longitude && <p className="text-xs text-[#b33a3a] mt-1">{errors.longitude.message}</p>}
            {errors.latitude && <p className="text-xs text-[#b33a3a] mt-1">{errors.latitude.message}</p>}
          </div>

          <label className="flex items-center gap-2 text-xs text-olive-800 cursor-pointer pt-1">
            <input type="checkbox" {...register('publicVisibility')} /> Visible sur la carte publique
          </label>

          <button
            type="submit"
            disabled={createMutation.isPending}
            className="w-full h-10 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-sm font-semibold transition-colors disabled:opacity-60 cursor-pointer"
          >
            {createMutation.isPending ? 'Enregistrement…' : 'Créer le verger'}
          </button>
        </form>
      </GlassCard>

      <GlassCard className="p-5 lg:col-span-7">
        <div className="flex items-center gap-2.5 mb-4">
          <div className="h-9 w-9 rounded-lg bg-olive-600/15 text-olive-700 grid place-items-center">
            <TreePine className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display font-bold text-lg text-olive-900">Mes vergers ({data?.totalElements ?? 0})</h2>
            <p className="text-xs text-olive-700/75">Synchronisés avec MongoDB (GeoJSON 2dsphere)</p>
          </div>
        </div>

        {isLoading && <p className="text-sm text-olive-700/70">Chargement de vos vergers…</p>}
        {isError && <div className="px-3 py-2 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-xs">{(error as Error).message}</div>}
        {editError && !editingOrchard && (
          <div className="mb-3 px-3 py-2 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-xs font-medium">{editError}</div>
        )}
        {data && data.content.length === 0 && <p className="text-sm text-olive-700/70">Aucun verger enregistré.</p>}

        <div className="space-y-2.5">
          {data?.content.map((o) => {
            const mat = maturityStyles[o.maturityStatus];
            const isEditing = editingOrchard?.id === o.id;
            return (
              <GlassCard key={o.id} variant="subtle" hover className="p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="font-display text-sm text-olive-900">{o.name}</strong>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Maturité de ${o.name}`}
                      value={o.maturityStatus}
                      disabled={patchMutation.isPending}
                      onChange={(e) =>
                        patchMutation.mutate({
                          id: o.id,
                          payload: { maturityStatus: e.target.value as MaturityStatus },
                        })
                      }
                      className="h-7 px-2 rounded-lg glass-strong text-[11px] font-medium text-olive-900 outline-none cursor-pointer"
                    >
                      {MATURITY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <StatusBadge style={{ label: mat.label, fg: '#ffffff', bg: mat.color }} size="sm" />
                    <button
                      type="button"
                      onClick={() => (isEditing ? setEditingOrchard(null) : startEdit(o))}
                      title="Modifier ce verger"
                      aria-label={`Modifier ${o.name}`}
                      className="p-1.5 rounded-lg hover:bg-olive-900/10 text-olive-800 cursor-pointer"
                    >
                      {isEditing ? <X className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-olive-700/80 tabnum">
                  <span>{o.areaHectares} ha · {o.oliveVariety}</span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3" /> [{o.location.coordinates[0]}, {o.location.coordinates[1]}]
                  </span>
                  <span>{o.publicVisibility ? 'Public' : 'Privé'}</span>
                </div>

                {isEditing && (
                  <form onSubmit={handleSaveEdit} className="pt-2.5 border-t border-olive-900/10 space-y-2.5">
                    {editError && (
                      <div className="px-3 py-1.5 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-xs font-medium">
                        {editError}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] font-medium text-olive-800 mb-0.5">Nom</label>
                        <input
                          value={editForm.name}
                          onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                          className="w-full h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-olive-800 mb-0.5">Surface (ha)</label>
                        <input
                          type="number"
                          step="0.1"
                          value={editForm.areaHectares}
                          onChange={(e) => setEditForm({ ...editForm, areaHectares: e.target.value })}
                          className="w-full h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 tabnum outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-olive-800 mb-0.5">Variété</label>
                        <select
                          value={editForm.oliveVariety}
                          onChange={(e) => setEditForm({ ...editForm, oliveVariety: e.target.value })}
                          className="w-full h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 outline-none"
                        >
                          <option value="Chemlali">Chemlali</option>
                          <option value="Chetoui">Chetoui</option>
                          <option value="Oueslati">Oueslati</option>
                          <option value="Zalmati">Zalmati</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-end gap-2">
                      <div className="flex-1 min-w-24">
                        <label className="block text-[11px] font-medium text-olive-800 mb-0.5">Longitude</label>
                        <input
                          type="number"
                          step="0.0001"
                          value={editForm.longitude}
                          onChange={(e) => setEditForm({ ...editForm, longitude: e.target.value })}
                          className="w-full h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 tabnum outline-none"
                        />
                      </div>
                      <div className="flex-1 min-w-24">
                        <label className="block text-[11px] font-medium text-olive-800 mb-0.5">Latitude</label>
                        <input
                          type="number"
                          step="0.0001"
                          value={editForm.latitude}
                          onChange={(e) => setEditForm({ ...editForm, latitude: e.target.value })}
                          className="w-full h-8 px-2.5 rounded-lg glass-strong text-xs text-olive-900 tabnum outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setMapPickerTarget('edit')}
                        className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg glass text-xs font-medium text-olive-900 hover:bg-olive-600/15 cursor-pointer"
                      >
                        <MapIcon className="h-3.5 w-3.5" /> Carte
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <label className="flex items-center gap-2 text-xs text-olive-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editForm.publicVisibility}
                          onChange={(e) => setEditForm({ ...editForm, publicVisibility: e.target.checked })}
                        />
                        Visible sur la carte publique
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingOrchard(null)}
                          className="px-3 h-8 rounded-lg glass text-xs font-medium text-olive-800 cursor-pointer"
                        >
                          Annuler
                        </button>
                        <button
                          type="submit"
                          disabled={patchMutation.isPending}
                          className="px-3.5 h-8 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {patchMutation.isPending ? 'Enregistrement…' : 'Enregistrer'}
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </GlassCard>
            );
          })}
        </div>
      </GlassCard>

      <MapPickerModal
        open={mapPickerTarget !== null}
        initialLat={
          mapPickerTarget === 'edit'
            ? Number(editForm.latitude)
            : Number(getValues('latitude'))
        }
        initialLng={
          mapPickerTarget === 'edit'
            ? Number(editForm.longitude)
            : Number(getValues('longitude'))
        }
        onClose={() => setMapPickerTarget(null)}
        onConfirm={({ lat, lng }) => {
          if (mapPickerTarget === 'edit') {
            setEditForm((prev) => ({
              ...prev,
              latitude: String(lat),
              longitude: String(lng),
            }));
          } else {
            setValue('latitude', lat, { shouldValidate: true });
            setValue('longitude', lng, { shouldValidate: true });
            setGeoInfo('Position sélectionnée sur la carte.');
          }
        }}
      />
    </div>
  );
}
