import { createContext, useContext } from 'react';

export const DEFAULT_SIDEBAR_WIDTH = 204;
export const COLLAPSED_SIDEBAR_WIDTH = 56;
export const MIN_SIDEBAR_WIDTH = 168;
export const MAX_SIDEBAR_WIDTH = 280;

/** App Shell 内部共享的控制动作（由 Layout 提供） */
export interface ShellActions {
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  openPalette: () => void;
  openHelp: () => void;
  sidebarCollapsed: boolean;
  /** 桌面端侧边栏自定义宽度（px） */
  sidebarWidth?: number;
  setSidebarWidth?: (width: number) => void;
  sidebarResizing?: boolean;
  setSidebarResizing?: (resizing: boolean) => void;
  /** 移动端抽屉导航（<md） */
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (open: boolean) => void;
}

export const ShellContext = createContext<ShellActions>({
  toggleSidebar: () => {},
  setSidebarCollapsed: () => {},
  openPalette: () => {},
  openHelp: () => {},
  sidebarCollapsed: false,
  sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  sidebarResizing: false,
  mobileMenuOpen: false,
  setMobileMenuOpen: () => {},
});

export function useShell() {
  return useContext(ShellContext);
}
