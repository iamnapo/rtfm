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

`my-cli --help` aligns the descriptions and adds the [built-in flags](#built-in-flags):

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
  -h, --help            Show this help
  -v, --version         Show the version
  --completion <shell>  Set up completion for bash, zsh or fish
```

## Writing the help text

A line defines a flag when it starts with `-` and has a `--name`. Put two or more spaces between the flag and its description. Other lines are only printed.

| In the help text | In `flags` |
| --- | --- |
| `--json` | `json: boolean` |
| `--no-color` | `color: boolean`, `true` by default |
| `--no-op` | `noOp: boolean` |
| `--api-key <key>` or `--api-key=<key>` | `apiKey: string \| undefined` |
| `-o, --output <file>` or `--output, -o <file>` | `output: string \| undefined` |
| `--limit <number>` | `limit: number \| undefined` |
| `--tag <tag>...` or `--tag <tag...>` | `tag: string[]`, one item for each `--tag` |
| `--port <number>...` | `port: number[]` |

The description, on the same line, can add rules:

| In the description | Meaning |
| --- | --- |
| `(default: 10)` | The value when the flag isn't passed. Separate the values of a list with commas. |
| `(required)` | The flag has to be passed |
| `(requires --json)` | The flag only works with `--json` |
| `(conflicts with --json, --quiet)` | The flag doesn't work with either of them |

The first two are for flags that take a value, and remove `undefined` from the type. A default doesn't count as passing the flag.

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

`command` is `"add" | "list"`, and checking it narrows the type of `flags`. When running the CLI, put a command's own flags after it.

The section ends at the next line that is indented less than its commands.

## Built-in flags

These work without being in the text, and aren't in `flags`. You can still use `-h` and `-v` for your own flags.

| Flag | What it prints |
| --- | --- |
| `-h, --help` | The help text, with long descriptions wrapped to the width of the terminal. Coloured text stays as written. |
| `-v, --version` | The version in the `package.json` nearest to the script that runs |
| `--completion <shell>` | The setup for [shell completion](#shell-completion) |

## Shell completion

To complete commands and flags, add this line to the shell's config:

| Shell | File | Line |
| --- | --- | --- |
| bash | `~/.bashrc` | `eval "$(my-cli --completion bash)"` |
| zsh | `~/.zshrc` | `eval "$(my-cli --completion zsh)"` |
| fish | `~/.config/fish/config.fish` | `my-cli --completion fish \| source` |

The name comes from `bin` in the CLI's `package.json`, and a CLI without one has no `--completion`. Anything that isn't a command or a flag completes to file names.

## Errors

If the CLI is used wrong, it prints one line to stderr and exits with 2. If the help text has a mistake, like the same flag twice, `rtfm` throws.

## API

### rtfm(text, args?)

Returns `flags`, `input` with the arguments that aren't flags, and `command` if the text has subcommands.

#### text

Type: `string`

The help text. If it's built at runtime, it still parses, but without types.

#### args

Type: `string[]`\
Default: `process.argv.slice(2)`

The arguments to parse.
