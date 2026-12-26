import { contact, decide, dot, UPDATED } from './layout.mjs';

export const terms = ({ owner }) => ({
  title: 'Terms | UniNote',
  description: 'The rules for using UniNote, in plain English.',
  body: `<div class="wrap"><article class="prose">
<h1>Terms${dot}</h1>
<p class="lede">UniNote is a free app made by one person. Use it honestly, keep your own copies of anything important, and check what the AI tells you.</p>
<p class="date">Last changed ${UPDATED}. UniNote is run by ${decide(owner.operator, 'the name of the person responsible')}. Contact: ${contact(owner)}.</p>

<h2>Who can use it</h2>
<p>You must be 18 or over. By using UniNote you agree to these terms. If you do not agree, please do not use it.</p>

<h2>Your work stays yours</h2>
<p>You own what you put into UniNote. We claim no rights over it. When you make a shared link, you allow us to store that copy and show it to anyone who has the link until it runs out or you end it.</p>

<h2>What you agree to</h2>
<ul>
<li>Only add, record and share material you are allowed to. Lecture slides and past papers often belong to your university or lecturer.</li>
<li>Ask before recording a lecture. Your university may have rules, and so may the law where you are.</li>
<li>Follow your university’s rules on AI and academic honesty. You are responsible for the work you hand in.</li>
<li>Do not use UniNote to break the law, to harm others, or to try to get past its limits or security.</li>
</ul>

<h2>AI</h2>
<p>AI answers can be wrong or incomplete, even when they name a source. Check them before you rely on them, above all for dates, grades and anything about health, money or the law.</p>
<p>The built-in AI has a daily limit for each person and a daily total shared by everyone. Either can change or run out. If you add your own Gemini key, you agree to <a href="https://ai.google.dev/gemini-api/terms">Google’s terms</a> and any charges on that key are yours. If you add your own Claude key, Anthropic’s terms apply and it charges you for what you use.</p>

<h2>Shared links</h2>
<p>Anyone with a link can open what you shared. Links stop working after 90 days. There is a limit on how many can be made in a day, for each person and for everyone together. We do not check what people share, so be as careful with a shared copy as with anything else from a stranger.</p>
<p>We may remove a shared copy that breaks these terms or the law. To report one, write to the address at the top and include the link.</p>

<h2>Other services</h2>
<p>Google Drive, Google sign-in, Moodle and GitHub are run by others under their own terms. UniNote is not made or approved by them, or by any university.</p>

<h2>No promises</h2>
<p>UniNote is free and provided as it is. It may have faults, change, or stop. Deadlines and grades shown in the app are only as good as what was entered, so check them with your university. Keep your own copies of work you cannot afford to lose.</p>
<p>As far as the law allows, we are not responsible for losses from using UniNote, such as lost work, missed deadlines or marks. Nothing here removes rights you have by law that cannot be removed.</p>

<h2>Source code</h2>
<p>The code is on <a href="https://github.com/cashroy/uninote">GitHub</a> for anyone to read.</p>

<h2>Ending</h2>
<p>You can stop at any time. <a href="/privacy/">The privacy page</a> explains how to delete your data. We may delete shared copies, or turn off the built-in AI or sharing for everyone, to stop misuse.</p>

<h2>Changes and law</h2>
<p>If these terms change, the date at the top changes too. They follow the law of ${decide(owner.law, 'which country’s law applies')}, along with any consumer rights you have where you live.</p>
</article></div>`,
});
