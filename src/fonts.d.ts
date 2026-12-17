// @fontsource/big-shoulders-display only exports its weights extension-less
// ("./800" maps to "./800.css"), so TypeScript needs to be told these
// side-effect imports are stylesheets.
declare module '@fontsource/big-shoulders-display/*'
