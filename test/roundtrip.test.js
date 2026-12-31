import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  Blockly,
  loadGame,
  exportGame,
  bodySource,
  setBody,
} from "../src/blocks.js";
import {
  availableHardwarePorts,
  getSensorLocations,
  parseGameJson,
  renameBindings,
  renameSensorLocations,
  setPlayfieldLocation,
  validateGame,
} from "../src/model.js";
import { parseProgram, printProgram } from "../src/language.js";

const redBaron = JSON.parse(
  readFileSync(
    new URL("../public/red-baron.game.json", import.meta.url),
    "utf8",
  ),
);

test("the port picker excludes all occupied hardware ports", () => {
  const hardware = Array.from({ length: 17 }, (_, port) => ({ port, kind: "led" }));
  const game = { hardwarePortCount: 20, bindings: { hardware } };
  assert.deepEqual(availableHardwarePorts(game), [17, 18, 19]);
  game.hardwarePortCount = 18;
  assert.deepEqual(availableHardwarePorts(game), [17]);
  hardware.push({ port: 17, kind: "sensor" });
  assert.deepEqual(availableHardwarePorts(game), []);
  assert.deepEqual(availableHardwarePorts({}), Array.from({ length: 18 }, (_, port) => port));
  assert.deepEqual(availableHardwarePorts({ hardwarePortCount: 0 }), []);
});

test("a configured hardware port count bounds imported bindings", () => {
  const game = {
    name: "Port count",
    formatVersion: 1,
    hardwarePortCount: 2,
    Rollovers: { Lane: "" },
    bindings: { hardware: [{ port: 2, kind: "sensor", name: "Lane" }] },
  };
  assert.throws(() => parseGameJson(JSON.stringify(game)), /outside hardwarePortCount/);
  game.hardwarePortCount = 3;
  assert.equal(parseGameJson(JSON.stringify(game)).hardwarePortCount, 3);
  game.hardwarePortCount = 2.5;
  assert.throws(() => parseGameJson(JSON.stringify(game)), /nonnegative safe integer/);
  delete game.hardwarePortCount;
  assert.equal(parseGameJson(JSON.stringify(game)).bindings.hardware[0].port, 2);
});

test("full Red Baron roundtrip preserves original handler source, maps, counters and extra fields", () => {
  const input = structuredClone(redBaron);
  input.hardwarePortCount = 24;
  input.editorExtension = { retained: ["custom", 42] };
  const workspace = new Blockly.Workspace();
  try {
    const originals = loadGame(workspace, input);
    assert.equal(workspace.getTopBlocks(false).length, 26);
    assert.equal(workspace.getBlocksByType("pb_source").length, 0);
    const actual = JSON.parse(
      JSON.stringify(exportGame(workspace, input, originals)),
    );
    assert.deepEqual(actual, input);
    assert.equal(
      validateGame(actual).filter((issue) => issue.severity === "error").length,
      0,
    );
  } finally {
    workspace.dispose();
  }
});

test("block edits produce updated handler code while bindings remain intact", () => {
  const workspace = new Blockly.Workspace();
  try {
    const originals = loadGame(workspace, redBaron);
    const root = workspace
      .getBlocksByType("pb_behavior")
      .find((block) => block.getFieldValue("NAME") === "on-ReplayAward");
    const number = root.getInputTargetBlock("BODY").getInputTargetBlock("ARG0");
    number.setFieldValue("2", "VALUE");
    const actual = exportGame(workspace, redBaron, originals);
    assert.equal(actual.Behaviors["on-ReplayAward"], "GameCounter.Add(2);");
    assert.deepEqual(actual.bindings, redBaron.bindings);
  } finally {
    workspace.dispose();
  }
});

test("moving declarations for the overview preserves export order", () => {
  const workspace = new Blockly.Workspace();
  try {
    const originals = loadGame(workspace, redBaron);
    const first = workspace.getBlocksByType("pb_indicator", false)[0];
    first.moveBy(0, 10000);
    const actual = exportGame(workspace, redBaron, originals);
    assert.deepEqual(actual.Indicators, redBaron.Indicators);
    assert.deepEqual(actual.Counters, redBaron.Counters);
    assert.deepEqual(Object.keys(actual.Rollovers), Object.keys(redBaron.Rollovers));
    assert.deepEqual(Object.keys(actual.Behaviors), Object.keys(redBaron.Behaviors));
  } finally {
    workspace.dispose();
  }
});

test("sensor locations survive import and Blockly export", () => {
  const game = parseGameJson(JSON.stringify({
    name: "Playfield",
    formatVersion: 1,
    Rollovers: { ARollover: "" },
    sensorLocations: { A1: "arollover", L1: "ARollover" },
  }));
  const workspace = new Blockly.Workspace();
  try {
    const originals = loadGame(workspace, game);
    const [rollover] = workspace.getBlocksByType("pb_rollover", false);
    rollover.setFieldValue("LaneA", "NAME");
    renameSensorLocations(game, "ARollover", "LaneA");
    const exported = exportGame(workspace, game, originals);
    const reopened = parseGameJson(JSON.stringify(exported));
    assert.deepEqual({ ...reopened.sensorLocations }, { A1: "LaneA", L1: "LaneA" });
  } finally {
    workspace.dispose();
  }
});

test("sensor locations validate hole IDs, names, and duplicate keys", () => {
  const game = { name: "Playfield", formatVersion: 1 };
  for (const sensorLocations of [[], { C3: "Lane" }, { L2: "Lane" }, { A1: 1 }]) {
    assert.throws(() => parseGameJson(JSON.stringify({ ...game, sensorLocations })));
  }
  assert.throws(() => parseGameJson(
    '{"name":"Playfield","formatVersion":1,"sensorLocations":{"A1":"Lane","A1":"Other"}}',
  ), /Duplicate JSON key/);
  const missing = { ...game, sensorLocations: { A1: "Lane" } };
  assert.equal(validateGame(missing)[0].severity, "warning");
  assert.equal(parseGameJson(JSON.stringify(missing)).sensorLocations.A1, "Lane");
});

test("uniquely matched legacy locations migrate to sensor hardware ports", () => {
  const game = parseGameJson(JSON.stringify({
    name: "Playfield",
    formatVersion: 1,
    Rollovers: { Lane: "" },
    sensorLocations: { L1: "lane" },
    bindings: { hardware: [
      { name: "Lane", port: 0, kind: "led" },
      { name: "Lane", port: 3, kind: "sensorLed", extra: "keep" },
    ] },
  }));
  assert.equal(game.sensorLocations, undefined);
  assert.equal(game.bindings.hardware[0].location, undefined);
  assert.equal(game.bindings.hardware[1].location, "L1");
  assert.equal(game.bindings.hardware[1].extra, "keep");
  game.Rollovers = { Entry: game.Rollovers.Lane };
  renameBindings(game, "Lane", "Entry");
  assert.deepEqual(getSensorLocations(game), { L1: "Entry" });
  setPlayfieldLocation(game, "L1", null);
  setPlayfieldLocation(game, "A1", "Entry");
  const reopened = parseGameJson(JSON.stringify(game));
  assert.equal(reopened.bindings.hardware[1].location, "A1");
  assert.equal(reopened.sensorLocations, undefined);
});

test("ambiguous legacy locations survive until a sensor port is chosen", () => {
  const game = {
    name: "Playfield",
    formatVersion: 1,
    Rollovers: { Lane: "", Spare: "", Unwired: "" },
    sensorLocations: { A1: "Lane", A2: "Spare", A3: "Spare", A4: "Unwired" },
    bindings: { hardware: [
      { name: "Lane", port: 0, kind: "sensor" },
      { name: "Lane", port: 1, kind: "sensor" },
      { name: "Spare", port: 2, kind: "sensor" },
    ] },
  };
  const unresolved = parseGameJson(JSON.stringify(game));
  assert.deepEqual(getSensorLocations(unresolved), game.sensorLocations);
  assert.ok(unresolved.bindings.hardware.every((binding) => !binding.location));
  unresolved.bindings.hardware[1].location = "A1";
  const resolved = parseGameJson(JSON.stringify(unresolved));
  assert.equal(resolved.sensorLocations.A1, undefined);
  assert.equal(getSensorLocations(resolved).A1, "Lane");
  setPlayfieldLocation(resolved, "A1", "Lane");
  assert.equal(resolved.bindings.hardware[1].location, "A1");
  resolved.bindings.hardware[0].location = "A1";
  assert.throws(() => parseGameJson(JSON.stringify(resolved)), /more than one hardware port/);
  resolved.bindings.hardware[0].location = "L2";
  assert.throws(() => parseGameJson(JSON.stringify(resolved)), /Unknown playfield hole/);
  resolved.bindings.hardware[0].location = "A5";
  resolved.bindings.hardware[0].kind = "unknown";
  assert.throws(() => parseGameJson(JSON.stringify(resolved)), /Only sensor and LED hardware bindings/);
});

test("playfield indicator locations use LED ports and backbox indicators use display bindings", () => {
  const game = parseGameJson(JSON.stringify({
    name: "Indicator placements",
    formatVersion: 1,
    hardwarePortCount: 1,
    Indicators: ["FieldLamp", "ScreenLamp"],
    bindings: {
      hardware: [{ port: 0, kind: "led", name: "FieldLamp", location: "A1" }],
      display: [{ object: "ScreenLamp", element: "screenLamp" }],
    },
  }));
  assert.deepEqual(getSensorLocations(game), { A1: "FieldLamp" });
  assert.deepEqual(availableHardwarePorts(game), []);
  setPlayfieldLocation(game, "A1", null);
  assert.equal(game.bindings.hardware[0].location, undefined);
  assert.equal(game.bindings.display[0].object, "ScreenLamp");
});

test("unrecognized imported syntax is preserved as source and remains editable", () => {
  const game = {
    name: "Future",
    formatVersion: 1,
    Rollovers: { Target: "Future ?? syntax;" },
  };
  const workspace = new Blockly.Workspace();
  try {
    const originals = loadGame(workspace, game);
    assert.equal(workspace.getBlocksByType("pb_source").length, 1);
    assert.equal(
      exportGame(workspace, game, originals).Rollovers.Target,
      game.Rollovers.Target,
    );
    const root = workspace.getBlocksByType("pb_rollover")[0];
    setBody(root, "Target.Off();");
    assert.equal(bodySource(root), "Target.Off();");
  } finally {
    workspace.dispose();
  }
});

test("parser supports case-insensitive keywords, nested calls, strings and nearest else", () => {
  const code =
    'IF State.Equals(oN) if Other.Equals(Off) Lamp.Show("red\\nblue"); else Score.Add(Random(-1, 5));';
  const ast = parseProgram(code);
  assert.equal(ast[0].no, null);
  assert.ok(ast[0].yes.no);
  assert.deepEqual(
    parseProgram(printProgram(ast)),
    parseProgram(printProgram(parseProgram(printProgram(ast)))),
  );
});

test("duplicate JSON keys, case collisions, invalid ports and malformed files are rejected", () => {
  assert.throws(
    () => parseGameJson('{"name":"X","formatVersion":1,"name":"Y"}'),
    /Duplicate/,
  );
  assert.throws(
    () =>
      parseGameJson(
        '{"name":"X","formatVersion":1,"Indicators":["Lamp","lamp"]}',
      ),
    /Duplicate/,
  );
  assert.throws(
    () =>
      parseGameJson(
        '{"name":"X","formatVersion":1,"Behaviors":{"custom":"","CUSTOM":""}}',
      ),
    /Duplicate/,
  );
  assert.throws(() => parseGameJson('{"name":"X",}'));
  const game = structuredClone(redBaron);
  game.bindings.hardware[0].port = -1;
  assert.throws(() => parseGameJson(JSON.stringify(game)), /nonnegative/);
});

test("shared logical names at different global ports survive import and export", () => {
  const game = structuredClone(redBaron);
  game.bindings.hardware.push({
    name: "extraballwhenlit",
    port: 17,
    kind: "sensorLed",
  });
  assert.doesNotThrow(() => parseGameJson(JSON.stringify(game)));
  const workspace = new Blockly.Workspace();
  try {
    const originals = loadGame(workspace, game);
    assert.deepEqual(
      exportGame(workspace, game, originals).bindings,
      game.bindings,
    );
  } finally {
    workspace.dispose();
  }
});

test("friendly blocks retain references and edits across workspace serialization", () => {
  const workspace = new Blockly.Workspace();
  const restored = new Blockly.Workspace();
  try {
    loadGame(workspace, redBaron);
    assert.equal(workspace.getBlocksByType("pb_call").length, 0);
    assert.equal(workspace.getBlocksByType("pb_value_call").length, 0);
    assert.ok(workspace.getBlocksByType("pb_friendly_get").length >= 2);
    const root = workspace
      .getBlocksByType("pb_behavior")
      .find((block) => block.getFieldValue("NAME") === "on-ReplayAward");
    const action = root.getInputTargetBlock("BODY");
    assert.equal(action.type, "pb_friendly_add");
    assert.equal(action.getFieldValue("OBJECT"), "GameCounter");
    action.setFieldValue("BallCounter", "OBJECT");
    action.getInputTargetBlock("ARG0").setFieldValue("3", "VALUE");
    assert.equal(bodySource(root), "BallCounter.Add(3);");
    restored.pinballGame = redBaron;
    Blockly.serialization.workspaces.load(
      Blockly.serialization.workspaces.save(workspace),
      restored,
    );
    const savedRoot = restored
      .getBlocksByType("pb_behavior")
      .find((block) => block.getFieldValue("NAME") === "on-ReplayAward");
    assert.equal(bodySource(savedRoot), "BallCounter.Add(3);");
    setBody(root, "CustomCounter.Add(7); FutureLamp.Off();");
    assert.equal(bodySource(root), "CustomCounter.Add(7);\nFutureLamp.Off();");
  } finally {
    workspace.dispose();
    restored.dispose();
  }
});

test("Run migration upgrades legacy calls but preserves quoted strings and bindings", () => {
  const old = {
    name: "Legacy",
    formatVersion: 1,
    Counters: ["Points"],
    Indicators: ["Lamp"],
    Rollovers: { Hit: 'Award.aCtIvAtE ( ); Lamp.Show("Award.Activate()");' },
    Behaviors: { "on-Award": "Points.Add(5);" },
    bindings: { actions: [{ element: "start", activate: "Award" }] },
    notes: "Award.Activate() is historical text",
  };
  const upgraded = parseGameJson(JSON.stringify(old));
  assert.equal(
    upgraded.Rollovers.Hit,
    'Award.Run ( ); Lamp.Show("Award.Activate()");',
  );
  assert.equal(upgraded.bindings.actions[0].activate, "Award");
  assert.equal(upgraded.notes, old.notes);
  const workspace = new Blockly.Workspace();
  try {
    const originals = loadGame(workspace, old);
    const root = workspace.getBlocksByType("pb_rollover")[0];
    assert.equal(root.getInputTargetBlock("BODY").type, "pb_friendly_run");
    assert.equal(
      exportGame(workspace, old, originals).Rollovers.Hit,
      upgraded.Rollovers.Hit,
    );
    setBody(root, "Award.Run();");
    assert.equal(bodySource(root), "Award.Run();");
  } finally {
    workspace.dispose();
  }
});
