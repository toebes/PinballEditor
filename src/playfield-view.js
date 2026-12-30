import { isPlayfieldHole, playfieldColumns, playfieldRows } from "./model.js";

function screenLabel(name) {
  return String(name || "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]+/g, " ")
    .replace(/^./, (letter) => letter.toUpperCase());
}

export function createPlayfieldBoard(onHole) {
  const template = document.querySelector("#playfield-board-template");
  const board = template.content.firstElementChild.cloneNode(true);
  const display = board.querySelector(".playfield-display");
  const actions = board.querySelector(".playfield-screen-actions");
  const emptyScreen = board.querySelector(".playfield-screen-empty");
  const holes = new Map();
  let displayFields = [];
  let actionButtons = [];

  function axisLabel(label, row, column) {
    const span = document.createElement("span");
    span.className = "playfield-axis-label";
    span.textContent = label;
    span.style.gridArea = `${row} / ${column}`;
    span.setAttribute("aria-hidden", "true");
    board.append(span);
  }

  const columns = [...playfieldColumns];
  for (const [column, letter] of columns.entries())
    axisLabel(letter, 2, column + 2);
  for (let row = 1; row <= playfieldRows; row++) {
    axisLabel(row, row + 2, 1);
    for (const [column, letter] of columns.entries()) {
      const id = `${letter}${row}`;
      if (!isPlayfieldHole(id)) continue;
      const slot = document.createElement("div");
      slot.className = "playfield-hole-slot";
      slot.dataset.hole = id;
      slot.style.gridArea = `${row + 2} / ${column + 2}`;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "playfield-hole";
      button.onclick = () => onHole(id);
      holes.set(id, button);
      slot.append(button);
      board.append(slot);
    }
  }

  return {
    element: board,
    holes,
    setLocations(placements, selectedHole) {
      for (const [id, button] of holes) {
        const name = placements[id];
        const label = name ? `Hole ${id}: ${name}` : `Hole ${id}: empty`;
        if (name) button.parentElement.dataset.rollover = name;
        else delete button.parentElement.dataset.rollover;
        button.setAttribute("aria-label", label);
        if (selectedHole !== undefined)
          button.setAttribute("aria-pressed", String(selectedHole === id));
        button.classList.toggle("assigned", Boolean(name));
      }
    },
    setTouchscreen(bindings, runAction) {
      board.querySelector("h2").textContent = runAction
        ? "Touchscreen"
        : "Touchscreen preview";
      displayFields = (bindings.display || []).map((binding, index) => {
        const { element, object } = binding;
        const field = document.createElement("div");
        field.dataset.displayIndex = index;
        const label = document.createElement("dt");
        const value = document.createElement("dd");
        label.textContent = screenLabel(element || object);
        field.title = String(object ?? "");
        field.append(label, value);
        return { field, value, object, binding };
      });
      actionButtons = (bindings.actions || []).map((binding, index) => {
        const item = document.createElement("span");
        item.dataset.actionIndex = index;
        const button = document.createElement("button");
        button.type = "button";
        const name = String(binding.activate || binding.element || "Action");
        button.textContent =
          name.toLowerCase() === "gamestart" ? "Start Game" : screenLabel(name);
        if (runAction) button.onclick = () => runAction(binding.activate);
        item.append(button);
        return { item, button, binding };
      });
      display.replaceChildren(...displayFields.map(({ field }) => field));
      actions.replaceChildren(...actionButtons.map(({ item }) => item));
      display.hidden = !displayFields.length;
      actions.hidden = !actionButtons.length;
      emptyScreen.hidden = !display.hidden || !actions.hidden;
    },
    touchscreenItem(target) {
      const field = target.closest("[data-display-index]");
      if (field) {
        const index = Number(field.dataset.displayIndex);
        return { kind: "display", index, binding: displayFields[index].binding };
      }
      const action = target.closest("[data-action-index]");
      if (action) {
        const index = Number(action.dataset.actionIndex);
        return { kind: "action", binding: actionButtons[index].binding };
      }
      return null;
    },
    updateTouchscreen(readValue, canRun = () => false) {
      for (const { object, value } of displayFields)
        value.textContent = readValue(object);
      for (const { button, binding } of actionButtons)
        button.disabled = !canRun(binding);
    },
  };
}

export function createPlayfieldView(container, onPlacementChange) {
  const form = container.querySelector("#playfield-assignment");
  const heading = container.querySelector("#playfield-selected");
  const picker = container.querySelector("#playfield-rollover");
  const assign = form.querySelector("[type=submit]");
  const clear = container.querySelector("#playfield-clear");
  const status = container.querySelector("#playfield-status");
  let selectedHole = null;
  let rollovers = [];
  let availableRollovers = [];
  let placements = {};
  const board = createPlayfieldBoard((id) => {
    selectedHole = id;
    render();
  });
  container.prepend(board.element);

  function render() {
    board.setLocations(placements, selectedHole);
    const current = placements[selectedHole];
    const assigned = new Set(
      Object.values(placements).map((name) => name.toLowerCase()),
    );
    availableRollovers = rollovers.filter((name) => {
      const key = name.toLowerCase();
      return key === current?.toLowerCase() || !assigned.has(key);
    });
    heading.textContent = selectedHole ? `Hole ${selectedHole}` : "Select a hole";
    picker.replaceChildren(
      new Option("Choose a rollover", ""),
      ...availableRollovers.map((name) => new Option(name, name)),
    );
    picker.value =
      availableRollovers.find(
        (name) => name.toLowerCase() === current?.toLowerCase(),
      ) || "";
    picker.disabled = !selectedHole || !availableRollovers.length;
    assign.disabled = !picker.value;
    clear.disabled = !current;
    if (current)
      status.textContent = picker.value
        ? `Assigned to ${current}`
        : `Missing rollover: ${current}`;
    else if (!selectedHole) status.textContent = "";
    else if (!rollovers.length)
      status.textContent = "Add a rollover in Blocks to assign this hole.";
    else if (!availableRollovers.length)
      status.textContent = "All rollovers are already assigned.";
    else status.textContent = "Unassigned";
  }

  picker.onchange = () => {
    assign.disabled = !picker.value;
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    if (!selectedHole || !availableRollovers.includes(picker.value)) return;
    onPlacementChange(selectedHole, picker.value);
  };
  clear.onclick = () => {
    if (selectedHole && placements[selectedHole])
      onPlacementChange(selectedHole, null);
  };

  return {
    update(locations, names, bindings, counters) {
      placements = locations;
      rollovers = names;
      render();
      board.setTouchscreen(bindings);
      const counterNames = new Set(counters.map((name) => name.toLowerCase()));
      board.updateTouchscreen((name) =>
        counterNames.has(String(name).toLowerCase()) ? "0" : "Off",
      );
    },
  };
}
