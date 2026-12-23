import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { ServiceStatusPayload, UnreadEventPayload } from './types';

export interface LogsPayload {
  log_path: string;
  entries: string[];
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__);
}

export async function showHub(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('show_hub');
}

export async function preloadService(serviceId: string, url?: string): Promise<string[]> {
  if (!isTauriRuntime()) return [serviceId];
  return invoke<string[]>('preload_service', { serviceId, url: url ?? null });
}

export async function switchService(serviceId: string, url?: string): Promise<string[]> {
  if (!isTauriRuntime()) return [serviceId];
  return invoke<string[]>('switch_service', { serviceId, url: url ?? null });
}

export async function setOverlayOpen(open: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('set_overlay_open', { open });
}

export async function reloadService(serviceId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('reload_service', { serviceId });
}

export async function navigateService(serviceId: string, direction: 'back' | 'forward'): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('navigate_service', { serviceId, direction });
}

export async function resetServiceHome(serviceId: string, url?: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('reset_service_home', { serviceId, url: url ?? null });
}

export async function hibernateService(serviceId: string): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  return invoke<string[]>('hibernate_service', { serviceId });
}

export async function resetServiceData(serviceId: string): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  return invoke<string[]>('reset_service_data', { serviceId });
}

export async function removeService(serviceId: string): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  return invoke<string[]>('remove_service', { serviceId });
}

export async function getLogs(): Promise<LogsPayload> {
  if (!isTauriRuntime()) {
    return { log_path: 'Browser preview mode (no desktop log file)', entries: [] };
  }
  return invoke<LogsPayload>('get_logs');
}

export async function clearLogs(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('clear_logs');
}

export async function appendClientLog(level: 'INFO' | 'WARN' | 'ERROR', message: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke('append_client_log', { level, message });
  } catch {
    // Never throw from logger
  }
}

export async function listenServiceUnread(
  handler: (payload: UnreadEventPayload) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<UnreadEventPayload>('service:unread', (event) => {
    handler(event.payload);
  });
}

export async function listenServiceStatus(
  handler: (payload: ServiceStatusPayload) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<ServiceStatusPayload>('service:status', (event) => {
    handler(event.payload);
  });
}
