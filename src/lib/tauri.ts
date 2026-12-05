import { invoke } from "@tauri-apps/api/core";

export interface AppInfo {
  version: string;
  dbPath: string;
  totalDocuments: number;
  bookCount: number;
  paperCount: number;
}

export type SettingsMap = Record<string, unknown>;

const LOCAL_SETTINGS_KEY = "papirust.settings.v1";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function readLocalSettings(): SettingsMap {
  try {
    const raw = window.localStorage.getItem(LOCAL_SETTINGS_KEY);
    return raw ? (JSON.parse(raw) as SettingsMap) : {};
  } catch {
    return {};
  }
}

function writeLocalSettings(settings: SettingsMap): void {
  try {
    window.localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private-mode errors in browser preview.
  }
}

export async function getAppInfo(): Promise<AppInfo> {
  if (!isTauriRuntime()) {
    return {
      version: "0.1.0",
      dbPath: "browser-preview",
      totalDocuments: 0,
      bookCount: 0,
      paperCount: 0,
    };
  }
  return invoke<AppInfo>("get_app_info");
}

export async function getSettings(): Promise<SettingsMap> {
  if (!isTauriRuntime()) {
    return readLocalSettings();
  }
  return invoke<SettingsMap>("get_settings");
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  if (!isTauriRuntime()) {
    const current = readLocalSettings();
    current[key] = value;
    writeLocalSettings(current);
    return;
  }
  await invoke("set_setting", { key, value });
}
