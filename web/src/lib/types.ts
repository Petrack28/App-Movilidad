export type System = 'trolebus' | 'metrobus' | 'metro';

export interface Stop {
  id: string;
  name: string;
  lat: number | null;
  lon: number | null;
  t: number | null; // segundos desde la terminal de origen (programado)
  a11y?: boolean;
  approx?: boolean;
  status?: 'pending';
  note?: string;
}

export interface Direction {
  dir: number;
  headsign: string;
  from: string;
  to: string;
  stops: Stop[];
  variants: number;
}

export interface Note { text: string; sources: string[] }

export interface Line {
  id: string;
  system: System;
  short: string;
  name: string;
  longName: string;
  subtitle?: string;
  color: string;
  textColor: string;
  terminals: string[];
  directions: Direction[];
  schedule: Record<string, [number, number, number][]>; // "dir:díaSemana" → [inicio, fin, intervalo] en s
  calendarValidUntil: string | null;
  hasMap: boolean;
  hasShape: boolean;
  notes: Note[];
  frequencyNotes: Note[];
  source: string;
}

export interface Source { name: string; url: string | null; official: boolean; revision?: string; filesDated?: string; archivedAt?: string; mirror?: string; note?: string }

export interface Catalog {
  version: number;
  generatedAt: string;
  sources: Record<string, Source>;
  counts: Record<System, number>;
  lines: Line[];
}

export type LineState = 'suspension' | 'avisos' | 'sin-avisos' | 'sin-revision';

export interface Alert {
  id: string;
  lineIds: string[];
  severity: 'suspension' | 'afectacion' | 'aviso';
  title: string | null;
  text: string;
  segment: string | null;
  source: { name: string; url: string | null; official: boolean };
  publishedAt: string;
  checkedAt: string;
  expiresAt: string;
  origin: string;
  expired?: boolean;
}

export interface StatusResponse {
  serverTime: string;
  status: Record<string, { state: LineState; alertIds: string[]; lastCheckedAt: string | null }>;
  alerts: Alert[];
  expired: Alert[];
  sources: { id: string; name: string; systems: System[]; enabled: boolean; lastOkAt: string | null; lastRunAt: string | null; lastError: string | null }[];
  metrobusLive: { configured: boolean; live: boolean; feedTimestamp: string | null; ageSeconds: number | null };
}

export interface Report {
  id: string;
  lineId: string;
  kind: 'paso' | 'afectacion' | 'lleno' | 'sin-servicio' | 'otro';
  stopName: string | null;
  dir: number | null;
  text: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface Vehicle { id: string; label: string | null; lineId: string | null; lat: number; lon: number; bearing: number | null; timestamp: number | null; directionId: number | null }
