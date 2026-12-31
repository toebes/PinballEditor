import { defaultHardwarePortCount, isBackboxRegion, isPlayfieldHole, playfieldColumns, playfieldRows, renameBindings, renameSensorLocations, validIdentifier } from "./model.js";

const tables = [
  { title: "Playfield Rollovers and Indicators", columns: ["Port", "Location", "Name", "Kind"], groups: [["hardware", "Hardware", "Add hardware binding"]] },
  { title: "Backbox", columns: ["ID", "Object"], groups: [["display", "Display", "Add display binding"]] },
  { title: "Actions", columns: ["ID", "Behavior", "Enable when"], groups: [["actions", "Action", "Add action binding"]] },
];

export function createBindingsView(form, onChange) {
  let draft = {};
  let game;
  let portCountEdit;
  const newHardware = new Set();
  const originalNames = new Map();
  const holes = [];
  for (let row = 1; row <= playfieldRows; row++) {
    for (const column of playfieldColumns) {
      const hole = column + row;
      if (isPlayfieldHole(hole)) holes.push(hole);
    }
  }
  form.onsubmit = (event) => event.preventDefault();

  function button(label, action) {
    const control = document.createElement("button");
    control.type = "button";
    control.textContent = label;
    control.onclick = action;
    return control;
  }

  function field(label, entry, key, options = {}) {
    const current = entry[key] ?? "";
    const choices = options.choices;
    const control = document.createElement(choices ? "select" : "input");
    control.setAttribute("aria-label", label);
    control.required = !options.optional;
    if (choices) {
      control.append(new Option(options.optional ? "None" : "Choose…", ""));
      for (const [value, name] of choices) control.append(new Option(name, value));
      if (current && !choices.some(([value]) => value === current))
        control.append(new Option(current, current));
    } else {
      control.type = options.type || "text";
      if (options.type === "number") {
        control.min = "0";
        control.step = "1";
      }
    }
    control.value = current;
    control.oninput = () => {
      const value = control.value.trim();
      if (options.optional && !value) delete entry[key];
      else if (options.type === "number") entry[key] = value ? Number(value) : null;
      else entry[key] = value;
      onChange(draft);
    };
    return control;
  }

  function render() {
    form.replaceChildren();
    const portControls = [];
    const countInput = document.createElement("input");
    countInput.type = "number";
    countInput.required = true;
    countInput.step = "1";
    countInput.min = "0";
    countInput.max = String(Number.MAX_SAFE_INTEGER);
    countInput.value = portCountEdit ?? draft.hardwarePortCount ?? defaultHardwarePortCount;
    const countLabel = document.createElement("label");
    countLabel.className = "binding-port-count";
    countLabel.append("Maximum supported ports", countInput);
    const countMessage = document.createElement("p");
    countMessage.className = "binding-port-message";
    countMessage.id = "binding-port-message";
    countMessage.setAttribute("role", "status");
    countInput.setAttribute("aria-describedby", countMessage.id);
    let addHardware;
    function refreshPorts() {
      const entries = draft.hardware || [];
      const used = new Set(entries.map(({ port }) => port));
      const minimum = entries.reduce((count, { port }) =>
        Number.isInteger(port) ? Math.max(count, port + 1) : count, entries.length);
      const count = countInput.valueAsNumber;
      const blockedPorts = Number.isSafeInteger(count) && count >= 0
        ? [...used].filter((port) => Number.isInteger(port) && port >= count).sort((a, b) => a - b)
        : [];
      const message = blockedPorts.length
        ? `Remove or reassign bindings for ${blockedPorts.length === 1 ? "port" : "ports"} ${blockedPorts.join(", ")} before lowering the maximum supported ports to ${count}.`
        : "";
      if (countMessage.textContent !== message) countMessage.textContent = message;
      countInput.setCustomValidity(count < minimum
        ? message || `Enter at least ${minimum} supported ports for the current bindings.`
        : "");
      for (const control of portControls)
        control.max = Number.isSafeInteger(count) ? String(count - 1) : "";
      let port = 0;
      while (used.has(port)) port++;
      const canAdd = countInput.validity.valid && entries.length < count && port < count;
      addHardware.disabled = !canAdd;
      addHardware.title = canAdd ? "" : "Enter a valid port count with room for another binding.";
      return canAdd ? port : null;
    }
    countInput.oninput = () => {
      portCountEdit = countInput.value;
      refreshPorts();
      onChange(draft);
    };
    const locationControls = new Map();
    function refreshLocations() {
      const occupied = new Set(Object.keys(game.sensorLocations || {}));
      for (const entry of draft.hardware || []) occupied.add(entry.location);
      for (const [entry, control] of locationControls) {
        control.replaceChildren(new Option("Unplaced", ""));
        for (const hole of holes) {
          if (hole === entry.location || !occupied.has(hole))
            control.append(new Option(hole, hole));
        }
        control.value = entry.location || "";
      }
    }
    const rollovers = Object.keys(game.Rollovers || {});
    const hardwareNames = [...rollovers, ...(game.Indicators || [])];
    const displayNames = [...(game.Counters || []), ...hardwareNames];
    const behaviorNames = Object.keys(game.Behaviors || {})
      .filter((name) => /^on-/i.test(name))
      .map((name) => name.slice(3));
    const choices = (names) => ({ choices: names.map((name) => [name, name]) });

    for (const { title, columns, groups } of tables) {
      const section = document.createElement("section");
      const header = document.createElement("div");
      header.className = "binding-section-header";
      const heading = document.createElement("h3");
      heading.textContent = title;
      header.append(heading);
      const table = document.createElement("table");
      table.className = "binding-table";
      table.setAttribute("aria-label", title);
      const columnRow = table.createTHead().insertRow();
      for (const label of [...columns, "Actions"]) {
        const cell = document.createElement("th");
        cell.scope = "col";
        cell.textContent = label;
        columnRow.append(cell);
      }
      for (const [key, type, addLabel] of groups) {
        const selector = `[data-bindings-list="${key}"]`;
        const add = button(addLabel, () => {
          let entry = {};
          if (key === "hardware") {
            const port = refreshPorts();
            if (port === null) return;
            entry = { kind: "sensor", port };
            newHardware.add(entry);
          }
          (draft[key] ||= []).push(entry);
          render();
          form.querySelector(`${selector} tr:last-child :is(input, select)`)?.focus();
          onChange(draft);
        });
        add.dataset.addBinding = key;
        if (key === "hardware") {
          addHardware = add;
          const cell = table.createTFoot().insertRow().insertCell();
          cell.colSpan = columns.length + 1;
          cell.append(add);
        } else {
          header.append(add);
        }
        const rows = table.createTBody();
        rows.dataset.bindingsList = key;
        const entries = draft[key] || [];
        entries.forEach((entry, index) => {
          const row = rows.insertRow();
          if (key === "hardware") {
            const port = field("Port", entry, "port", { type: "number" });
            port.addEventListener("input", refreshPorts);
            portControls.push(port);
            row.insertCell().append(port);
            const location = document.createElement("select");
            location.setAttribute("aria-label", "Location");
            location.onchange = () => {
              if (location.value) entry.location = location.value;
              else delete entry.location;
              refreshLocations();
              onChange(draft);
            };
            locationControls.set(entry, location);
            row.insertCell().append(location);
            row.insertCell().append(field("Name", entry, "object"));
            row.insertCell().append(field("Kind", entry, "kind", {
              choices: [["sensor", "Sensor"], ["sensorLed", "Sensor + LED"], ["led", "LED"]],
            }));
          } else {
            row.insertCell().append(field(`${type} ID`, entry, "ID"));
            if (key === "display") {
              row.insertCell().append(field("Object", entry, "object", {
                ...choices(displayNames), optional: isBackboxRegion(entry.region),
              }));
            } else {
              row.insertCell().append(field("Behavior", entry, "activate", choices(behaviorNames)));
              row.insertCell().append(field("Enable when", entry, "enabledWhen", {
                choices: [["gameInactive", "Game inactive"]], optional: true,
              }));
            }
          }
          const remove = button("🗑️", () => {
            newHardware.delete(entry);
            originalNames.delete(entry);
            entries.splice(index, 1);
            render();
            form.querySelector(`[data-add-binding="${key}"]`)?.focus();
            onChange(draft);
          });
          remove.title = `Remove ${type.toLowerCase()} binding ${index + 1}`;
          remove.setAttribute("aria-label", remove.title);
          row.insertCell().append(remove);
        });
      }
      if (!groups.some(([key]) => draft[key]?.length)) {
        const empty = table.createTBody().insertRow().insertCell();
        empty.colSpan = columns.length + 1;
        empty.textContent = "No bindings";
      }
      section.append(header);
      if (groups.some(([key]) => key === "hardware")) section.append(countLabel, countMessage);
      section.append(table);
      form.append(section);
    }
    refreshLocations();
    refreshPorts();
  }

  return {
    prepareHardwareChanges(definition) {
      definition.bindings = structuredClone(draft);
      if (portCountEdit !== undefined) definition.bindings.hardwarePortCount = Number(portCountEdit);
      const names = new Set([
        ...(definition.Counters || []),
        ...(definition.Indicators || []),
        ...Object.keys(definition.Rollovers || {}),
        ...Object.keys(definition.Behaviors || {}).flatMap((name) => [name, name.replace(/^on-/i, "")]),
      ].map((name) => name.toLowerCase()));
      function reserveName(name, oldName) {
        if (!validIdentifier(name)) throw new Error("Use a valid identifier for each hardware name.");
        const key = name.toLowerCase();
        if (key === oldName?.toLowerCase()) return;
        if (names.has(key)) throw new Error(`The name "${name}" is already used. Choose a unique name.`);
        names.add(key);
      }
      const renames = new Map();
      for (const [entry, oldName] of originalNames) {
        if (entry.object === oldName) continue;
        const key = oldName.toLowerCase();
        const previous = renames.get(key);
        if (previous) {
          if (previous.name !== entry.object) throw new Error(`Use one new name for all bindings of "${oldName}".`);
          continue;
        }
        reserveName(entry.object, oldName);
        renames.set(key, { oldName, name: entry.object });
      }
      for (const { oldName, name } of renames.values()) {
        const matches = (value) => value.toLowerCase() === oldName.toLowerCase();
        for (const collection of [definition.Counters, definition.Indicators]) {
          const index = collection?.findIndex(matches);
          if (index >= 0) collection[index] = name;
        }
        const rollover = Object.keys(definition.Rollovers || {}).find(matches);
        if (rollover !== undefined) {
          const source = definition.Rollovers[rollover];
          delete definition.Rollovers[rollover];
          definition.Rollovers = { ...definition.Rollovers, [name]: source };
        }
        renameBindings(definition, oldName, name);
        renameSensorLocations(definition, oldName, name);
      }
      const declarations = [];
      for (const { object: name, kind } of newHardware) {
        reserveName(name);
        if (kind === "led") {
          (definition.Indicators ||= []).push(name);
          declarations.push(["Indicator", name]);
        } else {
          Object.defineProperty(definition.Rollovers ||= {}, name, {
            value: "", enumerable: true, writable: true, configurable: true,
          });
          declarations.push(["Rollover", name]);
        }
      }
      return { declarations, renames: [...renames.values()] };
    },
    update(nextGame) {
      newHardware.clear();
      originalNames.clear();
      game = nextGame;
      portCountEdit = undefined;
      draft = structuredClone(game.bindings || {});
      for (const entry of draft.hardware || []) originalNames.set(entry, entry.object);
      render();
    },
  };
}
