import { ToastProvider } from '@uninote/ui';
import { useState } from 'react';
import { RouterProvider } from 'react-router/dom';
import { useLibrary } from '../data';
import { createRouter } from './router';
import { useTheme } from './useTheme';

export function App() {
  const { settings } = useLibrary();
  const [router] = useState(createRouter);
  useTheme(settings.theme);
  return (
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>
  );
}
