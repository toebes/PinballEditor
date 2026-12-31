# PinballEditor Project Instructions

## Project Overview

- Pinball Studio is a browser editor and simulator for Pinball Driver game definitions. When hosted by an ESP32, its Machine menu uploads and retrieves saved game JSON through the same-origin game API. Firmware, physical layout design, touchscreen layout authoring, and animated appearance tweening are maintained separately.
- Preserve the accuracy and consistency of pinball design data.
- Maintain compatibility with existing saved projects and file formats.

## Development Environment

- Primary development environment: Windows 11.
- IDE: Visual Studio Code.
- The app uses JavaScript ES modules, HTML, CSS, and native browser APIs. Blockly 12 provides the visual editor, Vite 6 serves and builds the app, and npm manages dependencies through `package.json` and `package-lock.json`. Use Node.js 20.19+ or 22.12+ as documented in `README.md`.
- Use the existing development and build tools.
- Do not introduce alternative frameworks or build systems without approval.

## Architecture and Directory Structure

| Path | Responsibility |
| --- | --- |
| `index.html`, `src/style.css` | Browser entry point, editor panels and dialogs, and shared editor and simulator styles. |
| `src/main.js` | Injects Blockly and coordinates the explorer, inspector, tabs, validation, browser drafts, and import/export. |
| `src/blocks.js` | Registers custom Blockly blocks, fields, and the toolbox. Converts between handler source and Blockly workspaces. |
| `src/language.js` | Tokenizes, parses, and prints the game handler language and normalizes legacy behavior calls. |
| `src/model.js` | Parses, validates, and initializes game definitions and updates binding references. |
| `src/simulator.js`, `src/simulator-view.js` | DOM-free game interpreter and its browser view, respectively. The view supplies timing and controls and links back to the editor. |
| `public/red-baron.game.json` | Bundled Red Baron example and regression fixture. The editor fetches it at `/red-baron.game.json`. |
| `docs/` | Game language and Red Baron rules in `game-definition.md`, the Word edition, and a proposed JSON schema. |
| `test/` | Node tests for game JSON, Blockly round trips, language parsing, and simulator behavior. |
| `dist/`, `node_modules/` | Generated build output and installed dependencies, both Git-ignored. |

## State Management

- `main.js` keeps editor state at module scope. The Blockly workspace holds Indicators, Rollovers, Behaviors, and their connected blocks. `base` holds the imported definition, including Counters, bindings, and extra fields. `collect()` combines these with the name input via `exportGame()`. `originals` tracks original and generated handler text by root block ID.
- `refresh()` validates collected edits, updates `workspace.pinballGame` for reference dropdowns, and saves definitions without validation errors to local storage under `pinball-studio-draft-v1`. Startup loads the draft through `parseGameJson()`, or fetches the sample when there is no draft. Handler, Game JSON, and Bindings text edits have explicit apply paths.
- Follow the existing Blockly event handling in `main.js`. Workspace changes debounce refresh, handler replacement groups Blockly events, and full-game replacement suppresses events during the rebuild and clears undo history. Reuse the reference update path when renaming declarations. References inside raw-source blocks require manual edits.
- `Simulator` runs against a cloned game definition and stores counters, indicators, and execution state separately from editor data. The view compares definition signatures to retain an unchanged run, detect edits in Split view, and reload changed definitions on re-entry or Reset. The timer advances payouts only in Simulator or Split view while the page is visible.

## Shared Classes and Utilities

- `src/machine.js` handles device identity, asynchronous upload confirmation and saved JSON retrieval. Keep import/export formats unchanged. The ESP32 must report the matching upload job saved before showing success; HTTP 202 alone does not confirm persistence. Browser file export and drafts remain independent.
- Use `model.js` helpers `parseGameJson()` for imported text and drafts, `validateGame()` for in-memory definitions, `emptyGame()` for new definitions, and `validIdentifier()` for object names. `renameBindings()` handles hardware and display references. `main.js`'s `updateReferences()` also updates Blockly fields and action references.
- Use `language.js`'s `parseProgram()`, `printProgram()`, and `printExpression()` for the shared handler syntax. The parser reports positional errors with `SyntaxErrorWithPosition`, which extends `Error`. Use `normalizeBehaviorCalls()` for legacy call migration.
- In `blocks.js`, use `rootTypes`, `toolbox`, `loadGame()`, `exportGame()`, `setBody()`, `bodySource()`, and `renderWorkspace()` for existing Blockly conversion and rendering paths. Reuse `GameObjectField`, the module's `Blockly.FieldDropdown` subclass, for declaration-backed dropdowns. It reads current workspace declarations and retains imported values.
- Custom block IDs use the `pb_` prefix and field or input names use uppercase keys such as `NAME` and `BODY`. Extend the existing `friendlyCalls` definitions for specialized calls and keep the generic call blocks available for extensions. Use the existing `saveExtraState()` and `loadExtraState()` pattern for dynamic call arguments and raw source.
- Reuse `Simulator` for dispatch and state transitions and `createSimulatorView()` for DOM integration. The interpreter executes parsed nodes without evaluating game source as JavaScript. Timed bonus payouts suspend a handler via a generator, and an incoming rollover finishes the pending payout and resumes the handler before dispatch. Nested timed payouts during replay callbacks are unsupported.

## Coding Standards

- Follow existing coding conventions and architecture.
- Match the surrounding JavaScript style, including two-space indentation, double-quoted strings, semicolons, camelCase names, and explicit `.js` extensions on relative JavaScript imports.
- Reuse existing classes, interfaces, components, and utility functions.
- Avoid duplicating existing functionality.
- Preserve existing naming conventions.
- Use strongly typed data structures where supported.
- Keep changes focused on the requested functionality.
- Do not perform unrelated refactoring or formatting changes.
- Do not introduce new dependencies without approval.

## Geometry and Measurements

- Preserve existing coordinate systems and measurement units.
- Do not assume that screen pixels correspond directly to physical dimensions.
- Preserve the precision of stored measurements.
- Avoid unnecessary rounding of coordinates, dimensions, and angles.
- Use existing geometry and coordinate conversion utilities.
- Maintain consistency between displayed geometry and stored design data.
- Preserve existing behavior for rotation, translation, scaling, and snapping where implemented.
- Consider coordinate transformations when modifying graphical objects.
- Verify physical dimensions when changing export or manufacturing-related functionality.

## Editor Behavior

- Preserve existing selection and editing behavior.
- Maintain undo and redo functionality where implemented.
- Ensure that editing operations correctly update the underlying project data.
- Preserve existing object identifiers and relationships.
- Maintain consistent behavior between individual and multiple-object editing.
- Preserve existing keyboard shortcuts and mouse interactions.
- Avoid unnecessary redraws and performance regressions.
- Do not change the appearance or behavior of unrelated editor tools.

## Project Files and Data

- Projects and browser drafts store UTF-8 game-definition JSON with `formatVersion: 1` and a `name`. Exported files use `.game.json`. The definition can include `Counters` and `Indicators` name arrays, `Rollovers` and `Behaviors` maps of names to handler strings, and `bindings.hardware`, `bindings.display`, and `bindings.actions` arrays. Blockly layout and live simulator state are outside this format.
- JSON field names are case-sensitive. Resolve logical names and handler calls case-insensitively while preserving declared spelling. Counters, Indicators, and Rollovers share a namespace. Behaviors have a separate namespace, and `Name.Run()` resolves `on-Name`. Keep hardware ports globally numbered from zero and unique by port. Multiple ports can reference the same logical name.
- Keep duplicate-key detection in `parseGameJson()`. A plain `JSON.parse()` result loses exact duplicate keys. Runtime validation is implemented in `model.js`. The proposed schema in `docs/pinball-game.schema.json` serves as a reference.
- Keep round trips lossless for extra fields, omitted optional collections, and unchanged handler text after legacy normalization. Unrecognized handler syntax stays editable in a `pb_source` block and is reported as a warning. Imports and drafts upgrade legacy `.Activate()` calls to `.Run()` outside quoted strings. Preserve sensor activation semantics and the saved `bindings.actions[].activate` key.
- Maintain backward compatibility with existing saved projects.
- Do not change the project file format without explicit approval.
- If a format change is necessary, provide a migration strategy.
- Do not silently discard unknown or unsupported project data.
- Preserve numerical precision when saving and loading projects.
- Do not overwrite existing project files during testing.
- Verify import and export behavior when modifying serialization or geometry.

## Build and Verification

- Run commands from the repository root. Use `npm install` to set up dependencies, `npm run dev` to launch Vite on loopback, `npm run build` to generate the static site in `dist/`, and `npm run preview` to serve that build locally.
- Run `npm test` for the Node test suite. For focused checks, use `node --test test/roundtrip.test.js` or `node --test test/simulator.test.js`. The round-trip tests use headless Blockly and the simulator tests inject randomness where needed. The repository has no configured lint command.
- Identify and use the existing build commands.
- Build the application after modifying source code.
- Run relevant automated tests when available.
- Verify affected editor functionality.
- Check for regressions in saving, loading, and editing projects.
- Clearly distinguish pre-existing errors from newly introduced errors.
- Do not suppress errors merely to obtain a successful build.
- Do not publish or deploy the application without explicit permission.

## Git and File Management

- Check Git status before making changes.
- Preserve all existing user modifications.
- Do not discard or revert unrelated changes.
- Modify source files rather than generated output.
- Do not create commits, push changes, or switch branches without explicit permission.
- Do not increment application versions without approval.

## Reporting

After completing a task, report:

- Files modified.
- Summary of the changes.
- Relevant classes, methods, or components modified.
- Build and test results.
- Any compatibility concerns.
- Outstanding issues or assumptions.

Include file names and line numbers when possible.

Make the smallest reasonable change that fully implements the requested functionality.
