<img src="docs/img/hero.jpg" alt="A kid and a robot surrounded by games and gadgets" width="840">

# Jacked Kids

Make a game or an app together in **Codex, Grok Build, Google Antigravity or Claude Code**. Start with a playable star-catching game and a checklist. Try saying “Make the stars into tacos” or “Build a countdown to movie night.”

The buddy should build the whole thing, test it and show it to you. The first build is for playing. When you ask for an upgrade, the buddy might ask a quick Brain Boost like “Should the score remember just this turn or our best turn ever?” You can always say **skip**. Try “change it back” to undo an edit or “show my creations” to see everything.

[Listen to the kids’ introduction](https://jackneil.github.io/claude-jacked-kids/audio/listen.html) · The grown-up recording describes the older Claude plugin. Use the setup below.

## Grown-up setup

1. Use a computer with [Node.js](https://nodejs.org/) 22 or newer and a coding assistant you are allowed to use. Follow the provider’s age, account and supervision requirements. For younger kids, have an adult operate the assistant and let the kid direct the project.
2. Download and extract this repository or clone it. Open Terminal or PowerShell in the extracted folder, where you see `jacked-kids.cjs`. Keep this copy for switching the buddy back on.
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

The installer tracks its files by hash. If you edited an instruction file, move that file somewhere safe outside the project and retry. Re-enabling uses the same installer version. Never use a project from someone you do not trust.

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
