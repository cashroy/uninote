import { EmptyState, type Icon } from '@uninote/ui';

/** For parts of the app that a later milestone builds. Says so plainly. Delete the use when it is real. */
export function NotBuilt({ icon, title, children }: { icon: Icon; title: string; children: string }) {
  return (
    <EmptyState icon={icon} title={title}>
      Not built yet. {children}
    </EmptyState>
  );
}
