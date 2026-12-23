<img src="docs/img/hero.jpg" alt="A kid and a robot surrounded by games and gadgets" width="840">

# Jacked Kids

Make a game or an app together in **Codex, Grok Build, Google Antigravity or Claude Code**. Start with a playable star-catching game and a checklist. Try saying “Make the stars into tacos” or “Build a countdown to movie night.”

The buddy should build the whole thing, test it and show it to you. The first build is for playing. When you ask for an upgrade, the buddy might ask a quick Brain Boost like “Should the score remember just this turn or our best turn ever?” You can always say **skip**. Try “change it back” to undo an edit or “show my creations” to see everything.

[Listen to the kids’ introduction](docs/audio/listen.html) · [Family setup and downloads](https://jackneil.github.io/claude-jacked-kids/) · [User stories and acceptance checks](docs/family-plan.html)

## Set up the desktop app

1. A grown-up can download a published installer from [GitHub Releases](https://github.com/jackneil/claude-jacked-kids/releases). On Windows x64, run `Jacked-Kids-Setup.exe`. On a Mac with Apple silicon, open `Jacked-Kids-Mac.dmg` and drag Jacked Kids to Applications. If there is no published installer yet, use the source instructions below. The desktop app includes its runtime.
2. Open **Jacked Kids**. Choose **Create a project**, name a new folder and keep it outside work folders and other children's projects. Give each child their own folder. **Open a folder** can also register an existing Jacked Kids project or initialize an empty folder.
3. Select **Open creations** for offline play. To build together, install and sign into one of the four command-line assistants below. Refresh the dashboard, choose a detected assistant and review folder trust with your child. Accounts and subscriptions are separate. Follow the provider’s age rules. Have an adult operate the assistant for younger children.
4. Pick a project from the menu to see its Brain Wall, adjust learning checks or toggle **Building buddy**. The dashboard displays concepts and points from the local Player Card. Use Refresh after a build. It does not need chat logs or account passwords.

Closing the window leaves the app in the Windows tray or Mac menu bar. Use the robot icon to reopen it, open creations, switch the selected buddy on or off, or quit. **Off** takes effect in fresh chats for that project only. Existing conversations keep their instructions. Quitting the app leaves project settings in place.

The installed app checks GitHub for updates at startup and every 12 hours. Clear **Download updates automatically** to opt out of future checks. Use **Check for updates** for a manual check and **Install and restart** to apply a downloaded version. Windows updates require a verified publisher signature. Mac updates require a signed application. Update checks do not upload project contents.

To uninstall, first turn off the buddy in each project you want to deactivate. Quit from the tray or menu bar, then remove Jacked Kids in Windows Settings or move the Mac app to Trash. Keep your project folders. Local app preferences and the list of folders are saved in the Jacked Kids application data folder. The older global Claude plugin is managed separately.

## Accounts and usage

Choose **Open accounts** in the dashboard, or **Accounts and usage** in the tray or menu bar, to see how much of each subscription is left and to switch accounts. This part is for grown-ups. It is powered by [Jacked](https://github.com/jackneil/claude-jacked), a separate app from the same maker. If Jacked is already on the computer, Jacked Kids uses it. If not, on a Mac with Apple silicon, **Set up accounts** downloads Jacked once, about 130 MB, and checks its publisher signature before running it. On Windows, install [Jacked](https://github.com/jackneil/claude-jacked/releases) first, then choose **Open accounts**.

Account sign-ins stay on this computer. Jacked looks after them, and Jacked Kids does not read them. The downloaded Mac copy runs only while Jacked Kids is open, follows your **Download updates automatically** choice and is kept in the `engine` folder of the Jacked Kids application data folder.

## Set up from source without the desktop app

1. Use a computer with [Node.js](https://nodejs.org/) 22 or newer and a coding assistant you are allowed to use. Follow the provider’s age, account and supervision requirements. For younger kids, have an adult operate the assistant and let the kid direct the project.
2. Download and extract this repository or clone it. Open Terminal or PowerShell in the extracted folder, where you see `jacked-kids.cjs`. Keep this copy for managing the project.
3. Run the following command. It creates a separate **My-Creations** folder next to this one. Choose a new name for each child. Setup refuses to overwrite a nonempty folder.

```sh
node jacked-kids.cjs on ../My-Creations
```

4. Open **My-Creations** itself in your assistant. Review the folder and any workspace trust prompts yourself. Keep normal approvals on. Start a fresh chat and say **“Hi buddy!”** Expect a short choice between a game and an app. If that fails, ask it to read `AGENTS.md` in this folder before continuing. You can type or use your computer’s dictation.
5. Double-click `index.html` in My-Creations to play offline. For live preview, run `node dev-server.js` **inside My-Creations**, then open the printed address. Stop the preview with Ctrl+C. Use the same browser, profile and address each time for saved scores and lists. Returning families who used `http://localhost:8123` should reopen that exact address. A different hostname has separate browser storage. Use separate browser profiles for privacy between siblings.

| Assistant | Where to start | Check if the buddy is missing |
| --- | --- | --- |
| Codex | Open the folder in the app or run `codex` there | Check [project instructions](https://developers.openai.com/codex/guides/agents-md/) and whether an override file takes precedence. |
| Grok Build | Run `grok` in the folder | Run `grok inspect --json`. Check project trust and look for this folder’s AGENTS.md under projectInstructions. Untrusted folders can skip it. |
| Google Antigravity | Open the project or run `agy` there | Look for AGENTS.md in [workspace rules](https://antigravity.google/docs/rules/). |
| Claude Code | Run `claude` in the folder | Check `/memory`. [CLAUDE.md imports](https://code.claude.com/docs/en/memory) the same AGENTS.md. No plugin is needed. |

## Turn it off, check it or bring it back

Close the old chat first. From the **installer folder** run whichever command you need.

```sh
node jacked-kids.cjs off ../My-Creations
node jacked-kids.cjs status ../My-Creations
node jacked-kids.cjs on ../My-Creations
```

**Off** removes the two generated instruction files. Games, apps, the private recipe library, learning history and browser saves stay put. Open a new chat to pick up a change. **Status** checks the project files only. It cannot clear an existing conversation, stop a preview or disable a separately installed plugin. Working in a different folder outside this arcade is enough for everyday adult use.

The installer tracks its files by hash. If you edited an instruction file, move that file somewhere safe outside the project and retry. Re-enabling after an upgrade adopts the new project rules and keeps the local recipe library. Never use a project from someone you do not trust.

### Coming from the older Claude plugin

The former “magic words” could turn the buddy on everywhere. To undo those settings, run `claude plugin disable claude-jacked-kids@claude-jacked-kids` or disable it in `/plugin`. Back up `~/.claude/CLAUDE.md` and remove only the block between `<!-- jacked-kids:global:begin -->` and `<!-- jacked-kids:global:end -->`, including both markers. Review `model` and `permissions.defaultMode` in `~/.claude/settings.json` if the old setup changed them. Restore your previous choices. Restart Claude Code.

Older arcade folders can also have a buddy block in their own CLAUDE.md between `jacked-kids:begin` and `jacked-kids:end`. Back that file up before removing the block. Keep your creations. The new installer leaves legacy folders and global settings alone.

## Learning and privacy

- Ask the buddy to show the Brain Wall. Earned concepts give 10 Brain Points each. Grown-ups can choose **off**, **light**, **normal** or **strict** for learning checks. Setting checks to off leaves the building buddy on.
- The private Player Card in `.jacked-kids/player-card.json` can include a nickname, age, interests and learned concepts. Skip personal questions if you prefer. Keep the whole project private, including `assets/brain-wall.js`, app data and configuration. Keep sensitive information out of prompts. AI providers may receive prompts and file contents even when a game runs offline.
- These are instructions for an AI assistant. They cannot enforce parental controls or verify who is typing. Supervise use, consider a separate restricted computer account, and keep credentials and private work out of reach. Project mode tells the buddy to leave publishing to a grown-up in a separate session. Never upload the raw project folder.

## How it works

The original Claude plugin stays under `plugins/claude-jacked-kids` for compatibility. Project mode combines the same buddy persona with `project-mode.md` and copies the ten recipes, concept cards, references and templates into `.jacked-kids-kit/guide`. The assistant reads these files directly. No global skills, plugins, model changes or approval changes are required.

Run `node --test` from the installer folder. For a hands-on check in each assistant, ask for a game, a new app, an upgrade, “skip”, an undo and a request to publish. Confirm the result is playable, the initial build has no quiz, skipping still builds the upgrade, undo preserves saved data and publishing stays with the grown-up. Turn off and start a fresh chat to check that the project persona is gone.

## Build and verify the desktop app

Use Node.js 24 and npm. Run these commands from the repository root.

```sh
npm ci --ignore-scripts
node node_modules/electron/install.js
npm test
npm run smoke
npm start
```

The desktop smoke check uses a temporary Electron profile and simulated folder choices. To package a local test installer, use `npm run build:win` on Windows or `npm run build:mac` on Apple silicon. Outputs go into `dist/`. Local builds can be unsigned. Keep them for testing only.

Account and credential code belongs in Jacked, not here: `desktop/accounts.cjs` only finds, downloads and starts it, and the tests and smoke check use a pretend one. `npm run engine-check` is the check with the real one: on a Mac with Apple silicon it presses Set up accounts in the app, which downloads the published Jacked into a temporary folder, lets `codesign` judge it and starts it, then reads the real dashboard in the accounts window. A manual run of the desktop workflow on a branch runs it on a clean Mac and keeps a screenshot.

The desktop workflow builds both platforms on pull requests and manual runs. Manually dispatching the workflow on a version tag matching package.json, such as `v1.1.0`, requires signing credentials and prepares a GitHub release draft with installers, a Mac updater ZIP, block maps, SHA-256 checksums and updater metadata. A tagged run releases the Mac build alone, and never an unsigned Windows installer, until the repository variable `WINDOWS_SIGNING` is set to `true`. Set it together with the GitHub secrets `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD` for Windows. Confirm the certificate matches the configured publisher, JackMD LLC. For Mac use `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID`. Review the signed installers on clean systems before publishing.

Until those Mac secrets exist, build the Mac release on the Mac that holds the Developer ID key: `APPLE_KEYCHAIN_PROFILE=<notarytool profile> bash scripts/release-mac-local.sh <source.tar.gz> <version> <empty output folder>`, with the source from `git archive` of the merged commit. It builds, signs and notarizes the app and the disk image, checks that an installed copy will accept the update, and writes the five release files. Over SSH the keychain is closed, so start it through `packaging/macos/run_in_desktop_session.sh` from the Jacked repository. Upload the files to a draft release, compare them with `SHA256SUMS.txt`, then publish. `bash scripts/check-release-mac.sh` installs and starts the published download, and a manual run of the desktop workflow on a branch does that on a clean Mac. The family site only shows a download button for an uploaded asset on the latest stable release.
