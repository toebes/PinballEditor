import { parseProgram, normalizeBehaviorCalls } from "./language.js";

const arrivalDebounceMs = 100;
const key = (value) => String(value).toLowerCase();
const integer = (value) => {
  if (!Number.isSafeInteger(value)) throw new Error("Expected a safe integer.");
  return value;
};
const positive = (value, fallback) =>
  Number.isSafeInteger(value) && value > 0 ? value : fallback;

// Interprets the parsed game language; game text is never evaluated as JavaScript.
export class Simulator {
  constructor(game, { random = Math.random } = {}) {
    this.game = structuredClone(game);
    this.random = random;
    this.objects = new Map();
    this.handlers = new Map();
    this.log = [];
    this.time = 0;
    this.pending = null;
    this.detectedUntil = new Map();
    this.error = "";
    this.arrivalTimes = new Map();
    for (const name of game.Counters || [])
      this.objects.set(key(name), {
        name,
        kind: "counter",
        value: 0,
        limit: Number.MAX_SAFE_INTEGER,
        match: { callback: null, min: 0, start: null, end: null, values: [] },
      });
    for (const name of [
      ...(game.Indicators || []),
      ...Object.keys(game.Rollovers || {}),
    ])
      this.objects.set(key(name), {
        name,
        kind: "indicator",
        value: false,
        mode: "Off",
      });
    for (const [name, source] of Object.entries(game.Rollovers || {}))
      this.handlers.set(
        "rollover:" + key(name),
        parseProgram(normalizeBehaviorCalls(source)),
      );
    for (const [name, source] of Object.entries(game.Behaviors || {}))
      this.handlers.set(
        "behavior:" + key(name),
        parseProgram(normalizeBehaviorCalls(source)),
      );
    this.perform(() => this.behavior("PowerOn"));
  }
  note(message) {
    this.log.unshift(message);
    this.log.length = Math.min(this.log.length, 8);
  }
  object(name) {
    const value = this.objects.get(key(name));
    if (!value) throw new Error(`Unknown object: ${name}`);
    return value;
  }
  get(name) {
    return this.object(name).value;
  }
  active() {
    return !this.objects.has("gameactive") || this.get("GameActive");
  }
  get hasTimedWork() {
    return !this.error && Boolean(this.pending || this.detectedUntil.size || this.arrivalTimes.size);
  }
  perform(factory) {
    if (this.error) return;
    this.budget = 10000;
    try {
      this.drive(factory());
    } catch (error) {
      this.error = error.message;
      this.pending = null;
      this.note("Error: " + error.message);
    }
  }
  drive(iterator) {
    const next = iterator.next();
    if (!next.done)
      this.pending = {
        iterator,
        ...next.value,
        due: this.time + next.value.interval,
      };
  }
  step() {
    if (--this.budget < 0)
      throw new Error(
        "Execution limit reached; check recursive behaviors or very large Add values.",
      );
  }
  *behavior(name) {
    this.step();
    const body = this.handlers.get("behavior:" + key("on-" + name));
    if (body) yield* this.statements(body);
  }
  *statements(body) {
    for (const node of body) {
      this.step();
      if (node.type === "group") yield* this.statements(node.body);
      else if (node.type === "action") yield* this.expression(node.call);
      else {
        const condition = yield* this.expression(node.condition);
        if (typeof condition !== "boolean")
          throw new Error("An if condition must return On or Off.");
        const branch = condition ? node.yes : node.no;
        if (branch) yield* this.statements([branch]);
      }
    }
  }
  *expression(node) {
    this.step();
    if (node.type === "number") return integer(Number(node.value));
    if (node.type === "boolean") return key(node.value) === "on";
    if (node.type === "string" || node.type === "reference") return node.value;
    const args = [];
    for (const arg of node.args) args.push(yield* this.expression(arg));
    const method = key(node.name);
    if (!node.object) {
      if (method !== "random")
        throw new Error(`Unsupported function: ${node.name}`);
      if (
        args.length !== 2 ||
        !Number.isSafeInteger(args[0]) ||
        !Number.isSafeInteger(args[1]) ||
        args[0] > args[1]
      )
        throw new Error("Random requires minimum and maximum integer bounds.");
      return args[0] + Math.floor(this.random() * (args[1] - args[0] + 1));
    }
    if (method === "run") {
      if (args.length) throw new Error("Run takes no arguments.");
      yield* this.behavior(node.object);
      return;
    }
    const obj = this.object(node.object);
    if (method === "equals") {
      if (args.length !== 1) throw new Error("Equals requires one argument.");
      return obj.value === args[0];
    }
    if (obj.kind === "indicator") {
      if (method === "on" || method === "off" || method === "show") {
        if (
          method === "show"
            ? args.length !== 1 || typeof args[0] !== "string"
            : args.length !== 0
        )
          throw new Error(
            "Show requires a mode string; On and Off take no arguments.",
          );
        const mode =
          method === "show" ? args[0] : method === "on" ? "On" : "Off";
        if (
          key(mode) === "detected" &&
          this.game.bindings?.hardware?.some(
            (binding) =>
              binding.kind === "sensorLed" && key(binding.object) === key(obj.name),
          )
        ) {
          if (this.active()) this.detectedUntil.set(obj.name, this.time + 100);
          return;
        }
        this.detectedUntil.delete(obj.name);
        obj.mode = mode;
        obj.value = key(obj.mode) !== "off";
        if (!obj.value && key(obj.name) === "gameactive")
          this.detectedUntil.clear();
        return;
      }
    } else {
      if (method === "get") {
        if (args.length) throw new Error("Get takes no arguments.");
        return obj.value;
      }
      if (method === "set") {
        obj.value = Math.max(0, Math.min(obj.limit, integer(args[0])));
        return;
      }
      if (method === "add") {
        yield* this.add(obj, integer(args[0]));
        return;
      }
      if (method === "limitto") {
        obj.limit = Math.max(0, integer(args[0]));
        obj.value = Math.min(obj.value, obj.limit);
        return;
      }
      if (method === "getdigits") {
        const [start, end] = this.digits(args);
        return this.extract(obj.value, start, end);
      }
      if (method === "setmatch") {
        if (args.length !== 1 || typeof args[0] !== "string")
          throw new Error("SetMatch requires a behavior reference.");
        obj.match.callback = args[0];
        return;
      }
      if (method === "setminmatch") {
        obj.match.min = Math.max(0, integer(args[0]));
        return;
      }
      if (method === "setmatchdigits") {
        [obj.match.start, obj.match.end] = this.digits(args);
        obj.match.values = [];
        return;
      }
      if (method === "addmatchvalue") {
        const value = integer(args[0]);
        const m = obj.match;
        if (!m.start || value < 0 || value >= 10 ** (m.end - m.start + 1))
          throw new Error("Match value does not fit the configured digits.");
        if (!m.values.includes(value)) m.values.push(value);
        return;
      }
      if (method === "addbonus") {
        const dest = this.objects.get(key(args[0]));
        if (!dest || dest.kind !== "counter" || dest === obj) return;
        if (obj.value > 0)
          yield {
            source: obj,
            dest,
            amount: positive(args[1], 1000),
            interval: positive(args[2], 250),
            multiplier: positive(args[3], 1),
          };
        return;
      }
    }
    throw new Error(`Unsupported method: ${obj.name}.${node.name}`);
  }
  digits(args) {
    const [start, end] = args;
    if (
      args.length !== 2 ||
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 1 ||
      end < start ||
      end > 15
    )
      throw new Error("Digit range must be 1–15 with start <= end.");
    return [start, end];
  }
  extract(value, start, end) {
    return Math.floor(value / 10 ** (start - 1)) % 10 ** (end - start + 1);
  }
  *add(obj, amount) {
    const config = structuredClone(obj.match);
    const step = config.start
      ? 10 ** (config.start - 1)
      : Math.max(1, Math.abs(amount));
    let remaining = Math.abs(amount);
    while (remaining > 0) {
      this.step();
      const before = obj.value;
      const delta = Math.min(remaining, step);
      obj.value = Math.max(
        0,
        Math.min(obj.limit, integer(before + Math.sign(amount) * delta)),
      );
      remaining -= delta;
      if (amount > 0 && config.start && obj.value >= config.min) {
        const oldDigits = this.extract(before, config.start, config.end);
        const newDigits = this.extract(obj.value, config.start, config.end);
        if (
          oldDigits !== newDigits &&
          config.values.includes(newDigits) &&
          config.callback
        )
          yield* this.behavior(config.callback);
      }
    }
  }
  *payout(pending, finish) {
    do {
      this.step();
      const amount = finish
        ? pending.source.value
        : Math.min(pending.source.value, pending.amount);
      pending.source.value -= amount;
      yield* this.add(pending.dest, integer(amount * pending.multiplier));
    } while (finish && pending.source.value > 0);
  }
  tick(milliseconds) {
    if (this.error) return;
    this.time += milliseconds;
    for (const [name, due] of this.detectedUntil) {
      if (due <= this.time) this.detectedUntil.delete(name);
    }
    for (const [input, lastArrival] of this.arrivalTimes) {
      if (this.time - lastArrival >= arrivalDebounceMs) this.arrivalTimes.delete(input);
    }
    this.budget = 10000;
    try {
      while (this.pending && this.pending.due <= this.time) {
        const p = this.pending;
        // Counter replay callbacks normally finish synchronously during payout.
        const payout = this.payout(p, false);
        if (!payout.next().done)
          throw new Error("Nested timed payouts are not supported.");
        if (p.source.value > 0) p.due += p.interval;
        else {
          this.pending = null;
          this.drive(p.iterator);
        }
      }
    } catch (error) {
      this.error = error.message;
      this.pending = null;
      this.note("Error: " + error.message);
    }
  }
  finishBonus() {
    while (this.pending) {
      this.step();
      const p = this.pending;
      this.pending = null;
      if (!this.payout(p, true).next().done)
        throw new Error("Nested timed payouts are not supported.");
      this.drive(p.iterator);
    }
  }
  click(name, physicalPort = null) {
    const rollover = this.handlers.has("rollover:" + key(name));
    const mappedPort = (this.game.bindings?.hardware || []).find(
      (binding) => key(binding.object) === key(name) && binding.kind !== "led",
    )?.port;
    const input = physicalPort ?? mappedPort ?? key(name);
    const previous = this.arrivalTimes.get(input);
    if (rollover && previous !== undefined && this.time - previous < arrivalDebounceMs) {
      this.note(`${name}: ignored within ${arrivalDebounceMs} ms`);
      return;
    }
    this.perform(
      function* () {
        this.finishBonus();
        const obj = this.object(name);
        if (this.handlers.has("rollover:" + key(name))) {
          if (!this.active()) {
            this.note(`${name}: ignored while game inactive`);
            return;
          }
          this.arrivalTimes.set(input, this.time);
          this.note(`${name}: arrival`);
          yield* this.statements(this.handlers.get("rollover:" + key(name)));
        } else {
          obj.value = !obj.value;
          obj.mode = obj.value ? "On" : "Off";
          this.note(`${name}: ${obj.mode}`);
        }
      }.bind(this),
    );
  }
  run(name) {
    const start = (this.game.bindings?.actions || []).find(
      (binding) => binding.ID === "startButton",
    )?.activate || "GameStart";
    if (key(name) === key(start)) this.arrivalTimes.clear();
    this.perform(
      function* () {
        this.finishBonus();
        this.note(`${name}: run`);
        yield* this.behavior(name);
      }.bind(this),
    );
  }
  colors(name) {
    const obj = this.object(name);
    const bindings = (this.game.bindings?.hardware || []).filter(
      (entry) => key(entry.object) === key(name) && entry.kind !== "sensor",
    );
    const resolve = (modes, detected = false) => {
      const entries = Object.entries(modes || {});
      const find = (mode) =>
        entries.find(([name]) => key(name) === key(mode))?.[1];
      if (detected) return find("Detected") ?? "Green";
      return (
        find(obj.mode) ??
        (key(obj.mode) === "off" ? "Black" : (find("On") ?? "White"))
      );
    };
    return bindings.length
      ? bindings.map((entry) => ({
          port: entry.port,
          color: resolve(
            entry.modes,
            entry.kind === "sensorLed" && this.detectedUntil.has(obj.name),
          ),
        }))
      : [{ port: null, color: resolve({}) }];
  }
}
