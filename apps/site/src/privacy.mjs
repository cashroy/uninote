import { decide, dot, UPDATED } from './layout.mjs';

// Says what the app does. Change it in the same pull request as anything that sends or stores data somewhere new.
export const privacy = ({ owner }) => ({
  title: 'Privacy | UniNote',
  description: 'What UniNote stores, where it goes, and how to delete it.',
  body: `<div class="wrap"><article class="prose">
<h1>Privacy${dot}</h1>
<p class="lede">Your notes are yours. UniNote keeps them on your device and, if you sign in, in your own Google Drive. We run no database of users and no server that stores your library.</p>
<p class="date">Last changed ${UPDATED}. UniNote is run by ${decide(owner.operator, 'the name of the person responsible')}. Contact: ${decide(owner.contact, 'a contact email address')}.</p>

<h2>Without signing in</h2>
<p>Everything you add stays on your device: papers, files, notes, deadlines, recordings and settings. We cannot see it. If you remove UniNote or clear its data and have not signed in, it is gone.</p>

<h2>If you sign in with Google</h2>
<p>Signing in is optional. It syncs your work between your devices and lets you use the built-in AI. UniNote asks Google for:</p>
<ul>
<li><strong>Your name, email address and profile picture</strong>, to show which account is in use.</li>
<li><strong>Files UniNote makes or you open with it</strong> (the <code>drive.file</code> permission), to keep your uploaded files in a UniNote folder you can see in your Drive. It cannot see your other files.</li>
<li><strong>UniNote’s own hidden folder in your Drive</strong> (the <code>drive.appdata</code> permission), to sync notes, deadlines, cards and settings.</li>
</ul>
<h3>How it is used and kept</h3>
<p>Your library moves directly between your device and your Google Drive. On the web, our server handles the sign-in itself, and the key that keeps you signed in is stored encrypted in a cookie in your browser. In the Mac and Windows apps it is kept in your computer’s secure storage. We do not keep a copy.</p>
<h3>Who it is shared with</h3>
<p>We do not sell Google user data, use it for advertising, or use it to train AI models. Nobody at UniNote reads it. It goes to someone else only when you ask for something that needs it, such as an AI answer about a file, or when the law requires it.</p>
<p>UniNote’s use and transfer of information received from Google APIs to any other app will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>

<h2>When you use AI</h2>
<p>UniNote sends the question and the parts of your files needed to answer it. Before the first time, the app says what is sent and where, and nothing goes until you agree. Where it goes depends on what you choose:</p>
<ul>
<li><strong>Built-in AI.</strong> Goes through our server to Cloudflare Workers AI. We do not store or log what you send or what comes back. Cloudflare says it does not keep it after answering or train AI models on it (<a href="https://developers.cloudflare.com/workers-ai/platform/data-usage/">its policy</a>). To share the free allowance fairly we count each account’s use for the day, under a scrambled version of the account’s ID.</li>
<li><strong>Your own Gemini key.</strong> Goes straight from your device to Google, never through us. The key stays on the device where you entered it and is never synced. <a href="https://ai.google.dev/gemini-api/terms">Google’s Gemini API terms</a> apply. On the free tier, Google may use what you send to improve its products and people may read it, so do not send anything private. On a key with billing turned on, Google says it does not use it to improve its products. In the UK, the EEA and Switzerland, UniNote asks for a key with billing turned on.</li>
<li><strong>Your own Claude key, on Mac or Windows.</strong> An optional extra that uses a key you make in the Claude Console. What you send goes straight from your computer to Anthropic, never through us, under your agreement with them. The key is kept in your computer’s secure storage and is never synced. Anthropic says it does not train on what comes in with a key, and usually deletes it within 30 days (<a href="https://platform.claude.com/docs/en/manage-claude/api-and-data-retention">what it says</a>).</li>
</ul>
<h3>Scans and handwriting</h3>
<p>For a scan, a photo or a page you wrote by hand, a picture of it is sent to the AI you chose, because there is no text to send. That only happens after you have agreed to use that AI, and when you ask for it. For handwriting you can also have new pages read by themselves. That is off until you turn it on. What it reads is kept with your notes, so that you can search it.</p>

<h2>Lecture recordings</h2>
<p>Recordings are kept like your other files. Transcripts are made on your own device, with a speech model that is downloaded from UniNote’s own address when you agree to it. A recording made on a phone can sync through your Drive and be transcribed on your computer. If you choose to transcribe with your own Gemini key instead, the audio goes to Google. UniNote asks before each one.</p>

<h2>Shared links</h2>
<p>You can share a note, flashcards or how a paper is set up. The app shows you everything in the copy before the link is made. Only text is sent: never your files, pictures, recordings, handwriting, grades or Moodle link.</p>
<p>We store the copy with Cloudflare so the link works. Anyone who has the link can open it, so do not put anything private in one. The copy is deleted after 90 days. If you end the link sooner it is deleted then, and can still open for about a minute in some places.</p>
<p>You sign in to make a link, so that one person cannot use up the space everyone shares. We count how many each account makes in a day, under a scrambled version of the account’s ID. We do not store who made a copy, or log the links. That also means a link can only be ended from the library that made it, on any device that library syncs to. Opening a link needs no account, and whoever made it cannot see who opened it.</p>

<h2>Moodle calendar</h2>
<p>In the web app, your Moodle calendar link passes through our server, because browsers cannot fetch it directly. The link contains a personal code, so we do not store or log it. It is kept with your settings on your device and, if you sign in, in your Drive.</p>

<h2>This website</h2>
<p>There are no ads, trackers, analytics or cookies on these pages. Cloudflare hosts the website and the web app, and handles technical details such as your IP address to deliver pages and stop abuse. Mac and Windows downloads come from GitHub, which sees that you downloaded them. The computer apps also check there for updates.</p>

<h2>Deleting your data</h2>
<ul>
<li><strong>On a device:</strong> delete it in the app, or remove UniNote and its website data.</li>
<li><strong>In your Drive:</strong> delete the UniNote folder. For the hidden folder, open Google Drive on a computer, then Settings, Manage apps, UniNote, Delete hidden app data.</li>
<li><strong>Access:</strong> remove UniNote at <a href="https://myaccount.google.com/connections">myaccount.google.com/connections</a>. It can then no longer reach your Drive.</li>
<li><strong>Shared links:</strong> end them in the app, in Settings under Shared links, or let them run out.</li>
</ul>
<p>Since almost everything is on your device or in your Drive, you can see, copy, correct or delete it yourself. For anything else, or to use your rights under privacy law, write to the address at the top. You can also complain to the privacy regulator where you live.</p>

<h2>Age</h2>
<p>UniNote is for people aged 18 or over.</p>

<h2>Changes</h2>
<p>If this page changes, the date at the top changes too. If we ever want to use Google user data in a new way, the app will ask you first.</p>
</article></div>`,
});
