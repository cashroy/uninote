# Moving people from version 1 to version 2

Written by milestone 9, and checked against the code by milestone 11. The steps for the day itself are in `plan/LAUNCH.md`.
Nothing here has been published.

**The newest version 1 that people have is 1.17.1.** Version 1.18.0 was built, but is only in two drafts on GitHub that were never
published. Leave them unpublished.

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

Importing only reads. So whoever does not like version 2 can install 1.17.1 again, from its page on GitHub, and find everything as it
was. Anything they did in version 2 is not in there, and stays in `UniNote 2`. **But an installed 1.17.1 looks for updates each time it
starts, and would fetch version 2 again.** Tell them to use the portable copy, `UniNote-Portable-1.17.1.exe`. It uses the same library
and never updates itself. Removing either version leaves both libraries where they are.

## What does not come over

Google and GitHub sign-ins, AI keys, linked calendars, the published site and the knowledge graph. The import says so before it
starts, and ends with a list of every file that could not be brought over.

## The files of a release

Version 1, the old website, the new website and the updater all find these by name. `npm run release:check` looks at them.

| File | For |
|---|---|
| `UniNote-Setup-2.0.0.exe`, and the same with `.blockmap` | Windows, and updates from version 1 |
| `UniNote-Portable-2.0.0.exe` | Windows, without installing |
| `latest.yml` | Tells installed Windows copies, version 1 too, what the newest version is |
| `UniNote-2.0.0-universal.dmg`, and the same with `.blockmap` | Mac |
| `latest-mac.yml` | Tells Mac copies of version 2 that there is a newer one |

## What decides who is moved

- Version 1 asks GitHub for the newest release that is neither a draft nor a pre-release. A pre-release moves nobody.
- `stagingPercentage: 10` in `latest.yml` lets one in ten installed Windows copies through. Each copy draws a number once and keeps it, so
  raising the figure only adds people. `0` moves nobody new. It does not hold back people who download by hand.
- From the moment version 2 is the newest release, the buttons on version 1's website give version 2 too.
- Marking the release as a pre-release again stops everything. Those who were moved need a **higher** version, such as 2.0.1, because the
  updater never goes back.
- Keep version 1.17.1 on its own release page for good, and publish no other version 1 after version 2.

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
- `apps/desktop/e2e/moving.mjs`: version 1.17.1 with a made-up library updates itself to version 2, which finds it and brings it over. The
  library of version 1 is the same afterwards, file by file. The feed had `stagingPercentage: 100` in it.
- By hand: 1.17.1 put back over version 2 opens its library, and what version 2 kept is still there.
- `apps/desktop/e2e/packaged.mjs`: the app and the portable copy with the real id, opened without installing.
- **Not tried:** a real release on GitHub, a `stagingPercentage` that leaves people out, and anything on a Mac.
