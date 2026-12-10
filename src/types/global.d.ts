// Ambient declarations for JavaScript modules that TypeScript files import.
//
// `tsconfig.json` keeps `allowJs` false, so `tsc` does not read a `.js` module
// on its own: a `.ts` file that imports one fails with TS7016 until the module
// has a declaration.
//
// Prefer a declaration file next to the JavaScript module
// (`src/tools/some-module.d.ts`). `tsc` resolves it for a sibling import and
// for an import from another directory alike:
//
//     // src/tools/some-module.d.ts
//     export const someValue: string;
//
//     // src/tools/consumer.ts
//     import { someValue } from './some-module';
//
//     // src/other/consumer.ts
//     import { someValue } from '../tools/some-module';
//
// A declaration here is the fallback for a JavaScript module that cannot have
// a co-located file. Its name MUST be a wildcard on the trailing path segment,
// because an exact relative name (`'./some-module'`, `'../tools/some-module'`)
// is never matched while the target `.js` file exists:
//
//     declare module '*/some-module' {
//         export const someValue: string;
//     }
//
// The wildcard `'*/some-module'` matches `./some-module`,
// `./tools/some-module` and `../tools/some-module`. A longer pattern such as
// `'*/tools/some-module'` matches only the specifiers that contain the
// `tools/` segment, so a sibling import (`./some-module`) still fails with
// TS7016.
//
// Do NOT add a wildcard `declare module '*.js'` block: it types every
// JavaScript import as `any` and hides a wrong specifier.
//
// When a JavaScript module moves to TypeScript, delete its declaration.
//
// No declaration is necessary yet: the migrated modules are dependency-free.
