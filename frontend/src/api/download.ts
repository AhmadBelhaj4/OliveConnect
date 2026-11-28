import { ApiClientError, tokenStore } from './http';
import type { ApiError } from '../types/contract';

export async function apiDownload(path: string, fallbackFilename: string): Promise<void> {
  const headers = new Headers();
  const token = tokenStore.get();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`/api/v1${path}`, { headers });
  if (!res.ok) {
    let err: ApiError;
    try {
      err = (await res.json()) as ApiError;
    } catch {
      err = {
        timestamp: new Date().toISOString(),
        status: res.status,
        code: 'INTERNAL_ERROR',
        message: `Erreur HTTP ${res.status}`,
        fieldErrors: {},
      };
    }
    throw new ApiClientError(err);
  }

  const disposition = res.headers.get('Content-Disposition') ?? '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] ?? fallbackFilename;

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
