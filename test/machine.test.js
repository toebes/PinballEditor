import test from "node:test";
import assert from "node:assert/strict";
import { sendGame, readMachineGame } from "../src/machine.js";

const response = (status, body) => ({ status, ok: status >= 200 && status < 300,
  json: async () => body, text: async () => body });
const machine = (upload = { id: 0, state: "idle" }) => ({ device: "PinballDriver", apiVersion: 1, upload });
test("sending waits for validated persistence, not just HTTP acceptance", async () => {
  const calls = [], replies = [response(200, machine()), response(202, { requestId: 5 }),
    response(200, machine({ id: 5, state: "pending" })), response(200, { ...machine({ id: 5, state: "saved" }), name: "Red Baron" })];
  const game = { name: "Red Baron", bindings: {
    hardware: [{ object: "Ramp", port: 1 }],
    display: [{ ID: "score", object: "ScoreCounter" }],
    actions: [{ ID: "startButton", activate: "GameStart" }],
  } };
  const result = await sendGame(game, { fetcher: async (...args) => { calls.push(args); return replies.shift(); }, wait: async () => {} });
  assert.equal(result.name, "Red Baron");
  assert.equal(calls[1][1].headers["Content-Type"], "application/json");
  const payload = JSON.parse(calls[1][1].body);
  assert.equal(payload.name, "Red Baron");
  assert.deepEqual(payload.bindings, {
    hardware: [{ name: "Ramp", port: 1 }],
    display: [{ element: "score", object: "ScoreCounter" }],
    actions: [{ element: "startButton", activate: "GameStart" }],
  });
  assert.equal(game.bindings.hardware[0].object, "Ramp");
  assert.equal(game.bindings.display[0].ID, "score");
});
test("machine validation errors are shown and oversized games never reach the network", async () => {
  const replies = [response(200, machine()), response(202, { requestId: 1 }), response(200, machine({ id: 1, state: "error", message: "Unknown method" }))];
  await assert.rejects(sendGame({}, { fetcher: async () => replies.shift(), wait: async () => {} }), /Unknown method/);
  await assert.rejects(sendGame({ name: "é".repeat(20000) }, { fetcher: async () => { throw new Error("must not send"); } }), /32 KiB/);
});
test("an active game rejection is preserved and saved JSON can be retrieved", async () => {
  const replies = [response(200, machine()), response(409, { error: "Finish current game" })];
  await assert.rejects(sendGame({}, { fetcher: async () => replies.shift() }), /Finish current game/);
  let count = 0;
  assert.equal(await readMachineGame(async () => ++count === 1 ? response(200, machine()) : response(200, '{"name":"Saved"}')), '{"name":"Saved"}');
});
