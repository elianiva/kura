import { defineConfig } from '@pandacss/dev'

/**
 * Paper grain: a tiny fractal-noise SVG tiled under everything, so the page
 * looks printed without a single image request.
 */
const grain = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='360' height='360'%3E%3Cfilter id='g' x='0' y='0' width='100%25' height='100%25'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .11 0 0 0 0 .12 0 0 0 0 .2 0 0 0 .05 0'/%3E%3C/filter%3E%3Cfilter id='m' x='0' y='0' width='100%25' height='100%25'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.011' numOctaves='3' seed='5' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .62 0 0 0 0 .6 0 0 0 0 .7 0 0 0 .05 -.02'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23m)'/%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E")`

/** An SVG document as a CSS `url()`, for textures drawn by SVG filters. */
const svg = (body: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='280' height='280'>${body}</svg>`,
  )}")`

/**
 * The press, laid over the whole page as two fixed layers. `tooth` multiplies
 * ink-coloured noise onto everything; `dropouts` screens paper-coloured specks
 * through the ink, as a drum skips. Each tile is drawn once and only
 * composited after that, so the page scrolls as if they were not there. A
 * `filter` on the root would run again on every frame and blur the text.
 */
const tooth = svg(
  `<filter id='t' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='.72' numOctaves='3' seed='4' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .11 0 0 0 0 .12 0 0 0 0 .2 .42 0 0 0 -.19'/></filter><rect width='100%' height='100%' filter='url(#t)'/>`,
)
const dropouts = svg(
  `<filter id='d' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' seed='9' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .995 0 0 0 0 .99 0 0 0 0 .98 -22 0 0 0 7.2'/></filter><rect width='100%' height='100%' filter='url(#d)'/>`,
)

export default defineConfig({
  presets: ['@pandacss/preset-base', '@pandacss/preset-panda'],
  preflight: true,
  optimize: { removeUnusedTokens: true, removeUnusedKeyframes: true },
  include: ['./src/**/*.ts'],
  exclude: [],
  outdir: 'styled-system',
  // The app imports the generated code as `#styled-system/*` (see `imports` in package.json).
  importMap: '#styled-system',
  // `optional`: a font that is not ready for the first paint is skipped for that
  // visit, so text never reflows. `index.html` preloads it, so it is usually ready.
  // Both are variable and subset to Latin. Archivo carries weight (100 to 900)
  // and width (62% to 125%), so one file sets the body, the condensed
  // caps, and the expanded black display.
  globalFontface: {
    Archivo: {
      src: 'url(/fonts/archivo.woff2) format("woff2")',
      fontWeight: '100 900',
      fontStretch: '62% 125%',
      fontStyle: 'normal',
      fontDisplay: 'optional',
    },
    'Geist Mono': {
      src: 'url(/fonts/geist-mono.woff2) format("woff2")',
      fontWeight: '100 900',
      fontStyle: 'normal',
      fontDisplay: 'optional',
    },
  },
  globalCss: {
    html: {
      color: 'ink',
      bg: 'paper',
      backgroundImage: grain,
      fontFamily: 'body',
      fontSynthesis: 'none',
      textRendering: 'optimizeLegibility',
      WebkitTextSizeAdjust: '100%',
      scrollbarGutter: 'stable',
    },
    body: { minW: '320px', minH: '100vh', lineHeight: '1.5' },
    '::selection': { bg: 'blush', color: 'ink' },
    ':focus-visible': {
      outline: '3px solid token(colors.ink)',
      outlineOffset: '3px',
      boxShadow: '0 0 0 7px token(colors.blue)',
    },
    '@media (prefers-reduced-motion: reduce)': {
      '*, *::before, *::after': {
        transitionDuration: '0s !important',
        animationDuration: '0s !important',
      },
    },
  },
  theme: {
    extend: {
      tokens: {
        colors: {
          // Sampled from the cover of Ado's "Kura Kura": white paper,
          // bear-navy ink, and the cover's cyan, magenta, blush, mint, sun, and lilac.
          paper: { value: '#fefcf9' },
          paperDeep: { value: '#f3eee6' },
          // Fields: a lighter sheet laid on the paper.
          sheet: { value: '#ffffff' },
          ink: { value: '#1c2033' },
          muted: { value: '#474b66' },
          // Spot inks. The bright ones are for fills that multiply; the
          // `*Ink` shades are dark enough for text on the paper.
          pink: { value: '#ff3fb8' },
          pinkInk: { value: '#b0127f' },
          blue: { value: '#1fb6ff' },
          blueInk: { value: '#2236a8' },
          blush: { value: '#ffc4ee' },
          mint: { value: '#74e0c0' },
          // The candy yellow and lilac from the cover's glitch and highlights.
          sun: { value: '#ffe45e' },
          lilac: { value: '#b9a8ff' },
          // The magenta deep enough for display type on the paper (3.6:1).
          pinkDeep: { value: '#e2219f' },
          danger: { value: '#c41c28' },
          // The poster grid's dotted column rules.
          rule: { value: 'rgba(28, 32, 51, 0.3)' },
        },
        assets: {
          tooth: { value: tooth },
          dropouts: { value: dropouts },
        },
        fonts: {
          display: { value: 'Archivo, "Arial Black", "Helvetica Neue", sans-serif' },
          body: { value: 'Archivo, ui-sans-serif, system-ui, -apple-system, sans-serif' },
          mono: { value: '"Geist Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace' },
        },
      },
    },
  },
})
