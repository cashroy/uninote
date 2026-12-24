# Owner setup

Things only the account owner can do. Nothing here is needed until the milestone named.
Never put secrets in the repo or in a chat; enter them where the step says.

## Before milestone 2 can be tested with a real account: Google
1. At https://console.cloud.google.com create a project called `UniNote`. No billing needed.
2. Enable the **Google Drive API**.
3. Google Auth Platform: external app, name UniNote, scopes `openid`, `email`, `profile`, `drive.file`, `drive.appdata`.
   Add yourself as a test user.
4. Create a **Web application** client. Redirect addresses:
   `https://uninote.cashroy.uk/api/auth/callback` and `http://localhost:8787/api/auth/callback`.
5. Create a **Desktop app** client.
6. Put the values in `apps/worker/.dev.vars` and the desktop env file, using the example files milestone 2 adds.

While the Google app is in testing mode, only listed test users can sign in and sign-ins expire after about a week.
Publishing it is part of launch, and needs the live privacy page and domain.

## Before milestone 11: Cloudflare
`cashroy.uk` already uses Cloudflare name servers. Run `npx wrangler login`, then the launch session sets up the
Worker, its secrets and the `uninote.cashroy.uk` domain after you say go.

## After 5 January 2027: Moodle
Waikato's Moodle comes back online. Test Connect Moodle with your own login.

## Later, optional
Apple Developer account, to remove the Mac install warning and allow automatic Mac updates.
