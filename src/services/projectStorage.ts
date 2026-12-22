import type { LotPin } from '../data/lots';
import type { CustomBaseFile, CustomSitePlan } from '../types/implantacao';

const DB_NAME = 'implantacao_digital_workspace_v1';
const DB_VERSION = 1;
const STORE_NAME = 'assets';

const KEY_SITE_PLAN = 'custom_site_plan';
const KEY_BASE_FILE = 'custom_base_file';
const KEY_CUSTOM_PINS = 'custom_pins';

export interface StoredWorkspace {
  sitePlan: CustomSitePlan | null;
  baseFile: CustomBaseFile | null;
  customPins: LotPin[] | null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Erro ao abrir IndexedDB'));
  });
}

async function readKey<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('Erro ao ler dados'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

async function writeKey<T>(key: string, value: T | null): Promise<void> {
  const db = await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = value === null ? store.delete(key) : store.put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Erro ao salvar dados'));
    tx.oncomplete = () => db.close();
  });
}

export async function loadStoredWorkspace(): Promise<StoredWorkspace> {
  const [sitePlan, baseFile, customPins] = await Promise.all([
    readKey<CustomSitePlan>(KEY_SITE_PLAN),
    readKey<CustomBaseFile>(KEY_BASE_FILE),
    readKey<LotPin[]>(KEY_CUSTOM_PINS),
  ]);
  return { sitePlan, baseFile, customPins };
}

export async function saveCustomSitePlan(plan: CustomSitePlan | null): Promise<void> {
  await writeKey(KEY_SITE_PLAN, plan);
}

export async function saveCustomBaseFile(file: CustomBaseFile | null): Promise<void> {
  await writeKey(KEY_BASE_FILE, file);
}

export async function saveCustomPins(pins: LotPin[] | null): Promise<void> {
  await writeKey(KEY_CUSTOM_PINS, pins);
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo de imagem.'));
    reader.readAsDataURL(file);
  });
}

export function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo de base.'));
    reader.readAsText(file, 'utf-8');
  });
}

export function measureImageDataUrl(
  dataUrl: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        reject(new Error('A imagem enviada não possui dimensões válidas.'));
        return;
      }
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => reject(new Error('Arquivo de imagem inválido ou corrompido.'));
    img.src = dataUrl;
  });
}
