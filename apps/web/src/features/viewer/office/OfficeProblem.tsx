import { Problem } from '../Problem';

export function OfficeProblem({ problem, onDownload }: { problem: 'locked' | 'broken'; onDownload: () => void }) {
  return problem === 'locked'
    ? <Problem title="This file is locked with a password" onDownload={onDownload}>UniNote cannot unlock Office files. Open it in Office, save a copy without the password, and add that.</Problem>
    : <Problem onDownload={onDownload}>It may be damaged, or saved in an older format. Try opening it in the app it came from.</Problem>;
}
