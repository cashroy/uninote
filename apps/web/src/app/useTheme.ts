import type { Theme } from '@uninote/core';
import { useEffect } from 'react';

const COLOURS = { light: { background: '#ffffff', symbols: '#0b0b0b' }, dark: { background: '#0b0b0b', symbols: '#f5f5f7' } };

/** Applies the theme to the page, the browser's own bars and the desktop window buttons. */
export function useTheme(theme: Theme) {
  useEffect(() => {
    const system = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const root = document.documentElement;
      if (theme === 'auto') delete root.dataset.theme;
      else root.dataset.theme = theme;
      const colours = COLOURS[theme === 'auto' ? (system.matches ? 'dark' : 'light') : theme];
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', colours.background);
      window.uninote?.setTitleBar(colours);
    };
    apply();
    try {
      // For boot.js, which runs before the database is open.
      localStorage.setItem('uninote.theme', theme);
    } catch {
      // The theme still applies, just a moment later on the next start.
    }
    system.addEventListener('change', apply);
    return () => system.removeEventListener('change', apply);
  }, [theme]);
}
