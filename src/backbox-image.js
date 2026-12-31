export function createBackboxImageEditor(dialog, onApply) {
  const form = dialog.querySelector("form");
  const fileInput = dialog.querySelector("[type=file]");
  const zoom = dialog.querySelector("[type=range]");
  const canvas = dialog.querySelector("canvas");
  const context = canvas.getContext("2d", { alpha: false });
  const error = dialog.querySelector("[role=status]");
  const save = dialog.querySelector("[type=submit]");
  const remove = dialog.querySelector("[data-remove]");
  let image;
  let loadVersion = 0;
  let x = 0;
  let y = 0;
  let drag;

  function draw() {
    context.fillStyle = "#18212c";
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (!image) return;
    const scale = Number(zoom.value) * Math.max(
      canvas.width / image.naturalWidth, canvas.height / image.naturalHeight,
    );
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    const maxX = Math.max(0, (width - canvas.width) / 2);
    const maxY = Math.max(0, (height - canvas.height) / 2);
    x = Math.max(-maxX, Math.min(maxX, x));
    y = Math.max(-maxY, Math.min(maxY, y));
    context.drawImage(image, -maxX + x, -maxY + y, width, height);
  }

  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    if (!file) return;
    const version = ++loadVersion;
    image = undefined;
    drag = undefined;
    zoom.disabled = save.disabled = true;
    error.hidden = true;
    draw();
    const url = URL.createObjectURL(file);
    try {
      const candidate = new Image();
      candidate.src = url;
      await candidate.decode();
      if (version !== loadVersion) return;
      image = candidate;
      x = y = 0;
      zoom.value = "1";
      draw();
      zoom.disabled = save.disabled = false;
    } catch {
      if (version !== loadVersion) return;
      error.textContent = "This file could not be opened as an image.";
      error.hidden = false;
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  zoom.oninput = draw;
  canvas.onpointerdown = (event) => {
    if (!image || event.button !== 0 || drag) return;
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };
  canvas.onpointermove = (event) => {
    if (event.pointerId !== drag?.id) return;
    const bounds = canvas.getBoundingClientRect();
    x += (event.clientX - drag.x) * canvas.width / bounds.width;
    y += (event.clientY - drag.y) * canvas.height / bounds.height;
    drag.x = event.clientX;
    drag.y = event.clientY;
    draw();
  };
  canvas.onlostpointercapture = (event) => {
    if (event.pointerId === drag?.id) drag = undefined;
  };
  canvas.onkeydown = (event) => {
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!image || !Array.isArray(direction)) return;
    event.preventDefault();
    const step = event.shiftKey ? 16 : 4;
    x += direction[0] * step;
    y += direction[1] * step;
    draw();
  };
  function finish(data) {
    onApply(data);
    dialog.close();
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    if (!image || save.disabled) return;
    finish(canvas.toDataURL("image/jpeg", 0.92));
  };
  remove.onclick = () => finish(undefined);
  dialog.querySelector("[data-cancel]").onclick = () => dialog.close();
  dialog.onclose = () => {
    loadVersion++;
    image = undefined;
    drag = undefined;
  };
  return {
    open(hasImage) {
      form.reset();
      zoom.disabled = save.disabled = true;
      remove.hidden = !hasImage;
      error.hidden = true;
      draw();
      dialog.showModal();
    },
  };
}
