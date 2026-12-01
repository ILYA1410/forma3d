import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three'

export const finishes = {
  matte: { label: 'Матовая', roughness: .73, metalness: 0 },
  satin: { label: 'Полуматовая', roughness: .43, metalness: 0 },
  glossy: { label: 'Глянцевая', roughness: .19, metalness: 0 },
  metal: { label: 'Металл', roughness: .32, metalness: .65 },
  rubber: { label: 'Резина', roughness: .96, metalness: 0 },
}

export const patterns = {
  plain: 'Без рисунка',
  wood: 'Дерево',
  stone: 'Камень',
  fabric: 'Ткань',
  tiles: 'Плитка',
  stripes: 'Полосы',
}

const images = new Map()
const maps = new Map()
const userImages = new Map()
const userMaps = new Map()

export function validTextureImage(value) {
  return typeof value === 'string' && value.length <= 6 * 1024 * 1024 &&
    /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(value)
}

export async function prepareTextureImage(data) {
  if (!validTextureImage(data)) throw new Error('Некорректная текстура. Нужен PNG или JPEG.')
  if (userImages.has(data)) return
  const image = new Image()
  image.src = data
  await image.decode()
  if (image.naturalWidth > 1024 || image.naturalHeight > 1024) throw new Error('Размер текстуры превышает 1024 пикселя.')
  userImages.set(data, image)
}

export function retainTextureImages(references) {
  for (const data of userImages.keys()) {
    if (references.has(data)) continue
    userMaps.get(data)?.forEach(map => map.dispose())
    userMaps.delete(data)
    userImages.delete(data)
  }
}

function customTexture(image, repeat) {
  if (!userImages.has(image)) return null
  if (!userMaps.has(image)) userMaps.set(image, new Map())
  const variants = userMaps.get(image)
  if (!variants.has(repeat)) variants.set(repeat, configureTexture(new CanvasTexture(userImages.get(image)), repeat))
  return variants.get(repeat)
}

function configureTexture(map, repeat) {
  map.wrapS = map.wrapT = RepeatWrapping
  map.colorSpace = SRGBColorSpace
  map.repeat.set(repeat, repeat)
  map.anisotropy = 4
  return map
}
const size = 128
function tile(pattern) {
  if (images.has(pattern)) return images.get(pattern)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  const image = ctx.createImageData(size, size)
  const angle = 2 * Math.PI / size
  const random = (x, y) => (((Math.imul(x + 17, 73428767) ^ Math.imul(y + 23, 19349663)) >>> 4) & 255) / 255
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let tone
      const noise = random(x, y) - .5
      if (pattern === 'wood') {
        const bend = Math.sin(y * angle) * .9 + Math.cos(y * angle * 2 + x * angle) * .25
        const grain = (1 + Math.sin(x * angle * 5 + bend)) / 2
        tone = 242 - 71 * grain ** 5 - 17 * (1 + Math.sin(x * angle * 13 + bend * .6)) / 2 + 13 * noise
      } else if (pattern === 'stone') {
        const bands = Math.sin(x * angle * 3 + Math.cos(y * angle * 2) * 2) + Math.sin((x + y) * angle * 2)
        tone = 211 + bands * 17 + noise * 63
      } else if (pattern === 'fabric') {
        const warp = Math.sin(x * Math.PI / 4)
        const weft = Math.sin(y * Math.PI / 4)
        tone = 219 + warp * 13 + weft * 13 + warp * weft * 15 + noise * 9
      } else if (pattern === 'tiles') {
        const grout = x % 32 < 2 || y % 32 < 2
        tone = grout ? 124 : 238 - 20 * ((Math.floor(x / 32) + Math.floor(y / 32)) % 2) + noise * 4
      } else {
        tone = (x + y) % 32 < 12 ? 183 : 251
      }
      const i = (y * size + x) * 4
      image.data.set([tone, tone, tone, 255], i)
    }
  }
  ctx.putImageData(image, 0, 0)
  images.set(pattern, canvas)
  return canvas
}

function texture(pattern, repeat) {
  if (pattern === 'plain') return null
  const key = pattern + ':' + repeat
  if (!maps.has(key)) {
    const map = new CanvasTexture(tile(pattern))
    map.name = patterns[pattern]
    maps.set(key, configureTexture(map, repeat))
  }
  return maps.get(key)
}

export function surfaceValues(data) {
  const { finish = 'matte', pattern = 'plain', repeat = 1 } = data.surface ?? {}
  return { finish, pattern, repeat, roughness: data.surface?.roughness ?? finishes[finish].roughness,
    metalness: data.surface?.metalness ?? finishes[finish].metalness,
    opacity: data.surface?.opacity ?? 1, glow: data.surface?.glow ?? 0, image: data.surface?.image }
}

export function applySurface(material, data, original) {
  if (original && !data.surface) { material.copy(original); return }
  const surface = surfaceValues(data)
  if (data.color) material.color.set(data.color)
  material.roughness = surface.roughness
  material.metalness = surface.metalness
  material.opacity = surface.opacity * (original?.opacity ?? 1)
  const transparent = material.opacity < 1 || Boolean(original?.transparent)
  const map = (surface.image ? customTexture(surface.image, surface.repeat) : texture(surface.pattern, surface.repeat)) ?? original?.map ?? null
  if (material.emissive) {
    if (surface.glow) material.emissive.copy(material.color)
    else material.emissive.set(original?.emissive ?? 0)
    material.emissiveIntensity = surface.glow || original?.emissiveIntensity || 0
  }
  if (material.map !== map || material.transparent !== transparent) material.needsUpdate = true
  material.map = map
  material.transparent = transparent
  material.depthWrite = !transparent
}

export function validSurface(surface) {
  const bounded = n => typeof n === 'number' && n >= 0 && n <= 1
  return surface && typeof surface === 'object' && !Array.isArray(surface) &&
    Object.hasOwn(finishes, surface.finish) && Object.hasOwn(patterns, surface.pattern) &&
    Number.isInteger(surface.repeat) && surface.repeat >= 1 && surface.repeat <= 8 &&
    (surface.roughness === undefined || bounded(surface.roughness)) &&
    (surface.metalness === undefined || bounded(surface.metalness)) &&
    (surface.opacity === undefined || bounded(surface.opacity)) &&
    (surface.glow === undefined || bounded(surface.glow)) &&
    (surface.image === undefined || validTextureImage(surface.image))
}
