// Modelo de alertas: toda alerta lleva texto, línea, tramo, fecha de la fuente, hora de
// revisión, enlace exacto a la fuente y caducidad. Una alerta vencida nunca se muestra
// como vigente. "Sin avisos" significa "no se localizaron avisos", nunca "todo normal".
import crypto from 'node:crypto';
import { endOfCdmxDay } from './time.mjs';

export const SEVERITIES = ['suspension', 'afectacion', 'aviso'];
const MAX_TTL_MS = 12 * 3600 * 1000;

export function validateAlert(input, knownLineIds) {
  const errors = [];
  const a = input || {};
  const lineIds = Array.isArray(a.lineIds) ? a.lineIds : [];
  if (!lineIds.length) errors.push('lineIds: al menos una línea');
  for (const id of lineIds) if (!knownLineIds.has(id)) errors.push(`lineIds: línea desconocida ${id}`);
  if (!SEVERITIES.includes(a.severity)) errors.push(`severity: una de ${SEVERITIES.join(', ')}`);
  if (!a.text || String(a.text).trim().length < 5) errors.push('text: obligatorio');
  if (!a.source || !/^https?:\/\//.test(a.source.url || '')) errors.push('source.url: enlace exacto a la fuente, obligatorio');
  if (!a.source?.name) errors.push('source.name: obligatorio');
  const published = new Date(a.publishedAt);
  if (Number.isNaN(published.getTime())) errors.push('publishedAt: fecha y hora de la fuente (ISO 8601), obligatoria');
  if (published.getTime() > Date.now() + 5 * 60 * 1000) errors.push('publishedAt: no puede estar en el futuro');
  if (a.expiresAt && Number.isNaN(new Date(a.expiresAt).getTime())) errors.push('expiresAt: fecha inválida');
  else if (a.expiresAt && new Date(a.expiresAt) <= published) errors.push('expiresAt: debe ser posterior a publishedAt');
  if (typeof a.text !== 'string' || (a.segment != null && typeof a.segment !== 'string') || (a.title != null && typeof a.title !== 'string')) errors.push('text/segment/title: deben ser texto');
  return errors;
}

// Caducidad por defecto: 12 h después de publicada, sin pasar del fin del día CDMX de la fuente.
export function defaultExpiry(publishedAt) {
  const p = new Date(publishedAt);
  return new Date(Math.min(p.getTime() + MAX_TTL_MS, endOfCdmxDay(p).getTime()));
}

export function normalizeAlert(a, origin, now = new Date()) {
  const publishedAt = new Date(a.publishedAt).toISOString();
  const expiresAt = (a.expiresAt ? new Date(a.expiresAt) : defaultExpiry(publishedAt)).toISOString();
  return {
    id: a.id || crypto.randomUUID(),
    lineIds: [...new Set(a.lineIds)],
    severity: a.severity,
    title: a.title ? String(a.title).slice(0, 140) : null,
    text: String(a.text).trim().slice(0, 1000),
    segment: a.segment ? String(a.segment).slice(0, 200) : null,
    source: { name: String(a.source.name).slice(0, 120), url: a.source.url ? String(a.source.url) : null, official: Boolean(a.source.official) },
    publishedAt,
    checkedAt: (a.checkedAt ? new Date(a.checkedAt) : now).toISOString(),
    expiresAt,
    origin,
  };
}

export const isActive = (a, now = new Date()) => new Date(a.expiresAt) > now && !a.withdrawnAt;

const RANK = { suspension: 3, afectacion: 2, aviso: 1 };

// Estado de cada línea a partir de las alertas vigentes y de cuándo se revisaron las fuentes.
export function computeStatus(lines, alerts, checks, now = new Date()) {
  const active = alerts.filter((a) => isActive(a, now));
  const out = {};
  for (const l of lines) {
    const mine = active.filter((a) => a.lineIds.includes(l.id)).sort((x, y) => RANK[y.severity] - RANK[x.severity]);
    const sysChecks = Object.values(checks).filter((c) => c.systems.includes(l.system) && c.enabled);
    const lastOk = sysChecks.map((c) => c.lastOkAt).filter(Boolean).sort().pop() || null;
    let state;
    if (mine[0]?.severity === 'suspension') state = 'suspension';
    else if (mine.length) state = 'avisos';
    else if (lastOk && now - new Date(lastOk) < 30 * 60 * 1000) state = 'sin-avisos';
    else state = 'sin-revision';
    out[l.id] = { state, alertIds: mine.map((a) => a.id), lastCheckedAt: lastOk };
  }
  return out;
}

export const alertKey = (a) => `${a.origin}|${a.lineIds.join(',')}|${a.severity}|${a.text}`;
