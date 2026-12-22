import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  FileSpreadsheet,
  Loader2,
  Move,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import {
  BASE_SHEET_CSV_URL,
  DEFAULT_LIVE_SHEET_URL,
  DEFAULT_LOT_PINS,
  DEFAULT_SHEET_TAB,
  SITE_PLAN_HEIGHT,
  SITE_PLAN_IMAGE,
  SITE_PLAN_WIDTH,
  type LotPin,
  type LotStatusKey,
} from './data/lots';
import { DEFAULT_BASE_CSV } from './data/defaultBaseCsv';
import type {
  AppView,
  ColorByMode,
  ColumnMapping,
  ConnectionMode,
  CustomBaseFile,
  CustomSitePlan,
  FilterState,
  PinOverridesMap,
  SavedSheetConfig,
  SheetMetadata,
} from './types/implantacao';
import {
  buildPinsJsonExport,
  computeStats,
  detectColumnMapping,
  detectHeaderRowIndex,
  EMPTY_FILTERS,
  extractGidFromUrl,
  extractPinsFromRows,
  extractSheetUrlFromSearch,
  extractSpreadsheetId,
  filterLots,
  generateNextPinId,
  mergeLotsWithUnits,
  parseCsvText,
  parseImportedPinsJson,
  parseSheetRows,
} from './utils/sheetsParser';
import { googleSignIn, initAuth, logout } from './services/auth';
import {
  fetchPublicSheetValues,
  fetchSpreadsheetMetadata,
  fetchSheetValues,
  SheetsApiError,
} from './services/sheetsApi';
import {
  loadStoredWorkspace,
  measureImageDataUrl,
  readFileAsDataUrl,
  readFileAsText,
  saveCustomBaseFile,
  saveCustomPins,
  saveCustomSitePlan,
} from './services/projectStorage';
import { SitePlanViewer } from './components/SitePlanViewer';
import { UnitDetailPanel } from './components/UnitDetailPanel';
import { UnitsTable } from './components/UnitsTable';
import { SheetConnectorPanel } from './components/SheetConnectorPanel';
import { STATUS_VISUALS } from './utils/visualStyles';

const CONFIG_STORAGE_KEY = 'implantacao_digital_sheet_config_v1';
const OVERRIDES_STORAGE_KEY = 'implantacao_digital_pin_overrides_v1';

const DEFAULT_MAPPING: ColumnMapping = {
  unitId: -1,
  status: -1,
  financing: -1,
  deliveryDate: -1,
  phase: -1,
  block: -1,
};

const INITIAL_BASE_ROWS = parseCsvText(DEFAULT_BASE_CSV);
const INITIAL_BASE_MAPPING = detectColumnMapping(INITIAL_BASE_ROWS[0] ?? []);
const ENV_DEFAULT_SHEET_URL = String(
  (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
    ?.VITE_DEFAULT_SHEET_URL ?? ''
).trim();

function loadSavedConfig(): SavedSheetConfig | null {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SavedSheetConfig;
  } catch {
    return null;
  }
}

function loadPinOverrides(): PinOverridesMap {
  try {
    const raw = localStorage.getItem(OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as PinOverridesMap;
  } catch {
    return {};
  }
}

export default function App() {
  // Optional Google account state (only needed for private spreadsheets)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const savedConfig = useMemo(() => loadSavedConfig(), []);
  const querySheetUrl = useMemo(
    () =>
      typeof window !== 'undefined'
        ? extractSheetUrlFromSearch(window.location.search)
        : null,
    []
  );
  const initialExternalSheetUrl =
    querySheetUrl ||
    savedConfig?.spreadsheetInput ||
    ENV_DEFAULT_SHEET_URL ||
    DEFAULT_LIVE_SHEET_URL;

  const [spreadsheetInput, setSpreadsheetInput] = useState(initialExternalSheetUrl);
  const [connectionMode, setConnectionMode] = useState<ConnectionMode | null>(
    savedConfig?.connectionMode ?? null
  );
  const [metadata, setMetadata] = useState<SheetMetadata | null>(null);
  const [selectedTab, setSelectedTab] = useState(
    savedConfig?.tabTitle || DEFAULT_SHEET_TAB
  );
  const [headerRowIndex, setHeaderRowIndex] = useState(
    savedConfig?.headerRowIndex ?? 0
  );
  const [mapping, setMapping] = useState<ColumnMapping>(
    savedConfig?.mapping ?? INITIAL_BASE_MAPPING
  );
  const [autoRefreshSec, setAutoRefreshSec] = useState<0 | 60 | 300>(
    savedConfig?.autoRefreshSec ?? 60
  );
  const [rawRows, setRawRows] = useState<string[][]>(() => INITIAL_BASE_ROWS);
  const [isUsingBaseFile, setIsUsingBaseFile] = useState(() => !initialExternalSheetUrl);
  const [isLoadingSheet, setIsLoadingSheet] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [needsPrivateAuth, setNeedsPrivateAuth] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(() => new Date());

  const [activeView, setActiveView] = useState<AppView>('mapa');
  const [colorBy, setColorBy] = useState<ColorByMode>('disponibilidade');
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [calibrationMode, setCalibrationMode] = useState(false);
  const [addPinMode, setAddPinMode] = useState(false);
  const [pinOverrides, setPinOverrides] = useState<PinOverridesMap>(() =>
    loadPinOverrides()
  );

  // Custom site plan image, local CSV/TSV base, and custom pin definitions (IndexedDB)
  const [customSitePlan, setCustomSitePlan] = useState<CustomSitePlan | null>(null);
  const [customBaseFile, setCustomBaseFile] = useState<CustomBaseFile | null>(null);
  const [customPins, setCustomPins] = useState<LotPin[] | null>(null);
  const [assetError, setAssetError] = useState<string | null>(null);
  const [assetNotice, setAssetNotice] = useState<string | null>(null);

  const didAutoConnectRef = useRef(false);

  // Persist spreadsheet link & column preferences (never OAuth tokens)
  useEffect(() => {
    if (!connectionMode || !spreadsheetInput.trim()) return;
    const spreadsheetId =
      metadata?.spreadsheetId ?? extractSpreadsheetId(spreadsheetInput) ?? '';
    const toSave: SavedSheetConfig = {
      spreadsheetInput,
      spreadsheetId,
      spreadsheetTitle: metadata?.title ?? 'Planilha Google',
      tabTitle: selectedTab,
      headerRowIndex,
      mapping,
      autoRefreshSec,
      connectionMode,
    };
    try {
      localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(toSave));
    } catch {
      // ignore storage quota errors
    }
  }, [
    connectionMode,
    metadata,
    spreadsheetInput,
    selectedTab,
    headerRowIndex,
    mapping,
    autoRefreshSec,
  ]);

  useEffect(() => {
    try {
      localStorage.setItem(OVERRIDES_STORAGE_KEY, JSON.stringify(pinOverrides));
    } catch {
      // ignore storage quota errors
    }
  }, [pinOverrides]);

  // Listen for optional Google session changes (never blocks UI)
  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
      },
      () => {
        setUser(null);
        setToken(null);
      }
    );
    return unsubscribe;
  }, []);

  const applyLoadedRows = useCallback(
    (
      rows: string[][],
      preferredHeaderRow?: number,
      preserveMapping?: ColumnMapping | null
    ) => {
      setRawRows(rows);
      setLastSyncedAt(new Date());
      if (rows.length > 0) {
        const autoHeaderIdx =
          typeof preferredHeaderRow === 'number'
            ? Math.min(preferredHeaderRow, rows.length - 1)
            : detectHeaderRowIndex(rows);
        setHeaderRowIndex(autoHeaderIdx);
        if (preserveMapping && preserveMapping.unitId >= 0) {
          setMapping(preserveMapping);
        } else {
          setMapping(detectColumnMapping(rows[autoHeaderIdx] ?? []));
        }
      }
    },
    []
  );

  const loadOAuthTabData = useCallback(
    async (
      spreadsheetId: string,
      tabTitle: string,
      accessToken: string,
      preferredHeaderRow?: number,
      preserveMapping?: ColumnMapping | null
    ) => {
      const rows = await fetchSheetValues(spreadsheetId, tabTitle, accessToken);
      setConnectionMode('oauth');
      setNeedsPrivateAuth(false);
      applyLoadedRows(rows, preferredHeaderRow, preserveMapping);
    },
    [applyLoadedRows]
  );

  const connectSpreadsheet = useCallback(
    async (
      inputUrl: string,
      options?: {
        tabName?: string;
        preferredHeaderRow?: number;
        preserveMapping?: ColumnMapping | null;
        oauthToken?: string | null;
      }
    ) => {
      const trimmed = inputUrl.trim();
      const spreadsheetId = extractSpreadsheetId(trimmed);
      if (!spreadsheetId) {
        setSheetError(
          'Link ou ID inválido. Cole o endereço completo de uma planilha do Google Sheets ou seu ID.'
        );
        return;
      }

      const preferredHeaderRow = options?.preferredHeaderRow;
      const preserveMapping = options?.preserveMapping ?? null;
      const activeToken = options?.oauthToken ?? token;
      const explicitTabName =
        options?.tabName?.trim() && options.tabName.trim() !== DEFAULT_SHEET_TAB
          ? options.tabName.trim()
          : undefined;
      const targetTab = explicitTabName || DEFAULT_SHEET_TAB;

      setIsLoadingSheet(true);
      setSheetError(null);
      setNeedsPrivateAuth(false);

      try {
        // 1. Always try direct public/shared CSV access first (no login, never expires!)
        const publicRows = await fetchPublicSheetValues(trimmed, explicitTabName);
        setConnectionMode('public');
        setMetadata(null);
        setIsUsingBaseFile(false);
        setSelectedTab(explicitTabName ?? '');
        applyLoadedRows(publicRows, preferredHeaderRow, preserveMapping);
        try {
          if (trimmed !== DEFAULT_LIVE_SHEET_URL || querySheetUrl) {
            const currentUrl = new URL(window.location.href);
            if (currentUrl.searchParams.get('planilha') !== trimmed) {
              currentUrl.searchParams.set('planilha', trimmed);
              window.history.replaceState(null, '', currentUrl.toString());
            }
          }
        } catch {
          // ignore history errors in sandboxed frames
        }
        return;
      } catch (publicErr) {
        // 2. If restricted/private and user has an active Google OAuth token, use Sheets API v4
        const isPrivate =
          publicErr instanceof SheetsApiError && Boolean(publicErr.requiresAuth);

        if (isPrivate && activeToken && !spreadsheetId.startsWith('e/')) {
          try {
            const meta = await fetchSpreadsheetMetadata(spreadsheetId, activeToken);
            setMetadata(meta);
            if (meta.tabs.length === 0) {
              setSheetError('A planilha não possui abas visíveis.');
              setRawRows([]);
              return;
            }
            const gidFromUrl = extractGidFromUrl(trimmed);
            const tabFromGid =
              gidFromUrl !== null
                ? meta.tabs.find((t) => t.sheetId === gidFromUrl)?.title
                : undefined;
            const tabFromSaved =
              options?.tabName && meta.tabs.some((t) => t.title === options.tabName)
                ? options.tabName
                : undefined;
            const tabFromPreferred = meta.tabs.find(
              (t) => t.title.toLowerCase() === targetTab.toLowerCase()
            )?.title;
            const chosenTab = tabFromPreferred ?? tabFromGid ?? tabFromSaved ?? meta.tabs[0].title;
            setSelectedTab(chosenTab);
            setIsUsingBaseFile(false);

            await loadOAuthTabData(
              spreadsheetId,
              chosenTab,
              activeToken,
              preferredHeaderRow,
              preserveMapping
            );
            return;
          } catch (oauthErr) {
            if (oauthErr instanceof SheetsApiError && oauthErr.status === 401) {
              setToken(null);
              setUser(null);
              setNeedsPrivateAuth(true);
            }
            setSheetError(
              oauthErr instanceof Error
                ? oauthErr.message
                : 'Não foi possível ler a planilha privada.'
            );
            return;
          }
        }

        setNeedsPrivateAuth(isPrivate);
        setSheetError(
          publicErr instanceof Error
            ? publicErr.message
            : 'Não foi possível conectar à planilha.'
        );
      } finally {
        setIsLoadingSheet(false);
      }
    },
    [token, applyLoadedRows, loadOAuthTabData]
  );

  const loadBaseSheet = useCallback(async () => {
    setIsLoadingSheet(true);
    setSheetError(null);
    try {
      let rows: string[][] = [];
      try {
        const response = await fetch(BASE_SHEET_CSV_URL, { cache: 'no-store' });
        if (response.ok) {
          const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
          const csvText = await response.text();
          if (
            !contentType.includes('text/html') &&
            !/^\s*<!doctype|^\s*<html/i.test(csvText)
          ) {
            const parsed = parseCsvText(csvText);
            const parsedMapping = detectColumnMapping(parsed[0] ?? []);
            if (
              parsed.length > 1 &&
              parsedMapping.unitId >= 0 &&
              parseSheetRows(parsed, parsedMapping, 0).length > 0
            ) {
              rows = parsed;
            }
          }
        }
      } catch {
        // Fall back to bundled CSV below
      }

      if (rows.length === 0) {
        rows = INITIAL_BASE_ROWS;
      }

      if (rows.length === 0) {
        throw new Error('A base Orygem está vazia.');
      }
      setIsUsingBaseFile(true);
      setConnectionMode(null);
      setMetadata(null);
      setSelectedTab(DEFAULT_SHEET_TAB);
      applyLoadedRows(rows, 0, null);
    } catch (err) {
      setSheetError(
        err instanceof Error ? err.message : 'Erro ao carregar a base Orygem.'
      );
    } finally {
      setIsLoadingSheet(false);
    }
  }, [applyLoadedRows]);

  // Hydrate saved custom site plan / base file / pins from IndexedDB, then fall back to query/saved/env Google Sheet or bundled Base Orygem
  useEffect(() => {
    if (didAutoConnectRef.current) return;
    didAutoConnectRef.current = true;
    void (async () => {
      const workspace = await loadStoredWorkspace();
      if (workspace.sitePlan) {
        setCustomSitePlan(workspace.sitePlan);
      }
      if (workspace.customPins !== null) {
        setCustomPins(workspace.customPins);
      }
      if (querySheetUrl) {
        void connectSpreadsheet(querySheetUrl);
        return;
      }
      if (workspace.baseFile) {
        setCustomBaseFile(workspace.baseFile);
        const rows = parseCsvText(workspace.baseFile.csvText);
        if (rows.length > 0) {
          setIsUsingBaseFile(false);
          setConnectionMode(null);
          setMetadata(null);
          setSelectedTab(workspace.baseFile.name);
          applyLoadedRows(rows, 0, null);
          return;
        }
      }
      if (savedConfig?.spreadsheetInput) {
        void connectSpreadsheet(savedConfig.spreadsheetInput, {
          tabName: savedConfig.tabTitle || DEFAULT_SHEET_TAB,
          preferredHeaderRow: savedConfig.headerRowIndex,
          preserveMapping: savedConfig.mapping,
        });
      } else if (ENV_DEFAULT_SHEET_URL) {
        void connectSpreadsheet(ENV_DEFAULT_SHEET_URL);
      } else if (DEFAULT_LIVE_SHEET_URL) {
        void connectSpreadsheet(DEFAULT_LIVE_SHEET_URL);
      } else {
        void loadBaseSheet();
      }
    })();
  }, [querySheetUrl, savedConfig, connectSpreadsheet, loadBaseSheet, applyLoadedRows]);

  // Auto-refresh interval keeps data continuously synchronized
  useEffect(() => {
    if (!spreadsheetInput.trim() || rawRows.length === 0 || autoRefreshSec === 0) {
      return;
    }
    const timer = window.setInterval(() => {
      void connectSpreadsheet(spreadsheetInput, {
        tabName: selectedTab || undefined,
        preferredHeaderRow: headerRowIndex,
        preserveMapping: mapping,
      });
    }, autoRefreshSec * 1000);
    return () => window.clearInterval(timer);
  }, [
    spreadsheetInput,
    rawRows.length,
    autoRefreshSec,
    selectedTab,
    headerRowIndex,
    mapping,
    connectSpreadsheet,
  ]);

  const handleOptionalSignIn = async () => {
    setIsLoggingIn(true);
    setSheetError(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setToken(result.accessToken);
      if (spreadsheetInput.trim()) {
        await connectSpreadsheet(spreadsheetInput, {
          tabName: selectedTab || undefined,
          preferredHeaderRow: headerRowIndex,
          preserveMapping: mapping.unitId >= 0 ? mapping : null,
          oauthToken: result.accessToken,
        });
      }
    } catch {
      setSheetError(
        'O login foi cancelado ou bloqueado pelo navegador. Permita pop-ups e tente novamente.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setToken(null);
    if (connectionMode === 'oauth') {
      setMetadata(null);
      setConnectionMode(null);
      setRawRows([]);
      setLastSyncedAt(null);
    }
  };

  const handleSelectOAuthTab = (tabTitle: string) => {
    setSelectedTab(tabTitle);
    if (metadata && token) {
      setIsLoadingSheet(true);
      setSheetError(null);
      void loadOAuthTabData(metadata.spreadsheetId, tabTitle, token, 0, null)
        .catch((err) => {
          setSheetError(
            err instanceof Error ? err.message : 'Erro ao ler dados da aba selecionada.'
          );
        })
        .finally(() => setIsLoadingSheet(false));
    }
  };

  const handleApplyManualTabName = (tabTitle: string) => {
    setSelectedTab(tabTitle);
    if (spreadsheetInput.trim()) {
      void connectSpreadsheet(spreadsheetInput, {
        tabName: tabTitle || undefined,
        preferredHeaderRow: headerRowIndex,
        preserveMapping: null,
      });
    }
  };

  const handleHeaderRowChange = (newRowIdx: number) => {
    setHeaderRowIndex(newRowIdx);
    if (rawRows[newRowIdx]) {
      setMapping(detectColumnMapping(rawRows[newRowIdx]));
    }
  };

  const handleSyncNow = () => {
    if (!spreadsheetInput.trim()) {
      if (customBaseFile) {
        const rows = parseCsvText(customBaseFile.csvText);
        if (rows.length > 0) {
          applyLoadedRows(rows, headerRowIndex, mapping.unitId >= 0 ? mapping : null);
          return;
        }
      }
      void loadBaseSheet();
      return;
    }
    void connectSpreadsheet(spreadsheetInput, {
      tabName: selectedTab || DEFAULT_SHEET_TAB,
      preferredHeaderRow: headerRowIndex,
      preserveMapping: mapping.unitId >= 0 ? mapping : null,
    });
  };

  const activePins = customPins !== null ? customPins : DEFAULT_LOT_PINS;

  // Parsed & merged domain data
  const parsedUnits = useMemo(
    () => parseSheetRows(rawRows, mapping, headerRowIndex),
    [rawRows, mapping, headerRowIndex]
  );

  const detectedXyPins = useMemo(
    () => extractPinsFromRows(rawRows, mapping, headerRowIndex),
    [rawRows, mapping, headerRowIndex]
  );

  const { merged: mergedLots, unmatchedUnits, matchedCount } = useMemo(
    () => mergeLotsWithUnits(activePins, parsedUnits, pinOverrides),
    [activePins, parsedUnits, pinOverrides]
  );

  const stats = useMemo(() => computeStats(mergedLots), [mergedLots]);
  const filteredLots = useMemo(
    () => filterLots(mergedLots, filters),
    [mergedLots, filters]
  );
  const matchedFilterIds = useMemo(
    () => new Set(filteredLots.map((l) => l.pin.id)),
    [filteredLots]
  );

  const selectedLot = useMemo(
    () => mergedLots.find((l) => l.pin.id === selectedPinId) ?? null,
    [mergedLots, selectedPinId]
  );

  const hasSheetData = parsedUnits.length > 0 && mapping.unitId >= 0;
  const hasConnectedSheet = rawRows.length > 0;
  const hasLiveGoogleSheet =
    hasConnectedSheet && !isUsingBaseFile && (connectionMode === 'public' || connectionMode === 'oauth');

  const hasActiveFilters =
    Boolean(filters.search) ||
    filters.statuses.length > 0 ||
    filters.phases.length > 0 ||
    filters.financings.length > 0 ||
    filters.deliveryYears.length > 0 ||
    filters.onlyMatched;

  const toggleStatusFilter = (status: LotStatusKey) => {
    setFilters((prev) => ({
      ...prev,
      statuses: prev.statuses.includes(status)
        ? prev.statuses.filter((s) => s !== status)
        : [...prev.statuses, status],
    }));
  };

  const toggleStringFilter = (
    key: 'phases' | 'financings' | 'deliveryYears',
    value: string
  ) => {
    setFilters((prev) => ({
      ...prev,
      [key]: prev[key].includes(value)
        ? prev[key].filter((item) => item !== value)
        : [...prev[key], value],
    }));
  };

  const handleMovePin = useCallback((pinId: string, xPct: number, yPct: number) => {
    setPinOverrides((prev) => ({
      ...prev,
      [pinId]: {
        ...prev[pinId],
        xPct,
        yPct,
      },
    }));
  }, []);

  const handleUpdateSheetBinding = useCallback((pinId: string, sheetId: string) => {
    setPinOverrides((prev) => ({
      ...prev,
      [pinId]: {
        ...prev[pinId],
        sheetId: sheetId || undefined,
      },
    }));
  }, []);

  const handleResetPinOverride = useCallback((pinId: string) => {
    setPinOverrides((prev) => {
      const next = { ...prev };
      delete next[pinId];
      return next;
    });
  }, []);

  const handleUploadSitePlan = useCallback(async (file: File) => {
    setAssetError(null);
    setAssetNotice(null);
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type) && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
      setAssetError('Envie uma imagem PNG, JPG ou WebP para a nova implantação.');
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const dims = await measureImageDataUrl(dataUrl);
      const plan: CustomSitePlan = {
        name: file.name,
        width: dims.width,
        height: dims.height,
        mimeType: file.type || 'image/png',
        dataUrl,
        updatedAt: Date.now(),
      };
      await saveCustomSitePlan(plan);
      setCustomSitePlan(plan);
      setAssetNotice(`Implantação "${file.name}" carregada (${dims.width}×${dims.height}px).`);
    } catch (err) {
      setAssetError(err instanceof Error ? err.message : 'Erro ao carregar a imagem.');
    }
  }, []);

  const handleResetSitePlan = useCallback(async () => {
    setAssetError(null);
    setAssetNotice(null);
    await saveCustomSitePlan(null);
    setCustomSitePlan(null);
    setAssetNotice('Implantação padrão (Orygem) restaurada.');
  }, []);

  const handleUploadBaseFile = useCallback(
    async (file: File) => {
      setAssetError(null);
      setAssetNotice(null);
      try {
        const csvText = await readFileAsText(file);
        const rows = parseCsvText(csvText);
        if (rows.length < 2) {
          setAssetError('O arquivo precisa conter ao menos uma linha de cabeçalho e uma linha de dados.');
          return;
        }
        const saved: CustomBaseFile = {
          name: file.name,
          csvText,
          updatedAt: Date.now(),
        };
        await saveCustomBaseFile(saved);
        setCustomBaseFile(saved);
        setSpreadsheetInput('');
        setConnectionMode(null);
        setMetadata(null);
        setIsUsingBaseFile(false);
        setSelectedTab(file.name);
        setSheetError(null);
        setNeedsPrivateAuth(false);
        localStorage.removeItem(CONFIG_STORAGE_KEY);
        const detectedHeaderIdx = detectHeaderRowIndex(rows);
        applyLoadedRows(rows, detectedHeaderIdx, null);
        const detectedMapping = detectColumnMapping(rows[detectedHeaderIdx] ?? []);
        const xyPins = extractPinsFromRows(rows, detectedMapping, detectedHeaderIdx);
        setAssetNotice(
          xyPins.length > 0
            ? `Base "${file.name}" carregada (${Math.max(0, rows.length - 1 - detectedHeaderIdx)} registros). Detectamos ${xyPins.length} pinos com coordenadas X/Y prontos para importar.`
            : `Base "${file.name}" carregada (${Math.max(0, rows.length - 1 - detectedHeaderIdx)} registros).`
        );
      } catch (err) {
        setAssetError(err instanceof Error ? err.message : 'Erro ao ler o arquivo de base.');
      }
    },
    [applyLoadedRows]
  );

  const handleResetBaseFile = useCallback(async () => {
    setAssetError(null);
    setAssetNotice(null);
    await saveCustomBaseFile(null);
    setCustomBaseFile(null);
    await loadBaseSheet();
    setAssetNotice('Base padrão (Base Orygem) restaurada.');
  }, [loadBaseSheet]);

  const handleImportPinsFromSheet = useCallback(async () => {
    if (detectedXyPins.length === 0) return;
    setAssetError(null);
    await saveCustomPins(detectedXyPins);
    setCustomPins(detectedXyPins);
    setPinOverrides({});
    setSelectedPinId(null);
    setAssetNotice(`${detectedXyPins.length} pinos importados a partir das colunas X/Y da base.`);
  }, [detectedXyPins]);

  const handleClearAllPins = useCallback(async () => {
    setAssetError(null);
    await saveCustomPins([]);
    setCustomPins([]);
    setPinOverrides({});
    setSelectedPinId(null);
    setAssetNotice('Todos os pinos foram removidos. Use "Calibrar pinos → Adicionar pino" no mapa para posicionar os novos.');
  }, []);

  const handleRestoreDefaultPins = useCallback(async () => {
    setAssetError(null);
    await saveCustomPins(null);
    setCustomPins(null);
    setPinOverrides({});
    setSelectedPinId(null);
    setAssetNotice('Lista de pinos padrão restaurada.');
  }, []);

  const handleAddPin = useCallback(
    async (xPct: number, yPct: number) => {
      const next = generateNextPinId(activePins);
      const newPin: LotPin = {
        id: next.id,
        code: next.id,
        block: '—',
        number: next.number,
        xPct,
        yPct,
        size: 'md',
        defaultPhase: 'Sem fase',
      };
      const updated = [...activePins, newPin];
      setCustomPins(updated);
      setSelectedPinId(newPin.id);
      await saveCustomPins(updated);
    },
    [activePins]
  );

  const handleDeletePin = useCallback(
    async (pinId: string) => {
      const updated = activePins.filter((p) => p.id !== pinId);
      setCustomPins(updated);
      setSelectedPinId(null);
      setPinOverrides((prev) => {
        const next = { ...prev };
        delete next[pinId];
        return next;
      });
      await saveCustomPins(updated);
    },
    [activePins]
  );

  const handleExportPinsJson = useCallback(() => {
    const mergedPins = activePins.map((pin) => {
      const ov = pinOverrides[pin.id];
      return {
        ...pin,
        xPct: typeof ov?.xPct === 'number' ? ov.xPct : pin.xPct,
        yPct: typeof ov?.yPct === 'number' ? ov.yPct : pin.yPct,
      };
    });
    const blob = new Blob([buildPinsJsonExport(mergedPins)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'implantacao-pinos.json';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }, [activePins, pinOverrides]);

  const handleImportPinsJson = useCallback(async (file: File) => {
    setAssetError(null);
    setAssetNotice(null);
    try {
      const text = await readFileAsText(file);
      const parsed = parseImportedPinsJson(text);
      if (!parsed) {
        setAssetError('Arquivo JSON de pinos inválido. Esperado uma lista de objetos com id, xPct e yPct (0–100).');
        return;
      }
      await saveCustomPins(parsed);
      setCustomPins(parsed);
      setPinOverrides({});
      setSelectedPinId(null);
      setAssetNotice(`${parsed.length} pinos importados de "${file.name}".`);
    } catch {
      setAssetError('Não foi possível ler o arquivo JSON de pinos.');
    }
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Strict 3-zone top bar */}
      <header className="sticky top-0 z-40 h-16 border-b border-slate-200 bg-white">
        <div className="h-full max-w-[1600px] mx-auto px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-8">
          <span className="font-display text-[15px] sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Implantação Digital
          </span>

          <nav
            aria-label="Navegação principal"
            className="flex items-center gap-3 sm:gap-6 text-xs sm:text-sm font-medium"
          >
            {(
              [
                { id: 'mapa', label: 'Mapa' },
                { id: 'tabela', label: 'Tabela' },
                { id: 'planilha', label: 'Planilha' },
              ] as const
            ).map((tab) => {
              const active = activeView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveView(tab.id)}
                  className={`h-16 inline-flex items-center border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-slate-900 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <div
            className={`${
              hasConnectedSheet ? 'flex' : 'hidden sm:flex'
            } items-center gap-3 shrink-0`}
          >
            {hasConnectedSheet ? (
              <button
                type="button"
                onClick={handleSyncNow}
                disabled={isLoadingSheet}
                aria-label="Sincronizar"
                title="Sincronizar"
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isLoadingSheet ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Sincronizar</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveView('planilha')}
                className="px-3.5 py-2 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Conectar planilha
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
        {/* Inline quick-connect bar when using local Página3 base (no live URL yet) */}
        {!hasLiveGoogleSheet && activeView !== 'planilha' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void connectSpreadsheet(spreadsheetInput);
            }}
            className="rounded-xl border border-slate-200 bg-white px-4 py-3 flex flex-col md:flex-row md:items-center gap-3"
          >
            <div className="flex items-center gap-2 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0">
              <FileSpreadsheet className="w-4 h-4 text-slate-500" aria-hidden="true" />
              <span>Base ativa:</span>
              <span className="font-mono font-semibold text-slate-900">
                {customBaseFile ? customBaseFile.name : DEFAULT_SHEET_TAB}
              </span>
            </div>
            <label htmlFor="quick-sheet-url" className="sr-only">
              Cole o link da planilha Google compartilhada
            </label>
            <input
              id="quick-sheet-url"
              type="text"
              value={spreadsheetInput}
              onChange={(e) => setSpreadsheetInput(e.target.value)}
              placeholder="Cole o link da planilha Google para sincronizar ao vivo"
              className="flex-1 min-w-0 rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
            <button
              type="submit"
              disabled={isLoadingSheet || !spreadsheetInput.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isLoadingSheet && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              )}
              Conectar
            </button>
          </form>
        )}

        {/* Inline API error notice on Map/Table */}
        {sheetError && activeView !== 'planilha' && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-red-800"
          >
            <span>{sheetError}</span>
            <button
              type="button"
              onClick={() => setActiveView('planilha')}
              className="text-xs font-semibold underline cursor-pointer whitespace-nowrap"
            >
              Abrir configuração da planilha
            </button>
          </div>
        )}

        {/* Summary KPI Strip (strictly live data when connected) */}
        {activeView !== 'planilha' && hasSheetData && (
          <section
            aria-label="Resumo da planilha"
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 border border-slate-200 rounded-xl bg-white divide-y sm:divide-y-0 sm:divide-x divide-slate-200 overflow-hidden"
          >
            {[
              {
                label: 'Unidades vinculadas',
                value: `${stats.matched}/${stats.totalPins}`,
                color: 'text-slate-900',
              },
              {
                label: 'Vendidas',
                value: String(stats.vendida),
                color: 'text-red-600',
              },
              {
                label: 'Disponíveis',
                value: String(stats.disponivel),
                color: 'text-emerald-600',
              },
              {
                label: 'Bloqueadas',
                value: String(stats.bloqueada),
                color: 'text-zinc-600',
              },
              {
                label: 'Reservadas',
                value: String(stats.reservada),
                color: 'text-amber-600',
              },
            ].map((kpi) => (
              <div key={kpi.label} className="px-4 py-3.5">
                <div className="text-xs text-slate-500">{kpi.label}</div>
                <div
                  className={`font-display font-mono tabular-nums text-2xl font-bold mt-0.5 ${kpi.color}`}
                >
                  {kpi.value}
                </div>
              </div>
            ))}
          </section>
        )}

        {/* Workspace View Controls (Mapa & Tabela) */}
        {activeView !== 'planilha' && (
          <section className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
              <div className="relative flex-1 max-w-xs min-w-[180px]">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={filters.search}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, search: e.target.value }))
                  }
                  placeholder="Buscar unidade, fase ou financiamento"
                  aria-label="Buscar unidade, fase ou financiamento"
                  className="w-full rounded-md border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <button
                type="button"
                onClick={() => setShowFilters((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  showFilters || hasActiveFilters
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                Filtros
              </button>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => setFilters(EMPTY_FILTERS)}
                  className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  Limpar
                </button>
              )}
            </div>

            {activeView === 'mapa' && (
              <div className="flex flex-wrap items-center gap-2.5">
                <div
                  role="group"
                  aria-label="Colorir mapa por"
                  className="inline-flex items-center gap-0.5 p-1 rounded-lg bg-slate-200/70 max-w-full overflow-x-auto"
                >
                  {(
                    [
                      { id: 'disponibilidade', label: 'Situação' },
                      { id: 'fase', label: 'Fase' },
                      { id: 'financiamento', label: 'Financiamento' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setColorBy(mode.id)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        colorBy === mode.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setCalibrationMode((prev) => {
                      if (prev) setAddPinMode(false);
                      return !prev;
                    })
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    calibrationMode
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Move className="w-3.5 h-3.5" aria-hidden="true" />
                  {calibrationMode ? 'Concluir calibração' : 'Calibrar pinos'}
                </button>
              </div>
            )}
          </section>
        )}

        {/* Filter Bar */}
        {activeView !== 'planilha' && showFilters && (
          <section
            aria-label="Filtros de implantação"
            className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 flex flex-wrap gap-x-8 gap-y-3 text-xs"
          >
            <div>
              <div className="font-semibold text-slate-500 mb-1.5">Situação</div>
              <div className="flex flex-wrap gap-1.5">
                {(['vendida', 'disponivel', 'bloqueada', 'reservada'] as const).map(
                  (key) => {
                    const active = filters.statuses.includes(key);
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => toggleStatusFilter(key)}
                        className={`px-2.5 py-1 rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {STATUS_VISUALS[key].label}
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            {stats.byPhase.length > 0 && (
              <div>
                <div className="font-semibold text-slate-500 mb-1.5">Fase</div>
                <div className="flex flex-wrap gap-1.5">
                  {stats.byPhase.map((p) => {
                    const active = filters.phases.includes(p.phase);
                    return (
                      <button
                        key={p.phase}
                        type="button"
                        onClick={() => toggleStringFilter('phases', p.phase)}
                        className={`px-2.5 py-1 rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {p.phase}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {stats.byFinancing.length > 0 && (
              <div>
                <div className="font-semibold text-slate-500 mb-1.5">Financiamento</div>
                <div className="flex flex-wrap gap-1.5">
                  {stats.byFinancing.map((f) => {
                    const active = filters.financings.includes(f.model);
                    return (
                      <button
                        key={f.model}
                        type="button"
                        onClick={() => toggleStringFilter('financings', f.model)}
                        className={`px-2.5 py-1 rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {f.model}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {stats.deliveryYears.length > 0 && (
              <div>
                <div className="font-semibold text-slate-500 mb-1.5">Entrega prevista</div>
                <div className="flex flex-wrap gap-1.5">
                  {stats.deliveryYears.map((yr) => {
                    const active = filters.deliveryYears.includes(yr);
                    return (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => toggleStringFilter('deliveryYears', yr)}
                        className={`px-2.5 py-1 rounded-md border font-mono tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {yr}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Active View Content */}
        {activeView === 'mapa' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-9 min-h-[440px]">
              <SitePlanViewer
                lots={mergedLots}
                matchedIds={matchedFilterIds}
                selectedId={selectedPinId}
                colorBy={colorBy}
                hasSheetData={hasSheetData}
                calibrationMode={calibrationMode}
                addPinMode={addPinMode}
                imageUrl={customSitePlan?.dataUrl ?? SITE_PLAN_IMAGE}
                imageWidth={customSitePlan?.width ?? SITE_PLAN_WIDTH}
                imageHeight={customSitePlan?.height ?? SITE_PLAN_HEIGHT}
                imageAlt={
                  customSitePlan
                    ? `Implantação ${customSitePlan.name}`
                    : 'Implantação unificada das fases 1, 2 e 3'
                }
                onSelectLot={(id) => setSelectedPinId(id)}
                onMovePin={handleMovePin}
                onAddPin={(x, y) => void handleAddPin(x, y)}
                onToggleAddPinMode={() => setAddPinMode((prev) => !prev)}
              />
            </div>
            <div className="lg:col-span-3 min-h-[260px]">
              <UnitDetailPanel
                lot={selectedLot}
                calibrationMode={calibrationMode}
                onClose={() => setSelectedPinId(null)}
                onUpdateSheetBinding={handleUpdateSheetBinding}
                onResetPinOverride={handleResetPinOverride}
                onDeletePin={(id) => void handleDeletePin(id)}
                hasOverride={Boolean(selectedPinId && pinOverrides[selectedPinId])}
              />
            </div>
          </div>
        )}

        {activeView === 'tabela' && (
          <UnitsTable
            lots={filteredLots}
            selectedId={selectedPinId}
            onLocateOnMap={(pinId) => {
              setSelectedPinId(pinId);
              setActiveView('mapa');
            }}
          />
        )}

        {activeView === 'planilha' && (
          <SheetConnectorPanel
            spreadsheetInput={spreadsheetInput}
            onSpreadsheetInputChange={setSpreadsheetInput}
            connectionMode={connectionMode}
            isUsingBaseFile={isUsingBaseFile}
            metadata={metadata}
            selectedTab={selectedTab}
            onSelectTab={handleSelectOAuthTab}
            onApplyManualTabName={handleApplyManualTabName}
            headerRowIndex={headerRowIndex}
            onHeaderRowIndexChange={handleHeaderRowChange}
            rawRows={rawRows}
            mapping={mapping}
            onMappingChange={setMapping}
            autoRefreshSec={autoRefreshSec}
            onAutoRefreshChange={setAutoRefreshSec}
            isLoading={isLoadingSheet}
            error={sheetError}
            needsPrivateAuth={needsPrivateAuth}
            lastSyncedAt={lastSyncedAt}
            matchedCount={matchedCount}
            totalPins={activePins.length}
            unmatchedUnits={unmatchedUnits}
            user={user}
            isLoggingIn={isLoggingIn}
            onSignIn={() => void handleOptionalSignIn()}
            onLogout={() => void handleLogout()}
            onConnectSpreadsheet={() => {
              void connectSpreadsheet(spreadsheetInput);
            }}
            onSyncNow={handleSyncNow}
            onGoToMap={() => setActiveView('mapa')}
            customSitePlan={customSitePlan}
            customBaseFile={customBaseFile}
            hasCustomPins={customPins !== null}
            detectedXyPinCount={detectedXyPins.length}
            assetError={assetError}
            assetNotice={assetNotice}
            onUploadSitePlan={(file) => void handleUploadSitePlan(file)}
            onResetSitePlan={() => void handleResetSitePlan()}
            onUploadBaseFile={(file) => void handleUploadBaseFile(file)}
            onResetBaseFile={() => void handleResetBaseFile()}
            onImportPinsFromSheet={() => void handleImportPinsFromSheet()}
            onClearAllPins={() => void handleClearAllPins()}
            onRestoreDefaultPins={() => void handleRestoreDefaultPins()}
            onExportPinsJson={handleExportPinsJson}
            onImportPinsJson={(file) => void handleImportPinsJson(file)}
          />
        )}

        {/* Phase Breakdown (when live sheet data is loaded) */}
        {activeView === 'mapa' && hasSheetData && stats.byPhase.length > 0 && (
          <section
            aria-label="Resumo por fase"
            className="rounded-xl border border-slate-200 bg-white overflow-hidden"
          >
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Disponibilidade por fase
              </h2>
              <span className="text-xs text-slate-500 truncate max-w-[260px]">
                {metadata?.title ||
                  (customBaseFile && !connectionMode
                    ? customBaseFile.name
                    : isUsingBaseFile
                    ? 'Base Implantação Orygem'
                    : 'Planilha Google')}
                {selectedTab && (!customBaseFile || connectionMode) ? ` · ${selectedTab}` : ''}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-xs text-slate-500 bg-slate-50/50">
                    <th className="py-2.5 pl-5 pr-3 font-medium">Fase</th>
                    <th className="py-2.5 px-3 font-medium text-right">Total</th>
                    <th className="py-2.5 px-3 font-medium text-right text-red-600">
                      Vendidas
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right text-emerald-600">
                      Disponíveis
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right text-zinc-600">
                      Bloqueadas
                    </th>
                    <th className="py-2.5 pl-3 pr-5 font-medium text-right text-amber-600">
                      Reservadas
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {stats.byPhase.map((row) => (
                    <tr key={row.phase} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pl-5 pr-3 font-sans font-medium text-slate-900">
                        {row.phase}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-700">{row.total}</td>
                      <td className="py-2.5 px-3 text-right text-red-600">{row.vendida}</td>
                      <td className="py-2.5 px-3 text-right text-emerald-600 font-medium">
                        {row.disponivel}
                      </td>
                      <td className="py-2.5 px-3 text-right text-zinc-600">
                        {row.bloqueada}
                      </td>
                      <td className="py-2.5 pl-3 pr-5 text-right text-amber-600">
                        {row.reservada}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
