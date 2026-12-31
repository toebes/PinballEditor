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

export function isPlayfieldHole(id) {
  return typeof id === "string" && /^(?:[A-K][1245678]|[ABDFGHIJ][39]|L1)$/.test(id);
}

const isSensorBinding = (binding) =>
  binding.kind === "sensor" || binding.kind === "sensorLed";
const canHaveLocation = (binding) => isSensorBinding(binding) || binding.kind === "led";
export const defaultHardwarePortCount = 18;

export function availableHardwarePorts(game) {
  const used = new Set(
    (game.bindings?.hardware || []).map((binding) => binding.port),
  );
  const count = game.hardwarePortCount ?? defaultHardwarePortCount;
  return Array.from({ length: count }, (_, port) => port).filter(
    (port) => !used.has(port),
  );
}

export function getSensorLocations(game) {
  const locations = { ...game.sensorLocations };
  for (const binding of game.bindings?.hardware || []) {
    if (canHaveLocation(binding) && isPlayfieldHole(binding.location))
      locations[binding.location] = binding.name;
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
      if (String(occupying.name).toLowerCase() === key) delete legacy[hole];
      continue;
    }
    if (legacyCounts.get(key) !== 1) continue;
    const ports = sensors.filter((binding) => String(binding.name).toLowerCase() === key);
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
  const errors = validateGame(game).filter(
    (issue) => issue.severity === "error",
  );
  if (errors.length)
    throw new Error(errors.map((issue) => issue.message).join("\n"));
  migrateSensorLocations(game);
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
  const portCount = game.hardwarePortCount;
  const validPortCount = Number.isSafeInteger(portCount) && portCount >= 0;
  if (portCount !== undefined && !validPortCount)
    add("hardwarePortCount must be a nonnegative safe integer.");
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
          add(`Hardware port ${binding.port} is outside hardwarePortCount (${portCount}).`);
        if (ports.has(binding.port))
          add(`Hardware port ${binding.port} is assigned more than once.`);
        ports.add(binding.port);
        if (!objects.has(String(binding.name).toLowerCase()))
          add(`Hardware name “${binding.name}” is undeclared.`);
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
        !objects.has(String(binding.object).toLowerCase())
      )
        add(`Display object “${binding.object}” is undeclared.`);
    }
  }
  return issues;
}

export function emptyGame() {
  return {
    name: "Untitled game",
    formatVersion: 1,
    hardwarePortCount: defaultHardwarePortCount,
    Counters: [],
    Indicators: [],
    Rollovers: {},
    Behaviors: {},
    bindings: { hardware: [], display: [], actions: [] },
  };
}

export function renameBindings(game, oldName, newName) {
  for (const binding of game.bindings?.hardware || []) {
    if (binding.name?.toLowerCase() === oldName.toLowerCase())
      binding.name = newName;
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
