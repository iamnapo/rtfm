# @iamnapo/rtfm

> Write the help text. Get the flags, parsed and typed.

[![build](https://badges.iamnapo.me/ci/iamnapo/rtfm)](https://github.com/iamnapo/rtfm/actions) [![npm](https://badges.iamnapo.me/npm/@iamnapo/rtfm)](https://www.npmjs.com/package/@iamnapo/rtfm)

## Install

```sh
$ npm i @iamnapo/rtfm
```

## Usage

```ts
import rtfm from "@iamnapo/rtfm";

const { flags, input } = rtfm(`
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
`);
```

The type of `flags` comes from the text:

```ts
{
	apiKey: string;
	output: string | undefined;
	limit: number;
	tag: string[];
	json: boolean;
	pretty: boolean;
	quiet: boolean;
	color: boolean;
}
```

`my-cli --help` aligns the descriptions and adds the built-in flags:

```
Usage
  $ my-cli <input>

Options
  --api-key <key>       Key for the API (required)
  -o, --output <file>   Where to save the results
  --limit <number>      Results to show (default: 10)
  --tag <tag>...        Only show results with this tag
  --json                Print the results as JSON
  --pretty              Indent the JSON (requires --json)
  --quiet               Print nothing (conflicts with --json)
  --no-color            Print without colours
  --help                Show this help
  --version             Show the version
  --completion <shell>  Set up completion for bash, zsh or fish
```

## Writing the help text

A line defines a flag when it starts with `-` and has a `--name`. Put two or more spaces between the flag and its description. Other lines are only printed.

| In the help text | Result |
| --- | --- |
| `--json` | `boolean`, `false` unless passed |
| `--no-color` | `flags.color`, `true` unless `--no-color` is passed |
| `--no-op` | `flags.noOp`, `false` unless passed |
| `--api-key <key>` or `--api-key=<key>` | `flags.apiKey`, `string \| undefined` |
| `-o, --output <file>` or `--output, -o <file>` | `-o` works too |
| `--limit <number>` | `number \| undefined`, and any other value is an error |
| `--tag <tag>...` or `--tag <tag...>` | `string[]`, one item for each time it's passed |
| `--port <number>...` | `number[]` |

These go in the description, on the same line as the flag:

| In the description | Result |
| --- | --- |
| `(default: 10)` | The value when the flag isn't passed. For a list, separate the values with commas. |
| `(required)` | Leaving the flag out is an error |
| `(requires --json)` | Passing the flag without `--json` is an error |
| `(conflicts with --json, --quiet)` | Passing the flag with either of them is an error |

`(default: …)` and `(required)` only apply to flags that take a value, and remove `undefined` from the type. A default doesn't count as passing the flag.

A mistake in the help text, like the same flag twice or a rule about a flag that isn't there, throws on every run.

## Subcommands

List them, indented, under a `Commands` line. The flags below a command belong to it, and the flags outside the section belong to every command.

```ts
const { command, flags, input } = rtfm(`
	Usage
	  $ notes <command>

	Commands
	  add <text>        Add a note
	    --tag <tag>...  Tags for the note
	  list              List the notes
	    --json          Print them as JSON

	Options
	  --file <path>     Where the notes are (default: notes.json)
`);

if (command === "add") console.log(input, flags.tag, flags.file);
if (command === "list") console.log(flags.json, flags.file);
```

`command` is `"add" | "list"`, and checking it narrows the type of `flags`. A missing or unknown command is an error. Put a command's own flags after it. The section ends at the next line that is indented less than its commands.

## Shell completion

To complete commands and flags, add this line to the shell's config:

| Shell | File | Line |
| --- | --- | --- |
| bash | `~/.bashrc` | `eval "$(my-cli --completion bash)"` |
| zsh | `~/.zshrc` | `eval "$(my-cli --completion zsh)"` |
| fish | `~/.config/fish/config.fish` | `my-cli --completion fish \| source` |

The name comes from `bin` in the CLI's `package.json`, and a CLI without one has no `--completion`. Anything that isn't a command or a flag completes to file names.

## Running the CLI

- `--help` prints the help text, with long descriptions wrapped to the width of the terminal, and exits with 0. Coloured text is printed as written.
- `--version` prints the version from the `package.json` nearest to the script that runs, and exits with 0.
- `--help`, `--version` and `--completion` work even if the text doesn't list them, and they aren't in `flags`. For `-h` and `-v`, list them: `-h, --help`.
- An unknown flag, a wrong value or a broken rule prints one line to stderr and exits with 2.

## API

### rtfm(text, args?)

Returns `{ flags, input }`, and `command` if the text has a `Commands` section. `input` is a `string[]` with the arguments that aren't flags.

#### text

Type: `string`

The help text. Text that is built at runtime still parses, but `flags` isn't typed from it.

#### args

Type: `string[]`\
Default: `process.argv.slice(2)`

The arguments to parse.
