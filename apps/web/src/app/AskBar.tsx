import { cx, IconAdd, IconAsk, IconButton, IconSearch, Kbd, PaperDot } from '@uninote/ui';
import { Fragment, type KeyboardEvent, type RefObject, useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import styles from './AskBar.module.css';
import type { AskContext, AskResult } from './feature';
import { ASK_PROVIDERS } from './features';
import { Loaded } from './lazy';
import { useFind } from './useAsk';

/** Whether this reads like a question rather than something to look for. */
const QUESTION = /\?\s*$|^(?:what|why|how|when|where|who|which|explain|describe|compare|define|does|do|did|is|are|can|could|should)\s+\S+\s+\S/i;
const answer = ASK_PROVIDERS.find((p) => p.answer)?.answer;
export const fileTaker = ASK_PROVIDERS.find((p) => p.files)?.files;

/** The words around what was found, with the matching ones picked out by weight. */
function Snippet({ text, marks }: NonNullable<AskResult['snippet']>) {
  let at = 0;
  return (
    <span className={styles.snippet}>
      {marks.map(([start, end], i) => {
        const before = text.slice(at, start);
        at = end;
        return <Fragment key={i}>{before}<mark>{text.slice(start, end)}</mark></Fragment>;
      })}
      {text.slice(at)}
    </span>
  );
}

/**
 * One control to find something, ask a question or add a file. `floating` is the bar along the
 * bottom on a computer; without it, the same thing fills a sheet on a phone.
 */
export function AskBar({ context, floating = false, inputRef, onDone, onFiles }: {
  context: AskContext;
  floating?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  onDone?: () => void;
  onFiles: (files: File[]) => void;
}) {
  const id = useId();
  const navigate = useNavigate();
  const own = useRef<HTMLInputElement>(null);
  const input = inputRef ?? own;
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(!floating);
  const [active, setActive] = useState(0);
  const [question, setQuestion] = useState<string | null>(null);
  const results = useFind(query, context);
  const text = query.trim();
  const options: (AskResult | 'ask')[] = !answer || !text ? results : QUESTION.test(text) ? ['ask', ...results] : [...results, 'ask'];
  const at = Math.min(active, options.length - 1);
  const showing = open && text !== '';

  useEffect(() => {
    if (!floating || !open) return;
    const outside = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    addEventListener('pointerdown', outside);
    return () => removeEventListener('pointerdown', outside);
  }, [floating, open]);

  const done = () => {
    setQuery('');
    if (floating) {
      setOpen(false);
      input.current?.blur();
    }
    onDone?.();
  };
  const choose = (option: AskResult | 'ask' | undefined) => {
    if (!option) return;
    if (option === 'ask') {
      setQuestion(text);
      return;
    }
    void navigate(option.to);
    done();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // Enter also ends a word when typing Japanese, Chinese or Korean.
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!options.length) return;
      e.preventDefault();
      setOpen(true);
      setActive((at + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(options[at]);
    } else if (e.key === 'Escape' && floating) {
      e.preventDefault();
      if (query) setQuery('');
      else input.current?.blur();
      setOpen(false);
    }
  };

  const label = answer ? 'Ask, find or drop a file' : 'Find or drop a file';
  return (
    <div ref={box} role="search" className={cx(styles.ask, floating && styles.floating)}>
      {showing && (
        <div className={styles.results}>
          {options.length ? (
            <ul id={`${id}-list`} role="listbox" aria-label="Results">
              {options.map((o, i) => {
                const ask = o === 'ask';
                const ResultIcon = ask ? undefined : o.icon;
                return (
                  // The keyboard is handled on the text box, which keeps focus the whole time.
                  // eslint-disable-next-line jsx-a11y/click-events-have-key-events
                  <li
                    key={ask ? 'ask' : o.id} id={`${id}-${i}`} role="option" aria-selected={i === at} className={styles.option}
                    onPointerMove={() => setActive(i)} onPointerDown={(e) => e.preventDefault()} onClick={() => choose(o)}
                  >
                    <span className={styles.lead}>
                      {ask ? <IconAsk /> : ResultIcon ? <ResultIcon /> : o.colour && <PaperDot colour={o.colour} />}
                    </span>
                    <span className={styles.found}>
                      <span className={styles.title}>{ask ? `Ask “${text}”` : o.title}</span>
                      {!ask && o.snippet && <Snippet {...o.snippet} />}
                    </span>
                    {!ask && o.detail && <span className={styles.detail}>{o.detail}</span>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className={styles.none}>Nothing found for “{text}”.</p>
          )}
        </div>
      )}
      <div className={styles.bar}>
        <IconSearch />
        <input
          ref={input} value={query} placeholder={label} aria-label={label} className={styles.input}
          type="text" role="combobox" enterKeyHint="search" autoComplete="off" autoCapitalize="off" spellCheck={false}
          data-autofocus={floating ? undefined : true}
          aria-expanded={showing && options.length > 0} aria-autocomplete="list"
          aria-controls={showing && options.length ? `${id}-list` : undefined}
          aria-activedescendant={showing && at >= 0 ? `${id}-${at}` : undefined}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)} onKeyDown={onKeyDown}
        />
        {floating && !query && <Kbd keys="mod+k" />}
        <IconButton icon={IconAdd} label="Choose a file" onClick={() => picker.current?.click()} />
        <input
          ref={picker} type="file" multiple hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            if (!files.length) return;
            done();
            onFiles(files);
          }}
        />
      </div>
      <div role="status" className="u-hidden">
        {showing && (results.length ? `${results.length} ${results.length === 1 ? 'result' : 'results'}` : answer ? 'Nothing found. Press Enter to ask.' : 'Nothing found')}
      </div>
      {question && answer && (
        <Loaded
          load={answer}
          props={{
            question,
            context,
            onClose: () => {
              setQuestion(null);
              done();
            },
          }}
        />
      )}
    </div>
  );
}
