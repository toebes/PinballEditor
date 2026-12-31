export async function machineStatus(fetcher = fetch) {
  const response = await fetcher("/api/game/status", { cache: "no-store" });
  if (!response.ok) throw new Error("Open the editor from an ESP32 with game-upload firmware installed.");
  let status;
  try { status = await response.json(); }
  catch { throw new Error("Open the editor from an ESP32 with game-upload firmware installed."); }
  if (status.device !== "PinballDriver" || status.apiVersion !== 1)
    throw new Error("This server is not a compatible Pinball Driver.");
  return status;
}

export async function sendGame(game, { fetcher = fetch, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  // API v1 uses the original binding keys. Browser drafts and exports use the editor keys.
  const payload = structuredClone(game);
  for (const [group, key, legacyKey] of [
    ["hardware", "object", "name"],
    ["display", "ID", "element"],
    ["actions", "ID", "element"],
  ]) {
    for (const binding of payload.bindings?.[group] || []) {
      if (!Object.hasOwn(binding, key)) continue;
      binding[legacyKey] = binding[key];
      delete binding[key];
    }
  }
  const json = JSON.stringify(payload);
  if (new TextEncoder().encode(json).length > 32768)
    throw new Error("The machine accepts game definitions up to 32 KiB.");
  await machineStatus(fetcher);
  const response = await fetcher("/api/game", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: json,
  });
  const result = await response.json();
  if (response.status !== 202) throw new Error(result.error || "The machine rejected this upload.");
  for (let attempt = 0; attempt < 80; attempt++) {
    await wait(250);
    const status = await machineStatus(fetcher);
    if (status.upload.id !== result.requestId) continue;
    if (status.upload.state === "error") throw new Error(status.upload.message);
    if (status.upload.state === "saved") return status;
  }
  throw new Error("The upload is still being processed. Check the machine before retrying.");
}

export async function readMachineGame(fetcher = fetch) {
  await machineStatus(fetcher);
  const response = await fetcher("/api/game", { cache: "no-store" });
  if (!response.ok) throw new Error("The machine has no saved game definition.");
  return response.text();
}
