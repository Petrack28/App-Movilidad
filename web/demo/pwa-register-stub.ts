// La demo publicada no puede usar service worker: registro vacío.
export function registerSW(_opts?: unknown) { return (_reload?: boolean) => Promise.resolve(); }
