// Makes the installers. It never publishes: that is done by hand, after the owner says so.
//
//   npm run package                    the real app for this kind of computer
//   npm run package -- --trial=<url>   a copy with another name, id and data folder, which updates from <url>.
//                                      Use this for every test, because the real one replaces an installed UniNote.
//   --version=2.0.1   --dir (only a folder, no installer)   --out=<folder>   --arm64
//
// Needs `npm run models` once before, so that the speech models are inside.
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Arch, build, Platform } from 'electron-builder';

const at = (p) => path.resolve(fileURLToPath(new URL(p, import.meta.url)));
const option = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const has = (name) => process.argv.includes(`--${name}`);
const trial = option('trial');
if (trial && !/^http:\/\/127\.0\.0\.1:\d+$/.test(trial)) throw new Error('A trial copy may only update from this computer, such as --trial=http://127.0.0.1:5390');

const web = at('../web/dist');
for (const [file, how] of [['index.html', 'npm run build'], ['licences.txt', 'npm run build'], ['models/LICENCES.txt', 'npm run models, then npm run build']]) {
  if (!existsSync(path.join(web, file))) throw new Error(`apps/web/dist/${file} is missing. Run ${how}.`);
}
if (spawnSync(process.execPath, [at('build.mjs')], { stdio: 'inherit', env: { ...process.env, UNINOTE_TRIAL: trial ? '1' : '' } }).status) process.exit(1);

const TYPES = [['pdf', 'PDF document'], ['pptx', 'PowerPoint slides'], ['docx', 'Word document'], ['md', 'Markdown note']];
const out = path.resolve(option('out') ?? at('release'));
/** @type {import('electron-builder').Configuration} */
const config = {
  // The same id, name and file names as version 1, so that version 2 takes its place. See plan/MOVING.md.
  appId: trial ? 'com.choco.uninote.trial' : 'com.choco.uninote',
  productName: trial ? 'UniNote Trial' : 'UniNote',
  directories: { output: out, buildResources: 'assets' },
  files: ['dist/**', 'assets/icon.png', 'package.json', '!node_modules'],
  extraResources: [{ from: '../web/dist', to: 'web' }],
  extraMetadata: { name: trial ? 'uninote-trial' : 'uninote', ...(option('version') ? { version: option('version') } : {}) },
  electronVersion: createRequire(import.meta.url)('electron/package.json').version,
  npmRebuild: false,
  // Packing it small takes minutes, and a trial copy goes nowhere.
  ...(trial ? { compression: 'store' } : {}),
  electronLanguages: ['en-US', 'en-GB', 'en', 'en_GB'],
  // Only writes down where updates come from. Nothing is sent: `publish: 'never'` below.
  publish: trial ? { provider: 'generic', url: trial } : { provider: 'github', owner: 'cashroy', repo: 'uninote' },
  // The packaged program can only be UniNote, and not be turned into a way to run something else.
  electronFuses: {
    runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false,
    onlyLoadAppFromAsar: true, enableEmbeddedAsarIntegrityValidation: true, grantFileProtocolExtraPrivileges: false, resetAdHocDarwinSignature: true,
  },
  win: { icon: 'assets/icon.png', target: trial ? ['nsis'] : ['nsis', 'portable'] },
  nsis: {
    oneClick: true, perMachine: false, deleteAppDataOnUninstall: false, include: at('installer/open-with.nsh'),
    artifactName: trial ? 'UniNote-Trial-Setup-${version}.${ext}' : 'UniNote-Setup-${version}.${ext}',
    ...(trial ? { createDesktopShortcut: false, createStartMenuShortcut: false } : { createDesktopShortcut: true }),
  },
  portable: { artifactName: 'UniNote-Portable-${version}.${ext}' },
  // Not tried yet, because there was no Mac. It is not signed by Apple, only marked by itself ("-"), without which
  // a Mac with Apple's own chip refuses to start it at all.
  mac: {
    icon: 'assets/icon.png', category: 'public.app-category.education', identity: '-', hardenedRuntime: false, gatekeeperAssess: false,
    target: [{ target: 'dmg', arch: 'universal' }], artifactName: 'UniNote-${version}-${arch}.${ext}',
    fileAssociations: TYPES.map(([ext, name]) => ({ ext, name, role: 'Viewer', rank: 'Alternate' })),
    extendInfo: { NSMicrophoneUsageDescription: 'UniNote uses the microphone to record a lecture when you press Record.' },
  },
};

const mac = process.platform === 'darwin';
const kind = has('dir') ? 'dir' : undefined;
const targets = mac ? Platform.MAC.createTarget(kind, Arch.universal) : Platform.WINDOWS.createTarget(kind, has('arm64') ? Arch.arm64 : Arch.x64);
try {
  const made = await build({ projectDir: at('.'), targets, config, publish: 'never' });
  console.log(`\nMade, and not published:\n${made.join('\n')}`);
} finally {
  // A build for a trial must not be what `npm start` or the next package picks up.
  if (trial) rmSync(at('dist'), { recursive: true, force: true });
}
