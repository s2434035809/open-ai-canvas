export type CraftCellValue = string | number | boolean;
type Token = { kind: "number" | "string" | "word" | "symbol" | "end"; value: string };
type Expr =
    | { type: "literal"; value: CraftCellValue }
    | { type: "cell"; ref: string }
    | { type: "range"; start: string; end: string }
    | { type: "unary"; op: string; arg: Expr }
    | { type: "binary"; op: string; left: Expr; right: Expr }
    | { type: "call"; name: string; args: Expr[] };

export function craftColumnLabel(index: number): string {
    let value = index + 1,
        label = "";
    while (value > 0) {
        value--;
        label = String.fromCharCode(65 + (value % 26)) + label;
        value = Math.floor(value / 26);
    }
    return label;
}
export function craftCellCoordinates(ref: string): [number, number] {
    const match = /^([A-Z]+)([1-9]\d*)$/.exec(ref.toUpperCase());
    if (!match) throw new Error("#REF!");
    let column = 0;
    for (const char of match[1]) column = column * 26 + char.charCodeAt(0) - 64;
    if (column > 16384 || Number(match[2]) > 1048576) throw new Error("#REF!");
    return [Number(match[2]) - 1, column - 1];
}
function tokenize(input: string): Token[] {
    const result: Token[] = [];
    let pos = 0;
    while (pos < input.length) {
        const rest = input.slice(pos);
        const space = /^\s+/.exec(rest);
        if (space) {
            pos += space[0].length;
            continue;
        }
        const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(rest);
        if (number) {
            result.push({ kind: "number", value: number[0] });
            pos += number[0].length;
            continue;
        }
        if (rest[0] === '"') {
            let value = "";
            pos++;
            let closed = false;
            while (pos < input.length) {
                if (input[pos] === '"') {
                    if (input[pos + 1] === '"') {
                        value += '"';
                        pos += 2;
                    } else {
                        pos++;
                        closed = true;
                        break;
                    }
                } else value += input[pos++];
            }
            if (!closed) throw new Error("#PARSE! 字符串缺少结束引号");
            result.push({ kind: "string", value });
            continue;
        }
        const word = /^[A-Za-z][A-Za-z0-9_]*/.exec(rest);
        if (word) {
            result.push({ kind: "word", value: word[0].toUpperCase() });
            pos += word[0].length;
            continue;
        }
        const symbol = /^(?:>=|<=|<>|!=|[+\-*/^=><&():,;])/.exec(rest);
        if (!symbol) throw new Error(`#PARSE! 不支持的字符 ${rest[0]}`);
        result.push({ kind: "symbol", value: symbol[0] });
        pos += symbol[0].length;
    }
    result.push({ kind: "end", value: "" });
    return result;
}
function parse(input: string): Expr {
    const tokens = tokenize(input);
    let index = 0;
    const peek = () => tokens[index];
    const take = () => tokens[index++];
    const expect = (value: string) => {
        if (take().value !== value) throw new Error(`#PARSE! 需要 ${value}`);
    };
    const priorities: Record<string, number> = { "=": 1, "<>": 1, "!=": 1, "<": 1, ">": 1, "<=": 1, ">=": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "^": 5 };
    function expression(min = 0): Expr {
        const token = take();
        let left: Expr;
        if (token.kind === "number") left = { type: "literal", value: Number(token.value) };
        else if (token.kind === "string") left = { type: "literal", value: token.value };
        else if (token.value === "+" || token.value === "-") left = { type: "unary", op: token.value, arg: expression(5) };
        else if (token.value === "(") {
            left = expression();
            expect(")");
        } else if (token.kind === "word") {
            if (peek().value === "(") {
                take();
                const args: Expr[] = [];
                if (peek().value !== ")") {
                    do {
                        args.push(expression());
                        if (peek().value !== "," && peek().value !== ";") break;
                        take();
                    } while (true);
                }
                expect(")");
                left = { type: "call", name: token.value, args };
            } else if (token.value === "TRUE" || token.value === "FALSE") left = { type: "literal", value: token.value === "TRUE" };
            else {
                craftCellCoordinates(token.value);
                if (peek().value === ":") {
                    take();
                    const end = take().value;
                    craftCellCoordinates(end);
                    left = { type: "range", start: token.value, end };
                } else left = { type: "cell", ref: token.value };
            }
        } else throw new Error("#PARSE! 无效的表达式");
        while (peek().kind !== "end") {
            const op = peek().value,
                priority = priorities[op];
            if (priority === undefined || priority < min) break;
            take();
            left = { type: "binary", op, left, right: expression(priority + (op === "^" ? 0 : 1)) };
        }
        return left;
    }
    const result = expression();
    if (peek().kind !== "end") throw new Error("#PARSE! 表达式尾部无效");
    return result;
}
function numeric(value: CraftCellValue) {
    if (value === "") return 0;
    const number = typeof value === "boolean" ? Number(value) : Number(value);
    if (!Number.isFinite(number)) throw new Error("#VALUE!");
    return number;
}
export function evaluateCraftFormula(input: CraftCellValue, grid: readonly (readonly CraftCellValue[])[], stack: readonly string[] = []): CraftCellValue {
    if (typeof input !== "string" || !input.trimStart().startsWith("=")) return input;
    function cell(ref: string): CraftCellValue {
        if (stack.includes(ref)) throw new Error("#CYCLE!");
        const [row, col] = craftCellCoordinates(ref);
        return evaluateCraftFormula(grid[row]?.[col] ?? "", grid, [...stack, ref]);
    }
    function evaluate(node: Expr): CraftCellValue | CraftCellValue[] {
        switch (node.type) {
            case "literal":
                return node.value;
            case "cell":
                return cell(node.ref);
            case "range": {
                const [a, b] = craftCellCoordinates(node.start),
                    [c, d] = craftCellCoordinates(node.end);
                if ((Math.abs(c - a) + 1) * (Math.abs(d - b) + 1) > 100000) throw new Error("#REF! 范围过大");
                const result: CraftCellValue[] = [];
                for (let row = Math.min(a, c); row <= Math.max(a, c); row++) for (let col = Math.min(b, d); col <= Math.max(b, d); col++) result.push(cell(`${craftColumnLabel(col)}${row + 1}`));
                return result;
            }
            case "unary": {
                const value = numeric(scalar(evaluate(node.arg)));
                return node.op === "-" ? -value : value;
            }
            case "binary": {
                const left = scalar(evaluate(node.left)),
                    right = scalar(evaluate(node.right));
                if (node.op === "&") return String(left) + String(right);
                const comparable = (value: CraftCellValue) => (typeof value === "string" && value.trim() && !Number.isFinite(Number(value)) ? value.toLocaleLowerCase() : numeric(value));
                const a = comparable(left),
                    b = comparable(right);
                switch (node.op) {
                    case "=":
                        return a === b;
                    case "!=":
                    case "<>":
                        return a !== b;
                    case ">":
                        return a > b;
                    case "<":
                        return a < b;
                    case ">=":
                        return a >= b;
                    case "<=":
                        return a <= b;
                }
                const x = numeric(left),
                    y = numeric(right);
                switch (node.op) {
                    case "+":
                        return x + y;
                    case "-":
                        return x - y;
                    case "*":
                        return x * y;
                    case "/":
                        if (y === 0) throw new Error("#DIV/0!");
                        return x / y;
                    case "^":
                        return x ** y;
                }
                throw new Error("#PARSE!");
            }
            case "call": {
                if (node.name === "IF") {
                    if (node.args.length < 2 || node.args.length > 3) throw new Error("#VALUE! IF 需要 2 或 3 个参数");
                    const condition = scalar(evaluate(node.args[0]));
                    const truthy = typeof condition === "string" ? condition !== "" && condition.toUpperCase() !== "FALSE" : Boolean(condition);
                    return truthy ? evaluate(node.args[1]) : node.args[2] ? evaluate(node.args[2]) : false;
                }
                if (!["SUM", "AVERAGE", "AVG", "MIN", "MAX", "COUNT"].includes(node.name)) throw new Error("#NAME?");
                const values = node.args
                    .flatMap((arg) => {
                        const value = evaluate(arg);
                        return Array.isArray(value) ? value : [value];
                    })
                    .filter((value) => value !== "" && (typeof value !== "string" || Number.isFinite(Number(value))))
                    .map(numeric);
                if (node.name === "COUNT") return values.length;
                if (node.name === "SUM") return values.reduce((sum, value) => sum + value, 0);
                if (!values.length) {
                    if (["AVERAGE", "AVG"].includes(node.name)) throw new Error("#DIV/0!");
                    return 0;
                }
                if (node.name === "MIN") return Math.min(...values);
                if (node.name === "MAX") return Math.max(...values);
                return values.reduce((sum, value) => sum + value, 0) / values.length;
            }
        }
    }
    function scalar(value: CraftCellValue | CraftCellValue[]): CraftCellValue {
        if (Array.isArray(value)) throw new Error("#VALUE! 范围需要函数处理");
        return value;
    }
    const result = scalar(evaluate(parse(input.trimStart().slice(1))));
    if (typeof result === "number" && !Number.isFinite(result)) throw new Error("#NUM!");
    return result;
}

export function displayCraftCell(value: CraftCellValue, grid: readonly (readonly CraftCellValue[])[], ref?: string): CraftCellValue {
    try {
        return evaluateCraftFormula(value, grid, ref ? [ref] : []);
    } catch (error) {
        return error instanceof Error ? error.message : "#VALUE!";
    }
}
