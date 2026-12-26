# Going live

The steps to launch UniNote 2, in order. Written by milestone 11 on 26 December 2026. **None of them has been done.**

- **YES** means: the owner says yes to that one step, at that moment. A yes to one step is not a yes to the next.
- "Owner" steps need the owner's own sign-in. "Session" steps can be done by a Claude session after the yes.
- Commands are for PowerShell, in the project folder, on the branch `v2` until step 11 and on `main` after it.
- Passwords, secrets and codes go only where the step says. Never in a chat, and never in a file that git keeps.

The order matters. The website opens first, without computer apps, and says that they are not out yet. Google wants to see the
open website before it checks the app. Version 2 for computers comes last, because it is the only step that reaches people who
already use UniNote.

## At a glance

| | Step | Who | Seen by others |
|---|---|---|---|
| 1 | Read the pages, and decide | Owner | No |
| 2 | Google set-up | Owner | No |
| 3 | Sign in to Cloudflare, make the store for shared links | Owner, session. **YES** | No |
| 4 | Fill in `live.json`, and check everything | Session | IDs only, on GitHub |
| 5 | Upload without an address | Session. **YES** | No |
| 6 | Give Cloudflare its two secrets | Owner. **YES** | No |
| 7 | Open the website | Session. **YES** | **Everyone** |
| 8 | Try it on real devices | Owner | No |
| 9 | Prove the domain is yours | Owner. **YES** | A DNS record |
| 10 | Let everyone sign in with Google | Owner. **YES** | **Everyone** |
| 11 | Put `v2` in `main`, and send the old address on | Session. **YES** | **Everyone** |
| 12 | Build the computer apps | Owner, session. **YES** | Files, to people signed in to GitHub who look |
| 13 | Release as a pre-release | Session. **YES** | People who look on GitHub |
| 14 | Try the computer apps | Owner | No |
| 15 | Release to one in ten | Session. **YES** | **Everyone, and existing users** |
| 16 | Put the downloads on the website | Session. **YES** | **Everyone** |
| 17 | Release to all | Session. **YES**, twice | **Existing users** |

## Before the website

### 1. Read the pages, and decide (owner)

- Read the privacy and terms pages. In the project folder: `npm run dev -w @uninote/site`, then http://localhost:5184/privacy/ and
  http://localhost:5184/terms/. They are drafts. No lawyer has read them. If you change one, change `UPDATED` in
  `apps/site/src/layout.mjs`. Set it to the day of the launch in any case.
- Send a test message to the address on the pages from another account, and see that it arrives.
- Gemini and Claude are decided: both stay on, and each is tried once with a real key. See "Decisions" below.
- Turn on two-step sign-in for GitHub, Google and Cloudflare. Whoever gets into GitHub can send an update to every user.

### 2. Google set-up (owner)

Follow `plan/SETUP.md`, section 1. It ends with two IDs and two secrets in your password manager, and the app in **Testing**, with
your own account as a test user. Trying it on your computer (its steps 7 and 8) is the best test there is before anything is public.

Undo: delete the project in Google Cloud.

### 3. Sign in to Cloudflare, and make the store. **YES**

1. In the Cloudflare dashboard, look at **Workers & Pages** > **Plans**. **Workers Free** cannot cost money.
2. Owner, in a terminal. A browser opens for you to agree:

   ```powershell
   npx wrangler login
   ```
3. Session:

   ```powershell
   npx wrangler kv namespace create SHARES
   ```

It worked when the second one prints an `id` of 32 letters and numbers. Undo: `npx wrangler kv namespace delete --namespace-id <id>`.

### 4. Fill in `live.json`, and check everything (session)

In `apps/worker/live.json`: `sharesId` (step 3), and `googleClientId` and `googleDesktopClientId` (the two **IDs** from step 2).
These are not secrets: anyone can see them in the address when they sign in. **The two secrets never go in this file.** Set `ai` to
`false` to launch without the built-in AI. Commit it through a pull request into `v2`. Then:

```powershell
npm run live
```

It builds the public website, the app and the server, checks them, does Wrangler's dry run, and publishes nothing. It worked when
it ends with **Ready**. Otherwise it lists what is missing. `wrangler deploy` by hand is blocked on purpose.

## The website

### 5. Upload without an address. **YES** (session)

```powershell
npm run live -- --upload
```

Cloudflare now has the files and the server, but no address leads to them. Check: **Workers & Pages** lists `uninote`, and
https://uninote.cashroy.uk still does not open. If Cloudflare refuses the "rate limit" part on the free plan, stop and ask a
session: its page does not say which plans have it.

Undo: `npx wrangler delete uninote`.

### 6. Give Cloudflare its two secrets. **YES** (owner)

Each command asks for one value. Paste it there.

```powershell
npm run live -- --secret=GOOGLE_CLIENT_SECRET
```

That is the secret of the client "UniNote web". For the next one, make a new key, keep it in your password manager, and paste the
whole line, from `k1:` on. Do not use the one from your computer.

```powershell
node -e "console.log('k1:' + crypto.randomBytes(32).toString('base64'))"
```

```powershell
npm run live -- --secret=AUTH_KEYS
```

It worked when each says that the secret was uploaded. A wrong one can be given again the same way.

### 7. Open the website. **YES** (session)

```powershell
npm run live -- --open
```

**This is public.** Cloudflare makes the DNS record and the certificate for `uninote.cashroy.uk` by itself. It refuses when a secret
is missing. New certificates are listed publicly, so somebody may notice the address the same day. After a few minutes:

```powershell
npm run live:look
```

It looks at about 40 things from outside and must end with **All fine**. If only "http leads to https" is wrong, go to the Cloudflare
dashboard > `cashroy.uk` > **Rules** > **Redirect Rules**, use the template from HTTP to HTTPS, and limit it to the host name
`uninote.cashroy.uk`, so that your other sites are left alone. Then look in **Workers & Pages** > `uninote` > **Settings** that **Logs**
and **Traces** are off, and that Web Analytics is on. It counts
visits to the website and never to the app, and the privacy page says so.

Undo:
- **A bad new version:** `npx wrangler rollback --name uninote` goes back to the one before.
- **Take it off the internet:** `uninote` > **Settings** > **Domains & Routes**, and remove `uninote.cashroy.uk`. People who installed the
  app keep their notes and can go on offline. Put it back at the **same** address: notes belong to the address.
- **Only the AI, or only new shared links:** the variables `AI_OFF` or `SHARE_OFF` with the value `1`. They survive a new version.

**Do not tell people yet.** Until step 10 only your test users can sign in.

### 8. Try it on real devices (owner)

This is the first time that any of it meets the real thing. Use your test Google account and nothing important.

| On | Do this | It should |
|---|---|---|
| Computer | Open the website, **Privacy**, **Terms**, then the app. Add a paper, a note and a PDF | Look right, and open quickly |
| Computer | **Settings** > **Sign in with Google**. Leave both Drive boxes ticked | Say **Up to date**, and make a UniNote folder in your Drive |
| Computer | Ask one real question about the PDF. Then scan one photo of a page, and read one course outline | Answer with the page it came from. In Cloudflare, **AI** > **Workers AI** shows the neurons used |
| Computer | Share a note by link. Open it in a private window. End it, wait a minute, open it again | Open, then say there is nothing here |
| iPhone, Safari | Share > **Add to Home Screen**. Open it there, sign in | Show the paper, the note and the file |
| iPhone | Wait two minutes. Turn on flight mode, close the app fully, open it. Visit Today, Plan, Study and the note. Change the note. Flight mode off | Open every screen, and the change arrives on the computer |
| iPhone | Record two minutes with the screen locked for one of them | Keep all of it, or say clearly that it stopped |
| iPad with Pencil | Install it the same way. Write a page fast, rest your hand on it, rub out, zoom, undo. Write on a PDF | Follow the pen, ignore the hand, and look the same on the computer |
| Android, Chrome | Press **Install** on Today. Sign in, then flight mode as above | Get its own icon and work offline |
| Mac, Safari | Open the web app, sign in | Work as on Windows |
| Any | Paste a real Moodle calendar link, if you have one. Waikato's is back after 5 January 2027 | Fill in the dates |

Write down what goes wrong, and give it to a session before step 10. An iPad, iPhone or Mac you do not have can be a friend's. If
nobody tries one, leave the word **Beta** on handwriting, and say so in step 15.

## Everyone may sign in

### 9. Prove that the domain is yours. **YES** (owner)

https://search.google.com/search-console, with the same Google account as the UniNote project. Add a property of the kind **Domain**
for `cashroy.uk`. Google gives a TXT record. Add it in Cloudflare > `cashroy.uk` > **DNS**. It changes nothing else. Press **Verify**.

Undo: delete the TXT record.

### 10. Let everyone sign in with Google. **YES** (owner)

In Google Cloud, project UniNote, **Google Auth Platform**:

1. **Clients** > UniNote web: remove `http://localhost:8787/api/auth/callback`. Google does not want addresses that only a
   developer can reach in an app that is open to everyone.
2. **Branding**: home page `https://uninote.cashroy.uk/`, privacy `https://uninote.cashroy.uk/privacy/`, terms
   `https://uninote.cashroy.uk/terms/`, authorized domain `cashroy.uk`. Logo, if you want one:
   `packages/ui/brand` has the icon, and Google wants a square of 120 pixels. Ask for the check of the branding.
3. Google usually answers in minutes, or in 2 to 3 working days when a person looks. **An approval has to be published within 7
   days.**
4. **Audience** > **Publish app** > **Confirm**.

It worked when somebody who is **not** a test user can sign in, sees the name UniNote, and is still signed in after eight days. Our five
permissions are ones that Google does not call sensitive, so there should be no "unverified" warning and no limit of 100 people.

Undo: **Audience** > **Back to testing**. Google's help pages do not describe this button. Sign-ins of everyone else may end. Their notes stay on
their devices and in their Drive.

Now you can tell people about the web app.

## The old address, and `main`

### 11. Put `v2` in `main`. **YES** (session)

Until this step `main` still has version 1's release workflow: **any `v*` tag on it builds and uploads version 1.** That includes a tag that
GitHub makes for a release, if somebody forgets to say which commit. This step ends that danger, so it comes before any release.

```powershell
gh pr create --base main --head v2 --title "UniNote 2" --body "Version 2 becomes the main version."
```

```powershell
gh pr merge v2 --merge
```

**This is public.** Within a few minutes https://cashroy.github.io/uninote/ says that UniNote has moved and leads to the new address,
because GitHub shows the folder `docs` of `main` there. People who have version 1 notice nothing.

Check: that address, and that the Actions page lists **Build the desktop apps** and no longer **Release**.

Undo: `git revert -m 1 <the merge>` on a branch, then a pull request into `main`. That also brings version 1's workflow back, so do not
tag anything then.

## The apps for computers

Read `plan/MOVING.md` first. It says what happens to people who have version 1.

**Version 1.18.0 was never released.** It is in two drafts on GitHub, and the newest that people have is 1.17.1. Leave the drafts
alone and never press **Publish** on them: people on version 1 could then be offered 1.18.0 and not version 2.

### 12. Build them. **YES** (owner, then session)

1. Owner, once. Each asks for a value: the ID and then the secret of the client "UniNote desktop".

   ```powershell
   gh secret set GOOGLE_DESKTOP_CLIENT_ID
   ```

   ```powershell
   gh secret set GOOGLE_DESKTOP_CLIENT_SECRET
   ```
2. Session. This builds for Windows and Mac on GitHub's computers, with the speech models, and opens each app once:

   ```powershell
   gh workflow run release.yml --ref main
   ```
3. When both are green, with the number of the run from `gh run list --workflow release.yml`:

   ```powershell
   gh run download <run> -n uninote-windows -D release-files
   ```

   ```powershell
   gh run download <run> -n uninote-mac -D release-files
   ```

   ```powershell
   npm run release:check -- release-files
   ```

The last one must say that all files are here and agree. The workflow cannot publish: it may only read the repository. The files stay with
the run for 14 days, where anyone signed in to GitHub can find them. **The Mac build has never been tried.** If it fails, a session
fixes it, or version 2.0.0 goes out without a Mac file. The website then says "Not in version 2.0.0". That needs a `latest-mac.yml`
later, not now.

Undo: `gh run delete <run>`.

### 13. Release as a pre-release. **YES** (session)

First as a draft, which only you can see. `--target` is the commit that was built (`gh run view <run> --json headSha`). Never leave it out.

```powershell
gh release create v2.0.0 --draft --prerelease --target <commit> --title "UniNote 2.0.0" --notes-file plan/release-notes.md (Get-ChildItem release-files -File).FullName
```

Or let GitHub do it, without downloading and uploading 750 MB. It checks the files first, and cannot publish:

```powershell
gh workflow run draft.yml -f run=<run>
```

Look at it on GitHub: the files that `plan/MOVING.md` lists under "The files of a release". Then:

```powershell
gh release edit v2.0.0 --draft=false --prerelease
```

**This is public, but quiet.** Version 1 does not look at pre-releases, and neither do the websites. Check that
https://github.com/cashroy/uninote/releases/latest still leads to 1.17.1.

Undo: `gh release delete v2.0.0 --cleanup-tag`.

### 14. Try the computer apps (owner)

**Your own version 1 first.** Installing version 2 replaces the program UniNote 1.17.1 on your computer. It does not change your library, but
have a copy anyway. Close UniNote, then:

```powershell
Copy-Item "$env:APPDATA\UniNote" "$env:USERPROFILE\Documents\UniNote 1 copy" -Recurse
```

| On | Do this | It should |
|---|---|---|
| Windows | Download the installer from the pre-release and run it. **More info** > **Run anyway** | Open version 2, and offer your old library |
| Windows | **Bring it over**, then read the list at the end. Open ten files and notes you know | Have everything. The list names what could not come |
| Windows | Sign in with Google, ask the built-in AI, share a note | Work, although it was only tried with a pretend Google |
| Windows | Record five minutes, and make the transcript | Work without a download |
| Windows, another computer | Run the portable copy | Open, and say when there is a new version |
| Mac with Apple's chip, and an Intel one if you can | Open the dmg, drag, open. **Privacy & Security** > **Open Anyway** | Open. If it says "damaged", stop: the website's answer about warnings is then wrong, and a session has to fix it |
| Mac | Old library, sign in, record | As on Windows |

Use it for some days. If something needs fixing: `node tools/version.mjs 2.0.1`, a pull request, and steps 12 to 14 again with 2.0.1.

### 15. Release to one in ten. **YES** (session)

First the feed, while it is still a pre-release. The line goes at the end of `latest.yml`:

```powershell
Add-Content release-files/latest.yml "stagingPercentage: 10" -Encoding ascii
```

```powershell
npm run release:check -- release-files
```

```powershell
gh release upload v2.0.0 release-files/latest.yml --clobber
```

Then, and not before:

```powershell
gh release edit v2.0.0 --prerelease=false --latest
```

**This reaches people who have version 1.** On Windows, one in ten fetch version 2 quietly and have it the next time they start. The
library of version 1 is not touched. Mac and portable copies of version 1 do nothing by themselves.

Check: https://github.com/cashroy/uninote/releases/latest leads to 2.0.0.

Undo, gentle: put `stagingPercentage: 0` in `latest.yml` and upload it again. Nobody new is moved, and downloads go on working.
Undo, full: `gh release edit v2.0.0 --prerelease`, then step 16 again, which takes the downloads off the website. Whoever has version 2
already keeps it, and needs a higher version with the fix.

### 16. Put the downloads on the website. **YES** (session)

```powershell
npm run release -w @uninote/site
```

It writes `apps/site/release.json`. Commit it through a pull request into `main`. Then:

```powershell
npm run live -- --open
```

```powershell
npm run live:look
```

It refuses to go out with a link that cannot be downloaded. Check by pressing each download button.

Undo: `npx wrangler rollback --name uninote`.

### 17. Release to all. **YES**, for each (session)

After about a week without trouble, change the 10 in `latest.yml` to 50 and upload it as in step 15. After another week, 100.

## Afterwards

- **A new version of the web app:** a pull request into `main`, then `npm run live`, then `npm run live -- --open` with a yes. People see
  "A new version of UniNote is ready".
- **A new version for computers:** `node tools/version.mjs 2.0.1`, then steps 12 to 16.
- **Every month at first:** the neurons and KV writes in Cloudflare, the inbox of the contact address, and the terms below.

## Decisions for the owner

**Gemini with the student's own key. Decided on 26 December 2026: it stays on.** Google's terms say that the API is for professional or
business purposes and not for consumer use, and say nothing about people who bring their own key. The owner knows this and chose to
keep it. Before launch it is tried once with a real key, which the owner makes and pastes into the app. To turn it off later, set
`GEMINI_OFFERED` to `false` and take Gemini out of the website, the privacy page and the terms.

**Claude with the student's own key, on computers. Decided on 26 December 2026: it stays on, after one real try.** Anthropic allows apps
to use a key that the student made, it is off until they add one, and it costs you nothing. It has only been tried with a pretend
server. The owner tries it with a real key before step 13. If that does not happen, set `CLAUDE_OFFERED` to `false` for 2.0.0.

**Workers Free or Paid. Recommendation: Free.** Reaching a limit then gives an error and never a bill.

## The rules, read on 26 December 2026

| | What it says now | Changed for us |
|---|---|---|
| [Google, who can sign in](https://support.google.com/cloud/answer/15549945) | In Testing: 100 test users, and sign-ins end after 7 days. The page has no date | No |
| [Google Drive permissions](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) | `drive.file` and `drive.appdata` are not sensitive. So [no full verification](https://support.google.com/cloud/answer/13463073) | No |
| [Google, the check of the name](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification) | Needed for the name and logo to show. An approval has to be published within 7 days | **New to our plan** |
| [Google's policies](https://developers.google.com/identity/protocols/oauth2/production-readiness/policy-compliance) | No addresses for developers only in a published client, and separate projects for testing and for real | **New to our plan:** step 10 removes `localhost`. For testing after that, make a second project |
| [Google clients](https://support.google.com/cloud/answer/15549257) | Secrets are shown once. A client that is not used for six months is deleted, after an email | No |
| [Gemini terms](https://ai.google.dev/gemini-api/terms) | Effective 23 March 2026. 18 and over, not for consumer use, only paid use in the UK, EEA and Switzerland, free use may be read by people | No. The pages moved to `aistudio.google.com/docs` |
| [Gemini keys](https://aistudio.google.com/docs/api-key) | New keys are "auth keys" since 28 May 2026, and keys without any restriction are refused. A new key can take a minute to work | **Yes.** UniNote takes any kind of key, but has not been tried with a real one |
| [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) (22 December 2026) | Free: 100,000 requests a day, 10 ms each, 20,000 files of up to 25 MB. Files are free and do not count | No |
| [KV limits](https://developers.cloudflare.com/kv/platform/limits/) (30 October 2026) | Free: 1,000 writes, 1,000 deletes and 100,000 reads a day, 1 GB | No |
| [Workers AI prices](https://developers.cloudflare.com/workers-ai/platform/pricing/) (23 December 2026) | 10,000 neurons a day free. On Free, more gives an error. Our model costs what the code counts, and is not being retired | No |
| [Workers AI and data](https://developers.cloudflare.com/workers-ai/platform/data-usage/) (16 October 2026) | Not used for training, and not kept after the answer | No |
| [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) (23 December 2026) | Free with SQLite, which we use: 100,000 written rows a day | Past that, counting stops until midnight UTC, and with it the AI and new links |
| [Workers logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) (22 December 2026) | **On by default for new Workers** | Ours turns them off, and `npm run live` refuses otherwise |
| [Wrangler](https://developers.cloudflare.com/workers/wrangler/configuration/) (22 December 2026) | Makes a KV store by itself when the `id` is missing, and removes variables that were set in the dashboard | **New to our plan:** `npm run live` prevents both |
| [Rate limits](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) (12 November 2026) | Does not say whether the free plan has them | **Not certain:** step 5 will show it |

## What was tried, and what was not

Tried on one Windows computer, on 26 December 2026, with invented data:

- The public website, the app and the server together in Cloudflare's own runtime on this computer: `live:look`, working offline, being
  installable, and going from one build to the next with notes kept. Wrangler's dry run.
- `npm run live` with made-up values and a pretend Wrangler, in a copy of the project: `--upload` gives no address, `--open` stops while a
  secret is missing, and both stop when something is not committed or not filled in.
- The real installer and portable copy were built with the speech models. The portable and unpacked apps were opened with folders of
  their own and brought over a made-up version 1 library. The real installer was **not** run, because it would replace the owner's UniNote.
- With trial copies, which have another name and id: install, restart, update, remove. **Version 1.17.1**, the one people have, updated itself
  to version 2 from a feed with a `stagingPercentage` line. Version 1.17.1 was put back over version 2, and opened its library.

Not tried: anything on Cloudflare, Google or GitHub itself, `release.yml`, any Mac, iPhone, iPad, Pencil or Android phone, a real AI, a
real Moodle.
