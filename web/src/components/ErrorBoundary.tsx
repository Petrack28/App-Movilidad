import { Component, type ReactNode } from 'react';

/** Si una pantalla falla al dibujarse, muestra cómo recuperarse en vez de dejarla en blanco. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('Monitoreo CDMX: error al mostrar la pantalla', error); }

  resetPrefs = () => {
    // Borra preferencias y copias en caché; los recorridos registrados se conservan.
    try {
      for (const k of Object.keys(localStorage)) if (k.startsWith('monitoreo-cdmx:') && !k.startsWith('monitoreo-cdmx:trips') && k !== 'monitoreo-cdmx:device-id') localStorage.removeItem(k);
    } catch { /* sin almacenamiento */ }
    location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="card stack section" role="alert">
        <h2>Algo salió mal al mostrar esta pantalla</h2>
        <p className="small">Puede deberse a datos guardados en este dispositivo por una versión anterior. Tus recorridos registrados no se pierden.</p>
        <div className="btn-row">
          <button type="button" className="btn primary" onClick={() => this.setState({ error: null })}>Reintentar</button>
          <button type="button" className="btn" onClick={this.resetPrefs}>Restablecer preferencias</button>
        </div>
        <p className="small muted">Detalle: {this.state.error.message}</p>
      </div>
    );
  }
}
