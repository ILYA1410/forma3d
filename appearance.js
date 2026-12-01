export const palettes = {
  emerald: { label: 'Морская волна', swatch: '#1b8979', scene: '#112e2c', floor: '#214847', lines: '#579c8d', highlight: '#a3ffdc' },
  paper: { label: 'Тёплый белый', swatch: '#f7f6f0', scene: '#e2e3dc', floor: '#d2d6cf', lines: '#668078', highlight: '#17674b' },
  graphite: { label: 'Тёмно-серый', swatch: '#41464f', scene: '#272a30', floor: '#3a404a', lines: '#77859d', highlight: '#c9d9ff' },
  contrast: { label: 'Контрастная', swatch: 'conic-gradient(#caa2ff 0 33%, #000000 33% 67%, #ffffff 67%)', scene: '#121019', floor: '#1d1a25', lines: '#b2a7ca', highlight: '#d8b8ff' },
}

export function getPalette() {
  try {
    const value = localStorage.getItem('forma-palette')
    if (Object.hasOwn(palettes, value)) return value
  } catch {
    // The current session can still use the chosen palette.
  }
  return 'graphite'
}

export function savePalette(value) {
  try { localStorage.setItem('forma-palette', value) } catch {}
}
