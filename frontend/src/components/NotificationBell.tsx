import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, Trash2, X } from 'lucide-react';
import { ApiClientError, apiFetch } from '../api/http';
import { cn } from '../lib/utils';
import type { NotificationResponse, NotificationType, PageResponse } from '../types/contract';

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

export function NotificationBell() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteScope, setConfirmDeleteScope] = useState<'read' | 'all' | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 60, right: 16 });

  const notifsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<PageResponse<NotificationResponse>>('/notifications'),
    refetchInterval: 30_000,
  });

  const markRead = useMutation({
    mutationFn: (id: string) => apiFetch<NotificationResponse>(`/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => {
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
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

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      if (!buttonRef.current) return;
      const rect = buttonRef.current.getBoundingClientRect();
      setPos({
        top: rect.bottom + 8,
        right: Math.max(12, window.innerWidth - rect.right),
      });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        buttonRef.current &&
        !buttonRef.current.contains(target) &&
        panelRef.current &&
        !panelRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const items = notifsQuery.data?.content ?? [];
  const unreadCount = items.filter((n) => !n.readAt).length;
  const readCount = items.filter((n) => Boolean(n.readAt)).length;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Notifications"
        title="Notifications"
        className={cn(
          'relative inline-flex items-center justify-center h-9 w-9 rounded-lg glass-subtle hover:bg-olive-600/15 text-olive-900 transition-colors cursor-pointer',
          open && 'bg-olive-600/15',
        )}
      >
        <Bell className="h-4 w-4 text-olive-800" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#b33a3a] text-white text-[10px] font-bold grid place-items-center tabnum shadow-sm">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            style={{ top: pos.top, right: pos.right }}
            className="fixed z-[9999] w-[min(26rem,calc(100vw-24px))] rounded-2xl glass-strong shadow-2xl border border-olive-900/15 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-olive-700" />
                <h2 className="font-display font-semibold text-sm text-olive-900">
                  Notifications ({notifsQuery.data?.totalElements ?? 0})
                </h2>
                {unreadCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-olive-600 text-cream-50 tabnum">
                    {unreadCount} non lue{unreadCount > 1 ? 's' : ''}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Fermer"
                className="p-1 rounded-md text-olive-700 hover:bg-olive-900/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {errorMsg && (
              <div className="px-3 py-1.5 rounded-lg bg-[#fee2e2] text-[#b33a3a] text-xs font-medium">
                {errorMsg}
              </div>
            )}

            {items.length > 0 && (
              <div className="flex items-center justify-end gap-1.5 flex-wrap border-b border-olive-900/10 pb-2.5">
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

            {notifsQuery.isLoading && (
              <p className="text-xs text-olive-700/70">Chargement…</p>
            )}
            {!notifsQuery.isLoading && items.length === 0 && (
              <p className="text-sm text-olive-700/70 py-4 text-center">Aucune notification.</p>
            )}

            <ol className="space-y-2 max-h-[24rem] overflow-y-auto pr-1">
              {items.map((n) => (
                <li
                  key={n.id}
                  className={cn(
                    'p-2.5 rounded-xl flex items-start gap-2.5 transition-colors',
                    n.readAt ? 'glass-subtle' : 'bg-white/75 border border-olive-600/20 border-l-4 border-l-olive-600',
                  )}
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
                    <p className="text-xs text-olive-800 line-clamp-3">{n.message}</p>
                    <div className="flex items-center justify-between mt-1">
                      <span className="text-[11px] text-olive-700/70 tabnum">
                        {n.createdAt ? n.createdAt.slice(0, 16).replace('T', ' ') : '—'}
                      </span>
                      {!n.readAt && (
                        <button
                          type="button"
                          onClick={() => markRead.mutate(n.id)}
                          disabled={markRead.isPending}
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
          </div>,
          document.body,
        )}
    </>
  );
}
