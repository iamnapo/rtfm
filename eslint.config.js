import { defineConfig, globalIgnores } from "eslint/config";

import eslintConfigIamnapo from "eslint-config-iamnapo";

const config = defineConfig([
	{
		files: [eslintConfigIamnapo.filePatterns.typescript],
		extends: [eslintConfigIamnapo.configs.typescript],
	},
	{ rules: { "unicorn/no-process-exit": "off" } },
	globalIgnores(["distribution"]),
]);

export default config;
