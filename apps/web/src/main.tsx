import '@uninote/ui/styles.css';
import './app/global.css';
import { currentLibrary, finishRemovals, libraryFolder, openDatabase, openFileStore } from '@uninote/core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { FullMessage, OpenFailed } from './app/ErrorPage';
import { LibraryProvider } from './data/library';
import { setOpenDb } from './data/open';
import { Button } from '@uninote/ui';

const root = createRoot(document.getElementById('root')!);

try {
  // The desktop app keeps the student's own AI keys outside the library, so they have to be told to go.
  const ai = window.uninote?.ai;
  await finishRemovals(ai && ((name) => Promise.all([ai.removeKey(name, 'gemini'), ai.removeKey(name, 'claude')])));
  const name = await currentLibrary();
  const db = await openDatabase({
    name,
    onOutdated: () =>
      root.render(
        <FullMessage
          title="UniNote was updated in another window" text="Reload this one to carry on."
          action={<Button variant="primary" onClick={() => location.reload()}>Reload</Button>}
        />,
      ),
  });
  setOpenDb(db);
  const files = await openFileStore(db, libraryFolder(name));
  if (import.meta.env.DEV) {
    const { installDevTools } = await import('./features/dev/tools');
    installDevTools(db, files);
  }
  root.render(
    <StrictMode>
      <LibraryProvider db={db} files={files}>
        <App />
      </LibraryProvider>
    </StrictMode>,
  );
} catch (error) {
  console.error(error);
  root.render(<OpenFailed error={error} />);
}
