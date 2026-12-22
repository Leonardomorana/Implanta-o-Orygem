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

export const SITE_PLAN_IMAGE = "/assets/aistudio/Gemini_Generated_Image__7__a4b0f448.jpeg";
export const SITE_PLAN_WIDTH = 981;
export const SITE_PLAN_HEIGHT = 1024;
export const DEFAULT_SHEET_TAB = "Base Orygem";
export const BASE_SHEET_CSV_URL = "/assets/aistudio/Base_Implanta__o_Orygem_2cc7d4ce";

// Calibrated default pins matching Gemini_Generated_Image__7__a4b0f448.jpeg exactly
export const DEFAULT_LOT_PINS: LotPin[] = [
  // Units 1-12 (Jacarandá / Top Right)
  { id: "1", code: "1", block: "Q1", number: 1, xPct: 71.0, yPct: 47.0, size: "md", defaultPhase: "Fase 1" },
  { id: "2", code: "2", block: "Q1", number: 2, xPct: 75.0, yPct: 47.0, size: "md", defaultPhase: "Fase 1" },
  { id: "3", code: "3", block: "Q1", number: 3, xPct: 71.0, yPct: 50.5, size: "md", defaultPhase: "Fase 1" },
  { id: "4", code: "4", block: "Q1", number: 4, xPct: 75.0, yPct: 50.5, size: "md", defaultPhase: "Fase 1" },
  { id: "5", code: "5", block: "Q1", number: 5, xPct: 71.0, yPct: 54.0, size: "md", defaultPhase: "Fase 1" },
  { id: "6", code: "6", block: "Q1", number: 6, xPct: 75.0, yPct: 54.0, size: "md", defaultPhase: "Fase 1" },
  { id: "7", code: "7", block: "Q1", number: 7, xPct: 71.0, yPct: 57.5, size: "md", defaultPhase: "Fase 1" },
  { id: "8", code: "8", block: "Q1", number: 8, xPct: 75.0, yPct: 57.5, size: "md", defaultPhase: "Fase 1" },
  { id: "9", code: "9", block: "Q1", number: 9, xPct: 71.0, yPct: 61.0, size: "md", defaultPhase: "Fase 1" },
  { id: "10", code: "10", block: "Q1", number: 10, xPct: 75.0, yPct: 61.0, size: "md", defaultPhase: "Fase 1" },
  { id: "11", code: "11", block: "Q1", number: 11, xPct: 71.0, yPct: 64.5, size: "md", defaultPhase: "Fase 1" },
  { id: "12", code: "12", block: "Q1", number: 12, xPct: 75.0, yPct: 64.5, size: "md", defaultPhase: "Fase 1" },

  // Units 13-35 (Upper Middle / Jacarandá & Satiêz right side)
  ...Array.from({ length: 23 }, (_, i) => {
    const num = i + 13;
    const col = i % 2;
    const row = Math.floor(i / 2);
    return {
      id: String(num),
      code: String(num),
      block: "Q2",
      number: num,
      xPct: 54.0 + col * 4.2,
      yPct: 34.0 + row * 2.5,
      size: "md" as const,
      defaultPhase: num <= 24 ? "Fase 1" : "Fase 2",
    };
  }),

  // Units 36-54 (Satiêz column)
  ...Array.from({ length: 19 }, (_, i) => {
    const num = i + 36;
    return {
      id: String(num),
      code: String(num),
      block: "Q3",
      number: num,
      xPct: 42.5,
      yPct: 22.0 + i * 2.0,
      size: "md" as const,
      defaultPhase: "Fase 2",
    };
  }),

  // Units 55-71 (Column 2)
  ...Array.from({ length: 17 }, (_, i) => {
    const num = i + 55;
    return {
      id: String(num),
      code: String(num),
      block: "Q4",
      number: num,
      xPct: 34.5,
      yPct: 22.0 + i * 2.2,
      size: "md" as const,
      defaultPhase: i < 9 ? "Fase 1" : "Fase 2",
    };
  }),

  // Units 72-90 (Araucária left column)
  ...Array.from({ length: 19 }, (_, i) => {
    const num = i + 72;
    return {
      id: String(num),
      code: String(num),
      block: "Q5",
      number: num,
      xPct: 24.2,
      yPct: 20.5 + i * 2.0,
      size: "md" as const,
      defaultPhase: "Fase 1",
    };
  }),

  // Units 91-96 (Figueira bottom-left vertical)
  ...Array.from({ length: 6 }, (_, i) => {
    const num = i + 91;
    return {
      id: String(num),
      code: String(num),
      block: "Q7",
      number: num,
      xPct: 16.5,
      yPct: 80.0 + i * 2.4,
      size: "md" as const,
      defaultPhase: "Fase 1",
    };
  }),

  // Units 97-114 (Ipê - bottom block 1)
  ...Array.from({ length: 18 }, (_, i) => {
    const num = i + 97;
    const col = i >= 9 ? 1 : 0;
    const row = i % 9;
    return {
      id: String(num),
      code: String(num),
      block: "Q8",
      number: num,
      xPct: 29.0 + col * 4.5,
      yPct: 73.0 + row * 2.1,
      size: "md" as const,
      defaultPhase: "Fase 1",
    };
  }),

  // Units 115-130 (Hibisco - bottom block 2)
  ...Array.from({ length: 16 }, (_, i) => {
    const num = i + 115;
    const col = i >= 8 ? 1 : 0;
    const row = i % 8;
    return {
      id: String(num),
      code: String(num),
      block: "Q9",
      number: num,
      xPct: 43.5 + col * 4.5,
      yPct: 73.0 + row * 2.1,
      size: "md" as const,
      defaultPhase: "Fase 1",
    };
  }),

  // Units 131-145 (Oliveira - bottom block 3)
  ...Array.from({ length: 15 }, (_, i) => {
    const num = i + 131;
    const col = i >= 8 ? 1 : 0;
    const row = i % 8;
    return {
      id: String(num),
      code: String(num),
      block: "Q10",
      number: num,
      xPct: 58.0 + col * 4.5,
      yPct: 73.0 + row * 2.1,
      size: "md" as const,
      defaultPhase: "Fase 1",
    };
  }),
];
