# Moving people from version 1 to version 2

Written by milestone 9. The owner approves the steps at launch (milestone 11). Nothing here has been published.

## What happens to someone who has version 1

| They have | What they see |
|---|---|
| Installed on Windows | Version 1 finds version 2 by itself, fetches it quietly, and it goes in when they close the app. The next start is version 2, and the first thing on it is "Your old library is on this computer" |
| The portable Windows copy | Nothing by itself. They download version 2. It finds the same library, because the portable copy kept it in the same place |
| A Mac | Nothing by itself: version 1 never updated itself there. They download version 2, and it finds the library |
| Only a backup | **Choose a folder**, and pick the one with `library.json` in it. An online backup has to be downloaded first |

This works because version 2 keeps version 1's app id (`com.choco.uninote`), name and installer names. To Windows it is
the same program, one version further. **Do not change those.**

Their data does not move. Version 1 keeps its library in `UniNote`, and version 2 has its own folder, `UniNote 2`:

| | Windows | Mac |
|---|---|---|
| Version 1 | `%APPDATA%\UniNote` | `~/Library/Application Support/UniNote` |
| Version 2 | `%APPDATA%\UniNote 2` | `~/Library/Application Support/UniNote 2` |
| `npm run dev:desktop` | `%APPDATA%\UniNote 2 Dev` | the same name |
| Trial installers | `%APPDATA%\UniNote Trial` | the same name |

Importing only reads. So whoever does not like version 2 can install 1.18 again and find everything as it was.
Anything they did in version 2 is not in there.

## What does not come over

Google and GitHub sign-ins, AI keys, linked calendars, the published site and the knowledge graph. The import says so before it
starts, and ends with a list of every file that could not be brought over.

## Launch, step by step

Each of these needs the owner's yes.

1. Everything in `plan/SETUP.md` part 2 is done, and a real sign-in, a real AI question and a real import were tried.
2. `npm run models`, `npm run build`, then `npm run package`. On Windows this makes the installer, the portable copy and
   `latest.yml`. It cannot publish.
3. Make the release on GitHub as a **pre-release**. Version 1 does not look at those, so nobody is moved yet. Download it on a few
   computers and use it for some days.
4. In `latest.yml`, add `stagingPercentage: 10` and take the pre-release mark off. One in ten people who use version 1
   are moved. Raise it to 50 and then 100 over a week or two.
5. If something is wrong: mark the release as a pre-release again. Nobody new is moved. Those who were moved need a
   **higher** version, such as 2.0.1, because the updater never goes back.
6. Keep the 1.18 installer on its own release page for good.

Only the newest release that is not a pre-release counts, so do not publish another version 1 after version 2.

## Updates inside version 2

- Windows: it looks 30 seconds after starting and every four hours, fetches in the background, checks it against the
  SHA-512 in `latest.yml`, and says so in a bar. It goes in when the app is closed, or when they press **Restart now**. It never
  closes the app by itself, and will not restart during a recording or an import.
- The installer is not signed, so Windows shows a warning to people who download it. Updates do not show it. The checksum
  proves that an update is the file we published. It does not protect against somebody who can publish to our releases,
  so keep two-factor sign-in on for GitHub.
- Mac: Electron's own updater [only works for signed apps](https://www.electronjs.org/docs/latest/api/auto-updater).
  So the Mac app only looks, says which version is out, and opens the website. The same goes for the portable copy.
  `latest-mac.yml` has to be on the release for this. An Apple Developer account would change it.

## How it was tried

With copies that have another name, id and folder, and a pretend update server on the same computer. Never with the real id: that
would replace the UniNote that is installed. See `apps/desktop/README.md`.

- `apps/desktop/e2e/installed.mjs`: install, save, restart, update, remove. The library stays each time.
- `apps/desktop/e2e/moving.mjs`: version 1.18 with a made-up library updates itself to version 2, which finds it.
- **Not tried:** a real release on GitHub, `stagingPercentage`, the portable copy, and anything on a Mac.
