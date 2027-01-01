import { normalizeBehaviorCalls } from "./language.js";
import { createSimulatorView } from "./simulator-view.js";
import { createPlayfieldView } from "./playfield-view.js";
import { createBindingsView } from "./bindings-view.js";
import "./style.css";
import { sendGame, readMachineGame } from "./machine.js";
import {
  Blockly,
  toolbox,
  rootTypes,
  loadGame,
  exportGame,
  bodySource,
  setBody,
  renderWorkspace,
} from "./blocks.js";
import {
  availableHardwarePorts,
  emptyGame,
  getSensorLocations,
  isPlayfieldHole,
  migrateSensorLocations,
  parseGameJson,
  renameBindings,
  renameSensorLocations,
  setPlayfieldLocation,
  validIdentifier,
  validateGame,
} from "./model.js";

const $ = (id) => document.getElementById(id);
const handlerDialog = $("handler-dialog");
const embeddedGame = $("simulator-game");
const standaloneViews = new Set(["simulator", "json"]);
if (embeddedGame) {
  for (const tab of document.querySelectorAll("[data-view]")) {
    tab.hidden = !standaloneViews.has(tab.dataset.view);
  }
}
const storageKey = embeddedGame?.dataset.draftKey ?? "pinball-studio-draft-v1";
let base = emptyGame();
let originals = new Map();
let selected = null;
let focusedId = null;
let showAllObjects = false;
let focusedScale = 0.78;
const focusedMinScale = 0.2;
let busy = false;
let currentView = "blocks";
let sourceDirty = false;
let hasChanges = false;
let viewDirty = false;
let refreshTimer;
let toastTimer;
const workspace = Blockly.inject("canvas", {
  media: `${import.meta.env.BASE_URL}media/`,
  toolbox,
  renderer: "zelos",
  grid: { spacing: 22, length: 2, colour: "#d8e1ee", snap: false },
  zoom: {
    controls: true,
    wheel: true,
    startScale: 0.78,
    maxScale: 1.5,
    minScale: focusedMinScale,
  },
  move: { scrollbars: true, drag: true, wheel: false },
  trashcan: true,
  sounds: false,
  theme: Blockly.Theme.defineTheme("pinball", {
    base: Blockly.Themes.Classic,
    fontStyle: { family: "DM Sans, sans-serif", weight: "500", size: 12 },
    componentStyles: {
      workspaceBackgroundColour: "#f5f7fb",
      toolboxBackgroundColour: "#edf1f7",
      flyoutBackgroundColour: "#e8eef7",
      scrollbarColour: "#bcc9da",
      scrollbarOpacity: 0.6,
    },
  }),
});

const simulatorView = createSimulatorView(
  $("simulator-view"),
  checkedGame,
  (name, kind, followSensor = false) => {
    if (followSensor && currentView !== "split") return;
    if (kind === "Counter") {
      const index = (base.Counters || []).findIndex(
        (counter) => counter.toLowerCase() === name.toLowerCase(),
      );
      if (index >= 0) editCounter(index);
      else toast("No counter found for " + name);
      return;
    }
    const wanted = kind === "Behavior" ? "on-" + name : name;
    const root = findObjectRoot(wanted, kind);
    if (!root) {
      toast("No Blockly component found for " + name);
      return;
    }
    if (followSensor) selectRoot(root);
    else openHandlerDialog(root);
  },
  (hole, name, previousName) => {
    const locations = getSensorLocations(base);
    if (locations[hole] !== previousName) {
      toast("This placement changed. Reset the simulation to reload it.");
      return false;
    }
    if (name !== null) {
      const key = name.toLowerCase();
      const exists = workspace.getBlocksByType("pb_rollover", false).some(
        (root) => root.getFieldValue("NAME").toLowerCase() === key,
      );
      const assigned = Object.values(locations).some(
        (location) => location.toLowerCase() === key,
      );
      if (!exists || assigned) {
        toast("This rollover is no longer available. Reset the simulation to reload.");
        return false;
      }
    }
    setSensorLocation(hole, name);
    queueMicrotask(refresh);
    return true;
  },
  (index, binding) => {
    const displays = base.bindings?.display;
    if (JSON.stringify(displays?.[index]) !== JSON.stringify(binding)) {
      toast("This display binding changed. Reset the simulation to reload it.");
      return false;
    }
    displays.splice(index, 1);
    hasChanges = true;
    queueMicrotask(refresh);
    return true;
  },
  openAddObject,
  (image) => {
    if (image) (base.bindings ||= {}).backboxImage = image;
    else if (base.bindings) delete base.bindings.backboxImage;
    hasChanges = true;
    refresh();
  },
  (index, previous, object, region, appearance) => {
    const displays = base.bindings?.display || [];
    if (index >= 0 && JSON.stringify(displays[index]) !== JSON.stringify(previous)) {
      toast("This display binding changed. Reset the simulation to reload it.");
      return null;
    }
    const names = [
      ...(base.Counters || []),
      ...workspace.getBlocksByType("pb_indicator", false).map((block) => block.getFieldValue("NAME")),
    ];
    if (object !== undefined && object !== previous?.object) {
      if (!names.includes(object)) {
        toast("This counter or indicator changed. Reset the simulation to reload it.");
        return null;
      }
      const key = object.toLowerCase();
      const placed = [
        ...Object.values(getSensorLocations(base)),
        ...displays.map((binding) => binding.object),
      ];
      if (previous?.object !== undefined || placed.some((name) => name?.toLowerCase() === key)) {
        toast("Unplace the object before assigning it to an empty display region.");
        return null;
      }
    }
    const used = new Set(displays.map((binding) => String(binding.ID).toLowerCase()));
    let id = previous?.ID;
    if (!id) {
      let number = 1;
      while (used.has(`box${number}`)) number++;
      id = `Box${number}`;
    }
    const binding = { ...previous, ID: id, region, ...appearance };
    if (object === undefined) delete binding.object;
    else binding.object = object;
    (base.bindings ||= {}).display = displays;
    displays[index < 0 ? displays.length : index] = binding;
    hasChanges = true;
    queueMicrotask(refresh);
    return binding;
  },
  deleteSimulatorObject,
  renameSimulatorObject,
);
const playfieldView = createPlayfieldView($("playfield-view"), (hole, name) => {
  setSensorLocation(hole, name);
  refresh();
}, openAddObject);
const bindingsView = createBindingsView($("bindings-form"), () => {
  viewDirty = true;
});

function resetBindingsEditor() {
  const declarations = (type) => Object.fromEntries(
    workspace.getBlocksByType(type, false).map((root) => [root.getFieldValue("NAME"), ""]),
  );
  bindingsView.update({
    ...base,
    Indicators: Object.keys(declarations("pb_indicator")),
    Rollovers: declarations("pb_rollover"),
    Behaviors: declarations("pb_behavior"),
  });
}

function setSensorLocation(hole, name) {
  setPlayfieldLocation(base, hole, name);
  hasChanges = true;
}

function updatePlayfield() {
  playfieldView.update(
    getSensorLocations(base),
    workspace.getBlocksByType("pb_rollover", false).map((root) =>
      root.getFieldValue("NAME")
    ),
    base.bindings || {},
    base.Counters || [],
    workspace.getBlocksByType("pb_indicator", false).map((root) =>
      root.getFieldValue("NAME")
    ),
  );
}

function toast(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    $("toast").hidden = true;
  }, 5000);
}
function confirmReplace(message, alwaysConfirm = false) {
  if (!alwaysConfirm && !hasChanges && !sourceDirty && !viewDirty) return Promise.resolve(true);
  $("confirm-message").textContent = message;
  $("confirm-dialog").showModal();
  return new Promise((resolve) => {
    const finish = (answer) => {
      $("confirm-dialog").close();
      resolve(answer);
    };
    $("confirm-yes").onclick = () => finish(true);
    $("confirm-cancel").onclick = () => finish(false);
    $("confirm-dialog").oncancel = (event) => {
      event.preventDefault();
      finish(false);
    };
  });
}
function collect() {
  const game = exportGame(workspace, base, originals);
  game.name = $("game-name").value;
  return game;
}
function checkedGame(allowSourceDraft = false) {
  if (sourceDirty && !allowSourceDraft)
    throw new Error("Apply your handler source edits before exporting.");
  const game = collect();
  const errors = validateGame(game).filter(
    (issue) => issue.severity === "error",
  );
  if (errors.length)
    throw new Error(errors.map((issue) => issue.message).join("\n"));
  return game;
}
function showIssues(issues) {
  const errors = issues.filter((issue) => issue.severity === "error");
  $("status-dot").className =
    `status-dot ${errors.length ? "error" : issues.length ? "warning" : ""}`;
  $("validation-summary").textContent = errors.length
    ? `${errors.length} issue${errors.length === 1 ? "" : "s"} to resolve`
    : issues.length
      ? `${issues.length} source warning${issues.length === 1 ? "" : "s"}`
      : "Ready to export";
  $("issues").replaceChildren();
  for (const issue of issues) {
    const p = document.createElement("p");
    p.className = issue.severity;
    p.textContent = issue.message;
    $("issues").append(p);
  }
  if (!issues.length) {
    const p = document.createElement("p");
    p.textContent =
      "No structural issues found. Hardware execution is separate from this editor.";
    $("issues").append(p);
  }
}
function refresh() {
  if (busy) return;
  workspace.pinballGame = base;
  let game;
  try {
    game = collect();
    workspace.pinballGame = game;
    simulatorView.checkDefinition(game);
    const issues = validateGame(game);
    showIssues(issues);
    if (!issues.some((issue) => issue.severity === "error")) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(game));
        $("draft-state").textContent = "Saved in this browser";
      } catch (error) {
        if (!embeddedGame) throw error;
        $("draft-state").textContent = "Export JSON to save";
      }
    } else $("draft-state").textContent = "Resolve issues to save";
  } catch (error) {
    showIssues([{ message: error.message, severity: "error" }]);
    $("draft-state").textContent = "Incomplete blocks";
  }
  focusCanvas();
  if (showAllObjects && !handlerDialog.open) layoutObjects();
  if (currentView === "playfield") updatePlayfield();
  renderExplorer();
  if (selected && !sourceDirty) updateInspector();
  const counts = workspace
    .getTopBlocks(false)
    .filter((block) => rootTypes[block.type]).length;
  $("object-count").textContent =
    `${counts} blocks · ${(base.Counters || []).length} counters`;
}
function replaceGame(game) {
  simulatorView.invalidate();
  busy = true;
  Blockly.Events.disable();
  try {
    base = structuredClone(game);
    originals = loadGame(workspace, game);
    selected = null;
    sourceDirty = false;
    viewDirty = false;
    $("game-name").value = game.name;
  } finally {
    Blockly.Events.enable();
    busy = false;
  }
  hasChanges = false;
  workspace.pinballGame = base;
  const first =
    workspace
      .getBlocksByType("pb_rollover", false)
      .find((root) => root.getFieldValue("NAME") === "ARollover") ||
    workspace.getBlocksByType("pb_rollover", false)[0] ||
    workspace.getTopBlocks(false)[0];
  focusedId = first?.id || null;
  selected = first || null;
  workspace.clearUndo();
  arrange();
  refresh();
  updateInspector();
}
function rootOf(block) {
  if (!block) return null;
  const root = block.getRootBlock();
  return rootTypes[root.type] ? root : null;
}
function selectRoot(root, center = true) {
  if (sourceDirty && selected?.id !== root?.id) {
    toast("Apply your source edits before selecting another object.");
    return;
  }
  selected = root;
  if (root) {
    focusedId = root.id;
    if (showAllObjects && root.type === "pb_indicator" && !handlerDialog.open) setOverview(false);
    else focusCanvas();
    root.select();
    if (center) {
      if (currentView !== "split") switchView(embeddedGame ? "simulator" : "blocks");
      if (showAllObjects) workspace.centerOnBlock(root.id);
      else workspace.scroll(0, 0);
    }
  } else $("workspace-title").textContent = "All game objects";
  updateInspector();
  renderExplorer();
}
function renderExplorer() {
  const query = $("search").value.toLowerCase();
  $("object-list").replaceChildren();
  const groups = [
    [
      "Counters",
      "#6B9B82",
      (base.Counters || []).map((name, index) => ({ name, counter: index })),
    ],
    ...Object.entries(rootTypes).map(([type, title]) => [
      title === "Behavior"
        ? "Behaviors"
        : title === "Rollover"
          ? "Rollovers"
          : "Indicators",
      { Indicator: "#9773CF", Rollover: "#D78B31", Behavior: "#4388CE" }[title],
      workspace
        .getTopBlocks(false)
        .filter((root) => root.type === type)
        .map((root) => ({ name: root.getFieldValue("NAME"), root })),
    ]),
  ];
  for (const [name, color, entries] of groups) {
    const section = document.createElement("section");
    section.className = "object-group";
    section.style.setProperty("--group-color", color);
    const heading = document.createElement("div");
    heading.className = "group-heading";
    const marker = document.createElement("span");
    marker.className = "group-marker";
    const label = document.createElement("span");
    label.textContent = name;
    const count = document.createElement("span");
    count.className = "count";
    count.textContent = entries.length;
    heading.append(marker, label, count);
    section.append(heading);
    for (const entry of entries.filter((item) =>
      item.name.toLowerCase().includes(query),
    )) {
      const row = document.createElement("button");
      row.className = `object-row ${selected?.id === entry.root?.id && entry.root ? "selected" : ""}`;
      const symbol = document.createElement("span");
      symbol.className = "object-symbol";
      symbol.textContent = entry.root ? "◇" : "#";
      const text = document.createElement("span");
      text.className = "object-name";
      text.textContent = entry.name;
      row.title = entry.name;
      row.append(symbol, text);
      row.onclick = () =>
        entry.root ? selectRoot(entry.root) : editCounter(entry.counter);
      section.append(row);
    }
    $("object-list").append(section);
  }
}
function editCounter(index) {
  if (sourceDirty) {
    toast("Apply the handler source first.");
    return;
  }
  delete $("add-dialog").dataset.hole;
  delete $("add-dialog").dataset.createKind;
  delete $("add-dialog").dataset.backbox;
  $("object-display-field").hidden = true;
  $("object-display").disabled = true;
  $("add-dialog").dataset.counterIndex = String(index);
  $("add-dialog").querySelector("h2").textContent = "Edit counter";
  $("object-kind").value = "Counter";
  $("object-kind").disabled = true;
  $("object-kind-field").hidden = true;
  $("object-name").value = base.Counters[index];
  $("add-error").textContent = "";
  $("add-form").querySelector("[type=submit]").textContent = "Save counter";
  updateObjectPorts();
  $("add-dialog").showModal();
}
function updateInspector() {
  if (selected?.isDisposed()) selected = null;
  $("inspector-empty").hidden = !!selected;
  $("inspector-content").hidden = !selected;
  if (!selected || sourceDirty) return;
  const name = selected.getFieldValue("NAME");
  $("handler-dialog-title").textContent = name;
  const indicator = selected.type === "pb_indicator";
  $("selected-type").textContent = rootTypes[selected.type].toUpperCase();
  $("selected-name").textContent = name;
  $("handler-source").disabled = indicator;
  $("handler-source").classList.remove("inspector-source-dirty");
  $("apply-handler").hidden = indicator;
  $("source-note").textContent = indicator
    ? "Internal until a hardware or touchscreen binding maps this name."
    : "Apply source edits to rebuild this handler’s blocks.";
  try {
    const generated = indicator ? "" : bodySource(selected);
    const original = originals.get(selected.id);
    $("handler-source").value =
      original && original.generated === generated
        ? original.source
        : generated;
  } catch (error) {
    $("handler-source").value = "";
    $("source-note").textContent = error.message;
  }
  const summary = $("selected-bindings");
  summary.replaceChildren();
  const hardware = (base.bindings?.hardware || []).filter(
    (entry) => entry.object?.toLowerCase() === name.toLowerCase(),
  );
  const displays = (base.bindings?.display || []).filter(
    (entry) => entry.object?.toLowerCase() === name.toLowerCase(),
  );
  for (const entry of hardware) {
    const tag = document.createElement("span");
    tag.textContent = `Port ${entry.port} · ${entry.kind}`;
    summary.append(tag);
  }
  for (const entry of displays) {
    const tag = document.createElement("span");
    tag.textContent = `Screen · ${entry.ID}`;
    summary.append(tag);
  }
  if (!hardware.length && !displays.length)
    summary.textContent =
      selected.type === "pb_behavior"
        ? "Called through Run() or a configured callback."
        : "No visual binding";
}
function focusCanvas() {
  if (!workspace.getBlockById(focusedId)) {
    focusedId =
      workspace.getTopBlocks(false).find((root) => rootTypes[root.type])?.id ||
      null;
  }
  for (const root of workspace.getTopBlocks(false)) {
    const visible =
      !rootTypes[root.type] ||
      (showAllObjects && !handlerDialog.open ? root.type !== "pb_indicator" : root.id === focusedId);
    const svg = root.getSvgRoot();
    if (svg) svg.style.display = visible ? "" : "none";
    for (const child of root.getDescendants(false))
      child.setConnectionTracking(visible);
  }
  const root = workspace.getBlockById(focusedId);
  const overviewButton = $("all-objects");
  overviewButton.setAttribute("aria-pressed", String(showAllObjects));
  overviewButton.textContent = showAllObjects
    ? "Show Individual Objects"
    : "Show All Objects";
  if (showAllObjects) $("workspace-title").textContent = "Rollovers and behaviors";
  else if (root) $("workspace-title").textContent = root.getFieldValue("NAME");
  else $("workspace-title").textContent = "Add an object to start";
}
const handlerCanvasHome = $("canvas").parentElement;
let handlerWidgetParents = [];
let handlerViewport;
let handlerRoot;
let handlerRootWasDeletable;

function handlerMessage(message) {
  const status = $("handler-dialog-status");
  status.textContent = message;
  status.hidden = !message;
}

function closeBlocklyPopups() {
  Blockly.WidgetDiv.hide();
  Blockly.DropDownDiv.hideWithoutAnimation();
  Blockly.Tooltip.hide();
}

function selectHandlerTab(tab) {
  if (tab === "blocks" && sourceDirty) {
    handlerMessage("Apply or discard the text edits before switching to Blocks.");
    return false;
  }
  closeBlocklyPopups();
  for (const name of ["blocks", "text"]) {
    const active = name === tab;
    const button = $(`handler-${name}-tab`);
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
    $(`handler-${name}-pane`).hidden = !active;
  }
  handlerMessage("");
  if (tab === "blocks") Blockly.svgResize(workspace);
  return true;
}

function openHandlerDialog(root) {
  if (sourceDirty && selected?.id !== root.id) {
    toast("Apply your source edits before selecting another object.");
    return;
  }
  closeBlocklyPopups();
  handlerViewport = { x: workspace.scrollX, y: workspace.scrollY };
  handlerRoot = root;
  handlerRootWasDeletable = root.isDeletable();
  root.setDeletable(false);
  const widgets = [
    Blockly.WidgetDiv.getDiv(), Blockly.DropDownDiv.getContentDiv().parentElement, Blockly.Tooltip.getDiv(),
  ].filter(Boolean);
  handlerWidgetParents = widgets.map((node) => [node, node.parentElement]);
  handlerDialog.append(...widgets);
  $("handler-blocks-pane").append($("canvas"));
  $("dialog-source-slot").append($("handler-source-panel"));
  $("canvas").hidden = false;
  handlerDialog.showModal();
  selectRoot(root, false);
  const tab = sourceDirty ? "text" : "blocks";
  $("discard-handler-text").hidden = !sourceDirty;
  selectHandlerTab(tab);
  if (tab === "blocks") workspace.centerOnBlock(root.id);
  $(`handler-${tab}-tab`).focus();
}

function canCloseHandlerDialog() {
  if (!sourceDirty) return true;
  handlerMessage("Apply or discard the text edits before closing.");
  return false;
}

$("handler-dialog-close").onclick = () => {
  if (canCloseHandlerDialog()) handlerDialog.close();
};
handlerDialog.oncancel = (event) => {
  if (!canCloseHandlerDialog()) event.preventDefault();
};
handlerDialog.onclose = () => {
  closeBlocklyPopups();
  for (const [node, parent] of handlerWidgetParents) parent.append(node);
  handlerWidgetParents = [];
  handlerCanvasHome.append($("canvas"));
  $("inspector-source-slot").append($("handler-source-panel"));
  $("canvas").hidden = currentView !== "blocks" && currentView !== "split";
  if (!handlerRoot.isDisposed()) handlerRoot.setDeletable(handlerRootWasDeletable);
  handlerRoot = null;
  focusCanvas();
  if (!$("canvas").hidden) Blockly.svgResize(workspace);
  workspace.scroll(handlerViewport.x, handlerViewport.y);
};
for (const tab of ["blocks", "text"]) {
  const button = $(`handler-${tab}-tab`);
  button.onclick = () => selectHandlerTab(tab);
  button.onkeydown = (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? "blocks" : event.key === "End" ? "text" :
      tab === "blocks" ? "text" : "blocks";
    if (selectHandlerTab(next)) $(`handler-${next}-tab`).focus();
  };
}
$("discard-handler-text").onclick = () => {
  sourceDirty = false;
  $("discard-handler-text").hidden = true;
  handlerMessage("");
  updateInspector();
  $("handler-source").focus();
};
function layoutObjects() {
  const roots = [
    ...workspace.getBlocksByType("pb_rollover", false),
    ...workspace.getBlocksByType("pb_behavior", false),
  ];
  const x = 35;
  const gap = 64;
  let y = 35;
  Blockly.Events.disable();
  try {
    for (const root of roots) {
      const bounds = root.getBoundingRectangle();
      const dx = x - bounds.left;
      const dy = y - bounds.top;
      if (dx || dy) root.moveBy(dx, dy);
      y += bounds.bottom - bounds.top + gap;
    }
  } finally {
    Blockly.Events.enable();
  }
}
function arrange() {
  Blockly.Events.disable();
  try {
    for (const root of workspace.getTopBlocks(false)) {
      const at = root.getRelativeToSurfaceXY();
      root.moveBy(35 - at.x, 35 - at.y);
    }
  } finally {
    Blockly.Events.enable();
  }
  focusCanvas();
  if (showAllObjects) layoutObjects();
  workspace.scroll(0, 0);
}
function switchView(view) {
  if (embeddedGame && !standaloneViews.has(view)) view = "simulator";
  if (view === currentView && viewDirty) return;
  if (viewDirty && view !== currentView) {
    toast("Apply or discard the edits in this view first.");
    return;
  }
  if (view !== "blocks" && view !== "split" && sourceDirty) {
    toast("Apply your handler source edits first.");
    return;
  }
  try {
    if (view === "simulator") simulatorView.enter();
    if (view === "split") simulatorView.enter(checkedGame(true));
    if (view === "json")
      $("json-source").value = JSON.stringify(collect(), null, 2);
    if (view === "bindings") resetBindingsEditor();
  } catch (error) {
    toast(error.message);
    return;
  }
  if (view !== "simulator" && view !== "split") simulatorView.leave();
  currentView = view;
  const shell = document.querySelector(".shell");
  shell.classList.toggle("blocks-view", view === "blocks");
  shell.classList.toggle("split-view", view === "split");
  shell.querySelector(".explorer").hidden = view !== "blocks";
  shell.querySelector(".inspector").hidden = view !== "blocks";
  document.querySelector(".blocks-pane").hidden =
    view !== "blocks" && view !== "split";
  $("canvas").hidden = view !== "blocks" && view !== "split";
  $("workspace-label").hidden = view !== "blocks" && view !== "split";
  $("json-view").hidden = view !== "json";
  $("bindings-view").hidden = view !== "bindings";
  $("playfield-view").hidden = view !== "playfield";
  if (view === "playfield") updatePlayfield();
  $("simulator-view").hidden = view !== "simulator" && view !== "split";
  document.querySelector(".canvas-actions").hidden =
    view !== "blocks" && view !== "split";
  for (const tab of document.querySelectorAll("[data-view]"))
    tab.classList.toggle("active", tab.dataset.view === view);
  if (view === "blocks" || view === "split") Blockly.svgResize(workspace);
}
function updateReferences(oldName, newName, behavior = false) {
  let from = oldName;
  let to = newName;
  if (behavior) {
    if (!/^on-/i.test(from) || !/^on-/i.test(to)) return;
    from = from.slice(3);
    to = to.slice(3);
  } else renameBindings(base, from, to);
  for (const block of workspace.getAllBlocks(false)) {
    if (block.getField("OBJECT")) {
      if (block.getFieldValue("OBJECT")?.toLowerCase() === from.toLowerCase())
        block.setFieldValue(to, "OBJECT");
    }
    if (
      block.type === "pb_reference" &&
      block.getFieldValue("VALUE")?.toLowerCase() === from.toLowerCase()
    )
      block.setFieldValue(to, "VALUE");
  }
  for (const action of base.bindings?.actions || []) {
    if (action.activate?.toLowerCase() === from.toLowerCase())
      action.activate = to;
  }
}
workspace.addChangeListener((event) => {
  if (busy) return;
  if (event.type === Blockly.Events.SELECTED) {
    const root =
      rootOf(workspace.getBlockById(event.newElementId)) ||
      workspace.getBlockById(focusedId);
    if (sourceDirty && selected?.id !== root?.id) return;
    if (root) {
      focusedId = root.id;
      focusCanvas();
    }
    selected = root;
    updateInspector();
    renderExplorer();
    return;
  }
  if (event.isUiEvent) return;
  if (
    event.type === Blockly.Events.BLOCK_CHANGE &&
    event.element === "field" &&
    event.name === "NAME"
  ) {
    const root = workspace.getBlockById(event.blockId);
    updateReferences(
      event.oldValue,
      event.newValue,
      root?.type === "pb_behavior",
    );
    if (root?.type === "pb_rollover")
      renameSensorLocations(base, event.oldValue, event.newValue);
  }
  hasChanges = true;
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refresh, 180);
});
$("search").oninput = renderExplorer;
$("game-name").oninput = () => {
  hasChanges = true;
  refresh();
};
$("handler-source").oninput = () => {
  sourceDirty = true;
  $("handler-source").classList.add("inspector-source-dirty");
  if (handlerDialog.open) {
    $("discard-handler-text").hidden = false;
    handlerMessage("");
  }
};
$("json-source").oninput = () => {
  viewDirty = true;
};
$("apply-handler").onclick = () => {
  if (!selected) return;
  const source = normalizeBehaviorCalls(
    $("handler-source").value.replace(/\r\n?/g, "\n"),
  );
  Blockly.Events.setGroup(true);
  try {
    setBody(selected, source);
    renderWorkspace(workspace);
    originals.set(selected.id, { source, generated: bodySource(selected) });
    sourceDirty = false;
    hasChanges = true;
    refresh();
    updateInspector();
    if (handlerDialog.open) {
      $("discard-handler-text").hidden = true;
      handlerMessage("Handler updated.");
    } else toast("Handler updated");
  } catch (error) {
    if (handlerDialog.open) handlerMessage(error.message);
    else toast(error.message);
  } finally {
    Blockly.Events.setGroup(false);
  }
};
function findObjectRoot(name, kind) {
  return workspace.getTopBlocks(false).find(
    (block) => rootTypes[block.type] === kind &&
      block.getFieldValue("NAME").toLowerCase() === name.toLowerCase(),
  );
}
function renameSimulatorObject(oldName, kind, name) {
  if (sourceDirty) {
    toast("Apply your handler source edits before renaming a game object.");
    return false;
  }
  if (!validIdentifier(name)) {
    toast("Use a letter or underscore first, followed by letters, digits, or underscores.");
    return false;
  }
  const key = oldName.toLowerCase();
  const index = kind === "Counter" ? (base.Counters || []).findIndex(
    (counter) => counter.toLowerCase() === key,
  ) : -1;
  const root = kind === "Counter" ? undefined : findObjectRoot(oldName, kind);
  if (index < 0 && !root) {
    toast("This object is no longer available. Reset the simulation to reload.");
    return false;
  }
  const names = [
    ...(base.Counters || []).filter((_, counterIndex) => counterIndex !== index),
    ...workspace.getTopBlocks(false).filter(
      (block) => block !== root && (block.type === "pb_indicator" || block.type === "pb_rollover"),
    ).map((block) => block.getFieldValue("NAME")),
  ];
  if (names.some((existing) => existing.toLowerCase() === name.toLowerCase())) {
    toast("That name already exists (ignoring case).");
    return false;
  }
  Blockly.Events.setGroup(true);
  try {
    if (root) root.setFieldValue(name, "NAME");
    else base.Counters[index] = name;
    updateReferences(oldName, name);
    if (kind === "Rollover") renameSensorLocations(base, oldName, name);
  } finally {
    Blockly.Events.setGroup(false);
  }
  hasChanges = true;
  refresh();
  return true;
}

async function deleteSimulatorObject(name, kind) {
  if (sourceDirty) {
    toast("Apply your handler source edits before deleting a game object.");
    return;
  }
  const index = kind === "Counter" ? (base.Counters || []).findIndex(
    (counter) => counter.toLowerCase() === name.toLowerCase(),
  ) : -1;
  const root = kind === "Counter" ? undefined : findObjectRoot(name, kind);
  if (index < 0 && !root) {
    toast("This object is no longer available. Reset the simulation to reload.");
    return;
  }
  if (!await confirmReplace(`Delete ${name}? Existing bindings and handler references may need to be reassigned.`, true))
    return;
  if (root) {
    if (selected === root) selected = null;
    root.dispose(false);
  } else {
    base.Counters.splice(index, 1);
  }
  hasChanges = true;
  refresh();
  updateInspector();
  toast(`${name} deleted. Reset simulation to reload.`);
}

$("delete-object").onclick = async () => {
  if (!selected) return;
  const root = selected;
  if (
    !(await confirmReplace(
      `Delete ${root.getFieldValue("NAME")}? Hardware bindings are retained so you can reassign them.`,
    ))
  )
    return;
  sourceDirty = false;
  selected = null;
  root.dispose(false);
  refresh();
  updateInspector();
};
$("validation-toggle").onclick = () => {
  $("issues").hidden = !$("issues").hidden;
};
for (const tab of document.querySelectorAll("[data-view]"))
  tab.onclick = () => switchView(tab.dataset.view);
$("arrange").onclick = arrange;
function setOverview(enabled) {
  if (!enabled) workspace.setScale(focusedScale);
  else {
    focusedScale = workspace.scale;
    Blockly.Events.disable();
    try {
      for (const root of workspace.getTopBlocks(false))
        root.setCollapsed(false);
    } finally {
      Blockly.Events.enable();
    }
  }
  showAllObjects = enabled;
  workspace.options.zoomOptions.minScale = showAllObjects ? 0.05 : focusedMinScale;
  arrange();
  const roots = workspace.getTopBlocks(false);
  $("collapse").textContent = roots.some((root) => !root.isCollapsed())
    ? "Collapse"
    : "Expand";
}
$("all-objects").onclick = () => setOverview(!showAllObjects);
$("fit").onclick = () => {
  if (showAllObjects) {
    workspace.zoomToFit();
    return;
  }
  workspace.setScale(0.85);
  workspace.scroll(0, 0);
};
$("collapse").onclick = () => {
  const roots = workspace.getTopBlocks(false);
  const collapse = roots.some((block) => !block.isCollapsed());
  roots.forEach((block) => block.setCollapsed(collapse));
  arrange();
  $("collapse").textContent = collapse ? "Expand" : "Collapse";
};
$("open-file").onclick = () => $("file").click();
$("send-machine").onclick = async () => {
  $("send-machine").disabled = true;
  try {
    if (viewDirty) throw new Error("Apply edits in the current view before sending.");
    $("machine-status").textContent = "Validating and saving on the machine...";
    const status = await sendGame(checkedGame());
    const message = `Saved ${status.name}. ${status.ready ? "Press START on the touchscreen." : status.message}`;
    $("machine-status").textContent = message;
    toast(message);
  } catch (error) {
    $("machine-status").textContent = error.message;
    toast(error.message);
  } finally { $("send-machine").disabled = false; }
};
$("read-machine").onclick = async () => {
  $("read-machine").disabled = true;
  try {
    const game = parseGameJson(await readMachineGame());
    if (await confirmReplace("Replace the current workspace with the machine's saved game? Export first to keep a separate copy.")) {
      replaceGame(game); switchView("blocks");
      $("machine-status").textContent = `Opened ${game.name} from the machine.`;
      toast("Machine game opened");
    }
  } catch (error) {
    $("machine-status").textContent = error.message; toast(error.message);
  } finally { $("read-machine").disabled = false; }
};
$("file").onchange = async () => {
  const file = $("file").files[0];
  if (!file) return;
  try {
    const game = parseGameJson(await file.text());
    if (
      await confirmReplace(
        "Replace the current workspace with this JSON file? Export first to keep a separate copy.",
      )
    ) {
      replaceGame(game);
      switchView("blocks");
      toast(`Opened ${file.name}`);
    }
  } catch (error) {
    toast(error.message);
  }
  $("file").value = "";
};
$("export").onclick = () => {
  try {
    if (viewDirty)
      throw new Error("Apply edits in the current view before exporting.");
    const game = checkedGame();
    const blob = new Blob([JSON.stringify(game, null, 2) + "\n"], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${
      game.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "pinball"
    }.game.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    hasChanges = false;
    toast("Game JSON exported");
  } catch (error) {
    toast(error.message);
    $("issues").hidden = false;
  }
};
$("apply-json").onclick = () => {
  try {
    const game = parseGameJson($("json-source").value);
    viewDirty = false;
    replaceGame(game);
    hasChanges = true;
    switchView("blocks");
    toast("JSON applied");
  } catch (error) {
    toast(error.message);
  }
};
$("apply-bindings").onclick = () => {
  if (!$("bindings-form").reportValidity()) return;
  try {
    const game = collect();
    const { declarations, renames } = bindingsView.prepareHardwareChanges(game);
    const parsed = parseGameJson(JSON.stringify(game));
    Blockly.Events.setGroup(true);
    try {
      for (const { oldName, name } of renames) {
        const matches = (value) => value.toLowerCase() === oldName.toLowerCase();
        const root = workspace.getTopBlocks(false).find((block) =>
          ["pb_rollover", "pb_indicator"].includes(block.type) && matches(block.getFieldValue("NAME")),
        );
        if (root) root.setFieldValue(name, "NAME");
        else {
          const index = base.Counters?.findIndex(matches);
          if (index >= 0) base.Counters[index] = name;
        }
        updateReferences(oldName, name);
      }
      for (const [kind, name] of declarations) {
        createObjectRoot(kind, name).moveBy(35, 35);
      }
    } finally {
      Blockly.Events.setGroup(false);
    }
    base.bindings = parsed.bindings;
    if (parsed.sensorLocations) base.sensorLocations = parsed.sensorLocations;
    else delete base.sensorLocations;
    viewDirty = false;
    hasChanges = true;
    refresh();
    switchView("bindings");
    toast("Bindings updated");
  } catch (error) {
    toast(error.message);
  }
};
function createObjectRoot(kind, name) {
  const type = Object.keys(rootTypes).find((key) => rootTypes[key] === kind);
  const root = workspace.newBlock(type);
  root.setFieldValue(name, "NAME");
  root.initSvg();
  root.render();
  return root;
}
function usesHardwarePort(kind, hole) {
  return kind === "Rollover" || (kind === "Indicator" && Boolean(hole));
}

function updateObjectPorts() {
  const requiresPort = usesHardwarePort(
    $("object-kind").value, $("add-dialog").dataset.hole,
  );
  const ports = requiresPort ? availableHardwarePorts(base) : [];
  const picker = $("object-port");
  $("object-port-field").hidden = !requiresPort;
  picker.disabled = !requiresPort || !ports.length;
  picker.replaceChildren(
    ...ports.map((port) => new Option(String(port), String(port))),
  );
  if (requiresPort && !ports.length)
    picker.append(new Option("No ports available", ""));
  $("add-form").querySelector("[type=submit]").disabled = requiresPort && !ports.length;
}

function openAddObject({ kind, hole, backbox = false } = {}) {
  if (kind && sourceDirty) {
    toast("Apply your handler source edits before creating a game object.");
    return;
  }
  if (hole && (!isPlayfieldHole(hole) || getSensorLocations(base)[hole])) {
    toast("This hole is no longer empty.");
    return;
  }
  const dialog = $("add-dialog");
  delete dialog.dataset.counterIndex;
  delete dialog.dataset.hole;
  delete dialog.dataset.createKind;
  delete dialog.dataset.backbox;
  if (hole) dialog.dataset.hole = hole;
  if (kind) dialog.dataset.createKind = kind;
  if (backbox) dialog.dataset.backbox = "true";
  if (kind) {
    const location = hole ? ` at ${hole}` : backbox ? " on backbox" : "";
    dialog.querySelector("h2").textContent = `Create ${kind.toLowerCase()}${location}`;
    $("object-kind").value = kind;
  } else dialog.querySelector("h2").textContent = "Add game object";
  $("object-kind").disabled = Boolean(kind);
  $("object-kind-field").hidden = false;
  $("object-name").value = "";
  $("object-display").value = "";
  $("object-display").disabled = !backbox;
  $("object-display-field").hidden = !backbox;
  $("add-error").textContent = "";
  $("add-form").querySelector("[type=submit]").textContent = kind ? "Create" : "Add object";
  updateObjectPorts();
  dialog.showModal();
}
$("add-object").onclick = () => openAddObject();
$("object-kind").onchange = updateObjectPorts;
$("discard-json").onclick = () => {
  viewDirty = false;
  switchView("json");
};
$("discard-bindings").onclick = () => {
  viewDirty = false;
  switchView("bindings");
};
$("close-dialog").onclick = () => $("add-dialog").close();
$("add-form").onsubmit = (event) => {
  event.preventDefault();
  const hole = $("add-dialog").dataset.hole;
  const createKind = $("add-dialog").dataset.createKind;
  const backbox = $("add-dialog").dataset.backbox === "true";
  const kind = createKind || $("object-kind").value;
  const name = $("object-name").value.trim();
  const editing = $("add-dialog").dataset.counterIndex;
  if (hole && getSensorLocations(base)[hole]) {
    $("add-error").textContent = "This hole is no longer empty.";
    return;
  }
  const game = collect();
  if (kind === "Behavior" ? !name : !validIdentifier(name)) {
    $("add-error").textContent =
      "Use a letter or underscore first, then letters, digits or underscores. Reserved words are excluded.";
    return;
  }
  const names =
    kind === "Behavior"
      ? Object.keys(game.Behaviors || {})
      : [
          ...(game.Counters || []).filter(
            (_, index) => String(index) !== editing,
          ),
          ...(game.Indicators || []),
          ...Object.keys(game.Rollovers || {}),
        ];
  if (names.some((value) => value.toLowerCase() === name.toLowerCase())) {
    $("add-error").textContent = "That name already exists (ignoring case).";
    return;
  }
  const portValue = $("object-port").value;
  const port = Number(portValue);
  const displayId = $("object-display").value.trim() || name;
  if (backbox && base.bindings?.display?.some(
    (binding) => String(binding.ID).toLowerCase() === displayId.toLowerCase(),
  )) {
    $("add-error").textContent = "This backbox display ID is already bound.";
    return;
  }
  const requiresPort = usesHardwarePort(kind, hole);
  if (requiresPort && (!portValue || !availableHardwarePorts(base).includes(port))) {
    updateObjectPorts();
    $("add-error").textContent = "Choose an unused hardware port.";
    return;
  }
  if (kind === "Counter") {
    base.Counters ||= [];
    if (editing !== undefined) {
      const old = base.Counters[Number(editing)];
      base.Counters[Number(editing)] = name;
      updateReferences(old, name);
    } else base.Counters.push(name);
  } else {
    const root = createObjectRoot(kind, name);
    if (requiresPort) {
      const binding = kind === "Rollover"
        ? { port, object: name, kind: "sensor", activation: "ballArrival" }
        : { port, object: name, kind: "led" };
      if (hole) binding.location = hole;
      base.bindings ||= {};
      (base.bindings.hardware ||= []).push(binding);
    }
    if (backbox) {
      base.bindings ||= {};
      (base.bindings.display ||= []).push({ object: name, ID: displayId });
    }
    if (createKind) {
      root.moveBy(35, 35);
    } else {
      const metrics = workspace.getMetrics();
      root.moveBy(
        (metrics.viewLeft + 120) / workspace.scale,
        (metrics.viewTop + 70) / workspace.scale,
      );
      selectRoot(root);
    }
  }
  $("add-dialog").close();
  hasChanges = true;
  refresh();
  if (createKind && (currentView === "simulator" || currentView === "split"))
    toast(`${name} created. Reset simulation to use it.`);
};
$("new-game").onclick = async () => {
  if (
    await confirmReplace(
      "Start a new game? Export first to keep your current game.",
    )
  ) {
    replaceGame(emptyGame());
    switchView("blocks");
    hasChanges = true;
  }
};
async function sampleGame() {
  if (embeddedGame) return parseGameJson(embeddedGame.textContent);
  const response = await fetch("/red-baron.game.json");
  if (!response.ok)
    throw new Error("Could not load the bundled Red Baron example.");
  return parseGameJson(await response.text());
}
$("sample").onclick = async () => {
  try {
    const game = await sampleGame();
    if (
      await confirmReplace(
        `Replace this workspace with the bundled ${game.name} game?`,
      )
    ) {
      replaceGame(game);
      switchView("blocks");
      toast(`${game.name} loaded`);
    }
  } catch (error) {
    toast(error.message);
  }
};
document.addEventListener("keydown", (event) => {
  if (!(event.ctrlKey || event.metaKey)) return;
  if (event.key.toLowerCase() === "s") {
    event.preventDefault();
    $("export").click();
  }
  if (event.key.toLowerCase() === "o") {
    event.preventDefault();
    $("open-file").click();
  }
});
window.addEventListener("beforeunload", (event) => {
  if (sourceDirty || viewDirty) {
    event.preventDefault();
    event.returnValue = "";
  }
});
new ResizeObserver(() => Blockly.svgResize(workspace)).observe($("canvas"));

function migrateDraftSensorLocations(game) {
  const key = "pinball-studio-playfield-v1:" + game.name.trim();
  const marker = key + ":migrated";
  try {
    if (localStorage.getItem(marker)) return;
    const legacy = localStorage.getItem(key);
    if (!legacy) return;
    if (!Object.hasOwn(game, "sensorLocations") && !Object.keys(getSensorLocations(game)).length) {
      const locations = Object.entries(JSON.parse(legacy)).filter(
        ([hole, name]) => isPlayfieldHole(hole) && validIdentifier(name),
      );
      game.sensorLocations = Object.fromEntries(locations);
      migrateSensorLocations(game);
    }
    return marker;
  } catch {
    toast("Could not load earlier browser-only sensor locations.");
  }
}

async function initialize() {
  try {
    let draft;
    try {
      draft = localStorage.getItem(storageKey);
    } catch (error) {
      if (!embeddedGame) throw error;
    }
    const game = draft ? parseGameJson(draft) : await sampleGame();
    const marker = draft && !embeddedGame && migrateDraftSensorLocations(game);
    replaceGame(game);
    if (embeddedGame) {
      document.title = game.name;
      document.querySelector(".machine-actions").hidden = true;
      $("sample").textContent = "Load embedded game";
      switchView("simulator");
    }
    if (marker) {
      try {
        if (localStorage.getItem(storageKey) === JSON.stringify(collect()))
          localStorage.setItem(marker, "1");
      } catch {
        toast("Could not mark earlier browser-only sensor locations as migrated.");
      }
    }
  } catch (error) {
    replaceGame(emptyGame());
    toast(error.message);
  }
}
initialize();

// Read-only inspection hooks for local UI verification.
window.pinballStudio = { workspace, getGame: collect };
