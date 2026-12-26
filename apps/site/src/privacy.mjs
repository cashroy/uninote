import { contact, decide, dot, UPDATED } from './layout.mjs';

// Says what the app does. Change it in the same pull request as anything that sends or stores data somewhere new.
export const privacy = ({ owner }) => ({
  title: 'Privacy | UniNote',
  description: 'What UniNote stores, where it goes, and how to delete it.',
  body: `<div class="wrap"><article class="prose">
<h1>Privacy${dot}</h1>
<p class="lede">Your notes are yours. UniNote keeps them on your device and, if you sign in, in your own Google Drive. We run no database of users and no server that stores your library.</p>
<p class="date">Last changed ${UPDATED}. UniNote is run by ${decide(owner.operator, 'the name of the person responsible')}. Contact: ${contact(owner)}.</p>

<h2>Without signing in</h2>
<p>Everything you add stays on your device: papers, files, notes, deadlines, recordings and settings. We cannot see it. It leaves the device only when you use something below that sends it. If you clear the website’s data in your browser, or delete UniNote from the Home Screen of an iPhone or iPad, and have not signed in, it is gone.</p>

<h2>If you sign in with Google</h2>
<p>Signing in is optional. It syncs your work between your devices and lets you use the built-in AI. UniNote asks Google for:</p>
<ul>
<li><strong>Your name and email address</strong>, to show which account is in use, and Google’s ID for your account, to keep accounts apart. Google’s permission for this covers your profile picture too. UniNote does not use it.</li>
<li><strong>Files UniNote makes or you open with it</strong> (the <code>drive.file</code> permission), to keep your uploaded files in a UniNote folder you can see in your Drive. It cannot see your other files.</li>
<li><strong>UniNote’s own hidden folder in your Drive</strong> (the <code>drive.appdata</code> permission), to sync notes, deadlines, cards and settings.</li>
</ul>
<h3>How it is used and kept</h3>
<p>Your library moves directly between your device and your Google Drive. On the web, our server handles the sign-in itself, and the key that keeps you signed in is stored encrypted in a cookie in your browser, with your name, email address and account ID. In the Mac and Windows apps they are kept in your computer’s secure storage. When those apps use the built-in AI or make a shared link, they show our server a proof of sign-in from Google, which has your name and email address in it. Our server checks it and does not keep it.</p>
<h3>Who it is shared with</h3>
<p>We do not sell Google user data, use it for advertising, or use it to train AI models. Nobody at UniNote reads it. It goes to someone else only when you ask for something that needs it, such as an AI answer about a file, or when the law requires it.</p>
<p>UniNote’s use and transfer of information received from Google APIs to any other app will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.</p>

<h2>When you use AI</h2>
<p>UniNote sends the question and the parts of your files needed to answer it. Before the first time, the app says what is sent and where, and nothing goes until you agree. Where it goes depends on what you choose:</p>
<ul>
<li><strong>Built-in AI.</strong> Goes through our server to Cloudflare Workers AI. We do not store or log what you send or what comes back. Cloudflare says it does not keep it after answering or train AI models on it (<a href="https://developers.cloudflare.com/workers-ai/platform/data-usage/">its policy</a>). To share the free allowance fairly we count each account’s use for the day, under a scrambled version of the account’s ID that is different every day. Old counts are deleted as new ones are made.</li>
<li><strong>Your own Gemini key.</strong> Goes straight from your device to Google, never through us. The key stays on the device where you entered it and is never synced. <a href="https://ai.google.dev/gemini-api/terms">Google’s Gemini API terms</a> apply. On the free tier, Google may use what you send to improve its products and people may read it, so do not send anything private. On a key with billing turned on, Google says it does not use it to improve its products. In the UK, the EEA and Switzerland, UniNote asks for a key with billing turned on.</li>
<li><strong>Your own Claude key, on Mac or Windows.</strong> An optional extra that uses a key you make in the Claude Console. What you send goes straight from your computer to Anthropic, never through us, under your agreement with them. The key is kept in your computer’s secure storage and is never synced. Anthropic says it does not train on what comes in with a key, and usually deletes it within 30 days (<a href="https://platform.claude.com/docs/en/manage-claude/api-and-data-retention">what it says</a>).</li>
</ul>
<h3>Scans and handwriting</h3>
<p>For a scan, a photo or a page you wrote by hand, a picture of it is sent to the AI you chose, because there is no text to send. That only happens after you have agreed to use that AI, and when you ask for it. For handwriting you can also have new pages read by themselves. That is off until you turn it on. What it reads is kept with your notes, so that you can search it.</p>

<h2>Lecture recordings</h2>
<p>Recordings are kept like your other files. Transcripts are made on your own device. The speech model for that comes with the Mac and Windows apps. The web app downloads it from UniNote’s own address when you agree to it. A recording made on a phone can sync through your Drive and be transcribed on your computer. If you choose to transcribe with your own Gemini key instead, the audio goes to Google. UniNote asks before each one.</p>

<h2>Shared links</h2>
<p>You can share a note, flashcards or how a paper is set up. The app shows you everything in the copy before the link is made. Only text is sent: never your files, pictures, recordings, handwriting, grades or Moodle link.</p>
<p>We store the copy with Cloudflare so the link works. Anyone who has the link can open it, so do not put anything private in one. The copy is deleted after 90 days. If you end the link sooner it is deleted then, and can still open for about a minute in some places.</p>
<p>You sign in to make a link, so that one person cannot use up the space everyone shares. We count how much each account shares in a day, under a scrambled version of the account’s ID. We do not store who made a copy, or log the links. That also means a link can only be ended from the library that made it, on any device that library syncs to. Opening a link needs no account, and whoever made it cannot see who opened it.</p>
<p>If someone reports a link, we open that copy to decide whether to delete it. Otherwise we do not look at what people share.</p>

<h2>Moodle calendar</h2>
<p>In the web app, your Moodle calendar link passes through our server, because browsers cannot fetch it directly. The link contains a personal code, so we do not store or log it. The Mac and Windows apps fetch it straight from your computer. The link is kept with your settings on your device and, if you sign in, in your Drive.</p>
<p>Connect Moodle, in the Mac and Windows apps, opens your university’s own sign-in page. UniNote never sees your password, and fetches only the files you pick, straight to your computer.</p>

<h2>This website</h2>
<p>There are no ads or cookies on these pages. We count visits to them with Cloudflare Web Analytics, to see how many people come and from which websites. It uses no cookies and does not tell us who you are. It is not used inside the app.</p>
<p>Cloudflare hosts the website and the web app, and handles technical details such as your IP address to deliver pages and stop abuse. Our server uses the address to limit how often calendars and shared links are asked for, and does not store it. Mac and Windows downloads come from GitHub, which sees that you downloaded them. The computer apps also check there for updates.</p>
<p>Cloudflare, Google, GitHub and Anthropic work in many countries, so what goes to them may be handled outside the country where you live.</p>

<h2>If you write to us</h2>
<p>We get your email address and what you wrote. We use them only to answer you and to deal with what you reported, and delete them if you ask.</p>

<h2>Deleting your data</h2>
<ul>
<li><strong>In a browser or on Android:</strong> delete the website data of uninote.cashroy.uk in the browser’s settings.</li>
<li><strong>On an iPhone or iPad:</strong> delete UniNote from the Home Screen. If you also used it in Safari, delete its website data there.</li>
<li><strong>On a computer with the app:</strong> removing the app leaves your library, so that you can install it again. To delete it too, delete the folder <code>%APPDATA%\\UniNote 2</code> on Windows, or <code>~/Library/Application Support/UniNote 2</code> on a Mac. A library from version 1 is in the folder <code>UniNote</code> beside it.</li>
<li><strong>In your Drive:</strong> use Delete everything from Drive in the app, in Settings under Account and sync. Without the app, delete the UniNote folder yourself. For the hidden folder, open Google Drive on a computer, then Settings, Manage apps, UniNote, Delete hidden app data.</li>
<li><strong>Access:</strong> remove UniNote at <a href="https://myaccount.google.com/connections">myaccount.google.com/connections</a>. It can then no longer reach your Drive.</li>
<li><strong>Shared links:</strong> end them in the app, in Settings under Shared links, or let them run out.</li>
</ul>
<p>Since almost everything is on your device or in your Drive, you can see, copy, correct or delete it yourself. For anything else, or to use your rights under privacy law, write to the address at the top. You can also complain to the privacy regulator where you live. In New Zealand that is the <a href="https://www.privacy.org.nz/">Office of the Privacy Commissioner</a>.</p>

<h2>Age</h2>
<p>UniNote is for people aged 18 or over.</p>

<h2>Changes</h2>
<p>If this page changes, the date at the top changes too. If we ever want to use Google user data in a new way, the app will ask you first.</p>
</article></div>`,
});
