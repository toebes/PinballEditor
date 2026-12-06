import { Simulator } from "./simulator.js";

export function createSimulatorView(container, getGame, onEdit) {
  let runtime = null;
  let signature = "";
  let visible = false;
  let previousTime = performance.now();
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
      "Click a rollover to send a ball arrival. Indicators are display-only.",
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
  const lightGrid = element("div", undefined, "sim-lights");
  const logs = element("ol", undefined, "sim-log");
  const details = element("details");
  details.append(element("summary", "Recent events"), logs);
  container.append(
    header,
    actionBar,
    status,
    changed,
    element("h3", "Counters"),
    counterGrid,
    element("h3", "Rollovers & indicators"),
    lightGrid,
    details,
  );
  function update() {
    if (!runtime) return;
    for (const [name, output] of counters)
      output.value = String(runtime.get(name));
    for (const [name, { button, lamps, state, rollover }] of indicators) {
      const obj = runtime.object(name);
      button.setAttribute("aria-pressed", String(obj.value));
      button.disabled = !!runtime.error || !rollover;
      state.textContent = obj.mode;
      const colors = runtime.colors(name);
      colors.forEach((entry, index) => {
        const lamp = lamps[index];
        const valid = CSS.supports("color", entry.color);
        lamp.style.backgroundColor = valid ? entry.color : "#888";
        lamp.title = `${entry.port === null ? "Simulated state" : "Global port " + entry.port}: ${entry.color}${valid ? "" : " (unsupported color)"}`;
      });
    }
    for (const { button, binding } of actions)
      button.disabled =
        !!runtime.error ||
        (binding.enabledWhen?.toLowerCase() === "gameinactive" &&
          runtime.active());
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
    return labels.length ? labels : [{ kind: "internal", text: "Internal" }];
  }
  function addLocations(parent, labels) {
    const row = element("span", undefined, "sim-locations");
    for (const label of labels)
      row.append(
        element("span", label.text, `sim-location sim-location-${label.kind}`),
      );
    parent.append(row);
  }
  function editButton(name, kind) {
    const button = element("button", "Edit blocks", "sim-edit-blocks");
    button.type = "button";
    button.setAttribute("aria-label", "Edit blocks for " + name);
    button.onclick = () => onEdit(name, kind);
    return button;
  }
  function load(game) {
    runtime = null;
    const next = new Simulator(game);
    runtime = next;
    signature = JSON.stringify(game);
    changed.hidden = true;
    counterGrid.replaceChildren();
    lightGrid.replaceChildren();
    actionBar.replaceChildren();
    counters.clear();
    indicators.clear();
    actions.length = 0;
    const counterNames = [...(game.Counters || [])];
    const isInternalCounter = (name) =>
      locationLabels(game, name).every((label) => label.kind === "internal");
    counterNames.sort(
      (a, b) => Number(isInternalCounter(a)) - Number(isInternalCounter(b)),
    );
    for (const name of counterNames) {
      const label = element("label", name, "sim-counter");
      const output = element("input");
      output.readOnly = true;
      output.setAttribute("aria-label", name + " value");
      label.append(output);
      addLocations(label, locationLabels(game, name));
      counterGrid.append(label);
      counters.set(name, output);
    }
    const addAction = (binding) => {
      const button = element(
        "button",
        keyName(binding.activate) === "gamestart"
          ? "Start Game"
          : binding.element || binding.activate,
      );
      if (keyName(binding.activate) === "gamestart")
        button.className = "primary";
      button.onclick = () => {
        runtime.activate(binding.activate);
        update();
      };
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
    for (const binding of game.bindings?.actions || []) addAction(binding);
    if (
      !actions.length &&
      Object.keys(game.Behaviors || {}).some(
        (name) => keyName(name) === "on-gamestart",
      )
    )
      addAction({ activate: "GameStart", enabledWhen: "gameInactive" });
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
      const state = element("span", undefined, "sim-light-state");
      button.append(
        lampRow,
        element("strong", name),
        element(
          "span",
          rollover ? "Rollover · click to trigger" : "Indicator",
          "sim-light-kind",
        ),
        state,
      );
      addLocations(button, locationLabels(game, name));
      if (rollover)
        button.onclick = () => {
          runtime.click(name);
          update();
        };
      const card = element("div", undefined, "sim-light-card");
      card.append(
        button,
        editButton(name, rollover ? "Rollover" : "Indicator"),
      );
      lightGrid.append(card);
      indicators.set(name, { button, lamps, state, rollover });
    }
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
    if (visible && runtime?.pending && !document.hidden) {
      runtime.tick(elapsed);
      update();
    }
  }, 50);
  window.addEventListener("pagehide", () => clearInterval(timer), {
    once: true,
  });
  return {
    enter() {
      const game = getGame();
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
    },
    invalidate() {
      runtime = null;
      signature = "";
    },
  };
}
