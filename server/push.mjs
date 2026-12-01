// Notificaciones push (Web Push con VAPID). En la app de Android (Capacitor) se usará el
// mismo disparador, cambiando solo el canal de entrega.
import crypto from 'node:crypto';
import webpush from 'web-push';

export function setupVapid(store, env = process.env) {
  let keys = env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
    ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY }
    : store.read('vapid', null);
  if (!keys) { keys = webpush.generateVAPIDKeys(); store.write('vapid', keys); }
  webpush.setVapidDetails(env.VAPID_SUBJECT || 'mailto:monitoreo-cdmx@example.invalid', keys.publicKey, keys.privateKey);
  return keys.publicKey;
}

const subId = (endpoint) => crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 16);

export function createPush(store, { sender = webpush.sendNotification, log = console } = {}) {
  const subs = () => store.read('subscriptions', []);

  async function send(sub, payload) {
    try {
      await sender({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify(payload), { TTL: 3600, urgency: 'high' });
      return true;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) {
        store.write('subscriptions', subs().filter((s) => s.id !== sub.id));
      } else log.warn(`push: fallo al enviar (${e.statusCode || e.message})`);
      return false;
    }
  }

  return {
    upsert(subscription, lines) {
      if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) throw Object.assign(new Error('suscripción inválida'), { status: 400 });
      const id = subId(subscription.endpoint);
      const list = subs().filter((s) => s.id !== id);
      list.push({ id, endpoint: subscription.endpoint, keys: subscription.keys, lines: [...new Set(lines || [])].slice(0, 40), createdAt: new Date().toISOString() });
      store.write('subscriptions', list);
      return id;
    },
    remove(endpoint) { store.write('subscriptions', subs().filter((s) => s.id !== subId(endpoint))); },
    find(endpoint) { return subs().find((s) => s.id === subId(endpoint)) || null; },
    count: () => subs().length,
    send,
    // Avisa a quien sigue una línea cuando su estado cambia de forma relevante.
    async notifyChanges(prev, next, lineById, alertsById) {
      const changed = [];
      for (const [lineId, st] of Object.entries(next)) {
        const before = prev[lineId];
        // No avisar por problemas de la fuente (pasar a "sin revisión") ni por recuperar la revisión sin avisos.
        if (!before || st.state === 'sin-revision') continue;
        if (before.state === 'sin-revision' && st.state === 'sin-avisos') continue;
        const newAlerts = st.alertIds.filter((id) => !before.alertIds.includes(id));
        if (st.state !== before.state || newAlerts.length) changed.push({ lineId, st, before, newAlerts });
      }
      let sent = 0;
      for (const c of changed) {
        const line = lineById.get(c.lineId);
        const top = alertsById.get(c.newAlerts[0] || c.st.alertIds[0]);
        const label = { suspension: 'Servicio suspendido', avisos: 'Con avisos', 'sin-avisos': 'Ya no hay avisos vigentes' }[c.st.state] || c.st.state;
        const payload = {
          title: `${sysName(line.system)} ${line.name}: ${label}`,
          body: top ? top.text.slice(0, 180) : 'Los avisos de esta línea caducaron o se retiraron.',
          url: `/linea/${line.id}`,
          tag: `linea-${line.id}`,
        };
        for (const s of subs().filter((x) => x.lines.includes(c.lineId))) if (await send(s, payload)) sent++;
      }
      return { changed: changed.length, sent };
    },
  };
}

export const sysName = (s) => ({ trolebus: 'Trolebús', metrobus: 'Metrobús', metro: 'Metro' }[s] || s);
