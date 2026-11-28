import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { Platform, UnreadEventPayload } from './types';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__);
}

export async function switchService(serviceId: Platform): Promise<Platform[]> {
  if (!isTauriRuntime()) return [serviceId];
  return invoke<Platform[]>('switch_service', { serviceId });
}

export async function setOverlayOpen(open: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('set_overlay_open', { open });
}

export async function reloadService(serviceId: Platform): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('reload_service', { serviceId });
}

export async function navigateService(serviceId: Platform, direction: 'back' | 'forward'): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('navigate_service', { serviceId, direction });
}

export async function resetServiceHome(serviceId: Platform): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('reset_service_home', { serviceId });
}

export async function hibernateService(serviceId: Platform): Promise<Platform[]> {
  if (!isTauriRuntime()) return [];
  return invoke<Platform[]>('hibernate_service', { serviceId });
}

export async function listenServiceUnread(
  handler: (payload: UnreadEventPayload) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<UnreadEventPayload>('service:unread', (event) => {
    handler(event.payload);
  });
}
