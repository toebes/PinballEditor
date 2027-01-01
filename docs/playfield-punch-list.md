# Playfield and Simulator punch list

1. [x] **Match the game touchscreen.** Use the Pinball Driver touchscreen as the reference for the display layout, labels, and control states. Verify the Simulator screen before starting a game, during play, and after ending a game.
2. [x] **Remove the duplicate Start Game control.** Keep the Start Game action on the playfield touchscreen and remove its copy beside the field.
3. [x] **Remove the rollover and indicator cards from the Simulator.** Use the playfield for placed sensors. Keep access to unplaced rollovers, indicator state, and block editing through the menu in item 4.
4. [x] **Add a Simulator right-click menu.** On a placed sensor, offer the rollover actions relevant to that hole, including opening its Blocks code and clearing the placement. Provide access to unplaced rollovers and indicator state from the field menu. Opening a menu must leave the simulated game state unchanged.
5. [x] **Follow sensor clicks in Split view.** Clicking a placed sensor should trigger the rollover and bring its Blockly handler into view side by side. Switching handlers respects unapplied source edits.
6. [x] **Make Simulator counter values display-only.** Show unplaced counters as plain readouts that update as the game runs.
7. [x] **Store sensor locations on hardware bindings.** Store each resolved hole in `bindings.hardware[].location`. Preserve ambiguous legacy placements until a port is chosen in Bindings.
8. [x] **Create a hardware binding from the Playfield dropdown.** Add a **New…** option to **Choose a rollover**. Use the selected hole as the location for the new binding. Let the user choose its rollover and an available global port, then verify that saving updates both the field and the exported bindings.
9. [x] **Add a visual bindings editor.** Use the Bindings tab to create, edit, and remove hardware, display, and action bindings. Keep the raw JSON editor for advanced fields.
10. [] When the last ball drains (aka game over) then the ballCounter display region should be hidden. And a "Game Over" message should replace it.  
11. [] wrap text in the Display Area 
12. [] create stand alone webpage so folks can play with the simulator.

Items 7–9 share a data model. Settle the per-port location field and legacy migration before building the binding creation and editing forms.
