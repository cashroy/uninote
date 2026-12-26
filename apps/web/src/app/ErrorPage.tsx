import { NewerDatabaseError } from '@uninote/core';
import { Button, buttonClass, EmptyState, IconAlert } from '@uninote/ui';
import { isRouteErrorResponse, Link, useRouteError } from 'react-router';

/** A whole-window message, for when there is no app to show. */
export function FullMessage({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <main style={{ display: 'grid', placeItems: 'center', minHeight: '100dvh' }}>
      <EmptyState icon={IconAlert} title={title} action={action}>{text}</EmptyState>
    </main>
  );
}

const reload = <Button variant="primary" onClick={() => location.reload()}>Reload</Button>;

export function OpenFailed({ error }: { error: unknown }) {
  if (error instanceof NewerDatabaseError) {
    return <FullMessage title="Update UniNote to open this library" text="It was last opened by a newer version. Reload to get it." action={reload} />;
  }
  return (
    <FullMessage
      title="UniNote cannot open your library"
      text="This browser may be blocking storage, which happens in some private windows, or the device may be full. Nothing has been deleted. Free some space or use a normal window, then reload."
      action={reload}
    />
  );
}

export function NotFound() {
  return (
    <EmptyState title="There is nothing at this address" action={<Link to="/" className={buttonClass()}>Go to Today</Link>}>
      It may have been moved or deleted.
    </EmptyState>
  );
}

export function RouteError() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFound />;
  console.error(error);
  return (
    <EmptyState icon={IconAlert} title="This page stopped working" action={reload}>
      Your work is saved on this device. Reload to carry on.
    </EmptyState>
  );
}
