import { parseProgram, normalizeBehaviorCalls } from "./language.js";

const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;
export function validIdentifier(name) {
  return (
    typeof name === "string" &&
    identifier.test(name) &&
    !/^(if|else|on|off)$/i.test(name)
  );
}
const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export const playfieldColumns = "ABCDEFGHIJKL";
export const playfieldRows = 9;
export const backboxWidth = 800;
export const backboxHeight = 480;

export function isBackboxRegion(region) {
  if (!isObject(region)) return false;
  const { x, y, width, height } = region;
  return [x, y, width, height].every(Number.isSafeInteger) &&
    x >= 0 && y >= 0 && width > 0 && height > 0 &&
    x + width <= backboxWidth && y + height <= backboxHeight;
}

function migrateBackboxDisplays(game) {
  const layout = [
    ["credits", "Credits"], ["ballnumber", "Ball Number"], ["score", "Score"],
    ["bonus", "Bonus"], ["matchvalue", "Match Value"], ["bonusdoubler", "Bonus Doubler"],
  ];
  const display = game.bindings?.display || [];
  const legacy = layout.map(([id]) =>
    display.find((binding) => String(binding.ID).toLowerCase() === id),
  );
  if (!legacy.every(Boolean)) return;
  for (const [index, binding] of legacy.entries()) {
    binding.label ??= layout[index][1];
    binding.region ??= {
      x: 24 + (index % 3) * 256,
      y: 88 + Math.floor(index / 3) * 108,
      width: 240,
      height: 96,
    };
  }
}

export function isPlayfieldHole(id) {
  return typeof id === "string" && /^(?:[A-K][1245678]|[ABDFGHIJ][39]|L1)$/.test(id);
}

const isSensorBinding = (binding) =>
  binding.kind === "sensor" || binding.kind === "sensorLed";
const canHaveLocation = (binding) => isSensorBinding(binding) || binding.kind === "led";
export const defaultHardwarePortCount = 18;

function configuredHardwarePortCount(game) {
  const nested = game.bindings?.hardwarePortCount;
  return nested === undefined ? game.hardwarePortCount : nested;
}

export function availableHardwarePorts(game) {
  const used = new Set(
    (game.bindings?.hardware || []).map((binding) => binding.port),
  );
  const count = configuredHardwarePortCount(game) ?? defaultHardwarePortCount;
  return Array.from({ length: count }, (_, port) => port).filter(
    (port) => !used.has(port),
  );
}

export function getSensorLocations(game) {
  const locations = { ...game.sensorLocations };
  for (const binding of game.bindings?.hardware || []) {
    if (canHaveLocation(binding) && isPlayfieldHole(binding.location))
      locations[binding.location] = binding.object;
  }
  return locations;
}

export function migrateSensorLocations(game) {
  const legacy = game.sensorLocations;
  if (!legacy || !Object.keys(legacy).length) return;
  const hardware = game.bindings?.hardware || [];
  const sensors = hardware.filter(isSensorBinding);
  const claimed = new Map(
    hardware.filter((binding) => canHaveLocation(binding) && binding.location).map(
      (binding) => [binding.location, binding],
    ),
  );
  const legacyCounts = new Map();
  for (const name of Object.values(legacy)) {
    const key = name.toLowerCase();
    legacyCounts.set(key, (legacyCounts.get(key) || 0) + 1);
  }
  for (const [hole, name] of Object.entries(legacy)) {
    const key = name.toLowerCase();
    const occupying = claimed.get(hole);
    if (occupying) {
      if (String(occupying.object).toLowerCase() === key) delete legacy[hole];
      continue;
    }
    if (legacyCounts.get(key) !== 1) continue;
    const ports = sensors.filter((binding) => String(binding.object).toLowerCase() === key);
    if (ports.length !== 1 || ports[0].location) continue;
    ports[0].location = hole;
    claimed.set(hole, ports[0]);
    delete legacy[hole];
  }
  if (!Object.keys(legacy).length) delete game.sensorLocations;
}

export function setPlayfieldLocation(game, hole, name) {
  if (
    name !== null &&
    getSensorLocations(game)[hole]?.toLowerCase() === name.toLowerCase()
  ) return;
  for (const binding of game.bindings?.hardware || []) {
    if (binding.location === hole) delete binding.location;
  }
  if (game.sensorLocations) {
    delete game.sensorLocations[hole];
    if (!Object.keys(game.sensorLocations).length) delete game.sensorLocations;
  }
  if (name !== null) {
    (game.sensorLocations ||= {})[hole] = name;
    migrateSensorLocations(game);
  }
}

// JSON.parse would silently discard an exact duplicate key before validation.
export function parseGameJson(source) {
  const tokens =
    source.match(
      /"(?:[^"\\]|\\.)*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[{}\[\],:]|\S/g,
    ) || [];
  let cursor = 0;
  function value() {
    const token = tokens[cursor++];
    if (token === "{") {
      const object = Object.create(null);
      if (tokens[cursor] !== "}") {
        for (;;) {
          const key = JSON.parse(tokens[cursor++]);
          if (typeof key !== "string" || tokens[cursor++] !== ":")
            throw new Error("Invalid JSON object");
          if (Object.hasOwn(object, key))
            throw new Error(`Duplicate JSON key “${key}”`);
          object[key] = value();
          if (tokens[cursor] !== ",") break;
          cursor++;
        }
      }
      if (tokens[cursor++] !== "}")
        throw new Error("Expected closing JSON brace");
      return object;
    }
    if (token === "[") {
      const array = [];
      if (tokens[cursor] !== "]") {
        for (;;) {
          array.push(value());
          if (tokens[cursor] !== ",") break;
          cursor++;
        }
      }
      if (tokens[cursor++] !== "]")
        throw new Error("Expected closing JSON bracket");
      return array;
    }
    return JSON.parse(token);
  }
  // The standard parser enforces the complete JSON lexical grammar first.
  JSON.parse(source);
  const game = value();
  if (cursor !== tokens.length)
    throw new Error("Unexpected content after JSON");
  for (const collection of [game?.Rollovers, game?.Behaviors]) {
    if (!isObject(collection)) continue;
    for (const [name, body] of Object.entries(collection)) {
      if (typeof body === "string")
        collection[name] = normalizeBehaviorCalls(body);
    }
  }
  for (const [group, oldKey, key] of [
    ["display", "element", "ID"],
    ["actions", "element", "ID"],
    ["hardware", "name", "object"],
  ]) {
    const entries = game?.bindings?.[group];
    if (!Array.isArray(entries)) continue;
    for (const binding of entries) {
      if (!isObject(binding) || !Object.hasOwn(binding, oldKey)) continue;
      if (!Object.hasOwn(binding, key)) binding[key] = binding[oldKey];
      delete binding[oldKey];
    }
  }
  const errors = validateGame(game).filter(
    (issue) => issue.severity === "error",
  );
  if (errors.length)
    throw new Error(errors.map((issue) => issue.message).join("\n"));
  if (Object.hasOwn(game, "hardwarePortCount")) {
    const bindings = game.bindings ||= {};
    if (!Object.hasOwn(bindings, "hardwarePortCount"))
      bindings.hardwarePortCount = game.hardwarePortCount;
    delete game.hardwarePortCount;
  }
  migrateSensorLocations(game);
  migrateBackboxDisplays(game);
  return game;
}

export function validateGame(game) {
  const issues = [];
  const add = (message, severity = "error") =>
    issues.push({ message, severity });
  if (!isObject(game))
    return [{ message: "The game must be a JSON object.", severity: "error" }];
  if (typeof game.name !== "string" || !game.name.trim())
    add("A game name is required.");
  if (game.formatVersion !== 1) add("formatVersion must be 1.");
  const portCount = configuredHardwarePortCount(game);
  const validPortCount = Number.isSafeInteger(portCount) && portCount >= 0;
  if (portCount !== undefined && !validPortCount)
    add("bindings.hardwarePortCount must be a nonnegative safe integer.");
  const objects = new Map();
  for (const group of ["Counters", "Indicators", "Rollovers"]) {
    const data = game[group] ?? (group === "Rollovers" ? {} : []);
    if (group === "Rollovers" ? !isObject(data) : !Array.isArray(data)) {
      add(
        `${group} must be ${group === "Rollovers" ? "a name-to-handler map" : "an array of names"}.`,
      );
      continue;
    }
    for (const name of group === "Rollovers" ? Object.keys(data) : data) {
      if (!validIdentifier(name)) {
        add(`Invalid ${group} identifier “${String(name)}”.`);
        continue;
      }
      const key = name.toLowerCase();
      if (objects.has(key))
        add(`Duplicate object name “${name}” (names ignore case).`);
      objects.set(key, { name, group });
    }
  }
  const behaviors = new Set();
  for (const group of ["Rollovers", "Behaviors"]) {
    if (game[group] !== undefined && !isObject(game[group])) {
      add(`${group} must be a handler map.`);
      continue;
    }
    for (const [name, source] of Object.entries(game[group] || {})) {
      if (!name.trim()) add("Behavior names cannot be empty.");
      if (group === "Behaviors") {
        if (behaviors.has(name.toLowerCase()))
          add(`Duplicate behavior “${name}” (names ignore case).`);
        behaviors.add(name.toLowerCase());
      }
      if (typeof source !== "string") {
        add(`${name} must contain a handler string.`);
        continue;
      }
      try {
        parseProgram(source);
      } catch (error) {
        add(`${name}: ${error.message}. Kept as editable source.`, "warning");
      }
    }
  }
  if (game.sensorLocations !== undefined) {
    if (!isObject(game.sensorLocations))
      add("sensorLocations must be a hole-to-rollover map.");
    else {
      for (const [hole, name] of Object.entries(game.sensorLocations)) {
        if (!isPlayfieldHole(hole)) add(`Unknown playfield hole "${hole}".`);
        if (!validIdentifier(name)) add(`Hole ${hole} must name a rollover.`);
        else if (objects.get(name.toLowerCase())?.group !== "Rollovers")
          add(`Hole ${hole} references undeclared rollover "${name}".`, "warning");
        else
          add(`Hole ${hole} has a legacy placement without a resolved sensor port.`, "warning");
      }
    }
  }
  if (game.bindings !== undefined && !isObject(game.bindings)) {
    add("bindings must be an object.");
    return issues;
  }
  const image = game.bindings?.backboxImage;
  if (image !== undefined &&
    (typeof image !== "string" || !/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(image)))
    add("bindings.backboxImage must contain embedded JPEG or PNG image data.");
  const ports = new Set();
  const holes = new Set();
  for (const type of ["hardware", "display", "actions"]) {
    const entries = game.bindings?.[type] ?? [];
    if (!Array.isArray(entries)) {
      add(`bindings.${type} must be an array.`);
      continue;
    }
    for (const binding of entries) {
      if (!isObject(binding)) {
        add(`Invalid ${type} binding.`);
        continue;
      }
      if (type === "hardware") {
        if (!Number.isInteger(binding.port) || binding.port < 0)
          add("Hardware ports must be nonnegative integers.");
        else if (validPortCount && binding.port >= portCount)
          add(`Hardware port ${binding.port} is outside bindings.hardwarePortCount (${portCount}).`);
        if (ports.has(binding.port))
          add(`Hardware port ${binding.port} is assigned more than once.`);
        ports.add(binding.port);
        if (!objects.has(String(binding.object).toLowerCase()))
          add(`Hardware object “${binding.object}” is undeclared.`);
        if (Object.hasOwn(binding, "location")) {
          if (!canHaveLocation(binding))
            add("Only sensor and LED hardware bindings may have a location.");
          if (!isPlayfieldHole(binding.location))
            add(`Unknown playfield hole "${binding.location}".`);
          else if (holes.has(binding.location))
            add(`Playfield hole ${binding.location} is assigned to more than one hardware port.`);
          else holes.add(binding.location);
        }
      }
      if (
        type === "display" &&
        !(binding.object === undefined && isBackboxRegion(binding.region)) &&
        !objects.has(String(binding.object).toLowerCase())
      )
        add(`Display object “${binding.object}” is undeclared.`);
      if (type === "display" && Object.hasOwn(binding, "region") && !isBackboxRegion(binding.region))
        add(`Display ID "${binding.ID}" needs a region inside the ${backboxWidth} × ${backboxHeight} backbox.`);
      if (type === "display") {
        for (const field of ["backgroundColor", "labelColor", "valueColor", "onTextColor", "offTextColor"]) {
          if (binding[field] === "transparent") continue;
          if (Object.hasOwn(binding, field) &&
              (typeof binding[field] !== "string" || !/^#[0-9a-f]{6}$/i.test(binding[field])))
            add(`Display ID "${binding.ID}" must use a #RRGGBB color or transparent for ${field}.`);
        }
        if (Object.hasOwn(binding, "borderStyle") && !["none", "solid", "double"].includes(binding.borderStyle))
          add(`Display ID "${binding.ID}" must use none, solid, or double for borderStyle.`);
        for (const field of ["labelAlign", "valueAlign"]) {
          if (Object.hasOwn(binding, field) && !["left", "center", "right"].includes(binding[field]))
            add(`Display ID "${binding.ID}" must use left, center, or right for ${field}.`);
        }
        for (const field of ["label", "onText", "offText"]) {
          if (Object.hasOwn(binding, field) && typeof binding[field] !== "string")
            add(`Display ID "${binding.ID}" must use a string for ${field}.`);
        }
      }
    }
  }
  return issues;
}

export function emptyGame() {
  return {
    name: "Untitled game",
    formatVersion: 1,
    Counters: [],
    Indicators: [],
    Rollovers: {},
    Behaviors: {},
    bindings: { hardwarePortCount: defaultHardwarePortCount, hardware: [], display: [], actions: [] },
  };
}

export function renameBindings(game, oldName, newName) {
  for (const binding of game.bindings?.hardware || []) {
    if (binding.object?.toLowerCase() === oldName.toLowerCase())
      binding.object = newName;
  }
  for (const binding of game.bindings?.display || []) {
    if (binding.object?.toLowerCase() === oldName.toLowerCase())
      binding.object = newName;
  }
}

export function renameSensorLocations(game, oldName, newName) {
  for (const [hole, name] of Object.entries(game.sensorLocations || {})) {
    if (name.toLowerCase() === oldName.toLowerCase())
      game.sensorLocations[hole] = newName;
  }
}
