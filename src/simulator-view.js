import { Simulator } from "./simulator.js";
import { createPlayfieldBoard, isGameStartAction, showPlayfieldMenu } from "./playfield-view.js";
import { backboxHeight, backboxWidth, getSensorLocations, isBackboxRegion, setPlayfieldLocation } from "./model.js";
import { createBackboxImageEditor } from "./backbox-image.js";
import { adjustBackboxRegion, backboxPoint, createBackboxRegionEditor, positionBackboxRegion, regionBetween } from "./backbox-region.js";

function definitionSignature(game) {
  const { backboxImage, ...bindings } = game.bindings || {};
  return JSON.stringify({ ...game, bindings: Object.keys(bindings).length ? bindings : undefined });
}

export function createSimulatorView(
  container, getGame, onEdit, onPlacementChange, onUnplaceDisplay, onCreate, onBackboxImage, onBackboxRegion, onDelete, onRename,
) {
  const editable = typeof onEdit === "function";
  let runtime = null;
  let signature = "";
  let visible = false;
  let started = false;
  let previousTime = performance.now();
  let placedRollovers = new Map();
  const counters = new Map();
  const indicators = new Map();
  const renamedObjects = new Map();
  const actions = [];
  const element = (tag, text, className) => {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  };
  const header = element("div", undefined, "sim-heading");
  if (!editable) {
    const heading = element("div");
    heading.append(
      element("h2", "Pinball"),
      element("p", "Click Start Game on the backbox, then click an assigned hole or a rollover lamp to play."),
    );
    header.append(heading);
  }
  const reset = element("button", "Reset simulation");
  reset.id = "reset-simulation";
  const regionEditor = editable
    ? createBackboxRegionEditor(document.querySelector("#backbox-region-dialog")) : null;
  const headerActions = element("div", undefined, "sim-heading-actions");
  if (editable) {
    const imageEditor = createBackboxImageEditor(
      document.querySelector("#backbox-image-dialog"), onBackboxImage,
    );
    const editImage = element("button", "Backbox image…");
    editImage.onclick = () => imageEditor.open(board.element.querySelector(".has-backbox-image") !== null);
    headerActions.append(editImage);
  }
  headerActions.append(reset);
  header.append(headerActions);
  const actionBar = element("div", undefined, "sim-actions");
  const status = element("p", undefined, "sim-status");
  status.setAttribute("role", "status");
  const changed = element(
    "p",
    "Game rules changed. Reset simulation to run the edited version.",
    "sim-changed",
  );
  changed.hidden = true;
  const counterGrid = element("div", undefined, "sim-counters");
  const indicatorGrid = element("div", undefined, "sim-lights");
  const rolloverGrid = element("div", undefined, "sim-lights");
  const logs = element("ol", undefined, "sim-log");
  const details = element("details");
  details.append(element("summary", "Recent events"), logs);
  const board = createPlayfieldBoard((hole) => {
    const rollover = placedRollovers.get(hole);
    if (!rollover) return;
    triggerRollover(rollover, hole);
    onEdit?.(rollover, "Rollover", true);
  }, editable ? editPlacedObject : undefined);
  const touchscreen = board.element.querySelector(".playfield-touchscreen");
  touchscreen.tabIndex = -1;
  const selection = element("div", undefined, "backbox-region-selection");
  selection.hidden = true;
  touchscreen.append(selection);
  const drawingHelp = element("p", "Drag a rectangle on the backbox. Press Escape to cancel.", "sim-region-help");
  drawingHelp.setAttribute("role", "status");
  drawingHelp.hidden = true;
  let drawing = false;
  let drag;
  let selectedRegion;
  const resizeHandle = element("span", "⤡", "backbox-region-resize");
  resizeHandle.setAttribute("aria-hidden", "true");
  resizeHandle.title = "Drag to resize";
  const editRegionObject = element("button", "✎", "playfield-edit-pencil backbox-region-pencil");
  const regionTools = element("span", undefined, "backbox-region-tools");
  editRegionObject.type = "button";
  editRegionObject.onclick = () => {
    if (selectedRegion && !board.element.classList.contains("sim-game-active"))
      openRegionEditor(board.touchscreenItem(selectedRegion));
  };
  const menu = element("div", undefined, "playfield-menu");
  menu.setAttribute("popover", "auto");
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", "Playfield actions");
  const hiddenMenuTooltips = new Map();
  function restoreMenuTooltips() {
    for (const [target, title] of hiddenMenuTooltips) target.title = title;
    hiddenMenuTooltips.clear();
  }
  menu.addEventListener("beforetoggle", (event) => {
    if (event.newState === "closed") restoreMenuTooltips();
  });
  const layout = element("div", undefined, "sim-playfield-layout");
  const controls = element("div", undefined, "sim-playfield-controls");
  for (const [kind, grid] of [
    ["Counter", counterGrid],
    ["Indicator", indicatorGrid],
    ["Rollover", rolloverGrid],
  ]) {
    const name = kind.toLowerCase();
    const section = element("section");
    const heading = element("div", undefined, "sim-unplaced-heading");
    heading.append(element("h3", (editable ? "Unplaced " : "") + name + "s"));
    if (editable) {
      const create = element("button", "Create");
      create.type = "button";
      create.setAttribute("aria-label", "Create " + name);
      create.onclick = () => onCreate({ kind });
      heading.append(create);
    }
    section.append(heading, grid);
    controls.append(section);
  }
  const diagnostics = element("div");
  diagnostics.append(actionBar, details);
  layout.append(board.element, controls);
  container.append(header, status, changed, drawingHelp, layout, diagnostics, menu);
  const referenceHole = board.holes.values().next().value;
  const holeSizeObserver = new ResizeObserver(() => {
    const { width } = referenceHole.getBoundingClientRect();
    if (width > 0) controls.style.setProperty("--sim-lamp-diameter", `${width}px`);
    if (selectedRegion && !drag) positionRegionTools(board.touchscreenItem(selectedRegion).binding.region);
  });
  holeSizeObserver.observe(referenceHole, { box: "border-box" });

  function editPlacedObject(name) {
    const object = runtime?.objects.get(keyName(name));
    if (!object) return;
    const kind = object.kind === "counter" ? "Counter" :
      Object.hasOwn(runtime.game.Rollovers || {}, object.name) ? "Rollover" : "Indicator";
    onEdit(object.name, kind);
  }

  function positionRegionTools({ x, y, width, height }) {
    const overlay = selectedRegion.parentElement.getBoundingClientRect();
    const compact = width / backboxWidth * overlay.width < 44 ||
      height / backboxHeight * overlay.height < 32;
    const handleParent = compact ? regionTools : selectedRegion;
    if (resizeHandle.parentElement !== handleParent) handleParent.prepend(resizeHandle);
    regionTools.hidden = !regionTools.childElementCount;
    const toolWidth = regionTools.offsetWidth;
    const toolHeight = regionTools.offsetHeight;
    const right = (backboxWidth - x - width) / backboxWidth * overlay.width >= toolWidth + 3;
    const above = !right && y / backboxHeight * overlay.height >= toolHeight + 3;
    const below = !right && !above &&
      (backboxHeight - y - height) / backboxHeight * overlay.height >= toolHeight + 3;
    regionTools.style.left = right ? `${(x + width) / backboxWidth * 100}%` :
      `min(${x / backboxWidth * 100}%, calc(100% - ${toolWidth}px))`;
    const bottom = `${(y + height) / backboxHeight * 100}%`;
    regionTools.style.top = right ? `max(${bottom}, ${toolHeight}px)` :
      below ? bottom : `${y / backboxHeight * 100}%`;
    regionTools.classList.toggle("right-of-region", right);
    regionTools.classList.toggle("above-region", above);
    regionTools.classList.toggle("below-region", below);
  }

  function selectRegion(field) {
    if (field === selectedRegion) return;
    selectedRegion?.classList.remove("selected-backbox-region");
    resizeHandle.remove();
    editRegionObject.remove();
    regionTools.remove();
    selectedRegion = field;
    if (field) {
      field.classList.add("selected-backbox-region");
      field.after(regionTools);
      const { object, region } = board.touchscreenItem(field).binding;
      if (object !== undefined) {
        editRegionObject.title = `Edit ${object}`;
        editRegionObject.setAttribute("aria-label", editRegionObject.title);
        regionTools.append(editRegionObject);
      }
      positionRegionTools(region);
    }
  }

  function clearDrag() {
    const previous = drag;
    drag = undefined;
    selection.hidden = true;
    if (previous?.field) {
      positionBackboxRegion(previous.field, previous.item.binding.region);
      positionRegionTools(previous.item.binding.region);
    }
    if (previous && touchscreen.hasPointerCapture(previous.id))
      touchscreen.releasePointerCapture(previous.id);
  }

  function setDrawing(enabled) {
    clearDrag();
    selectRegion(undefined);
    drawing = enabled;
    drawingHelp.hidden = !enabled;
    touchscreen.classList.toggle("drawing-backbox-region", enabled);
    if (enabled) touchscreen.focus({ preventScroll: true });
  }
  touchscreen.addEventListener("focusin", (event) => {
    if (!board.element.classList.contains("sim-game-active") && !drawing &&
      event.target.matches(".playfield-display-regions [data-display-index]"))
      selectRegion(event.target);
  });
  touchscreen.addEventListener("pointerdown", (event) => {
    if (!editable || board.element.classList.contains("sim-game-active") || drag || event.button !== 0) return;
    if (editRegionObject.contains(event.target)) return;
    const resize = event.target === resizeHandle;
    const field = drawing ? null : resize ? selectedRegion :
      event.target.closest(".playfield-display-regions [data-display-index]");
    if (!drawing) {
      selectRegion(field);
      if (!field) return;
      field.focus({ preventScroll: true });
    }
    event.preventDefault();
    touchscreen.setPointerCapture(event.pointerId);
    drag = {
      ...backboxPoint(touchscreen, event), id: event.pointerId, field,
      item: field ? board.touchscreenItem(field) : null,
      resize,
    };
  });
  function regionAtPointer(event) {
    const point = backboxPoint(touchscreen, event);
    return drag.field
      ? adjustBackboxRegion(drag.item.binding.region, point.x - drag.x, point.y - drag.y, drag.resize)
      : regionBetween(drag, point);
  }
  touchscreen.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return;
    const region = regionAtPointer(event);
    positionBackboxRegion(drag.field || selection, region);
    if (drag.field) positionRegionTools(region);
    else selection.hidden = !isBackboxRegion(region);
  });
  touchscreen.addEventListener("pointerup", (event) => {
    if (drag?.id !== event.pointerId) return;
    const region = regionAtPointer(event);
    const { item } = drag;
    clearDrag();
    if (item) {
      commitRegionAdjustment(item, region);
      return;
    }
    if (!isBackboxRegion(region)) return;
    if (saveRegion(-1, undefined, region)) setDrawing(false);
  });
  touchscreen.addEventListener("lostpointercapture", (event) => {
    if (drag?.id === event.pointerId) clearDrag();
  });
  container.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && (drawing || drag || selectedRegion)) {
      event.preventDefault();
      if (drawing) {
        setDrawing(false);
      } else if (drag) clearDrag();
      else {
        selectRegion(undefined);
        touchscreen.focus({ preventScroll: true });
      }
      return;
    }
    if (!selectedRegion || event.target !== selectedRegion || drag) return;
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!Array.isArray(direction)) return;
    event.preventDefault();
    const item = board.touchscreenItem(selectedRegion);
    const region = adjustBackboxRegion(item.binding.region, direction[0] * 4, direction[1] * 4, event.shiftKey);
    commitRegionAdjustment(item, region);
  });

  function commitRegionAdjustment(item, region) {
    const previous = item.binding.region;
    if (["x", "y", "width", "height"].every((key) => previous[key] === region[key])) return;
    if (saveRegion(item.index, item.binding.object, region)) {
      const updated = touchscreen.querySelector(`.playfield-display-regions [data-display-index="${item.index}"]`);
      updated?.focus({ preventScroll: true });
    }
  }

  function menuButton(label, action, disabled = false) {
    const button = element("button", label);
    button.type = "button";
    button.disabled = disabled;
    button.onclick = () => {
      menu.hidePopover();
      action();
    };
    return button;
  }
  function changePlacement(hole, name, previousName) {
    if (!onPlacementChange(hole, name, previousName)) return;
    setPlayfieldLocation(runtime.game, hole, name);
    if (name === null) {
      placedRollovers.delete(hole);
      const button = board.holes.get(hole);
      button.disabled = true;
      button.style.backgroundColor = "";
    } else {
      placedRollovers.set(hole, name);
    }
    signature = definitionSignature(runtime.game);
    board.setLocations(getSensorLocations(runtime.game));
    updateUnplacedControls();
    update();
  }
  function unplaceDisplay(index, binding) {
    if (!onUnplaceDisplay(index, binding)) return;
    runtime.game.bindings.display.splice(index, 1);
    refreshDisplays();
  }
  function refreshDisplays() {
    signature = definitionSignature(runtime.game);
    selectRegion(undefined);
    setTouchscreen();
    renderCounters();
    for (const [name, { button }] of indicators) {
      button.querySelector(".sim-locations")?.remove();
      addLocations(button, locationLabels(runtime.game, name));
    }
    updateUnplacedControls();
    update();
  }
  function saveRegion(index, object, region, appearance) {
    if (board.element.classList.contains("sim-game-active")) return false;
    const game = runtime.game;
    const displays = game.bindings?.display || [];
    const binding = onBackboxRegion(index, displays[index], object, region, appearance);
    if (!binding) return false;
    (game.bindings ||= {}).display = displays;
    displays[index < 0 ? displays.length : index] = binding;
    refreshDisplays();
    return true;
  }
  function openRegionEditor(item) {
    if (!runtime) return;
    const { game } = runtime;
    const currentObject = item.binding.object;
    const names = currentObject === undefined ? availableRegionObjects(game).flatMap(([, names]) => names) : [currentObject];
    regionEditor.open(names, game, item.binding, (object, region, appearance) =>
      saveRegion(item.index, object, { ...item.binding.region, ...region }, appearance),
    );
  }
  function availableRegionObjects(game) {
    const placed = new Set(Object.values(getSensorLocations(game)).map(keyName));
    for (const { object } of game.bindings?.display || []) {
      if (object !== undefined) placed.add(keyName(object));
    }
    return [["Counters", game.Counters], ["Indicators", game.Indicators]].map(
      ([title, names]) => [title, (names || []).filter((name) => !placed.has(keyName(name)))],
    );
  }
  function appendRegionAssignments(item) {
    for (const [title, available] of availableRegionObjects(runtime.game)) {
      const group = element("details");
      group.append(element("summary", title));
      group.open = available.length > 0;
      for (const name of available)
        group.append(menuButton(name, () => saveRegion(item.index, name, item.binding.region)));
      if (!available.length)
        group.append(element("span", `No unplaced ${title.toLowerCase()}`));
      menu.append(group);
    }
  }
  board.element.oncontextmenu = (event) => {
    if (!editable || !runtime) return;
    restoreMenuTooltips();
    if (event.target.closest(".playfield-touchscreen")) {
      const item = board.touchscreenItem(regionTools.contains(event.target) ? selectedRegion : event.target);
      if (drawing || (board.element.classList.contains("sim-game-active") && item?.kind !== "action")) {
        event.preventDefault();
        menu.hidePopover();
        return;
      }
      event.preventDefault();
      menu.replaceChildren();
      const displayActions = element("details");
      displayActions.open = true;
      displayActions.append(element("summary", "Display Region Actions"));
      if (!item) displayActions.append(menuButton("Add", () => setDrawing(true)));
      const otherActions = element("details");
      otherActions.open = true;
      otherActions.append(element("summary", "Other Actions"));
      if (!item)
        otherActions.append(menuButton("Create Indicator…", () => onCreate({ kind: "Indicator", backbox: true })));
      if (item?.kind === "action") {
        const { binding } = item;
        menu.append(menuButton("Run action", () => runAction(binding.activate), !canRunAction(binding)));
        otherActions.append(menuButton("Open Blocks", () => onEdit(binding.activate, "Behavior")));
      } else if (item) {
        const { binding } = item;
        const hasRegion = isBackboxRegion(binding.region);
        if (hasRegion && binding.object === undefined) appendRegionAssignments(item);
        if (binding.object !== undefined) {
          menu.prepend(menuButton("Unplace from backbox", () => {
            if (hasRegion) saveRegion(item.index, undefined, binding.region);
            else unplaceDisplay(item.index, binding);
          }));
        } else {
          displayActions.append(menuButton("Delete", () => unplaceDisplay(item.index, binding)));
        }
      }
      if (displayActions.childElementCount > 1) menu.append(displayActions);
      if (otherActions.childElementCount > 1) menu.append(otherActions);
      for (const target of touchscreen.querySelectorAll("[title]")) {
        if (target.contains(event.target)) {
          hiddenMenuTooltips.set(target, target.title);
          target.removeAttribute("title");
        }
      }
      showPlayfieldMenu(menu, event, event.target);
      return;
    }
    event.preventDefault();
    const slot = event.target.closest("[data-hole]");
    const hole = slot?.dataset.hole;
    const name = getSensorLocations(runtime.game)[hole];
    menu.replaceChildren();
    if (name) {
      menu.append(menuButton("Unplace from field", () =>
        changePlacement(hole, null, name),
      ));
    } else {
      const placedNames = new Set(placedRollovers.values());
      const unplaced = Object.keys(runtime.game.Rollovers || {}).filter(
        (item) => !placedNames.has(item),
      );
      if (hole) {
        const group = element("details");
        group.open = true;
        group.append(element("summary", "Rollovers"));
        for (const item of unplaced)
          group.append(menuButton(item, () => changePlacement(hole, item)));
        group.append(menuButton("Create", () => onCreate({ kind: "Rollover", hole })));
        menu.append(group);
      } else if (unplaced.length) {
        const group = element("details");
        group.append(element("summary", "Unplaced rollovers"));
        for (const item of unplaced) {
          group.append(element("strong", item));
          group.append(
            menuButton("Trigger", () => triggerRollover(item), !!runtime.error),
            menuButton("Open Blocks", () => onEdit(item, "Rollover")),
          );
        }
        menu.append(group);
      }
      const indicatorsGroup = element("details");
      indicatorsGroup.append(element("summary", "Indicators"));
      for (const item of runtime.game.Indicators || []) {
        indicatorsGroup.append(menuButton(
          `${item} · ${runtime.object(item).mode}`,
          () => onEdit(item, "Indicator"),
        ));
      }
      indicatorsGroup.append(menuButton("Create", () => onCreate({ kind: "Indicator", hole })));
      menu.append(indicatorsGroup);
    }
    showPlayfieldMenu(menu, event, slot);
  };
  function canRunAction(binding) {
    return (
      !runtime.error &&
      !(keyName(binding.enabledWhen) === "gameinactive" && runtime.active())
    );
  }
  function runAction(name) {
    runtime.run(name);
    if (isGameStartAction({ activate: name }) || (runtime.game.bindings?.actions || []).some(
      (binding) => keyName(binding.activate) === keyName(name) && isGameStartAction(binding),
    )) started = true;
    update();
  }
  function triggerRollover(name, hole) {
    const port = hole === undefined ? undefined : runtime.game.bindings?.hardware?.find(
      (binding) => binding.location === hole && binding.kind !== "led",
    )?.port;
    runtime.click(name, port);
    update();
  }
  function updateUnplacedControls() {
    const placed = new Set([
      ...Object.values(getSensorLocations(runtime.game)).map(keyName),
      ...(runtime.game.bindings?.display || [])
        .filter((binding) => binding.object !== undefined)
        .map((binding) => keyName(binding.object)),
    ]);
    for (const [name, { card }] of indicators) {
      card.hidden = placed.has(keyName(name));
    }
  }
  function update() {
    if (!runtime) return;
    const gameActive = !runtime.error && runtime.active() &&
      (runtime.objects.has("gameactive") || started);
    board.element.classList.toggle("sim-game-active", gameActive);
    if (gameActive) {
      if (selectedRegion?.contains(document.activeElement)) touchscreen.focus({ preventScroll: true });
      if (drawing || drag || selectedRegion) setDrawing(false);
      regionEditor?.close();
    }
    board.updateTouchscreen((name) => runtime.objects.get(keyName(name))?.value, canRunAction, gameActive);
    for (const [hole, name] of Object.entries(getSensorLocations(runtime.game))) {
      const object = runtime.objects.get(keyName(name));
      if (!object) continue;
      const button = board.holes.get(hole);
      const binding = runtime.game.bindings?.hardware?.find(
        (entry) => entry.location === hole,
      );
      const colors = runtime.colors(name);
      const color = (binding
        ? colors.find((entry) => entry.port === binding.port)?.color
        : colors[0]?.color) || "";
      button.disabled = !!runtime.error || !placedRollovers.has(hole);
      button.style.backgroundColor = /^(?:black|#000(?:000)?)$/i.test(color)
        ? ""
        : color;
    }
    for (const [name, output] of counters)
      output.textContent = String(runtime.get(name));
    for (const [name, { button, lamps, state, rollover }] of indicators) {
      const obj = runtime.object(name);
      button.setAttribute("aria-pressed", String(obj.value));
      button.disabled = !!runtime.error || !rollover;
      state.textContent = ` (${obj.value ? "On" : "Off"})`;
      const colors = runtime.colors(name);
      colors.forEach((entry, index) => {
        const lamp = lamps[index];
        const valid = CSS.supports("color", entry.color);
        lamp.style.backgroundColor = valid ? entry.color : "#888";
        lamp.title = `${entry.port === null ? "Simulated state" : "Global port " + entry.port}: ${entry.color}${valid ? "" : " (unsupported color)"}`;
      });
    }
    for (const { button, binding } of actions)
      button.disabled = !canRunAction(binding);
    status.textContent = runtime.error
      ? "Simulation stopped: " + runtime.error + " Reset to try again."
      : runtime.pending
        ? "Paying bonus… Click a rollover to award the remainder."
        : runtime.objects.has("gameactive")
          ? runtime.active()
            ? "Game active · rollovers enabled"
            : ""
          : "Ready · rollovers enabled";
    status.hidden = !status.textContent;
    status.classList.toggle("error-text", !!runtime.error);
    const text = runtime.log.join("\n");
    if (logs.dataset.text !== text) {
      logs.dataset.text = text;
      logs.replaceChildren(...runtime.log.map((line) => element("li", line)));
    }
  }
  function locationLabels(game, name) {
    const labels = [];
    for (const entry of game.bindings?.hardware || []) {
      if (keyName(entry.object) !== keyName(name)) continue;
      labels.push({
        kind: "py32",
        text: `Port ${entry.port}${entry.kind === "sensor" ? " - sensor only" : ""}`,
      });
    }
    for (const entry of game.bindings?.display || []) {
      if (entry.object !== undefined && keyName(entry.object) === keyName(name))
        labels.push({ kind: "esp32", text: "GUI" });
    }
    return labels;
  }
  function addLocations(parent, labels) {
    if (!labels.length) return;
    const row = element("span", undefined, "sim-locations");
    for (const label of labels)
      row.append(
        element("span", label.text, `sim-location sim-location-${label.kind}`),
      );
    parent.append(row);
  }
  function editButton(name, kind, icon = false) {
    const button = element("button", icon ? "✎" : "Edit blocks", "sim-edit-blocks");
    button.type = "button";
    if (icon) button.title = "Edit blocks";
    button.setAttribute("aria-label", "Edit blocks for " + name);
    button.onclick = () => onEdit(name, kind);
    return button;
  }
  function objectActions(name, kind) {
    const currentName = () => renamedObjects.get(name) ?? name;
    const actions = element("div", undefined, "sim-object-actions");
    const remove = element("button", "\u{1F5D1}\uFE0E");
    remove.type = "button";
    remove.title = "Delete " + name;
    remove.setAttribute("aria-label", remove.title);
    remove.onclick = () => onDelete(currentName(), kind);
    if (kind !== "Counter") {
      const edit = editButton(name, kind, true);
      edit.onclick = () => onEdit(currentName(), kind);
      actions.append(edit);
    }
    actions.append(remove);
    return actions;
  }
  function editableName(name, kind, state) {
    const heading = element("div", undefined, "sim-item-heading");
    if (!editable) {
      const label = element("span", name, "sim-item-name");
      if (state) label.append(state);
      heading.append(label);
      return heading;
    }
    const button = element("button", undefined, "sim-item-name");
    button.type = "button";
    const text = document.createTextNode(renamedObjects.get(name) ?? name);
    const input = element("input");
    input.type = "text";
    input.hidden = true;
    input.setAttribute("aria-label", `Rename ${kind.toLowerCase()}`);
    button.append(text);
    if (state) button.append(state);
    function updateName() {
      button.title = `Rename ${text.data}`;
      button.setAttribute("aria-label", button.title);
    }
    updateName();
    function close(keepFocus) {
      button.hidden = false;
      input.hidden = true;
      if (keepFocus) button.focus();
    }
    button.onclick = () => {
      input.value = text.data;
      button.hidden = true;
      input.hidden = false;
      input.focus();
      input.select();
    };
    input.onblur = () => close(false);
    input.onkeydown = (event) => {
      if (event.key !== "Enter" && event.key !== "Escape") return;
      event.preventDefault();
      if (event.key === "Enter") {
        const next = input.value.trim();
        if (next !== text.data) {
          if (!onRename(text.data, kind, next)) return;
          renamedObjects.set(name, next);
          text.data = next;
          updateName();
        }
      }
      close(true);
    };
    heading.append(button, input);
    return heading;
  }
  function setTouchscreen() {
    const game = runtime.game;
    const bindings = game.bindings || {};
    const configuredActions = bindings.actions || [];
    const hasStartBehavior = Object.keys(game.Behaviors || {}).some(
      (name) => keyName(name) === "on-gamestart",
    );
    const touchscreenActions = !configuredActions.length && hasStartBehavior
      ? [{ activate: "GameStart", enabledWhen: "gameInactive" }]
      : configuredActions;
    board.setTouchscreen({ ...bindings, actions: touchscreenActions }, runAction, editable);
  }
  function renderCounters() {
    const game = runtime.game;
    counterGrid.replaceChildren();
    counters.clear();
    const displayedNames = new Set(
      (game.bindings?.display || [])
        .filter((binding) => binding.object !== undefined)
        .map((binding) => keyName(binding.object)),
    );
    const counterNames = (game.Counters || []).filter(
      (name) => !displayedNames.has(keyName(name)),
    );
    for (const name of counterNames) {
      const label = element("div", undefined, "sim-counter");
      const output = element("output", undefined, "sim-counter-value");
      output.setAttribute("aria-live", "off");
      output.setAttribute("aria-label", name + " value");
      label.append(editableName(name, "Counter"), output);
      if (editable) label.append(objectActions(name, "Counter"));
      addLocations(label, locationLabels(game, name));
      counterGrid.append(label);
      counters.set(name, output);
    }
  }
  function load(game) {
    menu.hidePopover();
    runtime = null;
    started = false;
    const next = new Simulator(game);
    runtime = next;
    renamedObjects.clear();
    setDrawing(false);
    signature = definitionSignature(game);
    board.setBackboxImage(game.bindings?.backboxImage);
    const rolloverNames = new Map(
      Object.keys(game.Rollovers || {}).map((name) => [keyName(name), name]),
    );
    const locations = getSensorLocations(game);
    placedRollovers = new Map();
    for (const [hole, button] of board.holes) {
      const name = rolloverNames.get(keyName(locations[hole]));
      if (name) placedRollovers.set(hole, name);
      button.disabled = !name;
      button.style.backgroundColor = "";
    }
    board.setLocations(locations);
    setTouchscreen();
    renderCounters();
    changed.hidden = true;
    indicatorGrid.replaceChildren();
    rolloverGrid.replaceChildren();
    actionBar.replaceChildren();
    indicators.clear();
    actions.length = 0;
    const addAction = (binding) => {
      const button = element(
        "button",
        binding.ID || binding.activate,
      );
      button.onclick = () => runAction(binding.activate);
      addLocations(button, [
        {
          kind: binding.ID ? "esp32" : "internal",
          text: binding.ID ? "GUI" : "Simulator action",
        },
      ]);
      actions.push({ button, binding });
      const card = element("div", undefined, "sim-action-card");
      card.append(button);
      if (editable) card.append(editButton(binding.activate, "Behavior"));
      actionBar.append(card);
    };
    for (const binding of game.bindings?.actions || []) {
      if (!isGameStartAction(binding)) addAction(binding);
    }
    actionBar.hidden = !actions.length;
    const locationOrder = (name) => {
      const matches = (value) => keyName(value) === keyName(name);
      if ((game.bindings?.display || []).some((entry) => entry.object !== undefined && matches(entry.object)))
        return [0, 0];
      const ports = (game.bindings?.hardware || [])
        .filter((entry) => matches(entry.object))
        .map((entry) => entry.port);
      return ports.length ? [1, Math.min(...ports)] : [2, 0];
    };
    const names = [
      ...Object.keys(game.Rollovers || {}),
      ...(game.Indicators || []),
    ];
    names.sort((a, b) => {
      const left = locationOrder(a);
      const right = locationOrder(b);
      return left[0] - right[0] || left[1] - right[1];
    });
    for (const name of names) {
      const rollover = Object.hasOwn(game.Rollovers || {}, name);
      const button = element("button", undefined, "sim-light");
      button.setAttribute(
        "aria-label",
        name + (rollover ? " rollover" : " indicator"),
      );
      const lampRow = element("span", undefined, "sim-lamps");
      lampRow.setAttribute("aria-hidden", "true");
      const lamps = runtime.colors(name).map(() => {
        const lamp = element("span", undefined, "sim-lamp");
        lampRow.append(lamp);
        return lamp;
      });
      const state = element("span");
      const kind = rollover ? "Rollover" : "Indicator";
      button.append(lampRow);
      addLocations(button, locationLabels(game, name));
      if (rollover) button.onclick = () => triggerRollover(name);
      const card = element("div", undefined, "sim-light-card");
      card.append(
        button,
        editableName(name, kind, state),
      );
      if (editable) card.append(objectActions(name, kind));
      const grid = rollover ? rolloverGrid : indicatorGrid;
      grid.append(card);
      indicators.set(name, { card, button, lamps, state, rollover });
    }
    updateUnplacedControls();
    update();
  }
  const keyName = (value) => String(value).toLowerCase();
  reset.onclick = () => {
    try {
      load(getGame());
    } catch (error) {
      status.textContent = "Cannot simulate: " + error.message;
      status.hidden = false;
    }
  };
  const timer = setInterval(() => {
    const now = performance.now();
    const elapsed = now - previousTime;
    previousTime = now;
    if (visible && runtime?.hasTimedWork && !document.hidden) {
      runtime.tick(elapsed);
      update();
    }
  }, 50);
  window.addEventListener("pagehide", () => clearInterval(timer), {
    once: true,
  });
  return {
    enter(game = getGame()) {
      if (!runtime || signature !== definitionSignature(game)) load(game);
      else board.setBackboxImage(game.bindings?.backboxImage);
      visible = true;
      previousTime = performance.now();
      update();
    },
    checkDefinition(game) {
      board.setBackboxImage(game.bindings?.backboxImage);
      changed.hidden = !runtime || signature === definitionSignature(game);
    },
    leave() {
      visible = false;
      setDrawing(false);
      menu.hidePopover();
    },
    invalidate() {
      runtime = null;
      signature = "";
    },
  };
}
