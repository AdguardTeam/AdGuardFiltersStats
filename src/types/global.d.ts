// Ambient declarations for JavaScript modules that TypeScript files import.
//
// During the gradual migration, a `.ts` file can import a `.js` module that has
// no type declarations yet. Declare each imported JavaScript module explicitly
// here. Do not add a wildcard `declare module '*.js'` block: it types every
// JavaScript import as `any` and hides a wrong specifier.
//
// Example for a JavaScript module imported as `../tools/some-module`:
//
//     declare module '*/tools/some-module' {
//         export const someValue: string;
//     }
//
// The declaration name MUST match the import specifier. The current source
// modules use extensionless specifiers, so the example has no `.js` suffix.
//
// When a JavaScript module moves to TypeScript, remove its declaration.
//
// No declaration is necessary yet: the migrated modules are dependency-free.
