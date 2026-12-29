# Playfield and Simulator punch list

1. [ ] **Match the game touchscreen.** Use the Pinball Driver touchscreen as the reference for the display layout, labels, and control states. Verify the Simulator screen before starting a game, during play, and after ending a game.
2. [ ] **Remove the duplicate Start Game control.** Keep the Start Game action on the playfield touchscreen and remove its copy beside the field.
3. [ ] **Remove the rollover and indicator cards from the Simulator.** Use the playfield for placed sensors. Keep access to unplaced rollovers, indicator state, and block editing through the menu in item 4.
4. [ ] **Add a Simulator right-click menu.** On a placed sensor, offer the rollover actions relevant to that hole, including opening its Blocks code. Provide access to unplaced rollovers and indicator state from the field menu. Opening a menu must leave the simulated game state unchanged.
5. [ ] **Follow sensor clicks in Split view.** Clicking a placed sensor should trigger the rollover and bring its Blockly handler into view side by side. Verify that switching handlers respects unapplied source edits.
6. [ ] **Make Simulator counter values display-only.** The current counter fields are already marked read-only. Verify that typing and pasting cannot change them, and replace input styling with plain value displays so they do not look editable.
7. [ ] **Store sensor locations on hardware bindings.** Move hole assignments from the top-level `sensorLocations` map to the corresponding entries in `bindings.hardware`. Define how legacy assignments migrate when a rollover has zero or several matching sensor ports. Preserve ambiguous placements for manual resolution and verify that older game files still load.
8. [ ] **Create a hardware binding from the Playfield dropdown.** Add a **New…** option to **Choose a rollover**. Use the selected hole as the location for the new binding. Let the user choose its rollover and an available global port, then verify that saving updates both the field and the exported bindings.
9. [ ] **Add a visual bindings editor.** Use the Playfield tab as the proposed home for creating, editing, and reviewing hardware bindings, including ports, rollover names, and hole locations. Confirm where display and action bindings should be edited as part of this work.

Items 7–9 share a data model. Settle the per-port location field and legacy migration before building the binding creation and editing forms.
