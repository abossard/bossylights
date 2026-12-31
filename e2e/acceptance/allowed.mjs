// What a file of the acceptance tests can use: the kit, the other files next to it, and plain JavaScript. So a test cannot read a file, open an address or start a program.
import { parse } from "@babel/parser";

const GLOBALS = new Set(["Array", "Boolean", "Infinity", "JSON", "Map", "Math", "NaN", "Number", "Object", "Promise", "RegExp", "Set", "String", "isFinite", "isNaN", "parseFloat", "parseInt", "undefined"]);
const OF_NODE = new Set([...Object.getOwnPropertyNames(globalThis), "require", "module", "exports", "__filename", "__dirname"]);
/** With one of these names a program gets from a value to its class, and from there to all of Node. */
const OF_CLASSES = new Set(["constructor", "prototype", "__proto__", "getPrototypeOf", "getOwnPropertyDescriptor", "getOwnPropertyDescriptors"]);
const IMPORTS = /^(\.\.\/kit|\.\/[\w-]+)$/;

/** The faults of the file `name` with the text `source`, each one with its line. */
export function faultsOf(name, source) {
  let tree;
  try {
    tree = parse(source, { sourceType: "module", plugins: ["typescript"] });
  } catch (error) {
    return [`${name}: ${error.message}`];
  }
  const faults = [];
  const refuse = (node, what) => faults.push(`${name}:${node.loc.start.line}: a test cannot use ${what}`);
  const visit = (node, key, parent) => {
    if (Array.isArray(node)) return node.forEach((each) => visit(each, key, parent));
    if (typeof node?.type !== "string") return;
    if (node.source && !IMPORTS.test(node.source.value)) refuse(node, `the import "${node.source.value}". It can import "../kit" and files in its folder`);
    if (["Import", "ImportExpression", "MetaProperty", "TSImportType", "TSImportEqualsDeclaration"].includes(node.type)) refuse(node, "this form of import");
    const isName = !parent?.computed && ((key === "property" && parent.type.endsWith("MemberExpression")) || (key === "key" && !parent.shorthand));
    if (node.type === "Identifier" && !isName && OF_NODE.has(node.name) && !GLOBALS.has(node.name)) refuse(node, node.name);
    if (OF_CLASSES.has(node.name ?? node.value)) refuse(node, node.name ?? node.value);
    for (const [name, child] of Object.entries(node)) if (name !== "loc" && !name.endsWith("Comments")) visit(child, name, node);
  };
  visit(tree.program);
  if (tree.comments.some(({ value }) => /^\/\s*<reference/.test(value))) faults.push(`${name}: a test cannot use a reference to another file`);
  return faults;
}
