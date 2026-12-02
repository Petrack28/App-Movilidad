# Monitoreo CDMX

App instalable (PWA) para saber, antes de salir, cómo están **Trolebús, Metrobús y Metro** de la Ciudad de México: avisos con fuente y caducidad, estimación de paso por horario programado y GPS oficial de Metrobús cuando esté conectado.

**No es una app oficial.** Reúne datos públicos y siempre dice de dónde viene cada dato.

## Qué hace

- **32 líneas** (Trolebús 13, Metrobús 7, Metro 12) con estaciones en orden por sentido, trazo real y frecuencias programadas, generadas desde el GTFS oficial de SEMOVI.
- **Tu línea** en el inicio (la que elijas o la última que consultaste), con sentido, mapa y "mi parada".
- **Estimación honesta:** intervalo programado como rango + franja + fuente. Nunca una hora exacta inventada.
- **Avisos** con texto, tramo, fuente con enlace exacto, fecha de la fuente, hora de revisión y caducidad. Los vencidos no se muestran como vigentes.
- **"Sin avisos localizados" ≠ "todo normal".** Si no hay una fuente automática para una red, la app lo dice ("Sin revisión automática") y enlaza al canal oficial.
- **Mapa interactivo** (Leaflet + OpenStreetMap): todas las paradas se pueden tocar, terminales destacadas, el otro sentido punteado.
- **GPS de Metrobús** (GTFS-RT oficial) en el mapa, solo cuando el feed está conectado y es reciente (≤ 2 min).
- **Reportes de usuarios** por estación (no verificados, duran 60 min).
- **Notificaciones push** cuando cambia el estado de tu línea o de tus favoritas.
- **Mi ubicación en tiempo real, estilo Google Maps:** punto azul con halo de precisión y flecha de rumbo al moverte; botón en el mapa para centrar y **seguirte** (arrastrar el mapa suelta el seguimiento); punto gris si se pierde la señal. Se activa una vez y queda encendida: al reabrir la app se reanuda sola si el permiso ya está concedido (nunca pide permiso al cargar). Se pausa en segundo plano. La ubicación no sale del teléfono.
- **Registro de recorridos:** "Estoy esperando" → "Ya subí" → paso por cada parada (automático con tu ubicación a ≤60 m y precisión ≤80 m, o con "Pasé por…") → "Me bajé". Se guarda la espera, el tiempo a bordo y el tiempo entre paradas frente a lo programado. **Mis recorridos** muestra promedios por día de la semana, por franja horaria y los tramos más lentos, y exporta CSV (una fila por tramo). Se guarda en el teléfono y se respalda en el servidor (`/api/trips`, por id aleatorio de dispositivo); no se guarda la ruta GPS.
- **Sin conexión:** catálogo, paradas, estimación y última consulta de avisos con su hora real.
- Accesibilidad: contraste ≥ 4.5:1 (claro y oscuro), objetivos táctiles ≥ 44 px y textos sin cortar a 390 px.

## Correr en local

```bash
npm install
npm run data      # genera web/public/data desde el GTFS (ver "Datos")
npm run build     # compila la app instalable
npm start         # servidor en http://localhost:8080
npm test          # pruebas: servidor, catálogo, tiempo real y estimación
```

Para desarrollo con recarga: `npm start` en una terminal y `npm run dev` en otra (Vite redirige `/api` al servidor).

## Datos

| Dato | Fuente | Oficial |
|---|---|---|
| Rutas, paradas, orden, trazos, frecuencias | GTFS estático de SEMOVI ([Datos Abiertos CDMX](https://datos.cdmx.gob.mx/dataset/gtfs)); copia archivada por [Mobility Database](https://mobilitydatabase.org/feeds/gtfs/mdb-1830) (archivos del 16 feb 2026) | Sí |
| Trolebús L10 (estación Santa Marta), L11 (15 estaciones, ubicaciones aproximadas), L13 (terminales) | Wikipedia, con revisión y fecha en `data/overrides.json` | No |
| GPS y alertas de Metrobús | Feed GTFS-RT oficial (requiere registro) | Sí |
| Estado del servicio de Metro/STE/Metrobús | `incidentesmovilidad.cdmx.gob.mx` (parser pendiente, ver abajo) | Sí |

Para regenerar el catálogo:

```bash
mkdir -p data/raw/gtfs && cd data/raw
curl -LO https://files.mobilitydatabase.org/mdb-1830/mdb-1830-202603090024/mdb-1830-202603090024.zip
unzip -o mdb-1830-202603090024.zip -d gtfs && cd ../..
npm run data
```

Si consigues un GTFS más reciente, desde México en el portal de Datos Abiertos, cópialo a `data/raw/gtfs`, actualiza `data/gtfs-source.json` y corre `npm run data`.

**Ojo:** el calendario de servicio de este GTFS declara vigencia hasta el 31/12/2025. La app lo usa como la programación publicada más reciente y lo indica en cada estimación.

Toda corrección manual va en `data/overrides.json` **con su fuente**. No se agregan datos sin fuente.

## Versión demo (sin servidor)

`npm run demo` arma `web/dist-demo/page.html` con `data/` al lado: la misma app en una sola página, con navegación por `#` (por ejemplo `#linea-trolebus-1`), sin service worker y sin mapa de calles. Funcionan las líneas, paradas, sentidos, mi parada, estimación por horario, mapa, favoritas y el registro de recorridos (marcando paradas a mano; los recorridos se guardan en la base de datos privada de la página, solo visible para la persona dueña). Avisos, reportes, notificaciones, GPS de Metrobús y tu ubicación necesitan el servidor o la app instalada, y la demo lo indica.

## Configuración (variables de entorno)

Copia `.env.example`. Ninguna clave va en el código ni en el repositorio.

| Variable | Para qué |
|---|---|
| `PORT` | Puerto del servidor (8080) |
| `STATE_DIR` | Carpeta de estado (avisos, suscripciones). Por defecto `data/state` |
| `ADMIN_TOKEN` | Habilita `POST /api/admin/alerts` para capturar avisos de canales oficiales |
| `METROBUS_VEHICLES_URL`, `METROBUS_ALERTS_URL` | URLs del feed GTFS-RT de Metrobús (tras el registro) |
| `METROBUS_API_KEY`, `METROBUS_KEY_MODE` (`none`/`header`/`query`/`bearer`), `METROBUS_KEY_NAME` | Cómo se envía la clave, según lo que indique Metrobús |
| `INGEST_TOKEN` | Habilita `POST /api/ingest/metrobus/vehicles|alerts` (recibir el `.pb` por otra vía, p. ej. si Metrobús lo entrega por ligas de correo) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Claves de push. Si faltan, se generan y guardan en `STATE_DIR` |
| `INCIDENTES_ENABLED=1` | Activa la fuente oficial de incidentes (solo cuando su parser esté validado) |
| `POLL_MINUTES` | Cada cuánto revisar fuentes (5) |
| `TRUST_PROXY=1` | Solo si el servidor está detrás de un proxy o túnel que pone `X-Forwarded-For` (para el límite de reportes por persona) |
| `MAX_SUBSCRIPTIONS` | Tope de dispositivos con notificaciones (5000) |

### Capturar un aviso oficial a mano

```bash
curl -X POST https://TU-SERVIDOR/api/admin/alerts \
  -H "authorization: Bearer $ADMIN_TOKEN" -H "content-type: application/json" \
  -d '{"lineIds":["trolebus-1"],"severity":"afectacion",
       "text":"Servicio en dos circuitos por manifestación",
       "segment":"Dr. Pascua – Glorieta del Tío Sam",
       "publishedAt":"2026-12-01T13:40:00-06:00",
       "source":{"name":"STE en X","url":"URL-EXACTA-DEL-AVISO","official":true}}'
```

Sin `source.url` exacta o sin `publishedAt`, el aviso se rechaza. Si no se da `expiresAt`, caduca a las 12 h o al terminar el día (CDMX), lo que ocurra primero.

## Importante: el servidor debe correr con conexión mexicana

Los portales del gobierno de la CDMX (`datos.cdmx.gob.mx`, `metrobus.cdmx.gob.mx`, `incidentesmovilidad.cdmx.gob.mx`) **no responden desde fuera de México**. Opciones:

1. Una computadora o Raspberry Pi en casa con un túnel HTTPS (por ejemplo Cloudflare Tunnel).
2. Una nube con región en México (por ejemplo Google Cloud `northamerica-south1`, Querétaro).

## Pendientes conocidos

- **Parser de `incidentesmovilidad`:** desde México, corre `npm run probe:incidentes`, que guarda copias reales en `data/state/incidentes/`. Con ellas se escribe y prueba el parser en `server/sources/incidentes.mjs`. Hasta entonces está apagado.
- **Registro en Datos Abiertos de Metrobús:** lo hace el dueño del proyecto. Luego se configuran las variables `METROBUS_*`.
- **App nativa Android:** envolver esta misma app con Capacitor (mismo código), con push nativo por FCM y widget de pantalla de inicio.
- Notificaciones push probadas en el servidor con un emisor simulado; falta probarlas en un teléfono real.
