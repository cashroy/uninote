import { writeCalendar } from './export';

/** Hands the plan over as a file. */
export function saveCalendar(plan: Parameters<typeof writeCalendar>[0]): void {
  const address = URL.createObjectURL(new Blob([writeCalendar(plan)], { type: 'text/calendar' }));
  const link = Object.assign(document.createElement('a'), { href: address, download: 'UniNote plan.ics' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}
