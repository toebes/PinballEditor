export class SyntaxErrorWithPosition extends Error {
  constructor(message, position) {
    super(`${message} at character ${position + 1}`);
  }
}

export function parseProgram(source) {
  const tokens = [];
  const pattern =
    /\s+|"(?:[^"\\\r\n]|\\["\\/bfnrt]|\\u[\da-fA-F]{4})*"|-?\d+|[A-Za-z_][A-Za-z0-9_]*|[.(),;{}]/gy;
  let offset = 0;
  while (offset < source.length) {
    pattern.lastIndex = offset;
    const match = pattern.exec(source);
    if (!match)
      throw new SyntaxErrorWithPosition("Unexpected character", offset);
    if (!/^\s+$/.test(match[0])) tokens.push({ text: match[0], offset });
    offset = pattern.lastIndex;
  }
  let cursor = 0;
  const peek = () => tokens[cursor]?.text;
  const fail = (message) => {
    throw new SyntaxErrorWithPosition(
      message,
      tokens[cursor]?.offset ?? source.length,
    );
  };
  function take(expected) {
    const token = tokens[cursor];
    if (!token || (expected && token.text !== expected))
      fail(`Expected ${expected || "a token"}`);
    cursor++;
    return token.text;
  }
  function identifier(methodName = false) {
    const text = peek();
    if (
      !text ||
      !/^[A-Za-z_][A-Za-z0-9_]*$/.test(text) ||
      (!methodName && /^(if|else|on|off)$/i.test(text))
    ) {
      fail("Expected an identifier");
    }
    return take();
  }
  function expression() {
    const text = peek();
    if (text?.startsWith('"'))
      return { type: "string", value: JSON.parse(take()) };
    if (/^-?\d+$/.test(text || "")) return { type: "number", value: take() };
    if (/^(on|off)$/i.test(text || ""))
      return { type: "boolean", value: take() };
    const first = identifier();
    let object = "";
    let name = first;
    if (peek() === ".") {
      take(".");
      object = first;
      name = identifier(true);
    }
    if (peek() !== "(") {
      if (object) fail("Expected a method call");
      return { type: "reference", value: first };
    }
    take("(");
    const args = [];
    if (peek() !== ")") {
      args.push(expression());
      while (peek() === ",") {
        take(",");
        args.push(expression());
      }
    }
    take(")");
    return { type: "call", object, name, args };
  }
  function statement() {
    if (peek() === "{") {
      take("{");
      const body = [];
      while (peek() && peek() !== "}") body.push(statement());
      take("}");
      return { type: "group", body };
    }
    if (/^if$/i.test(peek() || "")) {
      take();
      const condition = expression();
      const yes = statement();
      let no = null;
      if (/^else$/i.test(peek() || "")) {
        take();
        no = statement();
      }
      return { type: "if", condition, yes, no };
    }
    const call = expression();
    if (call.type !== "call") fail("Expected a method or function call");
    take(";");
    return { type: "action", call };
  }
  const body = [];
  while (peek()) body.push(statement());
  return body;
}

export function printExpression(node) {
  if (node.type === "string") return JSON.stringify(node.value);
  if (node.type === "call") {
    return `${node.object ? node.object + "." : ""}${node.name}(${node.args.map(printExpression).join(", ")})`;
  }
  return node.value;
}

export function printProgram(body, depth = 0) {
  const indent = "    ".repeat(depth);
  return body
    .map((node) => {
      if (node.type === "raw") return node.source;
      if (node.type === "action")
        return `${indent}${printExpression(node.call)};`;
      if (node.type === "group")
        return `${indent}{\n${printProgram(node.body, depth + 1)}\n${indent}}`;
      const branch = (value) =>
        printProgram(value.type === "group" ? value.body : [value], depth + 1);
      let code = `${indent}if ${printExpression(node.condition)} {\n${branch(node.yes)}\n${indent}}`;
      if (node.no) code += ` else {\n${branch(node.no)}\n${indent}}`;
      return code;
    })
    .join("\n");
}

// Upgrade method calls without changing quoted text or physical activation names.
export function normalizeBehaviorCalls(source) {
  return source.replace(
    /("(?:[^"\\]|\\.)*")|(\.\s*)activate(\s*\()/gi,
    (match, literal, dot, opening) => literal ?? `${dot}Run${opening}`,
  );
}
