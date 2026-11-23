export interface AMapLngLat {
  getLng: () => number;
  getLat: () => number;
}

export interface AMapMouseEvent {
  lnglat?: AMapLngLat;
}

export interface AMapMapInstance {
  destroy: () => void;
  setZoom: (zoom: number) => void;
  setCenter: (center: [number, number]) => void;
  getZoom: () => number;
  resize?: () => void;
  on: (event: string, handler: (e: AMapMouseEvent) => void) => void;
  off: (event: string, handler: (e: AMapMouseEvent) => void) => void;
}

interface AMapNamespace {
  Map: new (container: HTMLElement, options: Record<string, unknown>) => AMapMapInstance;
}

declare global {
  interface Window {
    AMap?: AMapNamespace;
    _AMapSecurityConfig?: { securityJsCode: string };
  }
}
