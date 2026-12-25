import rtfm from "../../source/index.ts";

console.log(JSON.stringify(rtfm(process.env["HELP_TEXT"] ?? "")));
