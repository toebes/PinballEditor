import { isBackboxRegion, isPlayfieldHole, playfieldColumns, playfieldRows } from "./model.js";
import { positionBackboxRegion } from "./backbox-region.js";

function screenLabel(name) {
  return String(name || "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]+/g, " ")
    .replace(/^./, (letter) => letter.toUpperCase());
}

export function isGameStartAction(binding) {
  return String(binding.ID).toLowerCase() === "startbutton" ||
    String(binding.activate).toLowerCase() === "gamestart";
}

export function createPlayfieldBoard(onHole, onEditHole) {
  const template = document.querySelector("#playfield-board-template");
  const board = template.content.firstElementChild.cloneNode(true);
  const surface = board.querySelector(".playfield-surface");
  const display = board.querySelector(".playfield-display");
  const regions = board.querySelector(".playfield-display-regions");
  const actions = board.querySelector(".playfield-screen-actions");
  const emptyScreen = board.querySelector(".playfield-screen-empty");
  const background = board.querySelector(".playfield-backbox-image");
  const holes = new Map();
  let displayFields = [];
  let actionButtons = [];

  function axisLabel(label, row, column) {
    const span = document.createElement("span");
    span.className = "playfield-axis-label";
    span.textContent = label;
    span.style.gridArea = `${row} / ${column}`;
    span.setAttribute("aria-hidden", "true");
    surface.append(span);
  }

  const columns = [...playfieldColumns];
  // The launch lane has a wider gap before column L.
  const gridColumn = (column) => column + (columns[column] === "L" ? 3 : 2);
  for (const [column, letter] of columns.entries())
    axisLabel(letter, 2, gridColumn(column));
  for (let row = 1; row <= playfieldRows; row++) {
    axisLabel(row, row + 2, 1);
    for (const [column, letter] of columns.entries()) {
      const id = `${letter}${row}`;
      if (!isPlayfieldHole(id)) continue;
      const slot = document.createElement("div");
      slot.className = "playfield-hole-slot";
      slot.dataset.hole = id;
      slot.style.gridArea = `${row + 2} / ${gridColumn(column)}`;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "playfield-hole";
      button.onclick = () => onHole(id);
      const popup = document.createElement("div");
      popup.className = "playfield-hole-popup";
      popup.hidden = true;
      const nameLabel = document.createElement("span");
      popup.append(nameLabel);
      if (onEditHole) {
        const edit = document.createElement("button");
        edit.type = "button";
        edit.className = "playfield-edit-pencil";
        edit.textContent = "✎";
        edit.onclick = () => onEditHole(slot.dataset.rollover);
        popup.append(edit);
      }
      holes.set(id, button);
      slot.append(button, popup);
      surface.append(slot);
    }
  }

  return {
    element: board,
    holes,
    setBackboxImage(image) {
      if (image && background.getAttribute("src") !== image) background.src = image;
      if (!image) background.removeAttribute("src");
      background.hidden = !image;
      background.parentElement.classList.toggle("has-backbox-image", Boolean(image));
    },
    setLocations(placements, selectedHole) {
      for (const [id, button] of holes) {
        const name = placements[id];
        const label = name ? `Hole ${id}: ${name}` : `Hole ${id}: empty`;
        const slot = button.parentElement;
        const popup = slot.querySelector(".playfield-hole-popup");
        popup.hidden = !name;
        if (name) slot.dataset.rollover = name;
        else delete slot.dataset.rollover;
        popup.firstElementChild.textContent = name || "";
        if (onEditHole) {
          const pencil = popup.querySelector("button");
          pencil.title = `Edit ${name || "assigned object"}`;
          pencil.setAttribute("aria-label", pencil.title);
          if (name) slot.tabIndex = 0;
          else slot.removeAttribute("tabindex");
        }
        button.setAttribute("aria-label", label);
        if (selectedHole !== undefined)
          button.setAttribute("aria-pressed", String(selectedHole === id));
        button.classList.toggle("assigned", Boolean(name));
      }
    },
    setTouchscreen(bindings, runAction, editable = Boolean(runAction)) {
      board.querySelector("h2").hidden = Boolean(runAction);
      displayFields = (bindings.display || []).map((binding, index) => {
        const { ID, object } = binding;
        const field = document.createElement("div");
        field.dataset.displayIndex = index;
        const label = document.createElement("dt");
        const value = document.createElement("dd");
        label.textContent = binding.label ?? screenLabel(ID || object);
        label.style.color = binding.labelColor ?? "";
        label.style.textAlign = binding.labelAlign ?? "";
        value.style.textAlign = binding.valueAlign ?? "";
        value.style.color = binding.valueColor ?? "";
        label.hidden = binding.label === "";
        field.title = String(object ?? ID ?? "");
        field.append(label, value);
        const positioned = isBackboxRegion(binding.region);
        if (positioned) {
          positionBackboxRegion(field, binding.region);
          field.style.backgroundColor = binding.backgroundColor ?? "";
          if (binding.borderStyle === "solid" || binding.borderStyle === "double")
            field.dataset.borderStyle = binding.borderStyle;
          if (binding.label) field.classList.add("has-display-label");
          if (editable) {
            field.tabIndex = 0;
            field.setAttribute("aria-label", `${label.textContent || screenLabel(ID || object)}. Arrow keys move. Shift and arrow keys resize.`);
          }
        }
        return { field, value, object, binding, positioned };
      });
      actionButtons = (bindings.actions || []).map((binding, index) => {
        const item = document.createElement("span");
        item.dataset.actionIndex = index;
        const button = document.createElement("button");
        button.type = "button";
        const name = String(binding.activate || binding.ID || "Action");
        button.textContent = isGameStartAction(binding) ? "Start Game" : screenLabel(name);
        if (runAction) button.onclick = () => runAction(binding.activate);
        item.append(button);
        return { item, button, binding };
      });
      display.replaceChildren(...displayFields.filter((entry) => !entry.positioned).map(({ field }) => field));
      regions.replaceChildren(...displayFields.filter((entry) => entry.positioned).map(({ field }) => field));
      actions.replaceChildren(...actionButtons.map(({ item }) => item));
      display.hidden = !display.childElementCount;
      actions.hidden = !actionButtons.length;
      regions.hidden = !regions.childElementCount;
      regions.parentElement.classList.toggle("has-backbox-regions", !regions.hidden);
      emptyScreen.hidden = !display.hidden || !actions.hidden || !regions.hidden;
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
    updateTouchscreen(readValue, canRun = () => false, gameActive = false) {
      for (const { binding, object, field, value, positioned } of displayFields) {
        if (positioned && field.hasAttribute("tabindex")) field.tabIndex = gameActive ? -1 : 0;
        if (object === undefined) {
          value.textContent = binding.label === undefined ? screenLabel(binding.ID) : "—";
          continue;
        }
        const state = readValue(object);
        if (positioned) {
          const color = state === true ? binding.onTextColor : state === false ? binding.offTextColor : undefined;
          value.style.color = color ?? binding.valueColor ?? "";
        }
        if (state === true) value.textContent = binding.onText ?? "On";
        else if (state === false) value.textContent = binding.offText ?? "Off";
        else value.textContent = String(state ?? "—");
      }
      for (const { button, binding } of actionButtons) {
        button.disabled = !canRun(binding);
        if (isGameStartAction(binding)) {
          const text = gameActive ? "Game Active" : "Start Game";
          if (button.textContent !== text) button.textContent = text;
        }
      }
    },
  };
}

export function showPlayfieldMenu(menu, event, target) {
  menu.showPopover();
  const anchor = target?.getBoundingClientRect();
  const x = event.clientX || anchor?.left || 0;
  const y = event.clientY || anchor?.bottom || 0;
  menu.style.left = `${Math.max(0, Math.min(x, window.innerWidth - menu.offsetWidth))}px`;
  menu.style.top = `${Math.max(0, Math.min(y, window.innerHeight - menu.offsetHeight))}px`;
  menu.querySelector("button:enabled, summary")?.focus();
}

export function createPlayfieldView(container, onPlacementChange, onCreate) {
  const form = container.querySelector("#playfield-assignment");
  const heading = container.querySelector("#playfield-selected");
  const picker = container.querySelector("#playfield-rollover");
  const assign = form.querySelector("[type=submit]");
  const clear = container.querySelector("#playfield-clear");
  const status = container.querySelector("#playfield-status");
  let selectedHole = null;
  let rollovers = [];
  let indicatorNames = new Set();
  let availableRollovers = [];
  let placements = {};
  const board = createPlayfieldBoard((id) => {
    selectedHole = id;
    render();
  });
  container.prepend(board.element);
  const menu = document.createElement("div");
  menu.className = "playfield-menu";
  menu.setAttribute("popover", "auto");
  menu.setAttribute("aria-label", "Playfield actions");
  container.append(menu);
  function createButton(label, options) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.onclick = () => {
      menu.hidePopover();
      onCreate(options);
    };
    return button;
  }
  board.element.oncontextmenu = (event) => {
    if (event.target.closest(".playfield-touchscreen")) {
      event.preventDefault();
      menu.replaceChildren(createButton("Create indicator…", { kind: "Indicator", backbox: true }));
      showPlayfieldMenu(menu, event, event.target);
      return;
    }
    const slot = event.target.closest("[data-hole]");
    const hole = slot?.dataset.hole;
    if (!hole || placements[hole]) return;
    event.preventDefault();
    selectedHole = hole;
    render();
    menu.replaceChildren(
      createButton("New rollover…", { kind: "Rollover", hole }),
      createButton("Create indicator…", { kind: "Indicator", hole }),
    );
    showPlayfieldMenu(menu, event, slot);
  };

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
        : indicatorNames.has(current.toLowerCase())
          ? `Indicator: ${current}`
          : `Missing rollover: ${current}`;
    else if (!selectedHole) status.textContent = "";
    else if (!rollovers.length)
      status.textContent = "Right-click this hole to add a rollover.";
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
    update(locations, names, bindings, counters, indicators = []) {
      placements = locations;
      rollovers = names;
      indicatorNames = new Set(indicators.map((name) => name.toLowerCase()));
      render();
      board.setTouchscreen(bindings);
      board.setBackboxImage(bindings.backboxImage);
      const counterNames = new Set(counters.map((name) => name.toLowerCase()));
      board.updateTouchscreen((name) =>
        counterNames.has(String(name).toLowerCase()) ? 0 : false,
      );
    },
  };
}
