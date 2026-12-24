import type { AddActionProps } from '../../app/feature';
import { NewSet } from './NewSet';

export default function NewDeck(props: AddActionProps) {
  return <NewSet kind="cards" {...props} />;
}
