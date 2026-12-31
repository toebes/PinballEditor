import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Simulator } from "../src/simulator.js";
const game = JSON.parse(
  readFileSync(
    new URL("../public/red-baron.game.json", import.meta.url),
    "utf8",
  ),
);
const create = () => new Simulator(game, { random: () => 0 });

test("Red Baron starts inactive, gates arrivals and starts via touchscreen action", () => {
  const sim = create();
  assert.equal(sim.error, "");
  assert.equal(sim.get("ScoreCounter"), 0);
  sim.click("ARollover");
  assert.equal(sim.get("ScoreCounter"), 0);
  sim.run("GameStart");
  assert.equal(sim.get("GameActive"), true);
  assert.equal(sim.get("BallCounter"), 0);
  sim.click("EntryRampRollover");
  assert.equal(sim.get("BallCounter"), 1);
  sim.click("ARollover");
  assert.equal(sim.get("ScoreCounter"), 1000);
  assert.equal(sim.get("ARollover"), true);
  sim.click("ARollover");
  assert.equal(sim.get("ScoreCounter"), 1000);
  sim.click("CRollover");
  sim.click("ERollover");
  assert.equal(sim.get("ScoreCounter"), 3000);
  assert.equal(sim.get("ExtraBallWhenLit"), true);
  assert.equal(sim.get("ARollover"), false);
  sim.click("ExtraBallWhenLit");
  assert.equal(sim.get("ShootAgain"), true);
  assert.equal(sim.error, "");
});
test("ramp advances through the configured scores and flashes on detection", () => {
  const sim = create();
  sim.run("GameStart");
  assert.equal(sim.colors("Ramp500Rollover")[0].color, "Green");
  sim.click("Ramp500Rollover");
  assert.equal(sim.get("ScoreCounter"), 500);
  assert.equal(sim.get("RampValue"), 1000);
  assert.equal(sim.colors("Ramp500Rollover")[0].color, "Green");
  sim.tick(99);
  assert.equal(sim.colors("Ramp500Rollover")[0].color, "Green");
  sim.tick(1);
  assert.equal(sim.colors("Ramp500Rollover")[0].color, "Yellow");
  sim.click("Ramp500Rollover");
  sim.tick(100);
  assert.equal(sim.colors("Ramp500Rollover")[0].color, "Blue");
  sim.click("Ramp500Rollover");
  assert.equal(sim.get("RampValue"), 500);
  assert.equal(sim.get("ScoreCounter"), 1750);
  sim.click("ShootAgain");
  assert.equal(sim.get("ShootAgain"), true);
});
test("timed bonus blocks drain continuation and new arrival finishes it before event dispatch", () => {
  const sim = create();
  sim.run("GameStart");
  sim.click("EntryRampRollover");
  sim.click("TopLaneLeftAdvRollover");
  sim.click("TopLaneLeftAdvRollover");
  sim.click("BallDrain");
  assert.equal(sim.get("BallCounter"), 1);
  assert.equal(sim.get("BonusCounter"), 2000);
  sim.tick(249);
  assert.equal(sim.get("BonusCounter"), 2000);
  sim.tick(1);
  assert.equal(sim.get("BonusCounter"), 1000);
  assert.equal(sim.get("ScoreCounter"), 3000);
  sim.click("EntryRampRollover");
  assert.equal(sim.get("BonusCounter"), 0);
  assert.equal(sim.get("ScoreCounter"), 4000);
  assert.equal(sim.get("BallCounter"), 2);
  assert.equal(sim.pending, null);
  sim.tick(1000);
  assert.equal(sim.get("ScoreCounter"), 4000);
  assert.equal(sim.error, "");
});
test("bonus multiplier, remainder and replay crossing use stepped Add", () => {
  const g = {
    Counters: ["Score", "Bonus", "Credits"],
    Indicators: [],
    Rollovers: {
      Drain: "Bonus.AddBonus(Score,1000,250,2);",
      Hit: "Score.Add(5000);",
    },
    Behaviors: {
      "on-PowerOn":
        "Score.setMatch(Replay); Score.setMinMatch(100000); Score.setMatchDigits(4,5); Score.addMatchValue(1); Score.Set(99000); Bonus.Set(1250);",
      "on-Replay": "Credits.Add(1);",
    },
  };
  const sim = new Simulator(g);
  sim.click("Hit");
  assert.equal(sim.get("Score"), 104000);
  assert.equal(sim.get("Credits"), 1);
  sim.click("Drain");
  sim.tick(500);
  assert.equal(sim.get("Bonus"), 0);
  assert.equal(sim.get("Score"), 106500);
  assert.equal(sim.error, "");
});
test("case insensitive dispatch, internal colors, missing behavior no-op, no auto activation", () => {
  const sim = new Simulator({
    Counters: ["Points"],
    Indicators: ["Lamp"],
    Rollovers: {
      Hit: 'points.aDd(3); lamp.sHoW("Missing"); Absent.Run();',
    },
    Behaviors: { "on-Points": "Points.Add(100);" },
  });
  sim.click("hIT");
  assert.equal(sim.get("points"), 3);
  assert.equal(sim.get("LAMP"), true);
  assert.equal(sim.colors("lamp")[0].color, "White");
  assert.equal(sim.error, "");
});
test("bad conditions, unknown methods and recursion stop with a visible error", () => {
  for (const code of ["if 1 {}", "Lamp.Unknown();", "Loop.Run();"]) {
    const sim = new Simulator({
      Indicators: ["Lamp"],
      Rollovers: { Hit: code },
      Behaviors: { "on-Loop": "Loop.Run();" },
    });
    sim.click("Hit");
    assert.ok(sim.error);
  }
});
test("simulation never changes exported game definition and shared ports keep own colors", () => {
  const g = structuredClone(game);
  g.bindings.hardware.push({
    object: "ARollover",
    port: 17,
    kind: "led",
    modes: { On: "Red" },
  });
  const before = JSON.stringify(g);
  const sim = new Simulator(g);
  sim.run("GameStart");
  sim.click("ARollover");
  assert.deepEqual(
    sim.colors("ARollover").map((x) => x.color),
    ["Green", "Red"],
  );
  sim.tick(100);
  assert.deepEqual(
    sim.colors("ARollover").map((x) => x.color),
    ["White", "Red"],
  );
  assert.equal(JSON.stringify(g), before);
});

test("BallDrain clears ball lights, restores ramp scoring, and consumes ShootAgain", () => {
  const sim = create();
  sim.run("GameStart");
  sim.click("EntryRampRollover");
  sim.click("Ramp500Rollover");
  sim.click("Ramp500Rollover");
  sim.click("ARollover");
  sim.click("CRollover");
  sim.click("ERollover");
  sim.click("ExtraBallWhenLit");
  sim.click("ARollover");
  sim.click("CRollover");
  sim.click("BallDrain");
  for (const name of [
    "ARollover",
    "CRollover",
    "ERollover",
    "ExtraBallWhenLit",
  ])
    assert.equal(sim.get(name), false, name);
  assert.equal(sim.object("Ramp500Rollover").mode, "500");
  assert.equal(sim.colors("Ramp500Rollover")[0].color, "Green");
  assert.equal(sim.get("ShootAgain"), false);
  assert.equal(sim.get("BallCounter"), 1);
  const score = sim.get("ScoreCounter");
  assert.equal(sim.get("BallStartScore"), score);
  sim.click("EntryRampRollover");
  assert.equal(sim.get("BallCounter"), 1);
  sim.click("Ramp500Rollover");
  assert.equal(sim.get("ScoreCounter"), score + 500);
  sim.click("ERollover");
  sim.click("BallDrain");
  assert.equal(sim.get("ERollover"), false);
  assert.equal(sim.get("BallCounter"), 2);
  assert.equal(sim.error, "");
});

test("Run dispatch is case insensitive and old handler calls remain importable", () => {
  const sim = new Simulator({
    Counters: ["Points"],
    Rollovers: { Hit: "Award.rUn(); Award.Activate();" },
    Behaviors: { "on-Award": "Points.Add(2);" },
  });
  sim.click("Hit");
  assert.equal(sim.get("Points"), 4);
  assert.equal(sim.error, "");
  sim.run("aWARD");
  assert.equal(sim.get("Points"), 6);
});
