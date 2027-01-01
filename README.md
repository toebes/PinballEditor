# Pinball Studio

A separate browser-based Blockly editor for Pinball Driver game definitions. The firmware is maintained separately in [Pinball Driver](https://github.com/toebes/pinball-driver).

## Game specification

When the editor is served by a game-enabled ESP32, **Machine → Send to machine**
saves the current definition on the machine and initializes its rules. It is
loaded automatically after power-up; START begins play. **Open machine game**
retrieves the saved JSON. Active games cannot be replaced mid-play. The machine
validates before committing a replacement and requires PY32 1.7 sensor reports.
See [game deployment and runtime](https://github.com/toebes/pinball-driver/blob/main/docs/game-runtime.md).

Read the [game definition and language rules](docs/game-definition.md) on GitHub, or download the [Word edition](docs/Red%20Baron%20Game%20Play.docx). The [proposed JSON schema](docs/pinball-game.schema.json) describes the saved format.

Explicit behavior calls use `.Run()`, such as `ACE.Run()`. Imports and existing browser drafts upgrade older `.Activate()` calls while preserving quoted strings. Physical activation events and the saved `bindings.actions[].activate` field are unchanged.

## Run locally

Use Node.js 20.19+ or 22.12+.

Clone the repository into a folder of your choice, then run:

```sh
git clone https://github.com/toebes/PinballEditor.git
cd PinballEditor
npm install
npm run dev
```

Open the local URL printed by Vite. Use `npm run build` for a static production build in `dist`, and `npm test` for the JSON roundtrip and language checks.

The dev/build scripts copy Blockly's installed media files into `public/media`
(generated and ignored by Git), so icons and cursors are served locally. The
Pinball Driver firmware can package the production build for hosting directly
from its ESP32; see its [Wi-Fi and editor hosting guide](https://github.com/toebes/pinball-driver/blob/main/docs/wifi-editor.md).

## Editing a game

- Open JSON to import a game, or load the bundled Red Baron definition from Pinball Driver's `docs/examples/red-baron.game.json`. On startup, the editor uses the bundled definition when there is no saved browser draft.
- Indicators, Rollovers and Behaviors are top-level blocks. Counters are editable declarations in the left panel.
- Choose an object on the left to view just its rules. Add readable actions from Scoring, Lights, Behaviors, Conditions, Values, and Replay. Object dropdowns select from the game declarations.
- Common blocks read like "Add 1000 to ScoreCounter", "Turn ARollover On", and "Run ACE". Generic method/function calls remain under Advanced for extensions.
- Select an object to edit its handler source in the inspector, then apply it to rebuild the blocks.
- Game JSON edits the entire definition. Bindings edits the hardware and touchscreen mappings.
- Export JSON downloads UTF-8 game JSON with normal string escaping. The original source of unmodified handlers and additional JSON fields are preserved.
- Valid changes are saved in this browser's local storage. Export a file for a portable copy.

Language and object names ignore case. Duplicate declarations are checked before export. Unknown handler syntax remains in editable source blocks and produces a warning instead of being discarded.

Hardware mappings use global zero-based ports and may map several ports to the same logical name. Editing a block's name updates visual object references and binding references. References inside preserved raw-source blocks require manual editing.

This editor creates game definitions. Hardware upload, the ESP32 game runtime, a touchscreen layout designer, and Tree tweening are separate work.

## Simulator

Run `npm run build:simulator` to generate `dist/simulator.html`, a single-file page that opens the bundled Red Baron game with **Simulator**, **Split view**, and **Game JSON** tabs. You can edit directly in the Simulator, use Blockly in Split view, and export the game JSON. Open it directly or upload it to a static host. To embed a different game, run `npm run build:simulator -- "path/to/game.game.json"`. Add `--play-only` to leave out editing and Game JSON. Generate the standalone page after any editor build.

Open the **Simulator** tab to run the current game definition locally. It runs `on-PowerOn`, initializes counters to zero and lights Off, and provides the configured touchscreen actions, including **Start Game**. Rollover clicks represent separate ball arrivals, gated by `GameActive` when declared. Indicators are display-only; their state and color change only through game handlers.

Controls show global Port numbers, GUI, or Internal labels. Multiple mappings are listed together. GUI controls precede ports in ascending order, followed by internal indicators. Internal counters appear last.

All counters appear as read-only number fields. Circle colors follow each hardware entry's appearance mappings, including custom `Show()` modes and the White/Black defaults. Shared mappings show a circle for each output. Internal indicators also have a simulated circle.

The interpreter supports the current Red Baron methods, case-insensitive names, nested conditions, explicit activation, random values, replay matching, and timed bonus payout. A new rollover finishes the outstanding bonus and resumes its handler before dispatching the new arrival. Unknown methods and invalid programs stop with a visible error; game source is never evaluated as JavaScript. Nested timed payouts inside replay callbacks are currently rejected.

**Split view** keeps the selected Blockly rules beside the running simulator. Edit blocks links and the object list select rules without pausing simulation. On smaller screens the panes stack vertically. Changes to rules do not alter the running simulation; a reminder asks you to Reset simulation to load your edits.

**Edit blocks** beneath a rollover, indicator or touchscreen action opens its corresponding Blockly component without triggering the simulated action. Returning to an unchanged definition keeps the simulation state.

**Reset simulation** reloads the current definition and reruns PowerOn. Returning from editing reloads the simulator if the definition changed; otherwise it retains the simulated state. Timers run in Simulator and Split view, and pause in other views or while the browser page is hidden. Simulated values are never written into exported JSON or the saved definition. No hardware connection is used.
