import * as Blockly from "blockly";
import {
  parseProgram,
  printProgram,
  normalizeBehaviorCalls,
} from "./language.js";

export { Blockly };
const colors = {
  Indicator: "#9773CF",
  Rollover: "#D78B31",
  Behavior: "#4388CE",
};
export const rootTypes = {
  pb_indicator: "Indicator",
  pb_rollover: "Rollover",
  pb_behavior: "Behavior",
};

for (const [type, title] of Object.entries(rootTypes)) {
  Blockly.Blocks[type] = {
    init() {
      this.appendDummyInput()
        .appendField(
          title === "Rollover"
            ? "When"
            : title === "Behavior"
              ? "Behavior"
              : "Indicator",
        )
        .appendField(
          new Blockly.FieldTextInput(
            title === "Behavior" ? "on-NewBehavior" : `New${title}`,
          ),
          "NAME",
        );
      if (title !== "Indicator")
        this.appendStatementInput("BODY").appendField(
          title === "Rollover" ? "is activated" : "do",
        );
      this.setColour(colors[title]);
      this.setTooltip(
        title === "Indicator"
          ? "Logical On/Off state. Hardware and screen bindings are stored separately."
          : "Game program. Connect actions and conditions here.",
      );
    },
  };
}

class GameObjectField extends Blockly.FieldDropdown {
  constructor(kind, initial) {
    super(function () {
      const workspace = this.getSourceBlock()?.workspace;
      const roots = workspace?.targetWorkspace || workspace;
      const game = roots?.pinballGame || {};
      const names =
        kind === "counter"
          ? [...(game.Counters || [])]
          : kind === "behavior"
            ? Object.keys(game.Behaviors || {}).map((name) =>
                name.replace(/^on-/i, ""),
              )
            : kind === "indicator"
              ? [
                  ...(game.Indicators || []),
                  ...Object.keys(game.Rollovers || {}),
                ]
              : [
                  ...(game.Counters || []),
                  ...(game.Indicators || []),
                  ...Object.keys(game.Rollovers || {}),
                  ...Object.keys(game.Behaviors || {}).map((name) =>
                    name.replace(/^on-/i, ""),
                  ),
                ];
      for (const root of roots?.getTopBlocks(false) || []) {
        if (!rootTypes[root.type] || kind === "counter") continue;
        if (kind === "behavior" && root.type !== "pb_behavior") continue;
        if (kind === "indicator" && root.type === "pb_behavior") continue;
        names.push(
          root
            .getFieldValue("NAME")
            .replace(root.type === "pb_behavior" ? /^on-/i : /$^/, ""),
        );
      }
      names.push(this.importedValue ?? this.getValue() ?? initial);
      return [...new Set(names)].filter(Boolean).map((name) => [name, name]);
    });
    this.setValue(initial);
  }
  doClassValidation_(value) {
    this.importedValue = value;
    this.getOptions(false);
    return super.doClassValidation_(value);
  }
}
const friendlyCalls = [
  {
    id: "add",
    method: "Add",
    kind: "counter",
    parts: ["Add", 0, "to", "object"],
  },
  {
    id: "set",
    method: "Set",
    kind: "counter",
    parts: ["Set", "object", "to", 0],
  },
  {
    id: "on",
    method: "On",
    kind: "indicator",
    parts: ["Turn", "object", "On"],
  },
  {
    id: "off",
    method: "Off",
    kind: "indicator",
    parts: ["Turn", "object", "Off"],
  },
  {
    id: "show",
    method: "Show",
    kind: "indicator",
    parts: ["Show", 0, "on", "object"],
  },
  {
    id: "run",
    method: "Run",
    kind: "behavior",
    parts: ["Run", "object"],
  },
  {
    id: "equals",
    method: "Equals",
    kind: "any",
    output: true,
    parts: ["object", "is", 0],
  },
  {
    id: "limit",
    method: "LimitTo",
    kind: "counter",
    parts: ["Limit", "object", "to", 0],
  },
  {
    id: "get",
    method: "Get",
    kind: "counter",
    output: true,
    parts: ["Value of", "object"],
  },
  {
    id: "digits",
    method: "GetDigits",
    kind: "counter",
    output: true,
    parts: ["Digits", 0, "through", 1, "of", "object"],
  },
  {
    id: "random",
    method: "Random",
    output: true,
    global: true,
    parts: ["Random number from", 0, "to", 1],
  },
  {
    id: "match",
    method: "setMatch",
    kind: "counter",
    parts: ["When", "object", "matches, run", 0],
  },
  {
    id: "minmatch",
    method: "setMinMatch",
    kind: "counter",
    parts: ["Start replay checks for", "object", "at", 0],
  },
  {
    id: "matchdigits",
    method: "setMatchDigits",
    kind: "counter",
    parts: ["Compare digits", 0, "through", 1, "of", "object"],
  },
  {
    id: "matchvalue",
    method: "addMatchValue",
    kind: "counter",
    parts: ["Add replay value", 0, "for", "object"],
  },
  ...[1, 2, 3, 4].map((count) => ({
    id: "bonus" + count,
    method: "AddBonus",
    kind: "counter",
    count,
    parts: [
      "Pay bonus from",
      "object",
      "into",
      0,
      ...(count > 1 ? ["in steps of", 1] : []),
      ...(count > 2 ? ["every", 2, "ms"] : []),
      ...(count > 3 ? ["multiplier", 3] : []),
    ],
  })),
];
for (const spec of friendlyCalls) {
  spec.count ??= spec.parts.filter((part) => typeof part === "number").length;
  Blockly.Blocks["pb_friendly_" + spec.id] = {
    init() {
      this.callSpec = spec;
      this.argumentCount = spec.count;
      let input = this.appendDummyInput();
      for (const part of spec.parts) {
        if (typeof part === "number") {
          this.appendValueInput("ARG" + part);
          input = null;
        } else {
          input ||= this.appendDummyInput();
          if (part === "object")
            input.appendField(
              new GameObjectField(
                spec.kind,
                spec.kind === "counter"
                  ? "ScoreCounter"
                  : spec.kind === "behavior"
                    ? "ACE"
                    : "GameActive",
              ),
              "OBJECT",
            );
          else input.appendField(part);
        }
      }
      this.setInputsInline(true);
      this.setColour(
        spec.output
          ? "#619B71"
          : spec.kind === "indicator"
            ? "#9773CF"
            : spec.kind === "behavior"
              ? "#4388CE"
              : "#5A91A2",
      );
      if (spec.output) this.setOutput(true);
      else {
        this.setPreviousStatement(true);
        this.setNextStatement(true);
      }
      this.setTooltip("Game rule: " + spec.method + "()");
    },
  };
}

function callDefinition(output) {
  return {
    init() {
      this.argumentCount = 0;
      this.appendDummyInput("TITLE")
        .appendField(output ? "value" : "call")
        .appendField(new Blockly.FieldTextInput("ScoreCounter"), "OBJECT")
        .appendField(".")
        .appendField(new Blockly.FieldTextInput("Add"), "METHOD")
        .appendField("arguments")
        .appendField(
          new Blockly.FieldDropdown(
            ["0", "1", "2", "3", "4", "5", "6"].map((n) => [n, n]),
            function (value) {
              this.getSourceBlock()?.updateArguments(Number(value));
              return value;
            },
          ),
          "COUNT",
        );
      this.setColour(output ? "#619B71" : "#5A91A2");
      if (output) this.setOutput(true);
      else {
        this.setPreviousStatement(true);
        this.setNextStatement(true);
      }
      this.setTooltip(
        "Use an empty object for a function such as Random(). Choose the argument count, then connect values.",
      );
    },
    updateArguments(count) {
      for (let i = count; i < this.argumentCount; i++)
        this.removeInput(`ARG${i}`);
      for (let i = this.argumentCount; i < count; i++)
        this.appendValueInput(`ARG${i}`).appendField(`argument ${i + 1}`);
      this.argumentCount = count;
    },
    saveExtraState() {
      return { count: this.argumentCount };
    },
    loadExtraState(state) {
      this.updateArguments(state.count);
      this.setFieldValue(String(state.count), "COUNT");
    },
  };
}
Blockly.Blocks.pb_call = callDefinition(false);
Blockly.Blocks.pb_value_call = callDefinition(true);
Blockly.Blocks.pb_if = {
  init() {
    this.appendValueInput("CONDITION").appendField("if");
    this.appendStatementInput("YES").appendField("then");
    this.appendStatementInput("NO").appendField("else");
    this.setPreviousStatement(true);
    this.setNextStatement(true);
    this.setColour("#BA6C8B");
  },
};
Blockly.Blocks.pb_group = {
  init() {
    this.appendStatementInput("BODY").appendField("block");
    this.setPreviousStatement(true);
    this.setNextStatement(true);
    this.setColour("#708A9B");
  },
};
for (const [type, label, value] of [
  ["pb_number", "number", "1000"],
  ["pb_string", "text", "On"],
  ["pb_reference", "reference", "ReplayAward"],
]) {
  Blockly.Blocks[type] = {
    init() {
      this.appendDummyInput()
        .appendField(
          type === "pb_reference"
            ? "object / behavior"
            : type === "pb_string"
              ? "appearance"
              : "",
        )
        .appendField(
          type === "pb_reference"
            ? new GameObjectField("any", value)
            : new Blockly.FieldTextInput(value),
          "VALUE",
        );
      this.setOutput(true);
      this.setColour("#619B71");
    },
  };
}
Blockly.Blocks.pb_boolean = {
  init() {
    this.appendDummyInput().appendField(
      new Blockly.FieldDropdown([
        ["On", "On"],
        ["Off", "Off"],
      ]),
      "VALUE",
    );
    this.setOutput(true);
    this.setColour("#619B71");
  },
};
Blockly.Blocks.pb_source = {
  init() {
    this.source = "";
    this.appendDummyInput().appendField("Source code · edit in inspector");
    this.setPreviousStatement(true);
    this.setNextStatement(true);
    this.setColour("#747D8C");
  },
  saveExtraState() {
    return { source: this.source };
  },
  loadExtraState(state) {
    this.source = state.source || "";
    this.setTooltip(this.source);
  },
};

const friendlyTool = (id, args = []) => ({
  kind: "block",
  type: "pb_friendly_" + id,
  inputs: Object.fromEntries(
    args.map((type, index) => ["ARG" + index, { shadow: { type } }]),
  ),
});
export const toolbox = {
  kind: "categoryToolbox",
  contents: [
    {
      kind: "category",
      name: "Scoring",
      colour: "#5A91A2",
      contents: [
        friendlyTool("add", ["pb_number"]),
        friendlyTool("set", ["pb_number"]),
        friendlyTool("limit", ["pb_number"]),
        friendlyTool("bonus3", ["pb_reference", "pb_number", "pb_number"]),
      ],
    },
    {
      kind: "category",
      name: "Lights",
      colour: "#9773CF",
      contents: [
        friendlyTool("on"),
        friendlyTool("off"),
        friendlyTool("show", ["pb_string"]),
      ],
    },
    {
      kind: "category",
      name: "Behaviors",
      colour: "#4388CE",
      contents: [friendlyTool("run")],
    },
    {
      kind: "category",
      name: "Conditions",
      colour: "#BA6C8B",
      contents: [
        { kind: "block", type: "pb_if" },
        friendlyTool("equals", ["pb_boolean"]),
      ],
    },
    {
      kind: "category",
      name: "Values",
      colour: "#619B71",
      contents: [
        ...["pb_number", "pb_string", "pb_boolean", "pb_reference"].map(
          (type) => ({ kind: "block", type }),
        ),
        friendlyTool("get"),
        friendlyTool("random", ["pb_number", "pb_number"]),
        friendlyTool("digits", ["pb_number", "pb_number"]),
      ],
    },
    {
      kind: "category",
      name: "Replay",
      colour: "#5A91A2",
      contents: [
        friendlyTool("match", ["pb_reference"]),
        friendlyTool("minmatch", ["pb_number"]),
        friendlyTool("matchdigits", ["pb_number", "pb_number"]),
        friendlyTool("matchvalue", ["pb_number"]),
      ],
    },
    {
      kind: "category",
      name: "Advanced",
      colour: "#747D8C",
      contents: [
        { kind: "block", type: "pb_call" },
        { kind: "block", type: "pb_value_call" },
        { kind: "block", type: "pb_source" },
        { kind: "block", type: "pb_group" },
      ],
    },
  ],
};

function newBlock(workspace, type) {
  const block = workspace.newBlock(type);
  return block;
}
function expressionBlock(workspace, expression) {
  if (expression.type === "call") return callBlock(workspace, expression, true);
  const block = newBlock(workspace, `pb_${expression.type}`);
  block.setFieldValue(
    expression.type === "boolean"
      ? /^on$/i.test(expression.value)
        ? "On"
        : "Off"
      : String(expression.value),
    "VALUE",
  );
  return block;
}
function callBlock(workspace, node, value = false) {
  if (node.args.length > 6)
    throw new Error("Calls with more than six arguments are kept as source.");
  const spec = friendlyCalls.find(
    (spec) =>
      spec.method.toLowerCase() === node.name.toLowerCase() &&
      spec.count === node.args.length &&
      !!spec.output === value &&
      !!spec.global === !node.object,
  );
  const block = newBlock(
    workspace,
    spec ? "pb_friendly_" + spec.id : value ? "pb_value_call" : "pb_call",
  );
  if (block.getField("OBJECT")) block.setFieldValue(node.object, "OBJECT");
  if (!spec) {
    block.setFieldValue(node.name, "METHOD");
    block.updateArguments(node.args.length);
    block.setFieldValue(String(node.args.length), "COUNT");
  }
  node.args.forEach((arg, i) =>
    block
      .getInput(`ARG${i}`)
      .connection.connect(expressionBlock(workspace, arg).outputConnection),
  );
  return block;
}
function stack(workspace, nodes) {
  let first = null;
  let previous = null;
  for (const node of nodes) {
    let block;
    if (node.type === "action") block = callBlock(workspace, node.call);
    else if (node.type === "group") {
      block = newBlock(workspace, "pb_group");
      const child = stack(workspace, node.body);
      if (child)
        block.getInput("BODY").connection.connect(child.previousConnection);
    } else {
      block = newBlock(workspace, "pb_if");
      block
        .getInput("CONDITION")
        .connection.connect(
          expressionBlock(workspace, node.condition).outputConnection,
        );
      for (const [input, branch] of [
        ["YES", node.yes],
        ["NO", node.no],
      ]) {
        if (!branch) continue;
        const child = stack(
          workspace,
          branch.type === "group" ? branch.body : [branch],
        );
        if (child)
          block.getInput(input).connection.connect(child.previousConnection);
      }
    }
    if (!first) first = block;
    if (previous) previous.nextConnection.connect(block.previousConnection);
    previous = block;
  }
  return first;
}

export function setBody(root, source) {
  source = normalizeBehaviorCalls(source);
  const old = root.getInputTargetBlock("BODY");
  if (old) old.dispose(false);
  const workspace = root.workspace;
  const before = new Set(
    workspace.getAllBlocks(false).map((block) => block.id),
  );
  let child;
  try {
    child = stack(workspace, parseProgram(source));
  } catch {
    for (const block of workspace.getTopBlocks(false)) {
      if (!before.has(block.id)) block.dispose(false);
    }
    child = newBlock(workspace, "pb_source");
    child.source = source;
    child.setTooltip(source);
  }
  if (child) root.getInput("BODY").connection.connect(child.previousConnection);
}

export function renderWorkspace(workspace) {
  if (!workspace.rendered) return;
  for (const block of workspace.getAllBlocks(false)) block.initSvg();
  for (const block of workspace.getTopBlocks(false)) block.render();
}

function readExpression(block) {
  if (!block)
    throw new Error("Connect a value to every argument and condition.");
  if (block.type === "pb_value_call" || block.callSpec?.output)
    return readCall(block);
  const type = block.type.replace("pb_", "");
  const value = block.getFieldValue("VALUE");
  if (type === "number" && !/^-?\d+$/.test(value))
    throw new Error(`Invalid number “${value}”.`);
  return { type, value };
}
function readCall(block) {
  return {
    type: "call",
    object: (block.getFieldValue("OBJECT") || "").trim(),
    name:
      block.callSpec?.method ||
      (/^activate$/i.test(block.getFieldValue("METHOD").trim())
        ? "Run"
        : block.getFieldValue("METHOD").trim()),
    args: Array.from({ length: block.argumentCount }, (_, i) =>
      readExpression(block.getInputTargetBlock(`ARG${i}`)),
    ),
  };
}
function readStack(block) {
  const nodes = [];
  while (block) {
    if (block.type === "pb_call" || (block.callSpec && !block.callSpec.output))
      nodes.push({ type: "action", call: readCall(block) });
    else if (block.type === "pb_source")
      nodes.push({ type: "raw", source: block.source });
    else if (block.type === "pb_group")
      nodes.push({
        type: "group",
        body: readStack(block.getInputTargetBlock("BODY")),
      });
    else if (block.type === "pb_if") {
      const no = readStack(block.getInputTargetBlock("NO"));
      nodes.push({
        type: "if",
        condition: readExpression(block.getInputTargetBlock("CONDITION")),
        yes: {
          type: "group",
          body: readStack(block.getInputTargetBlock("YES")),
        },
        no: no.length ? { type: "group", body: no } : null,
      });
    } else throw new Error("An unsupported block is connected to a handler.");
    block = block.getNextBlock();
  }
  return nodes;
}
export function bodySource(root) {
  return printProgram(readStack(root.getInputTargetBlock("BODY")));
}

export function loadGame(workspace, game) {
  workspace.clear();
  workspace.pinballGame = game;
  const originals = new Map();
  const entries = [
    ...(game.Indicators || []).map((name) => ["pb_indicator", name, ""]),
    ...Object.entries(game.Rollovers || {}).map(([name, source]) => [
      "pb_rollover",
      name,
      source,
    ]),
    ...Object.entries(game.Behaviors || {}).map(([name, source]) => [
      "pb_behavior",
      name,
      source,
    ]),
  ];
  entries.forEach(([type, name, source], index) => {
    source = normalizeBehaviorCalls(source);
    const root = newBlock(workspace, type);
    root.setFieldValue(name, "NAME");
    if (type !== "pb_indicator") setBody(root, source);
    originals.set(root.id, {
      source,
      generated: type === "pb_indicator" ? "" : bodySource(root),
    });
    root.moveBy((index % 3) * 620 + 45, Math.floor(index / 3) * 480 + 40);
  });
  renderWorkspace(workspace);
  return originals;
}

export function exportGame(workspace, base, originals) {
  const result = structuredClone(base);
  const indicators = [];
  const rollovers = Object.create(null);
  const behaviors = Object.create(null);
  for (const root of workspace.getTopBlocks(false)) {
    if (!rootTypes[root.type])
      throw new Error(
        "Connect loose actions and values to a top-level block before exporting.",
      );
    const name = root.getFieldValue("NAME").trim();
    if (root.type === "pb_indicator") indicators.push(name);
    else {
      const map = root.type === "pb_rollover" ? rollovers : behaviors;
      if (
        Object.keys(map).some((key) => key.toLowerCase() === name.toLowerCase())
      )
        throw new Error(`Duplicate name “${name}”.`);
      const generated = bodySource(root);
      const original = originals.get(root.id);
      map[name] =
        original && original.generated === generated
          ? original.source
          : generated;
    }
  }
  // Retain omitted optional collections when the workspace has no entries for them.
  if (Object.hasOwn(base, "Indicators") || indicators.length)
    result.Indicators = indicators;
  if (Object.hasOwn(base, "Rollovers") || Object.keys(rollovers).length)
    result.Rollovers = rollovers;
  if (Object.hasOwn(base, "Behaviors") || Object.keys(behaviors).length)
    result.Behaviors = behaviors;
  return result;
}
