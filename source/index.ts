import { readFileSync } from "node:fs";
import { createRequire, findPackageJSON } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs, stripVTControlCharacters, type ParseArgsConfig } from "node:util";

type Trim<S extends string> = S extends `${" " | "\t"}${infer R}` | `${infer R}${" " | "\t"}` ? Trim<R> : S;
type Name<S extends string> = S extends `${infer N}${" " | "\t" | "," | "=" | "<"}${string}` ? Name<N> : S;
type Camel<S extends string> = S extends `${infer H}-${infer T}` ? `${H}${Capitalize<Camel<T>>}` : S;
type Spec<L extends string> = L extends `${infer S}${"  " | " ("}${string}` ? Spec<S> : L;
type One<S extends string> = S extends `${string}<number${">" | "..."}${string}` ? number : string;
type Value<S extends string, Line extends string>
	= S extends `${string}<${string}`
		? S extends `${string}...${string}` ? One<S>[]
			: Line extends `${string}(${`default: ${string}` | "required"})${string}` ? One<S>
				: One<S> | undefined
		:	boolean;
type Parse<S extends string, Line extends string, C extends string>
	= S extends `${string}--${infer Rest}`
		? Rest extends "" | `${" " | "-"}${string}` ? never
			: Rest extends `no-${infer N}` ? [C, Name<N> extends "op" ? "noOp" : Camel<Name<N>>, boolean]
				: [C, Camel<Name<Rest>>, Value<S, Line>]
		:	never;
type Indent<S extends string, A extends string = "">
	= S extends `${infer W extends " " | "\t"}${infer R}` ? Indent<R, `${A}${W}`> : A;
type State = [indent: string | true | null, command: string];
type Enter<L extends string, I extends string, C extends string>
	= L extends `${I}${infer K}`
		? K extends `${" " | "\t" | "-"}${string}`
			? [I, C]
			:	[I, Name<K>]
		:	[null, ""];
type Step<L extends string, P extends State>
	= Trim<L> extends "" ? P
		: Trim<L> extends "Commands" | "Commands:" ? [true, ""]
			: P[0] extends true ? Enter<L, Indent<L>, "">
				: P[0] extends string ? Enter<L, P[0], P[1]>
					: P;
type Entry<L extends string, C extends string>
	= L extends `-${string}` ? Parse<Spec<L>, L, C>
		: C extends "" ? never
			: [C];
type Scan<S extends string, P extends State = [null, ""], A = never>
	= S extends `${infer L}\n${infer R}` ? Scan<R, Step<L, P>, A | Entry<Trim<L>, Step<L, P>[1]>>
		:	A | Entry<Trim<S>, Step<S, P>[1]>;
type Flags<A, C extends string> = {
	[F in Extract<A, [C | "", string, unknown]> as Exclude<F[1], "completion" | "help" | "version">]: F[2];
};
type Commands<A> = Extract<A, [string]>[0];
export type Result<S extends string, A = Scan<S>>
	= Record<never, never> extends Record<S, 1>
		? {
			command?: string;
			flags: Record<string, boolean | number | string | number[] | string[] | undefined>;
			input: string[];
		}
		: [Commands<A>] extends [never] ? { flags: Flags<A, "">; input: string[] }
			: { [C in Commands<A>]: { command: C; flags: Flags<A, C>; input: string[] } }[Commands<A>];

type Declared = {
	name: string;
	short: string | undefined;
	label: string;
	line: string;
	command: string;
	off: boolean;
	hasValue: boolean;
	list: boolean;
	required: boolean;
	read: (value: string) => number | string;
	defaults: (number | string)[];
};

const NAME = /--(no-)?([\w-]+)/;
const RESERVED = new Map([
	["help", { letter: "h", line: "--help  Show this help" }],
	["version", { letter: "v", line: "--version  Show the version" }],
	["completion", { letter: "", line: "--completion <shell>  Set up completion for bash, zsh or fish" }],
]);

const isFree = (letter: string, name: string, declared: Declared[]) =>
	letter !== "" && declared.every((flag) => flag.short !== letter || flag.name === name);

const camel = (name: string) => name.replaceAll(/-+(\w?)/g, (_, letter: string) => letter.toUpperCase());

const readRows = (text: string) => {
	let commandIndent: string | undefined;
	let isAfterHeading = false;
	let command = "";
	return text.split("\n").map((raw) => {
		const line = raw.trimEnd();
		const indent = line.slice(0, line.length - line.trimStart().length);
		const [spec = "", description = ""] = line.trim().split(/(?: {2,}| (?=\())(.*)/, 2);
		const isHeading = /^\s*Commands:?$/.test(line);
		if (isHeading || (line && commandIndent !== undefined && !line.startsWith(commandIndent))) {
			commandIndent = undefined;
			command = "";
		} else if (line && isAfterHeading) {
			commandIndent = indent;
		}

		if (line) isAfterHeading = isHeading;
		const isCommand = line !== "" && indent === commandIndent && !spec.startsWith("-");
		if (isCommand) command = spec.split(" ", 1)[0] ?? "";
		return { line, indent, spec, description, command, isHeading, isCommand, isFlag: /^-(?:.*-)?-\w/.test(spec) };
	});
};

const toNumber = (label: string, value: string) => {
	const number = Number(value);
	if (!value.trim() || !Number.isFinite(number)) throw new Error(`Option '${label}' needs a number, not '${value}'`);
	return number;
};

const ownPackage = () => {
	const script = process.argv[1] ?? "";
	try {
		const target = createRequire(import.meta.url).resolve(script);
		const file = findPackageJSON(pathToFileURL(target)) ?? "";
		const {
			name = "",
			version = "unknown",
			bin = {},
		} = JSON.parse(readFileSync(file, "utf8")) as {
			name?: string;
			version?: string;
			bin?: Record<string, string> | string;
		};
		const bins = Object.entries(typeof bin === "string" ? { [name.replace(/^@.*\//, "")]: bin } : bin);
		const names = bins.filter(([, entry]) => path.resolve(path.dirname(file), entry) === target).map(([key]) => key);
		return { version, bin: names.find((key) => key === path.basename(script)) ?? names[0] };
	} catch {
		return { version: "unknown", bin: undefined };
	}
};

const wrap = (text: string, indent: number) => {
	const room = (process.stdout.isTTY ? process.stdout.columns : Number.POSITIVE_INFINITY) - indent;
	if (room < 20 || text.length <= room) return text;
	return text
		.replaceAll(
			new RegExp(String.raw`(.{0,${room - 1}}\S)(?: +|$)`, "g"),
			(_, part: string) => `${part}\n${" ".repeat(indent)}`,
		)
		.trimEnd();
};

const format = (text: string, declared: Declared[]) => {
	if (text !== stripVTControlCharacters(text)) return text;

	const written = text
		.replace(/^\s*\n/, "")
		.trimEnd()
		.split("\n")
		.map((line) => line.trimEnd().replace(/^\s+/, (space) => space.replaceAll("\t", "  ")));
	const margin = Math.min(...written.filter(Boolean).map((line) => line.search(/\S/)));
	const lines = written.map((line) => line.slice(margin));

	const rows = readRows(lines.join("\n"));
	const last = rows.findLastIndex((row) => row.isFlag && !row.command);
	const indent = rows[last]?.indent ?? "  ";
	let end = last === -1 ? rows.length : last + 1;
	while (rows[end]?.line && (rows[end]?.indent.length ?? 0) > indent.length) end += 1;
	const listed = new Set(rows.filter((row) => row.isFlag && !row.command).map((row) => NAME.exec(row.spec)?.[2]));
	const { bin } = ownPackage();
	const missing = [...RESERVED]
		.filter(([name]) => !listed.has(name) && (name !== "completion" || bin !== undefined))
		.map(([name, { letter, line }]) => `${indent}${isFree(letter, name, declared) ? `-${letter}, ` : ""}${line}`);
	lines.splice(end, 0, ...(last === -1 ? ["", "Options"] : []), ...missing);

	const complete = readRows(lines.join("\n"));
	const widths = complete
		.filter((row) => row.isFlag || row.isCommand)
		.map((row) => row.indent.length + row.spec.length);
	const column = Math.max(...widths) + 2;
	let parentIndent = Number.POSITIVE_INFINITY;
	let shift = 0;
	return complete
		.map((row) => {
			if (row.isFlag || row.isCommand) {
				parentIndent = row.indent.length;
				shift = row.description ? column - (row.line.length - row.description.length) : 0;
				return row.description ? (row.indent + row.spec).padEnd(column) + wrap(row.description, column) : row.line;
			}

			if (row.line && row.indent.length > parentIndent) {
				const start = Math.max(0, row.indent.length + shift);
				return " ".repeat(start) + wrap(row.line.trimStart(), start);
			}

			parentIndent = Number.POSITIVE_INFINITY;
			return row.line;
		})
		.join("\n");
};

const fail = (message: string): never => {
	console.error(message.replaceAll("\n", " "));
	process.exit(2);
};

const setup = (shell: unknown) => {
	const { bin } = ownPackage();
	if (bin === undefined) return fail("Option '--completion' needs a 'bin' in package.json");

	const register = `complete -o default -C '${bin} --completion' ${bin}`;
	switch (shell) {
		case "bash": {
			return register;
		}

		case "zsh": {
			return [
				"(( $+functions[compdef] )) || { autoload -U compinit && compinit; }",
				"autoload -U +X bashcompinit && bashcompinit",
				register,
			].join("\n");
		}

		case "fish": {
			return `complete -c ${bin} -a '(COMP_LINE=(commandline -cp) ${bin} --completion)'`;
		}

		default: {
			return;
		}
	}
};

const readHelp = (text: string) => {
	const declared: Declared[] = [];
	const commands: string[] = [];
	const rows = readRows(stripVTControlCharacters(text));
	let headingIndent = "";
	for (const { line: rawLine, indent, spec, description, command, isHeading, isCommand } of rows) {
		const line = rawLine.trim();
		if (isHeading) headingIndent = indent;
		if (isCommand) {
			if (headingIndent.startsWith(indent))
				throw new Error(`Indent the commands under their heading in the help text: ${line}`);
			if (!/^\w[\w:-]*(?: [<[].*(?:[>\]]|\.{3}))?$/.test(spec))
				throw new Error(`A command can only have one name in the help text: ${line}`);
			if (commands.includes(command)) throw new Error(`Same command twice in the help text: ${line}`);
			commands.push(command);
		}

		if (!line.startsWith("-") || !/--\w/.test(line)) continue;

		const hasValue = spec.includes("<");
		const [, no, name] = NAME.exec(spec) ?? [];
		if (spec.endsWith(",") || (!hasValue && /^(?:<|-\w\b)/.test(description)) || (!name && /^--\w/.test(description))) {
			throw new Error(`Extra space inside a flag in the help text: ${line}`);
		}

		if (!name) continue;
		const label = `--${no ?? ""}${name}`;
		if (no && hasValue) throw new Error(`${label} can't take a value in the help text: ${line}`);

		const names = spec.replaceAll(/<.*?>/g, "");
		const short = /(?:^|[\s,])-(\w)\b/.exec(names)?.[1];
		if (names.match(/(?<![\w-])--?[^\s-]/g)?.length !== (short ? 2 : 1)) {
			throw new Error(`A flag can only have one --name and one -letter in the help text: ${line}`);
		}

		if (/[^\s,=.]/.test(names.replace(label, "").replace(`-${short}`, ""))) {
			throw new Error(`Write flags like -o, --output <value>, then two spaces, in the help text: ${line}`);
		}

		const together = declared.filter((flag) => !flag.command || !command || flag.command === command);
		if (together.some((flag) => camel(flag.name) === camel(name) || (short && flag.short === short))) {
			throw new Error(`Same flag twice in the help text: ${line}`);
		}

		const list = spec.includes("...");
		const read = (value: string) => (/<number(?:>|\.{3})/.test(spec) ? toNumber(label, value) : value);
		const fallback = /\(default: ((?:\([^()]*\)|[^)])*)\)/.exec(line)?.[1];
		const required = hasValue && line.includes("(required)");
		if (required && fallback !== undefined)
			throw new Error(`A required flag can't have a default in the help text: ${line}`);

		const values
			= hasValue && fallback !== undefined
				? list
					? fallback.split(/, */)
					:	[fallback]
				:	[];
		const defaults = values.map((value) => read(value));
		declared.push({ name, short, label, line, command, off: Boolean(no), hasValue, list, required, read, defaults });
	}

	const rules: { flag: Declared; requires: boolean; other: Declared }[] = [];
	for (const flag of declared) {
		for (const [, kind, labels = ""] of flag.line.matchAll(/\((requires|conflicts with) (-[^)]*)\)/g)) {
			for (const label of labels.split(/, */)) {
				const other = declared.find((it) => it.label === label && (!it.command || it.command === flag.command));
				if (!other) throw new Error(`No flag is called ${label} in the help text: ${flag.line}`);
				rules.push({ flag, requires: kind === "requires", other });
			}
		}
	}

	return { declared, commands, rules };
};

const toOptions = (flags: Declared[], declared: Declared[]) => {
	const options: NonNullable<ParseArgsConfig["options"]> = {};
	for (const { name, short, off, hasValue } of flags) {
		const alias = short && { short };
		options[name] = hasValue ? { type: "string", multiple: true, ...alias } : { type: "boolean", ...(!off && alias) };
		if (off) options[`no-${name}`] = { type: "boolean", ...alias };
	}

	for (const [name, { letter }] of RESERVED) {
		options[name] = {
			...(isFree(letter, name, declared) && { short: letter }),
			...options[name],
			type: name === "completion" ? "string" : "boolean",
			multiple: false,
		};
	}

	return options;
};

const joinNegatives = (args: string[], flags: Declared[]) => {
	const withValue = flags.filter((flag) => flag.hasValue);
	const labels = new Set(withValue.map((flag) => flag.label));
	const shorts = new Set(withValue.map((flag) => flag.short));
	const takesValue = (arg: string) =>
		labels.has(arg) || (/^-\w+$/.test(arg) && [...arg].findIndex((letter) => shorts.has(letter)) === arg.length - 1);
	const joined: string[] = [];
	for (const arg of args) {
		const previous = joined.at(-1) ?? "";
		const isNegative
			= /^-[\d.]/.test(arg) && Number.isFinite(Number(arg)) && flags.every((flag) => flag.short !== arg[1]);
		if (isNegative && takesValue(previous) && !joined.includes("--")) {
			joined[joined.length - 1] = `${previous}${previous.startsWith("--") ? "=" : ""}${arg}`;
		} else {
			joined.push(arg);
		}
	}

	return joined;
};

const rtfm = <const S extends string>(text: S, args = process.argv.slice(2)) => {
	const { declared, commands, rules } = readHelp(text);
	const flagsOf = (command: string | undefined) => declared.filter((flag) => !flag.command || flag.command === command);
	const commandIn = (words: string[]) => {
		if (commands.length === 0) return;
		const { tokens } = parseArgs({
			args: words,
			options: toOptions(flagsOf(""), declared),
			strict: false,
			tokens: true,
		});
		return tokens.find((token) => token.kind === "positional")?.value;
	};

	const { COMP_LINE: typed, COMP_POINT: cursor } = process.env;
	if (args[0] === "--completion" && typed !== undefined) {
		const before = [...typed].slice(0, Number(cursor ?? typed.length)).join("");
		const parts = before.match(/(?:\\.?|"(?:\\.|[^"\\])*"?|'[^']*'?|[^\s"'\\])+|\s+$/g) ?? [];
		const words = parts.slice(1);
		const word = (words.pop() ?? "").trim();
		const command = commandIn(words);
		const labels = new Set([
			...flagsOf(command).map((flag) => flag.label),
			...RESERVED.keys().map((name) => `--${name}`),
		]);
		const candidates
			= word.startsWith("-") && !words.includes("--")
				? labels
				: command === undefined && commandIn([...words, word]) !== undefined
					? commands
					: [];
		for (const candidate of candidates) if (candidate.startsWith(word)) console.log(candidate);
		process.exit(0);
	}

	const command = commandIn(args);
	const flagsHere = flagsOf(command);
	const config = {
		args: joinNegatives(args, flagsHere),
		options: toOptions(flagsHere, declared),
		allowPositionals: true,
		allowNegative: true,
	} as const;
	const loose = { ...config, strict: false, tokens: true } as const;
	const typos = new Set<number>();
	for (const token of parseArgs(loose).tokens) {
		if (token.kind === "option" && !Object.hasOwn(config.options, token.name)) typos.add(token.index);
		if (token.kind === "option-terminator" && config.args[token.index] !== "--") typos.add(token.index);
	}

	const asked = parseArgs({ ...loose, args: config.args.filter((_, index) => !typos.has(index)) }).values;
	if (asked["help"] === true || asked["version"] === true) {
		console.log(asked["help"] === true ? format(text, declared) : ownPackage().version);
		process.exit(0);
	}

	if (asked["completion"] !== undefined) {
		console.log(setup(asked["completion"]) ?? fail("Option '--completion' needs bash, zsh or fish"));
		process.exit(0);
	}

	if (commands.length > 0 && !commands.includes(command ?? "")) {
		const previous = args[args.indexOf(command ?? "") - 1] ?? "";
		const early = declared.filter((flag) => flag.command && flag.hasValue);
		if (early.some((flag) => [flag.label, `-${flag.short}`].includes(previous))) {
			return fail("Put the command before its flags");
		}

		const problem = command === undefined ? "Missing command" : `Unknown command '${command}'`;
		return fail(`${problem}, use one of: ${commands.join(", ")}`);
	}

	try {
		const { values, positionals } = parseArgs(config);
		const dashed = config.args.find((_, index) => typos.has(index));
		if (dashed !== undefined) throw new Error(`Unknown option '${dashed}'`);
		if (command !== undefined && positionals[0] !== command) throw new Error("Put the command before its flags");

		const own = flagsHere.filter((flag) => !RESERVED.has(flag.name));
		const isSet = ({ name, off }: Declared) => values[name] !== undefined && values[name] !== off;
		const missing = own.find((flag) => flag.required && !isSet(flag));
		if (missing) throw new Error(`Option '${missing.label}' is required`);

		for (const { flag, requires, other } of rules) {
			if (own.includes(flag) && isSet(flag) && isSet(other) !== requires) {
				throw new Error(`Option '${flag.label}' ${requires ? "requires" : "can't be used with"} '${other.label}'`);
			}
		}

		const flags: Record<string, boolean | number | string | (number | string)[]> = {};
		for (const { name, label, off, hasValue, list, read, defaults } of own) {
			const passed = [values[name] ?? []].flat();
			const all = passed.length > 0 ? passed.map((value) => read(String(value))) : defaults;
			const value = list ? all : all.at(-1);
			if (label === "--no-op") flags["noOp"] = passed[0] === false;
			else if (!hasValue) flags[camel(name)] = passed[0] ?? off;
			else if (value !== undefined) flags[camel(name)] = value;
		}

		const result
			= command === undefined ? { flags, input: positionals } : { command, flags, input: positionals.slice(1) };
		return result as Result<S>;
	} catch (error) {
		return fail((error as Error).message);
	}
};

export default rtfm;
