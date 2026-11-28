
import prettier from "prettier/standalone";

import babel from "prettier/plugins/babel";
import estree from "prettier/plugins/estree";
import typescript from "prettier/plugins/typescript";
import html from "prettier/plugins/html";
import postcss from "prettier/plugins/postcss";
import markdown from "prettier/plugins/markdown";
import yaml from "prettier/plugins/yaml";

const formatters = {
  js: "babel",
  jsx: "babel",
  mjs: "babel",
  cjs: "babel",

  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",

  json: "json",
  jsonc: "json-stringify",

  html: "html",
  htm: "html",
  vue: "vue",
  angular: "angular",

  css: "css",
  scss: "scss",
  less: "less",

  md: "markdown",
  markdown: "markdown",
  mdx: "mdx",

  yaml: "yaml",
  yml: "yaml",
};

const plugins = [
  babel,
  estree,
  typescript,
  html,
  postcss,
  markdown,
  yaml,
];

export function canFormat(filename = "") {
  const ext = filename
    .split(".")
    .pop()
    ?.toLowerCase();

  return Boolean(formatters[ext]);
}

export async function formatCode(
  source,
  filename = ""
) {
  if (typeof source !== "string") {
    return source;
  }

  const ext = filename
    .split(".")
    .pop()
    ?.toLowerCase();

  const parser = formatters[ext];

  // 未対応言語は変更しない
  if (!parser) return source;

  try {
    return await prettier.format(source, {
      parser,
      plugins,

      filepath: filename || undefined,

      tabWidth: 2,
      useTabs: false,

      printWidth: 80,

      semi: true,
      singleQuote: false,
      trailingComma: "all",

      bracketSpacing: true,
      arrowParens: "always",

      endOfLine: "lf",
    });
  } catch {
    // 入力途中の構文エラーなどでは元の内容を保持
    return source;
  }
}
