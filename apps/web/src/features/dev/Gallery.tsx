import { PAPER_COLOURS } from '@uninote/core';
import * as ui from '@uninote/ui';
import {
  Button, Card, Dialog, EmptyState, IconAdd, IconArchive, IconButton, IconDelete, IconEdit, IconFile, IconMore, IconNote, IconPapers, Kbd,
  ListRow, Menu, PaperDot, Progress, SegmentedControl, Select, Sheet, Tabs, TextArea, TextField, Tooltip, useToast,
} from '@uninote/ui';
import { type ComponentType, type ReactNode, useState } from 'react';
import { Page } from '../../app/Page';
import styles from './Gallery.module.css';

const ICONS = Object.entries(ui).filter(([name]) => /^Icon[A-Z]/.test(name) && name !== 'IconButton') as unknown as [string, ComponentType][];

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.part}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export default function Gallery() {
  const toast = useToast();
  const [view, setView] = useState<'list' | 'week' | 'month'>('list');
  const [tab, setTab] = useState<'one' | 'two' | 'three'>('one');
  const [kind, setKind] = useState('slides');
  const [dialog, setDialog] = useState(false);
  const [sheet, setSheet] = useState(false);
  return (
    <Page title="UI kit" detail="Every shared component. Development only.">
      <Part title="Buttons">
        <div className={styles.line}>
          <Button variant="primary">Add paper</Button>
          <Button icon={IconAdd}>New note</Button>
          <Button variant="plain">See all</Button>
          <Button variant="quiet">Cancel</Button>
          <Button disabled>Not available</Button>
        </div>
        <div className={styles.line}>
          <Button size="sm">Small</Button>
          <Button>Medium</Button>
          <Button size="lg">Large</Button>
          <IconButton icon={IconEdit} label="Edit" keys="mod+e" />
          <IconButton icon={IconNote} label="Notes" aria-pressed />
          <IconButton icon={IconDelete} label="Delete" disabled />
        </div>
      </Part>
      <Part title="Fields">
        <div className={styles.grid}>
          <TextField label="Name" placeholder="COMPX101" hint="A code or a title." />
          <TextField label="Due" defaultValue="Someday" error="Write a date, such as 5 March." />
          <Select label="Type" value={kind} onChange={setKind} options={[{ value: 'slides', label: 'Slides' }, { value: 'lab', label: 'Lab' }]} />
          <TextArea label="Details" placeholder="Anything to remember" />
        </div>
      </Part>
      <Part title="Segmented control and tabs">
        <div className={styles.line}>
          <SegmentedControl label="View" value={view} onChange={setView} options={[{ value: 'list', label: 'List' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} />
        </div>
        <Tabs
          label="Example" value={tab} onChange={setTab}
          tabs={(['one', 'two', 'three'] as const).map((value) => ({ value, label: `Tab ${value}`, content: <p className={styles.panel}>Content of tab {value}.</p> }))}
        />
      </Part>
      <Part title="Cards and rows">
        <div className={styles.grid}>
          <Card><h3>Card</h3><p>On the soft surface.</p></Card>
          <Card outlined><h3>Outlined card</h3><p>For when the page around it is soft.</p></Card>
        </div>
        <div>
          <ListRow icon={IconFile} title="Lecture 11: Recursion" detail="Slides" trail="Due Friday" onClick={() => toast({ text: 'Row pressed' })} />
          <ListRow
            lead={<PaperDot colour="green" />} title="A row with its own controls, and a title long enough that it has to be cut short somewhere"
            detail="STATS111" onClick={() => toast({ text: 'Row pressed' })}
            trail={<IconButton icon={IconEdit} label="Edit row" onClick={() => toast({ text: 'Edit pressed' })} />}
          />
          <ListRow icon={IconNote} title="A row that only shows something" />
        </div>
      </Part>
      <Part title="Dialog, sheet, menu, toast, tooltip">
        <div className={styles.line}>
          <Button onClick={() => setDialog(true)}>Open dialog</Button>
          <Button onClick={() => setSheet(true)}>Open sheet</Button>
          <Menu
            label="Example" align="start"
            items={[
              { label: 'Edit', icon: IconEdit, keys: 'mod+e', onSelect: () => toast({ text: 'Edit' }) },
              { label: 'Not available', icon: IconNote, disabled: true, onSelect: () => undefined },
              'line',
              { label: 'Archive', icon: IconArchive, onSelect: () => toast({ text: 'Archived', undo: () => toast({ text: 'Brought back' }) }) },
            ]}
          >
            <Button icon={IconMore}>Open menu</Button>
          </Menu>
          <Button onClick={() => toast({ text: 'Note deleted', undo: () => toast({ text: 'Note brought back' }) })}>Show toast</Button>
          <Tooltip text="A little more about this"><Button>Hover or focus me</Button></Tooltip>
        </div>
      </Part>
      <Part title="Progress and keys">
        <Progress label="Uploading 3 files" value={0.62} />
        <Progress label="Looking for changes" />
        <div className={styles.line}><Kbd keys="mod+k" /><Kbd keys="shift+enter" /><Kbd keys="esc" /></div>
      </Part>
      <Part title="Empty state">
        <Card outlined>
          <EmptyState icon={IconPapers} title="No papers yet" action={<Button>Add a paper</Button>}>Each paper gets its own space for files, notes and study.</EmptyState>
        </Card>
      </Part>
      <Part title="Colour">
        <div className={styles.line}>
          {['canvas', 'soft', 'raised', 'ink', 'accent', 'accent-tint'].map((c) => (
            <span key={c} className={styles.swatch}><i style={{ background: `var(--${c})` }} />{c}</span>
          ))}
        </div>
        <div className={styles.line}>
          {PAPER_COLOURS.map((c) => <span key={c} className={styles.swatch}><PaperDot colour={c} />{c}</span>)}
        </div>
      </Part>
      <Part title="Type">
        <h1>Title, 28 to 34 at 800</h1>
        <h2>Section, 20 at 700</h2>
        <p>Body, 15. The quick brown fox jumps over the lazy dog. Kia ora, māori, ā ē ī ō ū.</p>
        <p style={{ fontSize: 17, lineHeight: 1.6 }}>Reading, 17 at 1.6. Used for notes and summaries.</p>
        <p style={{ color: 'var(--ink-2)' }}>Secondary ink. <span style={{ color: 'var(--accent-text)' }}>Accent text.</span></p>
      </Part>
      <Part title="Icons">
        <ul className={styles.icons}>
          {ICONS.map(([name, Icon]) => <li key={name}><Icon /><span>{name.slice(4)}</span></li>)}
        </ul>
      </Part>
      <Dialog
        open={dialog} onClose={() => setDialog(false)} title="Rename note" onSubmit={() => setDialog(false)}
        footer={<><Button onClick={() => setDialog(false)}>Cancel</Button><Button type="submit" variant="primary">Rename</Button></>}
      >
        <TextField label="Name" defaultValue="Recursion" data-autofocus />
      </Dialog>
      <Sheet open={sheet} onClose={() => setSheet(false)} title="Move to">
        {['Week 5', 'Week 6', 'Any week'].map((w) => <ListRow key={w} title={w} onClick={() => setSheet(false)} />)}
      </Sheet>
    </Page>
  );
}
