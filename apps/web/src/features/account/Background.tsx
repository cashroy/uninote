import { useAccount } from './useAccount';

/** Starts sync when signed in. It carries on while the app is open, whatever is on screen. */
export default function Background() {
  useAccount();
  return null;
}
