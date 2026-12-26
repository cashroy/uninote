import { CAPTURES, DEVICES } from '../captures.mjs';
import { dot, wordmark } from './layout.mjs';

/** A real picture of the app, or a labelled gap where a later milestone must supply one. */
export function capture(id, sizes) {
  const c = CAPTURES[id];
  if (!c.ready) {
    return `<div class="${c.device} waiting"><strong>Picture to come</strong><span>Milestone ${c.milestone}. ${c.wants}</span></div>`;
  }
  const { width, height, widths } = DEVICES[c.device];
  return `<img class="${c.device}" src="/captures/${id}-${widths[1]}.webp" srcset="${widths.map((w) => `/captures/${id}-${w}.webp ${w}w`).join(', ')}" sizes="${sizes}" width="${width}" height="${height}" loading="lazy" decoding="async" alt="${c.alt}">`;
}
const WIDE = '(min-width: 1220px) 1120px, 92vw';
const SMALL = '(min-width: 760px) 200px, 118px';
const HALF = '(min-width: 1220px) 560px, (min-width: 860px) 50vw, 92vw';

const head = (title, text, ids = []) => `<div class="head"><h2>${title}${dot}</h2><p>${text}</p>${
  ids.some((id) => !CAPTURES[id].ready) ? '<p class="soon">Still being built.</p>' : ''}</div>`;

/** The download cards. Version 1 never appears here: see release.mjs. */
export function downloads(release) {
  const card = (os, name, text, file) => {
    const link = file
      ? `<a class="btn" href="${file.url}">Download for ${name}, ${file.mb} MB</a>`
      : `<p class="later">${release ? `Not in version ${release.version}.` : 'Coming with version 2.'}</p>`;
    return `<li class="card" data-os="${os}"${file ? ` data-url="${file.url}"` : ''}><h3>${name}</h3><p>${text}</p>${link}</li>`;
  };
  return `<ul class="cards">
${card('windows', 'Windows', 'A normal app with its own window. Windows will show a warning the first time.', release?.windows)}
${card('mac', 'Mac', 'For Apple and Intel Macs. macOS will ask you to approve it the first time.', release?.mac)}
<li class="card" data-os="iphone"><h3>iPhone and iPad</h3><p>The web app, added from Safari. No App Store needed.</p><a class="btn" href="#iphone">See how</a></li>
<li class="card" data-os="android"><h3>Android</h3><p>The web app, installed from your browser. No Play Store needed.</p><a class="btn" href="#android">See how</a></li>
</ul>
<p class="note">${release
    ? `Version ${release.version}. <a href="${release.page}">All files and changes on GitHub</a>.`
    : 'The computer apps are not out yet. The web app does the same job in any modern browser.'}
<a href="#warnings">About the warnings</a>.</p>`;
}

// Our own drawings of the steps, not pictures of iOS.
const text = (x, y, s, extra = '') => `<text x="${x}" y="${y}" font-size="15" fill="#f5f5f7" ${extra}>${s}</text>`;
const frame = (inner) => `<svg viewBox="0 0 320 240" aria-hidden="true" focusable="false">${inner}</svg>`;
const share = (x, y, c) => `<g transform="translate(${x} ${y})" fill="none" stroke="${c}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M-5-4H-9V11H9V-4H5M0 4V-13M-5-8L0-13L5-8"/></g>`;
const STEPS = [
  frame(`<rect x="36" y="-20" width="248" height="236" rx="30" fill="#2c2c2e"/><rect x="52" y="156" width="216" height="42" rx="21" fill="#48484a"/>
${text(76, 182, 'uninote.cashroy.uk')}<circle cx="246" cy="177" r="27" fill="none" stroke="#ff6f63" stroke-width="3"/>${share(246, 177, '#f5f5f7')}
<rect x="60" y="24" width="150" height="16" rx="8" fill="#48484a"/><rect x="60" y="52" width="200" height="9" rx="4.500" fill="#3a3a3c"/><rect x="60" y="72" width="176" height="9" rx="4.500" fill="#3a3a3c"/>`),
  frame(`<rect x="36" y="28" width="248" height="236" rx="30" fill="#2c2c2e"/>
${text(60, 72, 'Add to Reading List', 'opacity=".55"')}<path d="M36 90H284M36 146H284" stroke="#48484a"/>
<rect x="44" y="96" width="232" height="44" rx="12" fill="none" stroke="#ff6f63" stroke-width="3"/>${text(60, 123, 'Add to Home Screen')}
<g fill="none" stroke="#f5f5f7" stroke-width="2.200" stroke-linecap="round"><rect x="244" y="108" width="20" height="20" rx="5"/><path d="M254 113V123M249 118H259"/></g>
${text(60, 179, 'Find on Page', 'opacity=".55"')}<path d="M36 202H284" stroke="#48484a"/>`),
  frame(`<rect x="36" y="-20" width="248" height="236" rx="30" fill="#2c2c2e"/>
${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (i === 5 ? '' : `<rect x="${60 + (i % 4) * 53}" y="${28 + Math.floor(i / 4) * 84}" width="41" height="41" rx="10" fill="#48484a"/>`)).join('')}
<image href="/icon.svg" x="107" y="106" width="53" height="53"/><text x="133.500" y="178" font-size="13" fill="#f5f5f7" text-anchor="middle">UniNote</text>`),
];

const QUESTIONS = [
  ['What is free?', `<p>All of UniNote. There is nothing to buy and there are no ads. The built-in AI is free too, with a daily limit for you and one that everyone shares, so on a busy day it can run out. Everything except AI keeps working when it does.</p>`],
  ['Do I need an account?', `<p>No. Open the app and start. Signing in with Google is optional: it syncs your work between devices through your own Google Drive, and lets you use the built-in AI.</p>`],
  ['How does the AI work?', `<p>When you ask a question or make a summary, cards or a quiz, UniNote sends the parts of your files it needs to an AI model and shows you what comes back. You choose the model:</p>
<ul><li><strong>Built in.</strong> Runs on Cloudflare. Needs you to sign in, and has a daily limit.</li><li><strong>Your own Gemini key.</strong> Goes straight from your device to Google, under Google’s terms. On Google’s free tier, people at Google may read what you send and it may be used to improve their products. In the UK, the EEA and Switzerland you need a key with billing turned on.</li></ul>
<p>AI gets things wrong. Answers show the page they came from so you can check. Signing in with Google does not give you Gemini.</p>`],
  ['Where are my notes kept?', `<p>On your device first. If you sign in, a copy goes to your own Google Drive. UniNote has no server that stores your library. <a href="/privacy/">The privacy page</a> has the detail.</p>`],
  ['Can UniNote see the rest of my Google Drive?', `<p>No. It can only reach files it made, or files you open with it. Google enforces that, not us.</p>`],
  ['Why does my computer warn me about the installer?', `<p>Apple and Microsoft charge developers to have their apps signed. UniNote is free and is not signed yet, so your computer cannot confirm who made it. Only continue if you downloaded it from this site or from <a href="https://github.com/cashroy/uninote/releases">our GitHub page</a>.</p>
<ul><li><strong>Windows</strong> shows a blue box saying it protected your PC. Choose <strong>More info</strong>, then <strong>Run anyway</strong>.</li><li><strong>Mac</strong> says it could not check the app. Close the message, open <strong>System Settings</strong>, then <strong>Privacy &amp; Security</strong>, scroll down and choose <strong>Open Anyway</strong>.</li></ul>
<p>If you would rather not, or it is a university computer, use the web app. It does not need installing.</p>`, 'warnings'],
  ['Does it work offline?', `<p>Yes, once it has been open for a minute or so with a connection. Your papers, notes and files are on your device. AI, syncing and shared links need the internet.</p>`],
  ['Can I share something with a friend?', `<p>Yes. A note, a set of flashcards or how a paper is set up can go out as a link. Your friend gets a copy of their own, and does not need an account. You need to sign in to make a link, you see exactly what is in it first, and it ends after 90 days or when you end it. Files, recordings and grades are never included.</p>`],
  ['Who is it for?', `<p>University students anywhere, aged 18 or over. The age limit comes from the AI services it can use.</p>`],
];

export function home({ release, wordmark: mark }) {
  return {
    hero: true,
    title: 'UniNote: a free study app for uni students',
    description: 'Keep every paper, file, note and deadline in one place, week by week. Free on the web, iPhone, iPad and Android, with apps for Mac and Windows.',
    body: `<div class="hero">
<h1>UniNote</h1>
${wordmark(mark, 'mega')}
<div class="wrap"><p>A free study app for uni. Every paper, file, note and deadline in one place.</p>
<div class="buttons"><a class="btn white" href="/app/">Open the web app</a><a class="btn" data-get href="#download">Get the app</a></div></div>
</div>

<section id="spaces"><div class="wrap">
${head('One space for every paper', 'Your papers sit along the top. Open one and this week comes first, with its slides, notes and labs together. If you call them modules, courses or units, so does UniNote.', ['spaces'])}
<div class="show pair">${capture('spaces', WIDE)}${capture('spaces-phone', SMALL)}</div>
</div></section>

<section id="files" class="gray"><div class="wrap">
${head('Drop it in and it’s filed', 'Files go to the paper you have open, with the type and week already filled in. If the guess is wrong, change it. There is no form to fill in first.', ['files'])}
<div class="show">${capture('files', WIDE)}</div>
</div></section>

<section id="plan" class="dark"><div class="wrap">
${head('Know what’s due', 'Today shows your classes, what is due and what to study next. Plan has the rest as a list, a week or a month. Add your Moodle calendar link and the dates fill themselves in.', ['today', 'plan'])}
${CAPTURES.today.ready && CAPTURES.plan.ready ? `<div class="show pair">${capture('today', WIDE)}${capture('plan', SMALL)}</div>` : `<div class="show">${capture('today', WIDE)}</div>`}
</div></section>

<section id="ask"><div class="wrap split">
${head('Ask your own files', 'Type a question and get an answer from what you have added, with the page it came from. Open the source and it lands on that page.', ['ask'])}
<div class="show">${capture('ask', HALF)}</div>
</div></section>

<section id="study" class="gray"><div class="wrap split">
${head('Turn a lecture into practice', 'Make a summary, cards or a quiz from any file. UniNote brings back what you got wrong and shows which topics need more work.', ['study'])}
<div class="show">${capture('study', HALF)}</div>
</div></section>

<section id="write"><div class="wrap">
${head('Write by hand <span class="beta">Beta</span>', 'For iPad and other tablets with a pen. This part is new, and has not been tried with a real iPad and Apple Pencil yet, so keep another copy of anything important.')}
<ul class="facts">
<li><h3>Pages of your own</h3><p>Lined, squared, dotted or blank paper, with pens, a highlighter, an eraser and shapes. They sit in the paper’s week like any other note.</p></li>
<li><h3>On your slides</h3><p>Open a PDF or slides and write on top. The file itself is not changed, and you can save a copy as a PDF with your writing on it.</p></li>
<li><h3>Read by AI, if you agree</h3><p>To search your writing or ask about it, a picture of the page goes to the AI you chose. Nothing is sent before you say yes.</p></li>
</ul>
</div></section>

<section id="record" class="dark"><div class="wrap">
${head('Record the lecture', 'Listen now, search it later. On a computer the transcript is made on the device itself, so the audio does not have to leave it. Check your lecturer is happy to be recorded.', ['recorder'])}
<div class="show">${capture('recorder', WIDE)}</div>
</div></section>

<section id="storage"><div class="wrap">
${head('Kept in your own Drive', 'UniNote works without an account. Sign in with Google if you want your work on more than one device.')}
<ul class="facts">
<li><h3>On your device</h3><p>Everything is saved there first, so the app opens quickly and works offline.</p></li>
<li><h3>In your Drive</h3><p>Signing in keeps a copy in your own Google Drive. UniNote asks for access to the files it makes and cannot see the others.</p></li>
<li><h3>Not with us</h3><p>UniNote has no server that stores your library. Google tells us your name and email so the app can show which account is in use. <a href="/privacy/">Read how it works</a>.</p></li>
</ul>
</div></section>

<section id="download" class="gray"><div class="wrap">
${head('Get UniNote', 'The web app opens right away. Nothing to install and no sign-up.')}
<p class="buttons center"><a class="btn red" href="/app/">Open the web app</a></p>
${downloads(release)}
</div></section>

<section id="iphone" class="dark"><div class="wrap">
${head('Put it on your iPhone or iPad', 'It opens full screen like any other app. Adding it also stops Safari clearing your work if you do not visit for a while.')}
<ol class="steps">
<li>${STEPS[0]}<h3>Tap Share</h3><p>Open <a href="/app/">uninote.cashroy.uk/app</a> in Safari, then tap Share. If you cannot see it, tap the three dots first.</p></li>
<li>${STEPS[1]}<h3>Add to Home Screen</h3><p>Scroll down the list to find it. If there is a switch called Open as Web App, leave it on.</p></li>
<li>${STEPS[2]}<h3>Tap Add</h3><p>UniNote is now on your Home Screen. Open it from there from now on.</p></li>
</ol>
<p class="note">The app on your Home Screen starts empty, even if you used UniNote in Safari before. To bring those notes across, sign in with the same Google account in both.</p>
</div></section>

<section id="android"><div class="wrap">
${head('Put it on your Android phone', 'It gets its own icon and opens in its own window. Notes you already made in the same browser stay.')}
<ol class="steps plain">
<li><h3>Open UniNote in Chrome</h3><p>Go to <a href="/app/">uninote.cashroy.uk/app</a>. Edge and Samsung Internet can usually do this too.</p></li>
<li><h3>Tap Install</h3><p>UniNote shows an Install button on Today when your browser allows it. It is in Settings as well, under On this device.</p></li>
<li><h3>No button?</h3><p>Open the browser’s own menu and choose Install app or Add to Home screen. The names differ a little between browsers.</p></li>
</ol>
</div></section>

<section id="questions"><div class="wrap">
<div class="head"><h2>Questions${dot}</h2></div>
<div class="questions">
${QUESTIONS.map(([q, a, id]) => `<details${id ? ` id="${id}"` : ''}><summary>${q}</summary><div class="answer">${a}</div></details>`).join('\n')}
</div>
</div></section>`,
  };
}
