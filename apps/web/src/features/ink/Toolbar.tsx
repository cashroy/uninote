import type { Style } from '@uninote/ink';
import {
  cx, type Icon, IconAdd, IconAdjust, IconBack, IconButton, IconEraser, IconLasso, IconMore, IconPages, IconRedo, IconTape, IconType, IconUndo,
  Menu, type MenuItem, Tooltip,
} from '@uninote/ui';
import { colourName } from './colours';
import styles from './ink.module.css';
import { type BarSide, usePrefs } from './prefs';
import { type BoardStore, useBoard } from './store';

export type ToolId = 'pen0' | 'pen1' | 'pen2' | 'marker' | 'erase' | 'lasso' | 'tape' | 'text' | 'laser' | 'pan';

const TOOL_NAMES = { pen: 'Pen', ballpoint: 'Ballpoint', fountain: 'Fountain pen', pencil: 'Pencil', highlighter: 'Highlighter' };

/** A pen shown as a line of its own ink, so its colour and width can be told apart at a glance. */
function PenButton({ style, keys, pressed, onClick }: { style: Style; keys: string; pressed: boolean; onClick: () => void }) {
  const marker = style.tool === 'highlighter';
  const name = `${TOOL_NAMES[style.tool]}, ${colourName(style.colour)}`;
  return (
    <Tooltip text={name} keys={keys} labelled>
      <button type="button" className={cx('u-icon-button', styles.pen)} aria-label={name} aria-pressed={pressed} onClick={onClick}>
        <svg viewBox="0 0 28 28" aria-hidden="true">
          <circle cx="14" cy="14" r="13" />
          <path
            d={marker ? 'M7 14h14' : 'M7 17c2-7 5-7 6-3s3 5 8-3'} fill="none" stroke={style.colour} strokeLinecap={marker ? 'butt' : 'round'}
            strokeWidth={marker ? 9 : Math.min(6, Math.max(1.6, style.width * 1.5))} strokeDasharray={style.tool === 'pencil' ? '1.4 .7' : undefined}
          />
        </svg>
      </button>
    </Tooltip>
  );
}

export function Toolbar({ side, tool, onTool, onBack, backLabel, backKeys, onOptions, optionsOpen, onPages, pagesOpen, insert, more, store }: {
  side: BarSide;
  tool: ToolId;
  onTool: (t: ToolId) => void;
  onBack: () => void;
  backLabel: string;
  backKeys?: string | undefined;
  onOptions: () => void;
  optionsOpen: boolean;
  onPages: () => void;
  pagesOpen: boolean;
  insert: MenuItem[];
  more: MenuItem[];
  store: BoardStore;
}) {
  const [prefs] = usePrefs();
  const canUndo = useBoard(store, (b) => b.canUndo, false);
  const canRedo = useBoard(store, (b) => b.canRedo, false);
  const pick = (id: ToolId, icon: Icon, label: string, keys: string) => (
    <IconButton icon={icon} label={label} keys={keys} aria-pressed={tool === id} onClick={() => onTool(id)} />
  );
  return (
    <div role="toolbar" aria-label="Writing tools" aria-orientation={side === 'left' || side === 'right' ? 'vertical' : 'horizontal'} className={cx(styles.bar, styles[`bar-${side}`], prefs.leftHanded && styles.leftHanded)}>
      <IconButton icon={IconBack} label={backLabel} {...(backKeys ? { keys: backKeys } : {})} onClick={onBack} />
      <div className={styles.tools}>
        {prefs.pens.map((p, i) => <PenButton key={i} style={p} keys={String(i + 1)} pressed={tool === `pen${i}`} onClick={() => onTool(`pen${i}` as ToolId)} />)}
        <PenButton style={prefs.marker} keys="h" pressed={tool === 'marker'} onClick={() => onTool('marker')} />
        {pick('erase', IconEraser, 'Eraser', 'e')}
        {pick('lasso', IconLasso, 'Lasso', 'l')}
        {pick('tape', IconTape, 'Tape', 'a')}
        {pick('text', IconType, 'Text', 't')}
        <span className={styles.gap} />
        <IconButton icon={IconAdjust} label="Tool options" keys="o" aria-expanded={optionsOpen} data-panel-button onClick={onOptions} />
        <Menu label="Put on the page" items={insert} align="center"><IconButton icon={IconAdd} label="Put on the page" /></Menu>
      </div>
      <div className={styles.ends}>
        <IconButton icon={IconUndo} label="Undo" keys="mod+z" disabled={!canUndo} onClick={() => store.board?.undo()} />
        <IconButton icon={IconRedo} label="Redo" keys="mod+shift+z" disabled={!canRedo} onClick={() => store.board?.redo()} className={styles.wideOnly} />
        <IconButton icon={IconPages} label="Pages" aria-expanded={pagesOpen} onClick={onPages} className={styles.wideOnly} />
        <Menu label="More" items={more}><IconButton icon={IconMore} label="More" /></Menu>
      </div>
    </div>
  );
}
