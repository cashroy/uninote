/**
 * Cards from typed or pasted text. Three ways, and they can be mixed:
 *
 *   mitosis :: division into two identical cells
 *   mitosis<tab>division            as copied from a spreadsheet or another flashcard app
 *   Q: What is mitosis?             on lines of their own, and either part can run over several
 *   A: Division into two identical cells
 */
export interface QuickCard {
  front: string;
  back: string;
}
export interface QuickRead {
  cards: QuickCard[];
  /** Lines that are not a card yet. */
  left: string[];
}

// With a space on one side at least, so that `std::vector` is not cut in half.
const SPLIT = /\t+|\s+::\s*|::\s+/;
const QUESTION = /^\s*(?:[-*]\s+|\d+[.)]\s+)?(?:\*\*|__)?(?:Q|Question)\s?\d*\s?[:.](?:\*\*|__)?\s*(.*)$/i;
const ANSWER = /^\s*(?:[-*]\s+)?(?:\*\*|__)?(?:A|Answer)\s?[:.](?:\*\*|__)?\s*(.*)$/i;
const MAX = 500;

export function readQuickCards(text: string): QuickRead {
  const cards: QuickCard[] = [];
  const left: string[] = [];
  let open: { front: string[]; back: string[] | null } | null = null;
  const close = () => {
    if (!open) return;
    const card = { front: open.front.join('\n').trim(), back: (open.back ?? []).join('\n').trim() };
    if (card.front && card.back) cards.push(card);
    else if (card.front) left.push(card.front);
    open = null;
  };
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const question = QUESTION.exec(line);
    if (question) {
      close();
      open = { front: [question[1]!], back: null };
      continue;
    }
    const answer: RegExpExecArray | null = open && !open.back ? ANSWER.exec(line) : null;
    if (open && answer) {
      open.back = [answer[1]!];
      continue;
    }
    const at = SPLIT.exec(line);
    const [front, back] = at ? [line.slice(0, at.index).trim(), line.slice(at.index + at[0].length).trim()] : ['', ''];
    if (front && back) {
      close();
      cards.push({ front, back });
    } else if (open) {
      // An empty line ends an answer, but not a question that has none yet.
      if (!line.trim() && open.back) close();
      else (open.back ?? open.front).push(line);
    } else if (line.trim()) left.push(line.trim());
  }
  close();
  return { cards: cards.slice(0, MAX), left: [...cards.slice(MAX).map((c) => c.front), ...left] };
}
