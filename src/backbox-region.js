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
  const object = dialog.querySelector("select");
  const label = dialog.querySelector("#backbox-region-label");
  const indicatorText = dialog.querySelector(".backbox-indicator-text");
  const { onText, offText } = form.elements;
  const preview = dialog.querySelector(".backbox-region-preview");
  const image = preview.querySelector("img");
  const selection = preview.querySelector(".backbox-region-selection");
  const error = dialog.querySelector("[role=status]");
  const fields = ["x", "y", "width", "height"];
  let drag;
  let onSave;
  let indicators;

  function readRegion() {
    return Object.fromEntries(fields.map((field) => [field, form.elements[field].valueAsNumber]));
  }

  function renderSelection() {
    const region = readRegion();
    selection.hidden = !isBackboxRegion(region);
    if (!selection.hidden) positionBackboxRegion(selection, region);
  }

  function writeRegion(region = {}) {
    for (const key of fields) form.elements[key].value = region[key] ?? "";
    renderSelection();
  }

  preview.onpointerdown = (event) => {
    if (event.button !== 0 || drag) return;
    preview.setPointerCapture(event.pointerId);
    drag = { ...backboxPoint(preview, event), id: event.pointerId };
  };
  function drawTo(event) {
    if (event.pointerId !== drag?.id) return;
    writeRegion(regionBetween(drag, backboxPoint(preview, event)));
    error.hidden = true;
  }
  preview.onpointermove = drawTo;
  preview.onpointerup = drawTo;
  preview.onlostpointercapture = () => { drag = undefined; };
  form.oninput = () => {
    error.hidden = true;
    renderSelection();
  };
  object.onchange = () => {
    indicatorText.hidden = !indicators.has(object.value.toLowerCase());
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    const region = readRegion();
    if (!isBackboxRegion(region)) {
      error.textContent = `The rectangle must fit inside the ${backboxWidth} × ${backboxHeight} backbox.`;
      error.hidden = false;
      return;
    }
    const appearance = { label: label.value.trim() };
    if (!indicatorText.hidden) {
      appearance.onText = onText.value.trim() || "On";
      appearance.offText = offText.value.trim();
    }
    if (onSave(object.value || undefined, region, appearance)) dialog.close();
  };
  dialog.querySelector("[data-cancel]").onclick = () => dialog.close();
  dialog.onclose = () => { drag = undefined; };

  return {
    open(names, indicatorNames, artwork, binding, save) {
      onSave = save;
      indicators = new Set(indicatorNames.map((name) => name.toLowerCase()));
      object.replaceChildren(new Option("Unassigned", ""));
      for (const name of names) object.append(new Option(name, name));
      object.value = names.find((name) => name.toLowerCase() === binding?.object?.toLowerCase()) || "";
      object.disabled = binding?.object !== undefined;
      label.value = binding?.label ?? "";
      onText.value = binding?.onText ?? "On";
      offText.value = binding?.offText ?? "Off";
      indicatorText.hidden = !indicators.has(object.value.toLowerCase());
      if (artwork) image.src = artwork;
      else image.removeAttribute("src");
      image.hidden = !artwork;
      error.hidden = true;
      writeRegion(binding?.region);
      dialog.showModal();
    },
  };
}
