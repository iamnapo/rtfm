import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import rtfm from "../source/index.ts";

import packageJson from "./fixtures/package.json" with { type: "json" };

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

const fixture = fileURLToPath(new URL("fixtures/cli.js", import.meta.url));
const run = (script: string, text: string, ...args: string[]) => {
	const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], {
		encoding: "utf8",
		env: { ...process.env, HELP_TEXT: text },
	});
	return { status, stdout, stderr };
};

const cli = (text: string, ...args: string[]) => run(fixture, text, ...args);

await test("the example in the README", () => {
	const text = `
		Usage
		  $ my-cli <input>

		Options
		  --api-key <key>      Key for the API (required)
		  -o, --output <file>  Where to save the results
		  --limit <number>     Results to show (default: 10)
		  --tag <tag>...       Only show results with this tag
		  --json               Print the results as JSON
		  --pretty             Indent the JSON (requires --json)
		  --quiet              Print nothing (conflicts with --json)
		  --no-color           Print without colours
	`;
	const args = [
		"my input",
		"--api-key",
		"k",
		"-o",
		"out",
		"--tag",
		"a",
		"--tag",
		"b",
		"--json",
		"--pretty",
		"--no-color",
	];
	const { flags, input } = rtfm(text, args);
	type Flags = {
		apiKey: string;
		output: string | undefined;
		limit: number;
		tag: string[];
		json: boolean;
		pretty: boolean;
		quiet: boolean;
		color: boolean;
	};
	assert.ok(true satisfies Equal<typeof flags, Flags>);
	assert.ok(true satisfies Equal<typeof input, string[]>);
	assert.deepEqual(
		{ flags, input },
		{
			flags: {
				apiKey: "k",
				output: "out",
				limit: 10,
				tag: ["a", "b"],
				json: true,
				pretty: true,
				quiet: false,
				color: false,
			},
			input: ["my input"],
		},
	);
});

await test("only lines that start with `-` and have a `--name` define flags", () => {
	const { flags } = rtfm(
		`
		Like --nope
		$ cli --neither
		-x  Not a flag, see --pin
		--pin  Not like --other <value> (default: 1)
		-------
		--------------------------------------------------------------------------------
		-- Notes --
	`,
		[],
	);
	assert.ok(true satisfies Equal<typeof flags, { pin: boolean }>);
	assert.deepEqual(flags, { pin: false });
});

await test("`--pin`", () => {
	assert.equal(rtfm("--pin", []).flags.pin, false);
	assert.equal(rtfm("--pin", ["--pin"]).flags.pin, true);
});

await test("extra dashes in a name", () => {
	const { flags } = rtfm("--dry--run\n--pin-", ["--dry--run"]);
	assert.ok(true satisfies Equal<typeof flags, { dryRun: boolean; pin: boolean }>);
	assert.deepEqual(flags, { dryRun: true, pin: false });
});

await test("`--no-ci`", () => {
	const { flags } = rtfm("--no-ci", []);
	assert.ok(true satisfies Equal<typeof flags, { ci: boolean }>);
	assert.deepEqual(flags, { ci: true });
	assert.deepEqual(rtfm("--no-ci", ["--no-ci"]).flags, { ci: false });
	assert.deepEqual(rtfm("-n, --no-ci", ["-n"]).flags, { ci: false });
});

await test("`--no-op` is a flag of its own", () => {
	const { flags } = rtfm("-n, --no-op\n--pin  A PIN (requires --no-op)", []);
	assert.ok(true satisfies Equal<typeof flags, { noOp: boolean; pin: boolean }>);
	assert.deepEqual(flags, { noOp: false, pin: false });
	assert.deepEqual(rtfm("--no-op", ["--no-op"]).flags, { noOp: true });
	assert.deepEqual(rtfm("-n, --no-op\n--pin  A PIN (requires --no-op)", ["--pin", "-n"]).flags, {
		noOp: true,
		pin: true,
	});
	assert.deepEqual(rtfm("--no-open", ["--no-open"]).flags, { open: false });
});

await test("`--output <dir>` and `--output=<dir>`", () => {
	const spaced = rtfm("--output <dir>", ["--output", "out"]).flags;
	const equals = rtfm("--output=<dir>", ["--output=out"]).flags;
	assert.ok(true satisfies Equal<typeof spaced, { output: string | undefined }>);
	assert.ok(true satisfies Equal<typeof equals, { output: string | undefined }>);
	assert.equal(spaced.output, "out");
	assert.equal(equals.output, "out");
	assert.equal(rtfm("--output <dir>", []).flags.output, undefined);
});

await test("`(default: …)`", () => {
	const { flags } = rtfm("--output <dir>  Where to write (default: my  out)", []);
	assert.ok(true satisfies Equal<typeof flags, { output: string }>);
	assert.equal(flags.output, "my  out");
	assert.equal(rtfm("--output <dir>  Where to write (default: out)", ["--output", "x"]).flags.output, "x");
	assert.equal(rtfm("--output <dir>  Where to write (default: )", []).flags.output, "");
	assert.equal(rtfm("--output <dir>  Where to write (default: a (b)) (or c)", []).flags.output, "a (b)");

	const bare = rtfm("--output <dir> (default: out)", []).flags;
	assert.ok(true satisfies Equal<typeof bare, { output: string }>);
	assert.equal(bare.output, "out");
	assert.equal(rtfm("--offset <n> (default: -1)", []).flags.offset, "-1");
});

await test("`-o` works on either side of `--output`", () => {
	const before = rtfm("-o, --output <dir>", ["-o", "out"]).flags;
	const after = rtfm("--output, -o <dir>", ["-o", "out"]).flags;
	assert.ok(true satisfies Equal<typeof before, { output: string | undefined }>);
	assert.ok(true satisfies Equal<typeof after, { output: string | undefined }>);
	assert.equal(before.output, "out");
	assert.equal(after.output, "out");
});

await test("`--help` prints the text aligned, listed or not, and isn't in `flags`", () => {
	const text = `
		Usage
		  $ cli <file>  <- not a flag

		Options
		  --pin  A PIN
		    --deeper  Under it
		  -o, --output <dir>  Where to write
		                      and more
		                        and deeper
		  --bare
		  --size <number> (default: 1)

		Bye
	`;
	const expected = [
		"Usage",
		"  $ cli <file>  <- not a flag",
		"",
		"Options",
		"  --pin                 A PIN",
		"    --deeper            Under it",
		"  -o, --output <dir>    Where to write",
		"                        and more",
		"                          and deeper",
		"  --bare",
		"  --size <number>       (default: 1)",
		"  -h, --help            Show this help",
		"  -v, --version         Show the version",
		"  --completion <shell>  Set up completion for bash, zsh or fish",
		"",
		"Bye",
		"",
	].join("\n");
	assert.deepEqual(cli(text, "--help"), { status: 0, stdout: expected, stderr: "" });
	const listed = "--version\n--completion <shell>";
	assert.equal(cli(`-h, --help  Me\n${listed}`, "--help").stdout, `-h, --help            Me\n${listed}\n`);
	assert.match(cli(`--help-all\n${listed}`, "--help").stdout, /^-h, --help {12}Show this help$/m);
	assert.match(
		cli("--pin  A\n       B\n--long-name <directory>  C", "--help").stdout,
		/^--pin {20}A\n {25}B\n--long-name <directory> {2}C\n/,
	);
	assert.match(cli("Usage: cli", "--help").stdout, /^Usage: cli\n\nOptions\n {2}-h, --help {12}Show this help\n/);

	const coloured = "\n\t\u{1B}[32m--pin\u{1B}[39m  A PIN\n";
	assert.equal(cli(coloured, "--help").stdout, `${coloured}\n`);
	assert.equal(cli("--pin", "--pni", "--help").status, 0);
	assert.equal(cli("--pin", "--help=x").status, 2);

	const { flags } = rtfm("--pin\n-h, --help", []);
	assert.ok(true satisfies Equal<typeof flags, { pin: boolean }>);
	assert.deepEqual(flags, { pin: false });
});

await test("`--help` wraps long descriptions to the width of the terminal", () => {
	const text = `
		A line of text that is not a description and stays as long as it is
		--pin  Create a 4-digit PIN instead of a password
		       and write it down somewhere very safe
		--url  See https://example.com/a-very-long-address for more
		--help  Me
		--version
		--completion <shell>
	`;
	const help = (columns: number) => {
		const terminal = `data:text/javascript,Object.assign(process.stdout,{isTTY:true,columns:${columns}})`;
		const env = { ...process.env, HELP_TEXT: text };
		return spawnSync(process.execPath, ["--import", terminal, fixture, "--help"], { encoding: "utf8", env }).stdout;
	};

	const pad = " ".repeat(22);
	assert.equal(
		help(46),
		[
			"A line of text that is not a description and stays as long as it is",
			"--pin                 Create a 4-digit PIN",
			`${pad}instead of a password`,
			`${pad}and write it down`,
			`${pad}somewhere very safe`,
			"--url                 See",
			`${pad}https://example.com/a-very-long-address`,
			`${pad}for more`,
			"--help                Me",
			"--version",
			"--completion <shell>",
			"",
		].join("\n"),
	);
	assert.equal(help(30), cli(text, "--help").stdout);
	assert.equal(help(200), cli(text, "--help").stdout);
});

await test("`--version` prints the version of the CLI's package, listed or not, and isn't in `flags`", (t) => {
	const expected = { status: 0, stdout: `${packageJson.version}\n`, stderr: "" };
	assert.deepEqual(cli("--pin", "--version"), expected);
	assert.deepEqual(cli("--pin", "--pni", "--version"), expected);
	assert.match(cli("--pin", "--version", "--help").stdout, /^--pin\n/);

	const directory = mkdtempSync(path.join(tmpdir(), "rtfm-"));
	t.after(() => rmSync(directory, { recursive: true }));
	symlinkSync(fixture, path.join(directory, "cli"));
	assert.deepEqual(run(path.join(directory, "cli"), "--pin", "--version"), expected);
	assert.deepEqual(run(fixture.replace(/\.js$/, ""), "--pin", "--version"), expected);

	writeFileSync(
		path.join(directory, "package.json"),
		JSON.stringify({ version: "1.2.3", type: "module", bin: { mine: "index.js", alias: "index.js" } }),
	);
	writeFileSync(path.join(directory, "index.js"), `import ${JSON.stringify(pathToFileURL(fixture))};`);
	assert.equal(run(directory, "--pin", "--version").stdout, "1.2.3\n");
	assert.match(run(directory, "--pin", "--completion", "bash").stdout, / mine\n$/);
	symlinkSync("index.js", path.join(directory, "alias"));
	assert.match(run(path.join(directory, "alias"), "--pin", "--completion", "bash").stdout, / alias\n$/);

	writeFileSync(path.join(directory, "package.json"), JSON.stringify({ version: "1.2.3", type: "module" }));
	assert.doesNotMatch(run(directory, "--pin", "--help").stdout, /--completion/);
	assert.deepEqual(run(directory, "--pin", "--completion", "bash"), {
		status: 2,
		stdout: "",
		stderr: "Option '--completion' needs a 'bin' in package.json\n",
	});

	const { flags } = rtfm("--pin\n-v, --version", []);
	assert.ok(true satisfies Equal<typeof flags, { pin: boolean }>);
	assert.deepEqual(flags, { pin: false });
});

await test("`-h` and `-v` work, unless the text uses them for something else", () => {
	const version = `${packageJson.version}\n`;
	for (const text of ["--pin", "--help  Me\n--version", "-h, --help  Me\n-v, --version"]) {
		assert.equal(cli(text, "-h").stdout, cli(text, "--help").stdout);
		assert.equal(cli(text, "-v").stdout, version);
	}

	const taken = "-h, --house\n-v, --verbose";
	assert.deepEqual(rtfm(taken, ["-hv"]).flags, { house: true, verbose: true });
	assert.match(cli(taken, "--help").stdout, /^--help .*\n--version /m);
	assert.equal(cli("-H, --help", "-h").status, 2);

	const command = "Commands\n  add  A\n    -h, --hot\n  list  L";
	assert.equal(cli(command, "list", "-h").status, 2);
	assert.equal(cli(command, "list", "-v").stdout, version);

	const own = "Commands\n  add  A\n    -h, --help  Me\n    -v, --version\n  list  L";
	assert.match(cli(own, "-h").stdout, /^ {2}-h, --help {12}Show this help\n {2}-v, --version /m);
	for (const args of [["-v"], ["add", "-v"], ["list", "-v"]]) assert.equal(cli(own, ...args).stdout, version);
});

await test("a built-in flag in a group with an unknown letter is a typo", () => {
	const text = "-j, --json\n-o, --output <file>";
	for (const [arg, letter] of [
		["-das", "d"],
		["-dash", "d"],
		["-av", "a"],
		["-va", "a"],
		["-help", "e"],
		["-version", "e"],
	] as const) {
		const { status, stdout, stderr } = cli(text, arg);
		assert.deepEqual({ status, stdout }, { status: 2, stdout: "" });
		assert.ok(stderr.startsWith(`Unknown option '-${letter}'`));
	}

	const help = cli(text, "--help");
	for (const args of [["-jh"], ["-hj"], ["-hv"], ["-d", "-h"], ["-dash", "--help"]]) {
		assert.deepEqual(cli(text, ...args), help);
	}

	assert.equal(cli(text, "-jv").stdout, `${packageJson.version}\n`);
	assert.deepEqual(rtfm(text, ["-osh"]).flags, { json: false, output: "sh" });

	const command = "Commands\n  add  A\n    -p, --pin\n  list  L";
	assert.equal(cli(command, "add", "-ph").stdout, cli(command, "--help").stdout);
	assert.equal(cli(command, "list", "-ph").status, 2);

	const renamed = "-H, --help\n-c, --completion <shell>";
	assert.equal(cli(renamed, "-c", "bash").status, 0);
	assert.equal(cli(renamed, "-c", "zsh", "-xcbash").stdout, cli(renamed, "-c", "zsh").stdout);
	for (const args of [["-xH"], ["-xc", "bash"], ["-xcbash"], ["--no-help", "-xH"]]) {
		const { status, stdout, stderr } = cli(renamed, ...args);
		assert.deepEqual({ status, stdout }, { status: 2, stdout: "" });
		assert.ok(stderr.startsWith("Unknown option '-x'"));
	}

	assert.equal(cli(renamed, "--no-completion").status, 2);
	assert.match(cli(text, "--help=x", "-dh").stderr, /^Option '-h, --help' does not take an argument/);
});

await test("a dash in a group of letters is a typo, and doesn't end the flags", () => {
	const text = "-j, --json\n-o, --output <file>";
	for (const args of [["-j-o"], ["-j-o", "--output", "x"], ["-j--help"]]) {
		assert.deepEqual(cli(text, ...args), { status: 2, stdout: "", stderr: `Unknown option '${args[0]}'\n` });
	}

	assert.deepEqual(cli(text, "-j-o", "--help"), cli(text, "--help"));
	assert.deepEqual(rtfm(text, ["-joa-b", "--", "-j-o"]), { flags: { json: true, output: "a-b" }, input: ["-j-o"] });
});

await test("`<number>`", () => {
	const { flags } = rtfm("--size <number>\n--zoom=<number>  Zoom (default: 1.5)", ["--size=-2"]);
	assert.ok(true satisfies Equal<typeof flags, { size: number | undefined; zoom: number }>);
	assert.deepEqual(flags, { size: -2, zoom: 1.5 });
	assert.deepEqual(rtfm("--size <number>", []).flags, {});
	for (const value of ["", " ", "abc", "1px", "Infinity"]) {
		const { status, stderr } = cli("--size <number>", `--size=${value}`);
		assert.deepEqual({ status, stderr }, { status: 2, stderr: `Option '--size' needs a number, not '${value}'\n` });
	}

	assert.throws(() => rtfm("--size <number>  Size (default: big)", []), /needs a number, not 'big'/);
});

await test("a negative number after a space", () => {
	const text = "-o, --offset <number>\n-v, --verbose\n-x, --extra <text>\n--at <number>...";
	assert.deepEqual(rtfm(text, ["--offset", "-1"]).flags, { offset: -1, verbose: false, at: [] });
	assert.deepEqual(rtfm(text, ["-o", "-.5"]).flags, { offset: -0.5, verbose: false, at: [] });
	assert.deepEqual(rtfm(text, ["-vo", "-1e3"]).flags, { offset: -1000, verbose: true, at: [] });
	assert.deepEqual(rtfm(text, ["--extra", "-2", "--at", "-1", "--at", "-2"]).flags, {
		extra: "-2",
		verbose: false,
		at: [-1, -2],
	});
	assert.deepEqual(rtfm(text, ["--", "--offset", "-1"]).input, ["--offset", "-1"]);
	for (const args of [
		["-xo", "-1"],
		["--verbose", "-1"],
		["--offset", "-1", "-2"],
		["--offset", "-v"],
	]) {
		assert.equal(cli(text, ...args).status, 2);
	}

	assert.equal(cli("-1, --one\n--offset <number>", "--offset", "-1").status, 2);
});

await test("`<file>...` and `<file...>`", () => {
	const text = "-f, --file <file>...  Files\n--size <number...>  Sizes (default: 1, 2)";
	const { flags } = rtfm(text, ["-f", "a", "--file=b,c"]);
	assert.ok(true satisfies Equal<typeof flags, { file: string[]; size: number[] }>);
	assert.deepEqual(flags, { file: ["a", "b,c"], size: [1, 2] });
	assert.deepEqual(rtfm(text, ["--size", "3"]).flags, { file: [], size: [3] });
	assert.equal(rtfm("--output <dir>", ["--output", "a", "--output", "b"]).flags.output, "b");
});

await test("`(required)`", () => {
	const { flags } = rtfm("--output <dir>  Where to write (required)", ["--output", "out"]);
	assert.ok(true satisfies Equal<typeof flags, { output: string }>);
	assert.equal(flags.output, "out");
	assert.deepEqual(cli("--output <dir>  Where to write (required)"), {
		status: 2,
		stdout: "",
		stderr: "Option '--output' is required\n",
	});
	assert.equal(cli("--file <file>...  Files (required)").status, 2);
	assert.equal(cli("--output <dir>  Where to write (required)", "--help").status, 0);
	assert.deepEqual(rtfm("--pin  A PIN (required)", []).flags, { pin: false });
});

await test("`(requires --name)` and `(conflicts with --name)`", () => {
	const text = `
		--house      Show the house (requires --verbose)
		--verbose    Show more
		--quiet      Show less (conflicts with --verbose, --size)
		--size <n>   How much (default: 1)
		--no-cache   Skip the cache
		--offline    Stay offline (conflicts with --no-cache)
		--pin        Needs a pen (requires a pen)
	`;
	for (const args of [
		[],
		["--house", "--verbose"],
		["--verbose"],
		["--quiet"],
		["--offline", "--cache"],
		["--no-house"],
		["--pin"],
	]) {
		assert.equal(cli(text, ...args).status, 0);
	}

	for (const [args, stderr] of [
		[["--house"], "Option '--house' requires '--verbose'\n"],
		[["--house", "--no-verbose"], "Option '--house' requires '--verbose'\n"],
		[["--verbose", "--quiet"], "Option '--quiet' can't be used with '--verbose'\n"],
		[["--quiet", "--size", "1"], "Option '--quiet' can't be used with '--size'\n"],
		[["--offline", "--no-cache"], "Option '--offline' can't be used with '--no-cache'\n"],
	] as const) {
		assert.deepEqual(cli(text, ...args), { status: 2, stdout: "", stderr });
	}
});

const NOTES = `
	Usage
	  $ notes <command>

	Commands
	  add <text>  Add a note
	              and more
	    --tag <tag>...  Tags
	    -p, --priority <number>  How urgent (default: 1) (conflicts with --quiet)

	  list  List the notes
	    -p, --plain  No colours
	    --tag <tag>  Only this tag

	Options
	  --file <path>  Where the notes are
	  --quiet  Say less
`;

await test("subcommands", () => {
	const added = rtfm(NOTES, ["--file", "list", "add", "milk", "--tag", "a", "--tag=b", "-p", "2", "eggs"]);
	assert.ok(true satisfies Equal<(typeof added)["command"], "add" | "list">);
	assert.ok(added.command === "add");
	assert.ok(
		true satisfies Equal<
			typeof added.flags,
			{ tag: string[]; priority: number; file: string | undefined; quiet: boolean }
		>,
	);
	assert.deepEqual(added, {
		command: "add",
		flags: { tag: ["a", "b"], priority: 2, file: "list", quiet: false },
		input: ["milk", "eggs"],
	});

	const listed = rtfm(NOTES, ["--plain", "list", "--tag", "x"]);
	assert.ok(listed.command === "list");
	assert.ok(
		true satisfies Equal<
			typeof listed.flags,
			{ tag: string | undefined; plain: boolean; file: string | undefined; quiet: boolean }
		>,
	);
	assert.deepEqual(listed, { command: "list", flags: { plain: true, tag: "x", quiet: false }, input: [] });

	for (const [args, stderr] of [
		[[], "Missing command, use one of: add, list\n"],
		[["and"], "Unknown command 'and', use one of: add, list\n"],
		[["add", "-p", "1", "--quiet"], "Option '--priority' can't be used with '--quiet'\n"],
		[["--tag", "list", "add", "milk"], "Put the command before its flags\n"],
		[["--tag", "list"], "Put the command before its flags\n"],
		[["--tag", "x", "add"], "Put the command before its flags\n"],
		[["-p", "1", "add"], "Put the command before its flags\n"],
		[["--quiet", "x", "add"], "Unknown command 'x', use one of: add, list\n"],
	] as const) {
		assert.deepEqual(cli(NOTES, ...args), { status: 2, stdout: "", stderr });
	}

	assert.match(cli(NOTES, "add", "--plain").stderr, /^Unknown option '--plain'.*\n$/);
	assert.match(cli(NOTES, "add", "--help").stdout, /^ {2}--quiet {20}Say less\n {2}-h, --help {17}Show this help\n/m);
	assert.match(
		cli(NOTES, "--help").stdout,
		/^ {2}add <text> {17}Add a note\n {29}and more\n {4}--tag <tag>\.\.\. {11}Tags\n/m,
	);

	for (const text of [
		"Commands\n  add  A\n  add  B",
		"Commands:\n  add, a  A",
		"Commands\n  add Add a note",
		"Commands\n  add <text> Add a note",
		"Commands\nadd  A",
		"\tCommands\n\tadd  A",
	]) {
		assert.throws(() => rtfm(text, []), /command/);
	}

	assert.deepEqual(rtfm(NOTES.replaceAll("\n", "\r\n"), ["list"]), {
		command: "list",
		flags: { plain: false, quiet: false },
		input: [],
	});
	const spaced = rtfm("Commands \n  add  A", ["add"]);
	assert.ok(true satisfies Equal<(typeof spaced)["command"], "add">);
	assert.equal(spaced.command, "add");

	assert.throws(() => rtfm("Commands\n  add  A\n    --pin\n\n--pin", []), /Same flag twice/);
	assert.throws(() => rtfm("Commands\n  add  A\n    --pin\n\n--all  All (requires --pin)", []), /No flag is called/);
});

const complete = (text: string, line: string, point = line.length) => {
	const env = { ...process.env, HELP_TEXT: text, COMP_LINE: line, COMP_POINT: String(point) };
	const { stdout } = spawnSync(process.execPath, [fixture, "--completion"], { encoding: "utf8", env });
	return stdout.split("\n").filter(Boolean);
};

await test("`--completion`", () => {
	assert.deepEqual(complete(NOTES, "notes "), ["add", "list"]);
	assert.deepEqual(complete(NOTES, "notes --quiet l"), ["list"]);
	assert.deepEqual(complete(NOTES, "notes list --p"), ["--plain"]);
	assert.deepEqual(complete(NOTES, "notes list --plain", 11), []);
	assert.deepEqual(complete(NOTES, "notes add -"), [
		"--tag",
		"--priority",
		"--file",
		"--quiet",
		"--help",
		"--version",
		"--completion",
	]);
	for (const line of ["notes --file ", "notes --completion "]) assert.deepEqual(complete(NOTES, line), []);
	const grouped = "Commands\n  add  A\n\n-q, --quiet\n-f, --file <path>";
	assert.deepEqual(complete(grouped, "cli -qf "), []);
	assert.deepEqual(complete(grouped, "cli -qfx "), ["add"]);
	assert.deepEqual(complete(grouped, "cli add -- -"), []);
	for (const file of ["'my notes'", String.raw`my\ notes`, String.raw`"a \" b"`]) {
		assert.deepEqual(complete(grouped, `cli --file ${file} `), ["add"]);
		assert.deepEqual(complete(grouped, `cli --file ${file.slice(0, 4)}`), []);
	}

	assert.deepEqual(complete(NOTES, "notes add \u{1F600} --t", 15), ["--tag"]);
	assert.deepEqual(complete("--no-ci", "cli --no"), ["--no-ci"]);
	assert.deepEqual(complete("--pin", "cli "), []);

	for (const shell of ["bash", "zsh"]) {
		assert.match(cli("--pin", "--completion", shell).stdout, /^complete -o default -C 'cli --completion' cli\n$/m);
	}

	assert.match(cli("--pin", "--completion", "fish").stdout, /^complete -c cli -a /);
	for (const args of [["--completion"], ["--completion", "tcsh"]]) {
		assert.deepEqual(cli("--pin", ...args), {
			status: 2,
			stdout: "",
			stderr: "Option '--completion' needs bash, zsh or fish\n",
		});
	}
});

await test("a wrong flag or a missing value prints one line and exits with 2", () => {
	for (const args of [["--pni"], ["--output"], ["--output", "--pin"], ["--pin=1"]]) {
		const { status, stdout, stderr } = cli("--pin\n--output <dir>", ...args);
		assert.equal(status, 2);
		assert.equal(stdout, "");
		assert.match(stderr, /^.*--(pni|output|pin).*\n$/);
	}
});

await test("`(default: …)` without a `<value>` is only text", () => {
	const { flags } = rtfm("--yarn  Use yarn (default: npm)", []);
	assert.ok(true satisfies Equal<typeof flags, { yarn: boolean }>);
	assert.equal(flags.yarn, false);
});

await test("a mistake in the help text throws", () => {
	for (const text of ["--pin\n--pin", "--ci\n--no-ci", "--dry-run\n--dryRun", "-o, --output <dir>\n-o, --open"]) {
		assert.throws(() => rtfm(text, []), /Same flag twice/);
	}

	for (const text of [
		"--output,  -o <dir>",
		"-o,  --output <dir>",
		"--output  <dir>",
		"--output  -o <dir>",
		"-o  --output <dir>",
		"-o <dir>  --output <dir>",
	]) {
		assert.throws(() => rtfm(text, []), /Extra space/);
	}

	for (const text of [
		"--color, --colour",
		"-o, -O, --output <dir>",
		"--output|-o <dir>",
		"-?, --help",
		"-out, --output",
	]) {
		assert.throws(() => rtfm(text, []), /only have one/);
	}

	for (const text of [
		"--output DIR",
		"--output=DIR",
		"--output[=<dir>]",
		"--pin A <digit> PIN",
		"--pin\tA PIN",
		"--pin:  A PIN",
		"-o, --output <dir> Where",
		"--color|colour",
		"--foo.bar <x>",
		"--build:prod",
	]) {
		assert.throws(() => rtfm(text, []), /then two spaces/);
	}

	assert.throws(() => rtfm("--no-proxy <host>", []), /can't take a value/);
	assert.throws(() => rtfm("--output <dir>  Where (required) (default: out)", []), /can't have a default/);
	for (const text of [
		"--a  A (requires --b)",
		"--a  A (requires --b or --c)\n--b\n--c",
		"--no-a\n--b  B (conflicts with --a)",
		"-v, --verbose\n--a  A (requires -v)",
	]) {
		assert.throws(() => rtfm(text, []), /No flag is called/);
	}

	assert.doesNotThrow(() => rtfm("--output <dir>  <dir> has to exist", []));
});

await test("text that isn't a plain string in the code parses without types", () => {
	const text = ["\u{1B}[32m--pin\u{1B}[39m", "A PIN"].join("  ");
	const { flags } = rtfm(text, ["--pin"]);
	assert.ok(
		true satisfies Equal<typeof flags, Record<string, boolean | number | string | number[] | string[] | undefined>>,
	);
	assert.equal(flags["pin"], true);

	const heading = ["Opt", "ions"].join("");
	const partial = rtfm(`${heading}\n  --pin  A PIN`, ["--pin"]).flags;
	assert.ok(
		true satisfies Equal<typeof partial, Record<string, boolean | number | string | number[] | string[] | undefined>>,
	);
	assert.equal(partial["pin"], true);
});
