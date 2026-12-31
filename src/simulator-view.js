import { Simulator } from "./simulator.js";
import { createPlayfieldBoard, showPlayfieldMenu } from "./playfield-view.js";
import { getSensorLocations, setPlayfieldLocation } from "./model.js";

export function createSimulatorView(
  container, getGame, onEdit, onPlacementChange, onUnplaceDisplay, onCreate,
) {
  let runtime = null;
  let signature = "";
  let visible = false;
  let started = false;
  let previousTime = performance.now();
  let placedRollovers = new Map();
  const counters = new Map();
  const indicators = new Map();
  const actions = [];
  const element = (tag, text, className) => {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  };
  const header = element("div", undefined, "sim-heading");
  const heading = element("div");
  heading.append(
    element("h2", "Playfield simulator"),
    element(
      "p",
      "Click an assigned hole to send a ball arrival. Right-click for playfield actions.",
    ),
  );
  const reset = element("button", "Reset simulation");
  reset.id = "reset-simulation";
  header.append(heading, reset);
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
    triggerRollover(rollover);
    onEdit(rollover, "Rollover", true);
  });
  const menu = element("div", undefined, "playfield-menu");
  menu.setAttribute("popover", "auto");
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", "Playfield actions");
  const layout = element("div", undefined, "sim-playfield-layout");
  const controls = element("div", undefined, "sim-playfield-controls");
  const counterSection = element("section");
  counterSection.append(element("h3", "Unplaced counters"), counterGrid);
  const indicatorSection = element("section");
  indicatorSection.append(element("h3", "Unplaced indicators"), indicatorGrid);
  const rolloverSection = element("section");
  rolloverSection.append(element("h3", "Unplaced rollovers"), rolloverGrid);
  controls.append(counterSection, indicatorSection, rolloverSection);
  const diagnostics = element("div");
  diagnostics.append(actionBar, details);
  layout.append(board.element, controls);
  container.append(header, status, changed, layout, diagnostics, menu);
  const referenceHole = board.holes.values().next().value;
  const holeSizeObserver = new ResizeObserver(() => {
    const { width } = referenceHole.getBoundingClientRect();
    if (width > 0) controls.style.setProperty("--sim-lamp-diameter", `${width}px`);
  });
  holeSizeObserver.observe(referenceHole, { box: "border-box" });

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
    signature = JSON.stringify(runtime.game);
    board.setLocations(getSensorLocations(runtime.game));
    updateUnplacedControls();
    update();
  }
  function unplaceDisplay(index, binding) {
    if (!onUnplaceDisplay(index, binding)) return;
    runtime.game.bindings.display.splice(index, 1);
    signature = JSON.stringify(runtime.game);
    setTouchscreen();
    renderCounters();
    const indicator = indicators.get(runtime.objects.get(keyName(binding.object))?.name);
    if (indicator) {
      indicator.button.querySelector(".sim-locations")?.remove();
      addLocations(indicator.button, locationLabels(runtime.game, binding.object));
    }
    updateUnplacedControls();
    update();
  }
  board.element.oncontextmenu = (event) => {
    if (!runtime) return;
    if (event.target.closest(".playfield-touchscreen")) {
      const item = board.touchscreenItem(event.target);
      event.preventDefault();
      menu.replaceChildren();
      if (item?.kind === "action") {
        const { binding } = item;
        menu.append(
          menuButton("Run action", () => runAction(binding.activate), !canRunAction(binding)),
          menuButton("Open Blocks", () => onEdit(binding.activate, "Behavior")),
        );
      } else if (item) {
        const { binding } = item;
        const object = runtime.objects.get(keyName(binding.object));
        if (object?.kind === "counter")
          menu.append(menuButton("Edit counter", () => onEdit(object.name, "Counter")));
        else if (object) {
          const kind = Object.hasOwn(runtime.game.Rollovers || {}, object.name)
            ? "Rollover"
            : "Indicator";
          menu.append(menuButton("Open Blocks", () => onEdit(object.name, kind)));
        }
        menu.append(menuButton("Unplace from backbox", () => unplaceDisplay(item.index, binding)));
      }
      menu.append(menuButton("Create indicator…", () =>
        onCreate({ kind: "Indicator", backbox: true }),
      ));
      showPlayfieldMenu(menu, event, event.target);
      return;
    }
    event.preventDefault();
    const slot = event.target.closest("[data-hole]");
    const hole = slot?.dataset.hole;
    const name = getSensorLocations(runtime.game)[hole];
    menu.replaceChildren();
    if (name) {
      const rollover = placedRollovers.get(hole);
      const indicator = (runtime.game.Indicators || []).find(
        (item) => keyName(item) === keyName(name),
      );
      if (rollover)
        menu.append(menuButton(
          "Trigger rollover",
          () => triggerRollover(rollover),
          !!runtime.error,
        ));
      if (rollover || indicator)
        menu.append(menuButton("Open Blocks", () =>
          onEdit(rollover || indicator, rollover ? "Rollover" : "Indicator"),
        ));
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
    if (keyName(name) === "gamestart") started = true;
    update();
  }
  function triggerRollover(name) {
    runtime.click(name);
    update();
  }
  function updateUnplacedControls() {
    const placed = new Set([
      ...Object.values(getSensorLocations(runtime.game)).map(keyName),
      ...(runtime.game.bindings?.display || []).map((binding) => keyName(binding.object)),
    ]);
    for (const [name, { card }] of indicators) {
      card.hidden = placed.has(keyName(name));
    }
    indicatorSection.hidden = !indicatorGrid.querySelector(".sim-light-card:not([hidden])");
    rolloverSection.hidden = !rolloverGrid.querySelector(".sim-light-card:not([hidden])");
    controls.hidden = counterSection.hidden && indicatorSection.hidden && rolloverSection.hidden;
  }
  function update() {
    if (!runtime) return;
    board.element.classList.toggle(
      "sim-game-active",
      !runtime.error && runtime.active() &&
        (runtime.objects.has("gameactive") || started),
    );
    board.updateTouchscreen((name) => {
      const value = runtime.objects.get(keyName(name))?.value;
      if (typeof value === "boolean") return value ? "On" : "Off";
      return String(value ?? "—");
    }, canRunAction);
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
            : "Game inactive · press Start Game"
          : "Ready · rollovers enabled";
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
      if (keyName(entry.name) !== keyName(name)) continue;
      labels.push({
        kind: "py32",
        text: `Port ${entry.port}${entry.kind === "sensor" ? " - sensor only" : ""}`,
      });
    }
    for (const entry of game.bindings?.display || []) {
      if (keyName(entry.object) === keyName(name))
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
    board.setTouchscreen({ ...bindings, actions: touchscreenActions }, runAction);
  }
  function renderCounters() {
    const game = runtime.game;
    counterGrid.replaceChildren();
    counters.clear();
    const displayedNames = new Set(
      (game.bindings?.display || []).map((binding) => keyName(binding.object)),
    );
    const counterNames = (game.Counters || []).filter(
      (name) => !displayedNames.has(keyName(name)),
    );
    counterSection.hidden = !counterNames.length;
    for (const name of counterNames) {
      const label = element("div", undefined, "sim-counter");
      const output = element("output", undefined, "sim-counter-value");
      output.setAttribute("aria-live", "off");
      output.setAttribute("aria-label", name + " value");
      label.append(element("span", name, "sim-item-name"), output);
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
    signature = JSON.stringify(game);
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
        binding.element || binding.activate,
      );
      button.onclick = () => runAction(binding.activate);
      addLocations(button, [
        {
          kind: binding.element ? "esp32" : "internal",
          text: binding.element ? "GUI" : "Simulator action",
        },
      ]);
      actions.push({ button, binding });
      const card = element("div", undefined, "sim-action-card");
      card.append(button, editButton(binding.activate, "Behavior"));
      actionBar.append(card);
    };
    for (const binding of game.bindings?.actions || []) {
      if (keyName(binding.activate) !== "gamestart") addAction(binding);
    }
    actionBar.hidden = !actions.length;
    const locationOrder = (name) => {
      const matches = (value) => keyName(value) === keyName(name);
      if ((game.bindings?.display || []).some((entry) => matches(entry.object)))
        return [0, 0];
      const ports = (game.bindings?.hardware || [])
        .filter((entry) => matches(entry.name))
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
      const label = element("span", name, "sim-item-name");
      const state = element("span");
      label.append(state);
      button.append(label, lampRow);
      addLocations(button, locationLabels(game, name));
      if (rollover) button.onclick = () => triggerRollover(name);
      const card = element("div", undefined, "sim-light-card");
      card.append(
        button,
        editButton(name, rollover ? "Rollover" : "Indicator", true),
      );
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
      if (!runtime || signature !== JSON.stringify(game)) load(game);
      visible = true;
      previousTime = performance.now();
      update();
    },
    checkDefinition(game) {
      changed.hidden = !runtime || signature === JSON.stringify(game);
    },
    leave() {
      visible = false;
      menu.hidePopover();
    },
    invalidate() {
      runtime = null;
      signature = "";
    },
  };
}
