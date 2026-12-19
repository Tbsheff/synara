export type InlineVisualExprValue = number | string | boolean;

type NumericNode =
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "variable"; readonly name: string }
  | { readonly kind: "negate"; readonly operand: NumericNode }
  | {
      readonly kind: "binary";
      readonly operator: string;
      readonly left: NumericNode;
      readonly right: NumericNode;
    }
  | {
      readonly kind: "call";
      readonly name: NumericFunctionName;
      readonly args: ReadonlyArray<NumericNode>;
    };

type ExprNode =
  | { readonly kind: "literal"; readonly value: InlineVisualExprValue }
  | { readonly kind: "variable"; readonly name: string }
  | { readonly kind: "unary"; readonly operator: "-" | "+" | "!"; readonly operand: ExprNode }
  | {
      readonly kind: "binary";
      readonly operator: string;
      readonly left: ExprNode;
      readonly right: ExprNode;
    }
  | {
      readonly kind: "ternary";
      readonly condition: ExprNode;
      readonly whenTrue: ExprNode;
      readonly whenFalse: ExprNode;
    }
  | {
      readonly kind: "call";
      readonly name: ExprFunctionName;
      readonly args: ReadonlyArray<ExprNode>;
    };

const NUMERIC_FUNCTIONS = {
  min: { arity: [1, 16], apply: (args: number[]) => Math.min(...args) },
  max: { arity: [1, 16], apply: (args: number[]) => Math.max(...args) },
  round: {
    arity: [1, 2],
    apply: ([value = 0, digits = 0]: number[]) => {
      const factor = 10 ** Math.max(0, Math.min(10, Math.trunc(digits)));
      return Math.round(value * factor) / factor;
    },
  },
  floor: { arity: [1, 1], apply: ([value = 0]: number[]) => Math.floor(value) },
  ceil: { arity: [1, 1], apply: ([value = 0]: number[]) => Math.ceil(value) },
  abs: { arity: [1, 1], apply: ([value = 0]: number[]) => Math.abs(value) },
  sqrt: { arity: [1, 1], apply: ([value = 0]: number[]) => Math.sqrt(value) },
} as const satisfies Record<
  string,
  { arity: readonly [number, number]; apply: (args: number[]) => number }
>;
type NumericFunctionName = keyof typeof NUMERIC_FUNCTIONS;

const isNumericFunctionName = (name: string): name is NumericFunctionName =>
  Object.hasOwn(NUMERIC_FUNCTIONS, name);

const toNumber = (value: InlineVisualExprValue): number => {
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  const trimmed = value.trim();
  if (trimmed.length === 0) return Number.NaN;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
};

const toStringValue = (value: InlineVisualExprValue): string => {
  if (typeof value === "string") return value;
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "—";
  return value ? "true" : "false";
};

const EXPR_FUNCTIONS = {
  min: {
    arity: [1, 16],
    apply: (args: InlineVisualExprValue[]) => Math.min(...args.map(toNumber)),
  },
  max: {
    arity: [1, 16],
    apply: (args: InlineVisualExprValue[]) => Math.max(...args.map(toNumber)),
  },
  round: {
    arity: [1, 2],
    apply: ([value = 0, digits = 0]: InlineVisualExprValue[]) =>
      NUMERIC_FUNCTIONS.round.apply([toNumber(value), toNumber(digits)]),
  },
  floor: {
    arity: [1, 1],
    apply: ([value = 0]: InlineVisualExprValue[]) => Math.floor(toNumber(value)),
  },
  ceil: {
    arity: [1, 1],
    apply: ([value = 0]: InlineVisualExprValue[]) => Math.ceil(toNumber(value)),
  },
  abs: {
    arity: [1, 1],
    apply: ([value = 0]: InlineVisualExprValue[]) => Math.abs(toNumber(value)),
  },
  sqrt: {
    arity: [1, 1],
    apply: ([value = 0]: InlineVisualExprValue[]) => Math.sqrt(toNumber(value)),
  },
  lower: {
    arity: [1, 1],
    apply: ([value = ""]: InlineVisualExprValue[]) => toStringValue(value).toLowerCase(),
  },
  upper: {
    arity: [1, 1],
    apply: ([value = ""]: InlineVisualExprValue[]) => toStringValue(value).toUpperCase(),
  },
  includes: {
    arity: [2, 2],
    apply: ([haystack = "", needle = ""]: InlineVisualExprValue[]) =>
      toStringValue(haystack).includes(toStringValue(needle)),
  },
  len: {
    arity: [1, 1],
    apply: ([value = ""]: InlineVisualExprValue[]) => toStringValue(value).length,
  },
  str: {
    arity: [1, 1],
    apply: ([value = ""]: InlineVisualExprValue[]) => toStringValue(value),
  },
  num: {
    arity: [1, 1],
    apply: ([value = 0]: InlineVisualExprValue[]) => toNumber(value),
  },
} as const satisfies Record<
  string,
  {
    arity: readonly [number, number];
    apply: (args: InlineVisualExprValue[]) => InlineVisualExprValue;
  }
>;
type ExprFunctionName = keyof typeof EXPR_FUNCTIONS;

const isExprFunctionName = (name: string): name is ExprFunctionName =>
  Object.hasOwn(EXPR_FUNCTIONS, name);

export interface InlineVisualFormula {
  readonly evaluate: (values: Readonly<Record<string, number>>) => number;
}

export type CompiledInlineVisualFormula =
  | { readonly ok: true; readonly formula: InlineVisualFormula }
  | { readonly ok: false; readonly error: string };

export interface InlineVisualExpression {
  readonly evaluate: (
    values: Readonly<Record<string, InlineVisualExprValue>>,
  ) => InlineVisualExprValue;
}

export type CompiledInlineVisualExpression =
  | { readonly ok: true; readonly expression: InlineVisualExpression }
  | { readonly ok: false; readonly error: string };

class FormulaSyntaxError extends Error {}

const NUMERIC_TOKEN = /\s*(?:(\d+(?:\.\d+)?|\.\d+)|([A-Za-z_][A-Za-z0-9_]*)|(\S))/y;

function tokenizeNumeric(source: string): string[] | string {
  const tokens: string[] = [];
  NUMERIC_TOKEN.lastIndex = 0;
  while (NUMERIC_TOKEN.lastIndex < source.length) {
    const match = NUMERIC_TOKEN.exec(source);
    if (match === null) break;
    const [, number, name, symbol] = match;
    const token = number ?? name ?? symbol;
    if (token === undefined) break;
    if (symbol !== undefined && !"+-*/%^(),".includes(symbol)) {
      return `unexpected "${symbol}"`;
    }
    tokens.push(token);
  }
  return tokens;
}

export function compileInlineVisualFormula(
  source: string,
  variables: ReadonlySet<string>,
): CompiledInlineVisualFormula {
  const tokens = tokenizeNumeric(source);
  if (typeof tokens === "string") return { ok: false, error: tokens };
  let position = 0;
  const peek = () => tokens[position];
  const fail = (message: string): never => {
    throw new FormulaSyntaxError(message);
  };
  const expect = (token: string) => {
    if (tokens[position] !== token) fail(`expected "${token}"`);
    position += 1;
  };

  const parseAdditive = (): NumericNode => {
    let left = parseMultiplicative();
    while (peek() === "+" || peek() === "-") {
      const operator = tokens[position++]!;
      left = { kind: "binary", operator, left, right: parseMultiplicative() };
    }
    return left;
  };
  const parseMultiplicative = (): NumericNode => {
    let left = parseUnary();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const operator = tokens[position++]!;
      left = { kind: "binary", operator, left, right: parseUnary() };
    }
    return left;
  };
  const parseUnary = (): NumericNode => {
    if (peek() === "-") {
      position += 1;
      return { kind: "negate", operand: parseUnary() };
    }
    if (peek() === "+") {
      position += 1;
      return parseUnary();
    }
    return parsePower();
  };
  const parsePower = (): NumericNode => {
    const base = parsePrimary();
    if (peek() !== "^") return base;
    position += 1;
    return { kind: "binary", operator: "^", left: base, right: parseUnary() };
  };
  const parseCall = (token: string): NumericNode => {
    if (!isNumericFunctionName(token)) return fail(`unknown function "${token}"`);
    position += 1;
    const args: NumericNode[] = [];
    if (peek() !== ")") {
      args.push(parseAdditive());
      while (peek() === ",") {
        position += 1;
        args.push(parseAdditive());
      }
    }
    expect(")");
    const [minimum, maximum] = NUMERIC_FUNCTIONS[token].arity;
    if (args.length < minimum || args.length > maximum) {
      const count = minimum === maximum ? `${minimum}` : `${minimum} to ${maximum}`;
      fail(`${token} takes ${count} value${count === "1" ? "" : "s"}`);
    }
    return { kind: "call", name: token, args };
  };
  const parsePrimary = (): NumericNode => {
    const token = tokens[position++];
    if (token === undefined) return fail("formula ends early");
    if (token === "(") {
      const inner = parseAdditive();
      expect(")");
      return inner;
    }
    if (/^[\d.]/.test(token)) return { kind: "number", value: Number(token) };
    if (/^[A-Za-z_]/.test(token)) {
      if (peek() === "(") return parseCall(token);
      if (!variables.has(token)) return fail(`unknown input "${token}"`);
      return { kind: "variable", name: token };
    }
    return fail(`unexpected "${token}"`);
  };

  try {
    const root = parseAdditive();
    if (position < tokens.length) fail(`unexpected "${tokens[position]}"`);
    return {
      ok: true,
      formula: {
        evaluate: (values) => {
          const result = evaluateNumericNode(root, values);
          return Number.isFinite(result) ? result : Number.NaN;
        },
      },
    };
  } catch (error) {
    if (error instanceof FormulaSyntaxError) return { ok: false, error: error.message };
    throw error;
  }
}

function evaluateNumericNode(node: NumericNode, values: Readonly<Record<string, number>>): number {
  switch (node.kind) {
    case "number":
      return node.value;
    case "variable":
      return Object.hasOwn(values, node.name) ? (values[node.name] ?? Number.NaN) : Number.NaN;
    case "negate":
      return -evaluateNumericNode(node.operand, values);
    case "call":
      return NUMERIC_FUNCTIONS[node.name].apply(
        node.args.map((arg) => evaluateNumericNode(arg, values)),
      );
    case "binary": {
      const left = evaluateNumericNode(node.left, values);
      const right = evaluateNumericNode(node.right, values);
      switch (node.operator) {
        case "+":
          return left + right;
        case "-":
          return left - right;
        case "*":
          return left * right;
        case "/":
          return left / right;
        case "%":
          return left % right;
        default:
          return left ** right;
      }
    }
  }
}

type ExprToken =
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "string"; readonly value: string }
  | { readonly kind: "ident"; readonly value: string }
  | { readonly kind: "op"; readonly value: string };

const TWO_CHAR_OPS = new Set(["==", "!=", "<=", ">=", "&&", "||"]);
const ONE_CHAR_OPS = new Set([
  "+",
  "-",
  "*",
  "/",
  "%",
  "^",
  "(",
  ")",
  ",",
  "<",
  ">",
  "!",
  "?",
  ":",
]);

function readQuotedString(source: string, start: number): { value: string; next: number } | string {
  const quote = source[start]!;
  let value = "";
  let i = start + 1;
  while (i < source.length) {
    const ch = source[i]!;
    if (ch === "\\") {
      const escaped = source[i + 1];
      if (escaped === undefined) return "unterminated string";
      value += escaped === "n" ? "\n" : escaped === "t" ? "\t" : escaped;
      i += 2;
      continue;
    }
    if (ch === quote) return { value, next: i + 1 };
    value += ch;
    i += 1;
  }
  return "unterminated string";
}

function readNextExprToken(
  source: string,
  index: number,
): { readonly token: ExprToken; readonly next: number } | string {
  const ch = source[index]!;
  if (ch === "'" || ch === '"') {
    const parsed = readQuotedString(source, index);
    if (typeof parsed === "string") return parsed;
    return { token: { kind: "string", value: parsed.value }, next: parsed.next };
  }
  const two = source.slice(index, index + 2);
  if (TWO_CHAR_OPS.has(two)) {
    return { token: { kind: "op", value: two }, next: index + 2 };
  }
  if (ONE_CHAR_OPS.has(ch)) {
    return { token: { kind: "op", value: ch }, next: index + 1 };
  }
  const slice = source.slice(index);
  const numMatch = /^(?:\d+(?:\.\d+)?|\.\d+)/.exec(slice);
  if (numMatch) {
    return {
      token: { kind: "number", value: Number(numMatch[0]) },
      next: index + numMatch[0].length,
    };
  }
  const identMatch = /^[A-Za-z_][A-Za-z0-9_]*/.exec(slice);
  if (identMatch) {
    return { token: { kind: "ident", value: identMatch[0] }, next: index + identMatch[0].length };
  }
  return `unexpected "${ch}"`;
}

function tokenizeExpression(source: string): ExprToken[] | string {
  const tokens: ExprToken[] = [];
  let i = 0;
  while (i < source.length) {
    while (i < source.length && /\s/.test(source[i]!)) i += 1;
    if (i >= source.length) break;
    const read = readNextExprToken(source, i);
    if (typeof read === "string") return read;
    tokens.push(read.token);
    i = read.next;
  }
  return tokens;
}

function createExprParser(tokens: readonly ExprToken[], variables?: ReadonlySet<string>) {
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (op: string) => {
    const token = peek();
    return token?.kind === "op" && token.value === op;
  };
  const fail = (message: string): never => {
    throw new FormulaSyntaxError(message);
  };
  const expectOp = (op: string) => {
    if (!isOp(op)) fail(`expected "${op}"`);
    pos += 1;
  };

  const parseBinary = (ops: readonly string[], nextLevel: () => ExprNode): ExprNode => {
    let left = nextLevel();
    while (true) {
      const token = peek();
      if (token?.kind !== "op" || !ops.includes(token.value)) break;
      pos += 1;
      left = { kind: "binary", operator: token.value, left, right: nextLevel() };
    }
    return left;
  };

  const parseTernary = (): ExprNode => {
    const condition = parseOr();
    if (!isOp("?")) return condition;
    pos += 1;
    const whenTrue = parseTernary();
    expectOp(":");
    return { kind: "ternary", condition, whenTrue, whenFalse: parseTernary() };
  };
  const parseOr = (): ExprNode => parseBinary(["||"], parseAnd);
  const parseAnd = (): ExprNode => parseBinary(["&&"], parseEquality);
  const parseEquality = (): ExprNode => parseBinary(["==", "!="], parseRelational);
  const parseRelational = (): ExprNode => parseBinary(["<", "<=", ">", ">="], parseAdditive);
  const parseAdditive = (): ExprNode => parseBinary(["+", "-"], parseMultiplicative);
  const parseMultiplicative = (): ExprNode => parseBinary(["*", "/", "%"], parseUnary);

  const parseUnary = (): ExprNode => {
    const token = peek();
    if (
      token?.kind === "op" &&
      (token.value === "-" || token.value === "+" || token.value === "!")
    ) {
      pos += 1;
      return { kind: "unary", operator: token.value, operand: parseUnary() };
    }
    return parsePower();
  };

  const parsePower = (): ExprNode => {
    const base = parsePrimary();
    if (!isOp("^")) return base;
    pos += 1;
    return { kind: "binary", operator: "^", left: base, right: parseUnary() };
  };

  const parseCall = (name: string): ExprNode => {
    if (!isExprFunctionName(name)) return fail(`unknown function "${name}"`);
    pos += 1;
    const args: ExprNode[] = [];
    if (!isOp(")")) {
      args.push(parseTernary());
      while (isOp(",")) {
        pos += 1;
        args.push(parseTernary());
      }
    }
    expectOp(")");
    const [minimum, maximum] = EXPR_FUNCTIONS[name].arity;
    if (args.length < minimum || args.length > maximum) {
      const count = minimum === maximum ? `${minimum}` : `${minimum} to ${maximum}`;
      fail(`${name} takes ${count} value${count === "1" ? "" : "s"}`);
    }
    return { kind: "call", name, args };
  };

  const parsePrimary = (): ExprNode => {
    const token = tokens[pos++];
    if (token === undefined) return fail("expression ends early");
    if (token.kind === "op" && token.value === "(") {
      const inner = parseTernary();
      expectOp(")");
      return inner;
    }
    if (token.kind === "number" || token.kind === "string") {
      return { kind: "literal", value: token.value };
    }
    if (token.kind === "ident") {
      if (token.value === "true") return { kind: "literal", value: true };
      if (token.value === "false") return { kind: "literal", value: false };
      if (isOp("(")) return parseCall(token.value);
      if (variables !== undefined && !variables.has(token.value)) {
        return fail(`unknown input "${token.value}"`);
      }
      return { kind: "variable", name: token.value };
    }
    return fail(`unexpected "${token.value}"`);
  };

  return {
    parseRoot: () => {
      const root = parseTernary();
      const leftover = tokens[pos];
      if (leftover !== undefined) {
        fail(
          `unexpected "${leftover.kind === "number" ? String(leftover.value) : leftover.value}"`,
        );
      }
      return root;
    },
  };
}

export function isInlineVisualTruthy(value: InlineVisualExprValue): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) && value !== 0;
  return value.length > 0;
}

function compareOrdered<T extends number | string>(operator: string, a: T, b: T): boolean {
  if (operator === "<") return a < b;
  if (operator === "<=") return a <= b;
  if (operator === ">") return a > b;
  return a >= b;
}

function evaluateArithmeticBinary(operator: string, a: number, b: number): number {
  switch (operator) {
    case "-":
      return a - b;
    case "*":
      return a * b;
    case "/":
      return a / b;
    case "%":
      return a % b;
    default:
      return a ** b;
  }
}

function evaluateBinaryExpr(
  operator: string,
  left: InlineVisualExprValue,
  right: InlineVisualExprValue,
): InlineVisualExprValue {
  if (operator === "==") return left === right;
  if (operator === "!=") return left !== right;
  if (operator === "+") {
    return typeof left === "string" || typeof right === "string"
      ? `${toStringValue(left)}${toStringValue(right)}`
      : toNumber(left) + toNumber(right);
  }
  if (operator === "<" || operator === "<=" || operator === ">" || operator === ">=") {
    return typeof left === "string" && typeof right === "string"
      ? compareOrdered(operator, left, right)
      : compareOrdered(operator, toNumber(left), toNumber(right));
  }
  return evaluateArithmeticBinary(operator, toNumber(left), toNumber(right));
}

function evaluateBinaryNode(
  node: Extract<ExprNode, { kind: "binary" }>,
  values: Readonly<Record<string, InlineVisualExprValue>>,
): InlineVisualExprValue {
  const left = evaluateExprNode(node.left, values);
  if (node.operator === "&&") {
    return isInlineVisualTruthy(left) ? evaluateExprNode(node.right, values) : left;
  }
  if (node.operator === "||") {
    return isInlineVisualTruthy(left) ? left : evaluateExprNode(node.right, values);
  }
  return evaluateBinaryExpr(node.operator, left, evaluateExprNode(node.right, values));
}

function evaluateExprNode(
  node: ExprNode,
  values: Readonly<Record<string, InlineVisualExprValue>>,
): InlineVisualExprValue {
  switch (node.kind) {
    case "literal":
      return node.value;
    case "variable":
      return Object.hasOwn(values, node.name) ? values[node.name]! : "";
    case "unary": {
      const value = evaluateExprNode(node.operand, values);
      if (node.operator === "!") return !isInlineVisualTruthy(value);
      return node.operator === "-" ? -toNumber(value) : toNumber(value);
    }
    case "ternary":
      return isInlineVisualTruthy(evaluateExprNode(node.condition, values))
        ? evaluateExprNode(node.whenTrue, values)
        : evaluateExprNode(node.whenFalse, values);
    case "call":
      return EXPR_FUNCTIONS[node.name].apply(node.args.map((arg) => evaluateExprNode(arg, values)));
    case "binary":
      return evaluateBinaryNode(node, values);
  }
}

export function compileInlineVisualExpression(
  source: string,
  variables?: ReadonlySet<string>,
): CompiledInlineVisualExpression {
  const tokens = tokenizeExpression(source);
  if (typeof tokens === "string") return { ok: false, error: tokens };
  try {
    const root = createExprParser(tokens, variables).parseRoot();
    return {
      ok: true,
      expression: {
        evaluate: (values) => {
          const result = evaluateExprNode(root, values);
          return typeof result === "number" && !Number.isFinite(result) ? Number.NaN : result;
        },
      },
    };
  } catch (error) {
    if (error instanceof FormulaSyntaxError) return { ok: false, error: error.message };
    throw error;
  }
}

const EXPR_CACHE_LIMIT = 256;
const expressionCache = new Map<string, InlineVisualExpression | null>();

export function getCachedInlineVisualExpression(source: string): InlineVisualExpression | null {
  const cached = expressionCache.get(source);
  if (cached !== undefined) return cached;
  const compiled = compileInlineVisualExpression(source);
  const resolved = compiled.ok ? compiled.expression : null;
  if (expressionCache.size >= EXPR_CACHE_LIMIT) {
    const oldest = expressionCache.keys().next().value;
    if (oldest !== undefined) expressionCache.delete(oldest);
  }
  expressionCache.set(source, resolved);
  return resolved;
}

function findTemplateExpressionEnd(template: string, start: number): number {
  let quote: "'" | '"' | null = null;
  for (let i = start; i < template.length - 1; i += 1) {
    const ch = template[i]!;
    if (quote !== null) {
      if (ch === "\\") {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === "}" && template[i + 1] === "}") return i;
  }
  return -1;
}

function formatInterpolatedSegment(
  rawSegment: string,
  rawExpr: string,
  scope: Readonly<Record<string, InlineVisualExprValue>>,
  formatNumber?: (value: number) => string,
): string {
  const compiled = rawExpr.length > 0 ? getCachedInlineVisualExpression(rawExpr) : null;
  if (compiled === null) return rawSegment;
  const evaluated = compiled.evaluate(scope);
  if (typeof evaluated !== "number") return toStringValue(evaluated);
  if (!Number.isFinite(evaluated)) return "—";
  return formatNumber ? formatNumber(evaluated) : String(evaluated);
}

export function interpolateInlineVisualTemplate(
  template: string,
  scope: Readonly<Record<string, InlineVisualExprValue>>,
  formatNumber?: (value: number) => string,
): string {
  if (!template.includes("{{")) return template;
  let result = "";
  let cursor = 0;
  while (cursor < template.length) {
    const open = template.indexOf("{{", cursor);
    if (open === -1) return `${result}${template.slice(cursor)}`;
    result += template.slice(cursor, open);
    const close = findTemplateExpressionEnd(template, open + 2);
    if (close === -1) return `${result}${template.slice(open)}`;
    result += formatInterpolatedSegment(
      template.slice(open, close + 2),
      template.slice(open + 2, close).trim(),
      scope,
      formatNumber,
    );
    cursor = close + 2;
  }
  return result;
}
