# Owner setup

Things only the account owner can do. Nothing here is needed until the milestone named. The order for the launch, and what to do on
the day, is in `plan/LAUNCH.md`.
Never put secrets in the repo or in a chat; enter them where the step says.

## 1. Before sync can be tested with a real account: Google

About half an hour, free, and no billing or card is needed. Checked against Google's documentation in December 2026;
Google renames buttons now and then, so look for the closest match. Use the Google account that should own UniNote.

**Step 1. Make the project.** Open https://console.cloud.google.com. In the project picker at the top choose
**New project**, name it `UniNote`, press **Create**, and then make sure `UniNote` is the project shown at the top.
If Google asks you to turn on 2-step verification or accept its terms, do that first.

**Step 2. Turn on Google Drive.** Menu (three lines) > **APIs & Services** > **Library**. Search for
`Google Drive API`, open it and press **Enable**. Do this before step 4, or the Drive permissions are not listed there.

**Step 3. Describe the app.** Menu > **Google Auth Platform** > **Branding** > **Get started**.
1. App name: `UniNote`. User support email: yours. Students see both. **Next**.
2. Audience: **External**. **Next**.
3. Contact information: your email, where Google writes to you. **Next**.
4. Agree to the user data policy, **Continue**, then **Create**.

**Step 4. Choose who can sign in, and what UniNote may ask for.**
1. **Audience** > **Test users** > **Add users**. Add every Google account you will test with, including your own, and
   press **Save**. Only these can sign in for now. There is room for 100. Leave the publishing status on **Testing**.
2. **Data Access** > **Add or remove scopes**. Tick these five, then **Update** and **Save**. If one is not in the
   list, paste it under **Manually add scopes**:

   ```
   openid
   https://www.googleapis.com/auth/userinfo.email
   https://www.googleapis.com/auth/userinfo.profile
   https://www.googleapis.com/auth/drive.file
   https://www.googleapis.com/auth/drive.appdata
   ```

   Do not add any other Drive permission. The others would let UniNote see the rest of a student's Drive, and need a
   security review before launch.

**Step 5. Make the client for the website.** **Clients** > **Create client**.
1. Application type: **Web application**. Name: `UniNote web`.
2. Under **Authorized redirect URIs** (not "JavaScript origins") press **Add URI** and add both, exactly:

   ```
   https://uninote.cashroy.uk/api/auth/callback
   http://localhost:8787/api/auth/callback
   ```
3. **Create**. Copy the **Client ID** and the **Client secret** to a password manager **now**: Google shows the secret
   only this once. If you lose it, open the client and add a new secret.

**Step 6. Make the client for the Mac and Windows app.** **Clients** > **Create client** > Application type:
**Desktop app**. Name: `UniNote desktop`. **Create**, and copy its ID and secret as well. It needs no addresses.

**Step 7. Put the values on this computer.** In the project folder:
1. Copy `apps/worker/.dev.vars.example` to `apps/worker/.dev.vars`, and fill in the ID and secret from step 5.
2. Make the key that encrypts the sign-in cookie, and put the whole line it prints, from `k1:` on, after `AUTH_KEYS=`:

   ```
   node -e "console.log('k1:' + crypto.randomBytes(32).toString('base64'))"
   ```
3. Copy `apps/desktop/.env.example` to `apps/desktop/.env`, and fill in the ID and secret from step 6.

Git ignores both files. Never send them to anyone or paste them in a chat. The live website gets its own `AUTH_KEYS`
at launch: do not reuse this one.

**Step 8. Try it.** Changes at Google can take from five minutes to a few hours to work.
1. `npm run dev:worker`, then open http://localhost:8787/app/ and go to Settings > **Sign in with Google**.
2. Google warns that it has not verified the app. That is expected while testing: press **Continue**. Then leave the
   two Google Drive boxes ticked.
3. Settings should say **Up to date**. Add a file, and a `UniNote` folder should appear in your Google Drive.
4. `npm run dev:desktop`, sign in with the same account, and your papers should appear there too.

| If you see | Then |
|---|---|
| `redirect_uri_mismatch` | The address in step 5 is not exactly right, or has not taken effect yet |
| `access_denied`, or "has not completed the verification process" | That account is not in the test users from step 4 |
| "Sign-in is not set up in this version" | A value from step 7 is missing. Restart the command after changing a file |
| "UniNote needs the Google Drive boxes ticked" | Sign in again and leave them ticked |
| Sync says Google Drive is not working, straight after setup | Step 2 was missed, or has not taken effect yet |

**While the app is in testing mode, every sign-in ends after seven days** and UniNote asks to sign in again. Nothing is
lost. Publishing the app ends that: see `plan/LAUNCH.md`, step 10. It needs the live privacy page and domain, and the `localhost` address
from step 5 has to go first. To go on testing on this computer after that, make a second project at Google, such as `UniNote test`,
and use its clients in the two files of step 7. The website and the desktop app must always share one project: a file made
through one project cannot be seen by another.
Google deletes clients that nobody has used for six months. It emails you a month before, and they can be brought back
for 30 days after.

## 2. Before milestone 11: Cloudflare
`cashroy.uk` already uses Cloudflare name servers. Signing in, the store for shared links, the secrets and the address are steps 3 to 7
of `plan/LAUNCH.md`. Never run `wrangler deploy` yourself: `npm run live` checks everything first.

**The free AI.** It uses Cloudflare Workers AI, which gives your account 10,000 "neurons" a day for free, shared by
everyone who uses UniNote. It is off until launch.
1. **Stay on the Workers Free plan if you can.** There, going past the free amount only gives an error. On Workers Paid it
   would cost money. UniNote stops itself at 9,000 a day on either plan, but that only counts UniNote: anything else on the
   account that uses Workers AI comes out of the same 10,000.
2. It is on when `ai` is `true` in `apps/worker/live.json`, for the live website only. Do not add it to `wrangler.jsonc` to try it on
   your computer: even a local test then uses the real free amount.
3. Before you tell people about the website, ask one question, scan one page and read one outline. No real model has been tried yet.
4. To turn it off for everyone at any time: Cloudflare dashboard > the `uninote` Worker > **Settings** > **Variables**, add
   `AI_OFF` with the value `1`. It stays when a new version goes out. `AI_PERSON_DAILY` (400) and `AI_TOTAL_DAILY` (9000) change the limits the same way.

**Sharing by link.** The copies are kept in Cloudflare KV, which is free for 1,000 writes a day and 1 GB. It is off until this is
done.
1. The launch session runs `npx wrangler kv namespace create SHARES` and puts the `id` it prints in `apps/worker/live.json`, as
   `sharesId`.
2. To stop new links at any time: add the variable `SHARE_OFF` with the value `1`, as for `AI_OFF` above. Links that exist
   go on working until they end.
3. **When someone reports a copy.** Ask for the whole link. In the project folder run `node tools/share-key.mjs "<the link>"`. It
   prints two commands: one to look at the copy and one to delete it. It cannot tell who made it, and neither can anyone else.
4. Leave **Logs** and **Traces** off for the `uninote` Worker in the dashboard. Cloudflare turns logs on for new Workers, and our settings
   turn them off. They would record Moodle links and when people open what.

**Who people write to.** Done: `apps/site/owner.json` has the operator, the public address and the country whose law applies. Keep the
address working. It is on the privacy and terms pages and on every shared copy, and it is where people report one.

**Speech models for transcripts.** They are not in the repository. Before each release build of the website or the desktop
app, run `npm run models` once in that folder. `npm run live` and the build on GitHub do it by themselves. It downloads 140 MB from the official pages, checks it, and puts it where
the build picks it up. Without it the app works, and says that this copy cannot make transcripts. It adds 140 MB to the
desktop installer. On the website it is served like any other file, which Cloudflare does not charge for.

**The free AI in the desktop app.** The Mac and Windows app proves who is asking with Google's sign-in, so the Worker has to know
its client. Put the desktop client's **ID** (step 6, not the secret) in `apps/worker/live.json` as `googleDesktopClientId`.
Without it the free AI and sharing work on the website only, so `npm run live` asks for it. It was only tried with a pretend Google, so try it once for real.

**Decide about Claude.** The desktop app lets students add their own Claude key, which costs them money for each request. A
Claude subscription cannot be used: Anthropic does not allow that for other apps. If you would rather not offer it, ask any
session to set `CLAUDE_OFFERED` to `false`. You need no key yourself.

**Moving people from version 1.** Read `plan/MOVING.md`. The steps are in `plan/LAUNCH.md`, and each needs your yes.

**Decide about Gemini.** Students over 18 can add their own Gemini key. Google's terms say its API is "for professional or
business purposes, not for consumer use", and do not say if this is fine. Read https://ai.google.dev/gemini-api/terms and
decide before launch. `plan/LAUNCH.md` has a recommendation, under "Decisions for the owner". If you would rather not, ask any session to
set `GEMINI_OFFERED` to `false`, and to take Gemini out of the website, the privacy page and the terms. You never need a
Gemini key of your own, and must never put one in UniNote's code.

## 3. After 5 January 2027: Moodle
Waikato's Moodle comes back online. Test Connect Moodle with your own login, in the desktop app under Settings > This
computer. Ask the university's IT desk first whether an app may fetch your course files for you. Until both are done it
stays marked Beta.

## 4. Later, optional
Apple Developer account, to remove the Mac install warning and allow automatic Mac updates.
