import { backboxHeight, backboxWidth, isBackboxRegion } from "./model.js";

export function positionBackboxRegion(element, { x, y, width, height }) {
  element.style.left = `${x / backboxWidth * 100}%`;
  element.style.top = `${y / backboxHeight * 100}%`;
  element.style.width = `${width / backboxWidth * 100}%`;
  element.style.height = `${height / backboxHeight * 100}%`;
}

export function backboxPoint(element, event) {
  const bounds = element.getBoundingClientRect();
  return {
    x: Math.round(Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)) * backboxWidth),
    y: Math.round(Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)) * backboxHeight),
  };
}

export function regionBetween(start, end) {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
}

export function adjustBackboxRegion(region, dx, dy, resize) {
  const { x, y, width, height } = region;
  if (resize) {
    return {
      ...region,
      width: Math.max(1, Math.min(backboxWidth - x, width + dx)),
      height: Math.max(1, Math.min(backboxHeight - y, height + dy)),
    };
  }
  return {
    ...region,
    x: Math.max(0, Math.min(backboxWidth - width, x + dx)),
    y: Math.max(0, Math.min(backboxHeight - height, y + dy)),
  };
}

export function createBackboxRegionEditor(dialog) {
  const form = dialog.querySelector("form");
  const object = dialog.querySelector("#backbox-region-object");
  const objectLabel = dialog.querySelector('label[for="backbox-region-object"]');
  const label = dialog.querySelector("#backbox-region-label");
  const indicatorText = dialog.querySelector(".backbox-indicator-text");
  const valueColorField = dialog.querySelector(".backbox-value-field");
  const { borderStyle, labelAlign, valueAlign, onText, offText } = form.elements;
  const [background, labelColor, valueColor, ...textColors] = [
    ["background", "backgroundColor", "transparentBackground", "#101821"],
    ["label", "labelColor", "labelTransparent", "#c9d7e3", label],
    ["value", "valueColor", "valueTransparent", "#ffdb92"],
    ["on", "onTextColor", "onTextTransparent", "#ffdb92", onText],
    ["off", "offTextColor", "offTextTransparent", "#ffdb92", offText],
  ].map(([state, key, transparentName, defaultColor, text]) => {
    const transparent = form.elements[transparentName];
    const picker = dialog.querySelector("#backbox-" + state + "-color");
    const channels = [...picker.querySelectorAll('input[type="range"]')];
    const nativeColor = picker.querySelector('input[type="color"]');
    const output = picker.querySelector("output");
    const swatch = dialog.querySelector(`[popovertarget="${picker.id}"]`);
    let changed = false;

    function readColor() {
      return "#" + channels.map((channel) => channel.valueAsNumber.toString(16).padStart(2, "0")).join("");
    }
    function writeChannels(color) {
      channels.forEach((channel, index) => {
        channel.valueAsNumber = Number.parseInt(color.slice(1 + index * 2, 3 + index * 2), 16);
      });
    }
    function updateSwatch() {
      const color = readColor();
      swatch.style.setProperty("--swatch-color", transparent.checked ? "transparent" : color);
      nativeColor.value = color;
      output.value = color.toUpperCase();
    }
    function updateColor() {
      changed = true;
      updateSwatch();
    }
    for (const channel of channels) {
      channel.oninput = () => {
        transparent.checked = false;
        updateColor();
      };
    }
    nativeColor.oninput = () => {
      writeChannels(nativeColor.value);
      transparent.checked = false;
      updateColor();
    };
    function updateVisibility() {
      swatch.hidden = text.value.trim() === "";
      if (swatch.hidden && picker.matches(":popover-open")) picker.hidePopover();
    }
    if (text) text.oninput = updateVisibility;
    transparent.onchange = updateColor;

    return {
      key,
      get changed() { return changed; },
      read: () => transparent.checked ? "transparent" : readColor(),
      load(value) {
        transparent.checked = value === "transparent";
        changed = false;
        writeChannels(/^#[0-9a-f]{6}$/i.test(value) ? value : defaultColor);
        updateSwatch();
        if (text) updateVisibility();
      },
    };
  });
  const error = dialog.querySelector("[role=status]");
  const fields = ["x", "y", "width", "height"];
  let onSave;
  let objectTypes;

  function readRegion() {
    return Object.fromEntries(fields.map((field) => [field, form.elements[field].valueAsNumber]));
  }

  function writeRegion(region = {}) {
    for (const key of fields) form.elements[key].value = region[key] ?? "";
  }

  form.oninput = () => {
    error.hidden = true;
  };
  function updateObjectFields() {
    const type = objectTypes.get(object.value.toLowerCase());
    objectLabel.textContent = type ?? "Object";
    indicatorText.hidden = type !== "Indicator";
    valueColorField.hidden = type === "Indicator";
  }
  object.onchange = updateObjectFields;
  form.onsubmit = (event) => {
    event.preventDefault();
    const region = readRegion();
    if (!isBackboxRegion(region)) {
      error.textContent = `The rectangle must fit inside the ${backboxWidth} × ${backboxHeight} backbox.`;
      error.hidden = false;
      return;
    }
    const appearance = {
      label: label.value.trim(),
      labelAlign: labelAlign.value,
      valueAlign: valueAlign.value,
      borderStyle: borderStyle.value,
    };
    if (background.changed) appearance.backgroundColor = background.read();
    if (labelColor.changed) appearance.labelColor = labelColor.read();
    if (!valueColorField.hidden && valueColor.changed) appearance.valueColor = valueColor.read();
    if (!indicatorText.hidden) {
      appearance.onText = onText.value.trim();
      appearance.offText = offText.value.trim();
      for (const color of textColors) {
        if (color.changed) appearance[color.key] = color.read();
      }
    }
    if (onSave(object.value || undefined, region, appearance)) dialog.close();
  };
  dialog.querySelector("[data-cancel]").onclick = () => dialog.close();

  return {
    close() {
      if (dialog.open) dialog.close();
    },
    open(names, game, binding, save) {
      onSave = save;
      objectTypes = new Map([
        ...(game.Counters || []).map((name) => [name.toLowerCase(), "Counter"]),
        ...(game.Indicators || []).map((name) => [name.toLowerCase(), "Indicator"]),
        ...Object.keys(game.Rollovers || {}).map((name) => [name.toLowerCase(), "Rollover"]),
      ]);
      object.replaceChildren(new Option("Unassigned", ""));
      for (const name of names) object.append(new Option(name, name));
      object.value = names.find((name) => name.toLowerCase() === binding?.object?.toLowerCase()) || "";
      object.disabled = binding?.object !== undefined;
      label.value = binding?.label ?? "";
      labelAlign.value = binding?.labelAlign ?? "center";
      labelColor.load(binding?.labelColor);
      valueAlign.value = binding?.valueAlign ?? "center";
      valueColor.load(binding?.valueColor);
      background.load(binding?.backgroundColor);
      borderStyle.value = binding?.borderStyle ?? "none";
      onText.value = binding?.onText ?? "On";
      offText.value = binding?.offText ?? "Off";
      for (const color of textColors) color.load(binding?.[color.key] ?? binding?.valueColor);
      updateObjectFields();
      error.hidden = true;
      writeRegion(binding?.region);
      dialog.showModal();
    },
  };
}
