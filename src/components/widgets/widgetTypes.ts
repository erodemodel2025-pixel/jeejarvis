export interface WidgetBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WidgetWindowState {
  id: string;
  title: string;
  open: boolean;
  minimized: boolean;
  maximized: boolean;
  zIndex: number;
  bounds: WidgetBounds;
  prevBounds?: WidgetBounds;
}

export type WidgetResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export interface WidgetDefinition {
  id: string;
  title: string;
  defaultBounds: (viewportW: number, viewportH: number) => WidgetBounds;
}
