import { chainCommands, createParagraphNear, exitCode, liftEmptyBlock, newlineInCode, setBlockType, splitBlock, toggleMark, wrapIn, lift } from 'prosemirror-commands';
import { redo, undo } from 'prosemirror-history';
import { InputRule, inputRules, textblockTypeInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import type { MarkType, Node, NodeType } from 'prosemirror-model';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { type Command, type EditorState, NodeSelection, TextSelection } from 'prosemirror-state';
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow, deleteTable, goToNextCell, isInTable } from 'prosemirror-tables';
import { schema } from './schema';

const { nodes, marks } = schema;

/** The nearest list item around the cursor, or null. */
function itemAround(state: EditorState): { node: Node; pos: number; depth: number } | null {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type === nodes.list_item) return { node: $from.node(depth), pos: $from.before(depth), depth };
  }
  return null;
}

/** Turns lines into a list, changes one kind of list into another, or takes the list away. */
function toggleList(kind: 'bullet' | 'number' | 'check'): Command {
  const type = kind === 'number' ? nodes.ordered_list : nodes.bullet_list;
  const checked = kind === 'check' ? false : null;
  return (state, dispatch) => {
    const item = itemAround(state);
    if (!item) {
      return wrapInList(type)(state, dispatch && ((tr) => {
        if (kind === 'check') {
          const { from, to } = tr.selection;
          tr.doc.nodesBetween(from, to, (n, pos) => {
            if (n.type === nodes.list_item) tr.setNodeAttribute(pos, 'checked', false);
          });
        }
        dispatch(tr);
      }));
    }
    const { $from } = state.selection;
    const list = $from.node(item.depth - 1);
    if (list.type === type && (item.node.attrs.checked === null) === (checked === null)) return liftListItem(nodes.list_item)(state, dispatch);
    if (dispatch) {
      const start = $from.before(item.depth - 1);
      const tr = state.tr.setNodeMarkup(start, type);
      list.forEach((_, offset) => tr.setNodeAttribute(start + 1 + offset, 'checked', checked));
      dispatch(tr);
    }
    return true;
  };
}

const toggleBlock = (type: NodeType, attrs?: Record<string, unknown>): Command => (state, dispatch) => {
  const parent = state.selection.$from.parent;
  const on = parent.type === type && Object.entries(attrs ?? {}).every(([k, v]) => parent.attrs[k] === v);
  return setBlockType(on ? nodes.paragraph : type, on ? undefined : attrs)(state, dispatch);
};

const toggleQuote: Command = (state, dispatch) => {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type === nodes.blockquote) return lift(state, dispatch);
  return wrapIn(nodes.blockquote)(state, dispatch);
};

const insertTable: Command = (state, dispatch) => {
  if (isInTable(state)) return false;
  const row = (type: NodeType) => nodes.table_row.create(null, [0, 1, 2].map(() => type.create()));
  const table = nodes.table.create(null, [row(nodes.table_header), row(nodes.table_cell), row(nodes.table_cell)]);
  if (dispatch) {
    const tr = state.tr.replaceSelectionWith(table);
    // Into the first cell, ready to type.
    let at = -1;
    tr.doc.nodesBetween(Math.max(0, tr.mapping.map(state.selection.from) - table.nodeSize - 2), tr.doc.content.size, (n, pos) => {
      if (at < 0 && n.type === nodes.table_header) at = pos + 1;
    });
    if (at > 0) tr.setSelection(TextSelection.create(tr.doc, at));
    dispatch(tr.scrollIntoView());
  }
  return true;
};

/** Puts in an empty formula and selects it, which opens it for typing. Selected text becomes the formula. */
const insertMath = (block: boolean): Command => (state, dispatch) => {
  const { from, to } = state.selection;
  const tex = state.doc.textBetween(from, to, ' ');
  const node = (block ? nodes.math_block : nodes.math_inline).create({ tex });
  if (dispatch) {
    const tr = state.tr.replaceSelectionWith(node, false);
    let at = -1;
    tr.doc.descendants((n, pos) => {
      if (n === node) at = pos;
      return at < 0;
    });
    if (at >= 0) tr.setSelection(NodeSelection.create(tr.doc, at));
    dispatch(tr);
  }
  return true;
};

const hardBreak: Command = chainCommands(exitCode, (state, dispatch) => {
  dispatch?.(state.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView());
  return true;
});

/** Enter in a table goes down a row, making one at the end. */
const rowBelow: Command = (state, dispatch, view) => {
  if (!isInTable(state)) return false;
  const { $from } = state.selection;
  let depth = $from.depth;
  while (depth > 0 && $from.node(depth).type !== nodes.table) depth--;
  const table = $from.node(depth);
  const [row, column] = [$from.index(depth), $from.index(depth + 1)];
  if (row === table.childCount - 1) {
    if (!dispatch || !view) return true;
    addRowAfter(state, dispatch);
    return rowBelow(view.state, view.dispatch, view);
  }
  if (dispatch) {
    let pos = $from.start(depth);
    for (let r = 0; r <= row; r++) pos += table.child(r).nodeSize;
    const next = table.child(row + 1);
    pos += 1;
    for (let c = 0; c < Math.min(column, next.childCount - 1); c++) pos += next.child(c).nodeSize;
    dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos + 1)).scrollIntoView());
  }
  return true;
};

/** A new checklist item starts unticked, whatever the one before it was. */
const splitItem: Command = (state, dispatch) => {
  const item = itemAround(state);
  return splitListItem(nodes.list_item, item && item.node.attrs.checked !== null ? { checked: false } : undefined)(state, dispatch);
};

export const commands = {
  undo, redo, insertTable, hardBreak, rowBelow, toggleQuote,
  bold: toggleMark(marks.strong), italic: toggleMark(marks.em), strike: toggleMark(marks.strike), code: toggleMark(marks.code),
  heading: (level: number) => toggleBlock(nodes.heading, { level }),
  paragraph: setBlockType(nodes.paragraph),
  codeBlock: toggleBlock(nodes.code_block),
  bullets: toggleList('bullet'), numbers: toggleList('number'), checks: toggleList('check'),
  indent: sinkListItem(nodes.list_item), outdent: liftListItem(nodes.list_item),
  mathInline: insertMath(false), mathBlock: insertMath(true),
  rowAfter: addRowAfter, columnAfter: addColumnAfter, deleteRow, deleteColumn, deleteTable,
  tick: ((state, dispatch) => {
    const item = itemAround(state);
    if (!item || item.node.attrs.checked === null) return false;
    dispatch?.(state.tr.setNodeAttribute(item.pos, 'checked', !item.node.attrs.checked));
    return true;
  }) as Command,
};

export const KEYS: Record<string, Command> = {
  'Mod-z': undo, 'Mod-Shift-z': redo, 'Mod-y': redo,
  'Mod-b': commands.bold, 'Mod-i': commands.italic, 'Mod-e': commands.code, 'Mod-Shift-x': commands.strike,
  'Mod-Alt-0': commands.paragraph, 'Mod-Alt-1': commands.heading(1), 'Mod-Alt-2': commands.heading(2), 'Mod-Alt-3': commands.heading(3),
  'Mod-Shift-7': commands.numbers, 'Mod-Shift-8': commands.bullets, 'Mod-Shift-9': commands.checks, 'Mod-Shift-.': commands.toggleQuote,
  'Mod-Alt-c': commands.codeBlock, 'Mod-m': commands.mathInline, 'Mod-Shift-m': commands.mathBlock,
  'Mod-Enter': chainCommands(commands.tick, exitCode),
  'Shift-Enter': hardBreak,
  Enter: chainCommands(rowBelow, splitItem, newlineInCode, createParagraphNear, liftEmptyBlock, splitBlock),
  // Tab only indents where that means something. Escape, then Tab, leaves the editor.
  Tab: chainCommands(goToNextCell(1), commands.indent, (state, dispatch) => {
    if (!state.selection.$from.parent.type.spec.code) return false;
    dispatch?.(state.tr.insertText('    '));
    return true;
  }),
  'Shift-Tab': chainCommands(goToNextCell(-1), commands.outdent),
};

export const SHORTCUTS: [keys: string, does: string][] = [
  ['mod+b', 'Bold'], ['mod+i', 'Italic'], ['mod+e', 'Code'], ['mod+k', 'Link'],
  ['mod+alt+1', 'Heading, up to 3'], ['mod+alt+0', 'Plain text'],
  ['mod+shift+8', 'Bullets'], ['mod+shift+7', 'Numbers'], ['mod+shift+9', 'Checklist'], ['mod+enter', 'Tick a box'],
  ['mod+m', 'Maths in a line'], ['mod+shift+m', 'Maths on its own'], ['mod+f', 'Find'],
];

/** Text around a mark, such as `**bold**`, becomes the mark as the last character is typed. */
function markRule(pattern: RegExp, type: MarkType) {
  return new InputRule(pattern, (state, match, start, end) => {
    const inner = match[2]!;
    const from = start + match[0].indexOf(match[1]!);
    if (state.doc.rangeHasMark(from, end, marks.code)) return null;
    return state.tr.replaceWith(from, end, schema.text(inner, [type.create(), ...state.doc.resolve(from).marks()])).removeStoredMark(type);
  });
}

export const markdownRules = inputRules({
  rules: [
    textblockTypeInputRule(/^(#{1,6})\s$/, nodes.heading, (m) => ({ level: m[1]!.length })),
    textblockTypeInputRule(/^```(\w*)\s$/, nodes.code_block, (m) => ({ params: m[1] })),
    wrappingInputRule(/^\s*>\s$/, nodes.blockquote),
    // Before bullets, and also right after one: "- [ ] ".
    new InputRule(/^\s*\[([ xX]?)\]\s$/, (state, match, start, end) => {
      const checked = /x/i.test(match[1]!);
      const item = itemAround(state);
      if (item) return state.tr.delete(start, end).setNodeAttribute(item.pos, 'checked', checked);
      const tr = state.tr.delete(start, end);
      const range = tr.doc.resolve(start).blockRange();
      return range ? tr.wrap(range, [{ type: nodes.bullet_list }, { type: nodes.list_item, attrs: { checked } }]) : null;
    }),
    wrappingInputRule(/^\s*([-+*])\s$/, nodes.bullet_list),
    wrappingInputRule(/^(\d{1,3})[.)]\s$/, nodes.ordered_list, (m) => ({ order: Number(m[1]) }), (m, n) => n.childCount + Number(n.attrs.order) === Number(m[1])),
    new InputRule(/^(?:---|\*\*\*)$/, (state, _, start, end) => {
      const $start = state.doc.resolve(start);
      if ($start.parent.type !== nodes.paragraph || $start.depth !== 1) return null;
      return state.tr.delete(start, end).insert(start - 1, nodes.horizontal_rule.create());
    }),
    new InputRule(/^\$\$\s$/, (state, _, start, end) => {
      const node = nodes.math_block.create();
      const tr = state.tr.delete(start, end);
      const at = tr.mapping.map(start) - 1;
      tr.replaceWith(at, at + 2, node);
      return tr.setSelection(NodeSelection.create(tr.doc, at));
    }),
    new InputRule(/(?:^|[^\\$\w])(\$([^$\s](?:[^$]*[^$\s])?)\$)$/, (state, match, start, end) => {
      const from = start + match[0].indexOf(match[1]!);
      return state.tr.replaceWith(from, end, nodes.math_inline.create({ tex: match[2] }));
    }),
    markRule(/(?:^|[^*])(\*\*([^*\s](?:[^*]*[^*\s])?)\*\*)$/, marks.strong),
    markRule(/(?:^|[^*\w])(\*([^*\s](?:[^*]*[^*\s])?)\*)$/, marks.em),
    markRule(/(?:^|[^_\w])(_([^_\s](?:[^_]*[^_\s])?)_)$/, marks.em),
    markRule(/(?:^|[^~])(~~([^~\s](?:[^~]*[^~\s])?)~~)$/, marks.strike),
    markRule(/(?:^|[^`])(`([^`]+)`)$/, marks.code),
  ],
});

/** What is on at the cursor, for the toolbar. */
export function activeAt(state: EditorState) {
  const { $from, from, to, empty } = state.selection;
  const mark = (type: MarkType) => (empty ? !!type.isInSet(state.storedMarks ?? $from.marks()) : state.doc.rangeHasMark(from, to, type));
  const item = itemAround(state);
  const list = item && $from.node(item.depth - 1).type;
  let quote = false;
  for (let d = $from.depth; d > 0; d--) quote ||= $from.node(d).type === nodes.blockquote;
  return {
    bold: mark(marks.strong), italic: mark(marks.em), code: mark(marks.code), strike: mark(marks.strike), link: mark(marks.link), quote,
    heading: $from.parent.type === nodes.heading ? Number($from.parent.attrs.level) : 0,
    codeBlock: $from.parent.type === nodes.code_block,
    checks: !!item && item.node.attrs.checked !== null,
    bullets: list === nodes.bullet_list && item?.node.attrs.checked === null,
    numbers: list === nodes.ordered_list,
    list: !!item, table: isInTable(state), undo: undo(state), redo: redo(state),
  };
}
export type Active = ReturnType<typeof activeAt>;
