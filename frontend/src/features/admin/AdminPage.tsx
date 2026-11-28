import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileUp, Trash2, UploadCloud, Users } from 'lucide-react';
import { apiDownload } from '../../api/download';
import { ApiClientError, apiFetch } from '../../api/http';
import { GlassCard } from '../../components/GlassCard';
import { cn } from '../../lib/utils';
import type { ImportJobResponse, ImportType, PageResponse, Role, UserResponse } from '../../types/contract';

const MAX_BYTES = 5 * 1024 * 1024;

const IMPORT_TYPE_META: Record<ImportType, { desc: string; headers: string[]; example: string[] }> = {
  ORCHARDS: {
    desc: 'externalId, farmerEmail, name, areaHectares, oliveVariety, longitude, latitude, publicVisibility',
    headers: ['externalId', 'farmerEmail', 'name', 'areaHectares', 'oliveVariety', 'longitude', 'latitude', 'publicVisibility'],
    example: ['EXT-O1', 'farmer@example.test', 'Verger Sfax Nord', '4.5', 'Chemlali', '10.76', '34.73', 'true'],
  },
  WORKERS: {
    desc: 'externalId, fullName, phone (+216 XX XXX XXX), skills (séparées par |)',
    headers: ['externalId', 'fullName', 'phone', 'skills'],
    example: ['EXT-W1', 'Ali Ben Salem', '+216 98 111 222', 'PICKING|PRUNING'],
  },
  VEHICLES: {
    desc: 'externalId, type (TRACTOR|TRUCK), registration (123 TUN 4567), capacityKg',
    headers: ['externalId', 'type', 'registration', 'capacityKg'],
    example: ['EXT-V1', 'TRACTOR', '123 TUN 4567', '3500'],
  },
  PRESSES: {
    desc: 'externalId, name, longitude, latitude, dailyCapacityKg, availableCapacityKg',
    headers: ['externalId', 'name', 'longitude', 'latitude', 'dailyCapacityKg', 'availableCapacityKg'],
    example: ['EXT-P1', 'Pressoir Sfax', '10.75', '34.74', '50000', '45000'],
  },
  MATURITY_READINGS: {
    desc: 'externalId, orchardExternalId, maturityStatus, observedAt (ISO-8601 UTC)',
    headers: ['externalId', 'orchardExternalId', 'maturityStatus', 'observedAt'],
    example: ['EXT-M1', 'EXT-O1', 'OPTIMAL', '2026-11-28T10:00:00Z'],
  },
  WEATHER_OBSERVATIONS: {
    desc: 'externalId, longitude, latitude, temperatureC, rainfallMm, observedAt',
    headers: ['externalId', 'longitude', 'latitude', 'temperatureC', 'rainfallMm', 'observedAt'],
    example: ['EXT-WE1', '10.76', '34.73', '22.5', '0', '2026-11-28T10:00:00Z'],
  },
  PRESS_CAPACITY: {
    desc: 'externalId, pressExternalId, availableCapacityKg',
    headers: ['externalId', 'pressExternalId', 'availableCapacityKg'],
    example: ['EXT-PC1', 'EXT-P1', '40000'],
  },
};

function parsePreviewRows(text: string, isJson: boolean): { rowCount: number; headers: string[]; rows: string[][] } {
  if (isJson) {
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) throw new Error('Le JSON doit contenir un tableau d’objets [...]');
    if (parsed.length === 0) return { rowCount: 0, headers: [], rows: [] };
    const headers = Object.keys(parsed[0] as Record<string, unknown>);
    const rows = parsed.slice(0, 5).map((item) =>
      headers.map((h) => {
        const v = (item as Record<string, unknown>)[h];
        return Array.isArray(v) ? v.join('|') : v == null ? '' : String(v);
      }),
    );
    return { rowCount: parsed.length, headers, rows };
  }

  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = clean.split('\n').filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { rowCount: 0, headers: [], rows: [] };
  const first = lines[0];
  const delimiter = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const splitLine = (line: string) => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };
  const headers = splitLine(lines[0]);
  const rows = lines.slice(1, 6).map(splitLine);
  return { rowCount: Math.max(0, lines.length - 1), headers, rows };
}

function triggerClientCsvDownload(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function AdminPage() {
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [importType, setImportType] = useState<ImportType>('ORCHARDS');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ rowCount: number; headers: string[]; rows: string[][] } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const [exportType, setExportType] = useState<ImportType>('ORCHARDS');
  const [exportFormat, setExportFormat] = useState<'csv' | 'json'>('csv');
  const [exporting, setExporting] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const usersQ = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => apiFetch<PageResponse<UserResponse>>('/admin/users'),
  });
  const importsQ = useQuery({
    queryKey: ['admin-imports'],
    queryFn: () => apiFetch<PageResponse<ImportJobResponse>>('/admin/imports'),
  });

  const handleSelectFile = async (selected: File | null) => {
    setFile(null);
    setPreview(null);
    setFileError(null);
    if (!selected) return;

    const lower = selected.name.toLowerCase();
    if (!lower.endsWith('.csv') && !lower.endsWith('.json')) {
      setFileError('Extension attendue : .csv ou .json');
      return;
    }
    if (selected.size === 0) {
      setFileError('Le fichier est vide.');
      return;
    }
    if (selected.size > MAX_BYTES) {
      setFileError('Taille maximale dépassée (5 Mo).');
      return;
    }

    try {
      const text = await selected.text();
      const parsed = parsePreviewRows(text, lower.endsWith('.json'));
      setFile(selected);
      setPreview(parsed);
    } catch (err) {
      setFileError((err as Error).message || 'Impossible de prévisualiser ce fichier.');
    }
  };

  const uploadMutation = useMutation({
    mutationFn: () => {
      if (!file) throw new Error('Choisissez un fichier');
      const fd = new FormData();
      fd.append('type', importType);
      fd.append('file', file);
      return apiFetch<ImportJobResponse>('/admin/imports', { method: 'POST', body: fd });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setFile(null);
      setPreview(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      qc.invalidateQueries({ queryKey: ['admin-imports'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : (err as Error).message),
  });

  const handleExport = async () => {
    setErrorMsg(null);
    setExporting(true);
    try {
      const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      await apiDownload(
        `/admin/exports/${exportType}?format=${exportFormat}`,
        `${exportType}_${dateStr}.${exportFormat}`,
      );
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.apiError.message : "Erreur lors de l'export");
    } finally {
      setExporting(false);
    }
  };

  const downloadTemplate = () => {
    const meta = IMPORT_TYPE_META[importType];
    triggerClientCsvDownload(
      `${importType.toLowerCase()}_modele.csv`,
      `${meta.headers.join(',')}\n${meta.example.join(',')}\n`,
    );
  };

  const roleMutation = useMutation({
    mutationFn: ({ id, role }: { id: string; role: Role }) =>
      apiFetch<UserResponse>(`/admin/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }),
    onSuccess: () => {
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur mise à jour rôle'),
  });

  const activeMutation = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      apiFetch<UserResponse>(`/admin/users/${id}/active`, { method: 'PATCH', body: JSON.stringify({ active }) }),
    onSuccess: () => {
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ['admin-users'] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.apiError.message : 'Erreur activation compte'),
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Bloc Import + Export */}
      <div className="lg:col-span-6 space-y-5">
        <GlassCard className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-lg bg-olive-600/15 text-olive-700 grid place-items-center">
                <FileUp className="h-4 w-4" />
              </div>
              <div>
                <h1 className="font-display font-bold text-lg text-olive-900">Import CSV / JSON idempotent</h1>
                <p className="text-xs text-olive-700/75">CSV (`,` ou `;`, BOM UTF-8) ou JSON · dossier local ou Drive synchronisé</p>
              </div>
            </div>
            <button
              type="button"
              onClick={downloadTemplate}
              className="text-xs font-semibold text-olive-700 hover:underline cursor-pointer"
            >
              Télécharger un modèle
            </button>
          </div>

          {errorMsg && <div className="px-3 py-2 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-xs font-medium">{errorMsg}</div>}

          <div>
            <select
              value={importType}
              onChange={(e) => setImportType(e.target.value as ImportType)}
              className="w-full h-9 px-3 rounded-lg glass-strong text-xs text-olive-900 outline-none"
            >
              {(Object.keys(IMPORT_TYPE_META) as ImportType[]).map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <p className="text-[11px] text-olive-700/80 mt-1">
              Colonnes : <span className="font-mono">{IMPORT_TYPE_META[importType].desc}</span>
            </p>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.json"
            onChange={(e) => void handleSelectFile(e.target.files?.[0] ?? null)}
            className="hidden"
          />

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void handleSelectFile(e.dataTransfer.files?.[0] ?? null);
            }}
            className={cn(
              'p-5 rounded-xl border-2 border-dashed text-center space-y-2 transition-colors',
              dragging ? 'border-olive-600 bg-olive-600/10' : 'border-olive-900/20 glass-subtle',
            )}
          >
            <UploadCloud className="h-7 w-7 mx-auto text-olive-700" />
            <p className="text-xs text-olive-800">Glissez-déposez un fichier `.csv` ou `.json` ici</p>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 h-9 rounded-lg glass-strong text-xs font-semibold text-olive-900 hover:bg-white/90 cursor-pointer"
            >
              Parcourir mon ordinateur
            </button>
          </div>

          {fileError && (
            <div className="px-3 py-2 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-xs font-medium">{fileError}</div>
          )}

          {file && preview && (
            <div className="p-3 rounded-xl glass-subtle space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <strong className="text-olive-900">{file.name}</strong>{' '}
                  <span className="text-olive-700/80 tabnum">
                    ({(file.size / 1024).toFixed(1)} Ko · {preview.rowCount} ligne(s))
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFile(null);
                    setPreview(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  aria-label="Retirer le fichier"
                  className="p-1 rounded hover:bg-[#fee2e2] text-[#b33a3a] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              {preview.headers.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] border-collapse">
                    <thead>
                      <tr className="border-b border-olive-900/15">
                        {preview.headers.map((h, i) => (
                          <th key={i} className="text-left py-1 pr-2 font-semibold text-olive-900">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.map((r, ri) => (
                        <tr key={ri} className="border-b border-olive-900/5">
                          {preview.headers.map((_, ci) => (
                            <td key={ci} className="py-1 pr-2 text-olive-800 truncate max-w-32">{r[ci] ?? ''}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <button
                type="button"
                onClick={() => uploadMutation.mutate()}
                disabled={uploadMutation.isPending}
                className="w-full h-9 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {uploadMutation.isPending ? 'Import en cours…' : 'Importer'}
              </button>
            </div>
          )}

          <div className="space-y-3">
            {importsQ.data?.content.map((j) => (
              <GlassCard key={j.id} variant="subtle" className="p-3.5 space-y-1.5">
                <div className="flex justify-between text-xs font-semibold">
                  <span>{j.type} — {j.sourceFile}</span>
                  <span className="text-olive-800">{j.status}</span>
                </div>
                <p className="text-xs text-olive-700 tabnum">
                  Lues : {j.readCount} · Insérées : <strong>{j.insertedCount}</strong> · Mises à jour : <strong>{j.updatedCount}</strong> · Rejetées : <strong className="text-[#b33a3a]">{j.rejectedCount}</strong>
                </p>
                {j.errors.length > 0 && (
                  <div className="space-y-1.5">
                    <ul className="text-[11px] text-[#b33a3a] list-disc ml-4 max-h-40 overflow-y-auto space-y-0.5">
                      {j.errors.map((e, idx) => (
                        <li key={idx}>Ligne {e.row} ({e.field}) : {e.message}</li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      onClick={() => {
                        const csv = 'row,field,message\n' + j.errors.map((e) => `${e.row},"${e.field}","${e.message.replace(/"/g, '""')}"`).join('\n');
                        triggerClientCsvDownload(`erreurs_${j.type}_${j.id}.csv`, csv);
                      }}
                      className="text-[11px] font-semibold text-[#b33a3a] hover:underline cursor-pointer"
                    >
                      Télécharger le rapport d&apos;erreurs (CSV)
                    </button>
                  </div>
                )}
              </GlassCard>
            ))}
          </div>
        </GlassCard>

        {/* Bloc Export */}
        <GlassCard className="p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-olive-600/15 text-olive-700 grid place-items-center">
              <Download className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display font-bold text-base text-olive-900">Exporter des données</h2>
              <p className="text-xs text-olive-700/75">Le fichier exporté peut être ré-importé tel quel (round-trip)</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Type à exporter"
              value={exportType}
              onChange={(e) => setExportType(e.target.value as ImportType)}
              className="flex-1 min-w-44 h-9 px-3 rounded-lg glass-strong text-xs text-olive-900 outline-none"
            >
              {(Object.keys(IMPORT_TYPE_META) as ImportType[]).map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <select
              aria-label="Format d'export"
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value as 'csv' | 'json')}
              className="h-9 px-3 rounded-lg glass-strong text-xs text-olive-900 outline-none"
            >
              <option value="csv">CSV</option>
              <option value="json">JSON</option>
            </select>
            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 px-4 h-9 rounded-lg bg-olive-600 hover:bg-olive-700 text-cream-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {exporting ? 'Export…' : 'Exporter'}
            </button>
          </div>
        </GlassCard>
      </div>

      {/* Bloc Comptes et Rôles */}
      <GlassCard className="p-5 lg:col-span-6 space-y-3 self-start">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-lg bg-olive-600/15 text-olive-700 grid place-items-center">
            <Users className="h-4 w-4" />
          </div>
          <h2 className="font-display font-bold text-lg text-olive-900">
            Comptes utilisateurs ({usersQ.data?.totalElements ?? 0})
          </h2>
        </div>

        <div className="space-y-2">
          {usersQ.data?.content.map((u) => (
            <div key={u.id} className="p-3 rounded-xl glass-subtle flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-sm text-olive-900 truncate">{u.fullName}</div>
                <div className="text-xs text-olive-700/75 truncate">{u.email}</div>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={u.role}
                  onChange={(e) => roleMutation.mutate({ id: u.id, role: e.target.value as Role })}
                  className="h-8 px-2 rounded-lg glass-strong text-xs text-olive-900"
                >
                  {(['FARMER', 'COLLECTION_MANAGER', 'TEAM_LEADER', 'LOGISTICS_MANAGER', 'PRESS_MANAGER', 'ADMIN'] as Role[]).map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
                <button
                  onClick={() => activeMutation.mutate({ id: u.id, active: !u.active })}
                  className={`px-2.5 h-8 rounded-lg text-xs font-medium ${u.active ? 'bg-[#d1fae5] text-[#1b5e20]' : 'bg-[#fee2e2] text-[#b33a3a]'}`}
                >
                  {u.active ? 'Actif' : 'Désactivé'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  );
}
