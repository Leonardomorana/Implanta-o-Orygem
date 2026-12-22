export type PinSize = "md" | "sm" | "xs";
export type LotStatusKey = "disponivel" | "reservada" | "vendida" | "bloqueada" | "sem_vinculo";

export interface LotPin {
  id: string;
  code: string;
  block: string;
  number: number;
  xPct: number;
  yPct: number;
  size: PinSize;
  defaultPhase: string;
}

export const SITE_PLAN_IMAGE = "/assets/aistudio/Gemini_Generated_Image__7__240c719e.jpeg";
export const SITE_PLAN_WIDTH = 981;
export const SITE_PLAN_HEIGHT = 1024;
export const DEFAULT_SHEET_TAB = "Base Orygem";
export const BASE_SHEET_CSV_URL = "/assets/aistudio/default_base.csv";
export const DEFAULT_LIVE_SHEET_URL =
  "https://docs.google.com/spreadsheets/d/10LBKbEBtw3QZJPQkRTdJ5mtk8HW8pTVu4Gi6cQsZPq4/edit?gid=1886557719#gid=1886557719";

const round2 = (v: number) => Math.round(v * 100) / 100;

// Calibrated default pins aligned with the numbered lots in Gemini_Generated_Image__7__240c719e.jpeg
export const DEFAULT_LOT_PINS: LotPin[] = [
  // Units 1-5: Far-right column east of Alameda Jacarandá (top to bottom: 001 -> 005)
  ...Array.from({ length: 5 }, (_, i) => {
    const num = i + 1;
    return {
      id: String(num),
      code: String(num),
      block: "Q1",
      number: num,
      xPct: 69.9,
      yPct: round2(49.5 + i * 2.05),
      size: "md" as const,
      defaultPhase: "Fase 1",
    };
  }),

  // Units 6-12: Column east of Alameda Jacarandá (bottom to top: 006 -> 012)
  ...Array.from({ length: 7 }, (_, i) => {
    const num = i + 6;
    const rowFromTop = 12 - num;
    return {
      id: String(num),
      code: String(num),
      block: "Q1",
      number: num,
      xPct: 64.1,
      yPct: round2(44.4 + rowFromTop * 2.2),
      size: "md" as const,
      defaultPhase: "Fase 1",
    };
  }),

  // Units 13-22: Column west of Alameda Jacarandá (top to bottom: 013 -> 022)
  ...Array.from({ length: 10 }, (_, i) => {
    const num = i + 13;
    return {
      id: String(num),
      code: String(num),
      block: "Q2",
      number: num,
      xPct: 54.2,
      yPct: round2(37.4 + i * 2.24),
      size: "md" as const,
      defaultPhase: "Fase 1",
    };
  }),

  // Units 23-37: Column east of Alameda Butiazeiro (bottom to top: 023 -> 037)
  ...Array.from({ length: 15 }, (_, i) => {
    const num = i + 23;
    const rowFromTop = 37 - num;
    return {
      id: String(num),
      code: String(num),
      block: "Q2",
      number: num,
      xPct: 49.6,
      yPct: round2(31.6 + rowFromTop * 1.86),
      size: "md" as const,
      defaultPhase: num <= 29 ? "Fase 1" : "Fase 2",
    };
  }),

  // Units 38-54: Column west of Alameda Butiazeiro (top to bottom: 038 -> 054)
  ...Array.from({ length: 17 }, (_, i) => {
    const num = i + 38;
    return {
      id: String(num),
      code: String(num),
      block: "Q3",
      number: num,
      xPct: 38.6,
      yPct: round2(25.8 + i * 1.98),
      size: "md" as const,
      defaultPhase: num >= 49 ? "Fase 1" : "Fase 2",
    };
  }),

  // Units 55-71: Column east of Alameda Araucária (bottom to top: 055 -> 071)
  ...Array.from({ length: 17 }, (_, i) => {
    const num = i + 55;
    const rowFromTop = 71 - num;
    return {
      id: String(num),
      code: String(num),
      block: "Q4",
      number: num,
      xPct: 33.6,
      yPct: round2(22.4 + rowFromTop * 2.19),
      size: "md" as const,
      defaultPhase: "Fase 2",
    };
  }),

  // Units 72-90: Far-left column west of Alameda Araucária (top to bottom: 072 -> 090)
  ...Array.from({ length: 19 }, (_, i) => {
    const num = i + 72;
    return {
      id: String(num),
      code: String(num),
      block: "Q5",
      number: num,
      xPct: 23.3,
      yPct: round2(18.1 + i * 2.18),
      size: "md" as const,
      defaultPhase: "Fase 2",
    };
  }),

  // Units 91-96: Bottom-left column west of Alameda Figueira (top to bottom: 091 -> 096)
  ...Array.from({ length: 6 }, (_, i) => {
    const num = i + 91;
    return {
      id: String(num),
      code: String(num),
      block: "Q7",
      number: num,
      xPct: 16.4,
      yPct: round2(80.6 + i * 2.2),
      size: "md" as const,
      defaultPhase: "Fase 1",
    };
  }),

  // Units 97-105: Bottom block 1 left column (bottom to top: 097 -> 105)
  ...Array.from({ length: 9 }, (_, i) => {
    const num = i + 97;
    const rowFromTop = 105 - num;
    return {
      id: String(num),
      code: String(num),
      block: "Q8",
      number: num,
      xPct: 26.3,
      yPct: round2(62.9 + rowFromTop * 2.24),
      size: "md" as const,
      defaultPhase: "Fase 1",
    };
  }),

  // Units 106-114: Bottom block 1 right column (top to bottom: 106 -> 114)
  ...Array.from({ length: 9 }, (_, i) => {
    const num = i + 106;
    return {
      id: String(num),
      code: String(num),
      block: "Q8",
      number: num,
      xPct: 31.6,
      yPct: round2(62.9 + i * 2.24),
      size: "md" as const,
      defaultPhase: "Fase 1",
    };
  }),

  // Units 115-122: Bottom block 2 left column (bottom to top: 115 -> 122)
  ...Array.from({ length: 8 }, (_, i) => {
    const num = i + 115;
    const rowFromTop = 122 - num;
    return {
      id: String(num),
      code: String(num),
      block: "Q9",
      number: num,
      xPct: 42.1,
      yPct: round2(62.9 + rowFromTop * 2.27),
      size: "md" as const,
      defaultPhase: "Fase 1",
    };
  }),

  // Units 123-130: Bottom block 2 right column (top to bottom: 123 -> 130)
  ...Array.from({ length: 8 }, (_, i) => {
    const num = i + 123;
    return {
      id: String(num),
      code: String(num),
      block: "Q9",
      number: num,
      xPct: 47.4,
      yPct: round2(62.9 + i * 2.27),
      size: "md" as const,
      defaultPhase: "Fase 1",
    };
  }),

  // Units 131-138: Bottom block 3 left column (bottom to top: 131 -> 138)
  ...Array.from({ length: 8 }, (_, i) => {
    const num = i + 131;
    const rowFromTop = 138 - num;
    return {
      id: String(num),
      code: String(num),
      block: "Q10",
      number: num,
      xPct: 57.6,
      yPct: round2(62.9 + rowFromTop * 2.27),
      size: "md" as const,
      defaultPhase: "Fase 1",
    };
  }),

  // Units 139-145: Bottom block 3 right column (top to bottom: 139 -> 145)
  ...Array.from({ length: 7 }, (_, i) => {
    const num = i + 139;
    return {
      id: String(num),
      code: String(num),
      block: "Q10",
      number: num,
      xPct: 62.7,
      yPct: round2(62.9 + i * 2.27),
      size: "md" as const,
      defaultPhase: "Fase 1",
    };
  }),
];
