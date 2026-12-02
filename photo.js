import { ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Path, Shape, Texture, SRGBColorSpace } from 'three'

export async function decodeLocalImage(file, maxEdge) {
  if (!file || file.size > 20 * 1024 * 1024) throw new Error('Выберите изображение до 20 МБ.')
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    URL.revokeObjectURL(url)
  }
}

const opaque = (rgba, index) => rgba[index * 4 + 3] >= 96
const area = points => points.reduce((sum, [x, y], i) => {
  const [u, v] = points[(i + 1) % points.length]
  return sum + x * v - u * y
}, 0) / 2

function inside([x, y], points) {
  let hit = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [a, b] = points[i], [c, d] = points[j]
    if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) hit = !hit
  }
  return hit
}

export function traceSilhouette(rgba, width, height) {
  const stride = width + 1
  const edges = new Map()
  const get = (x, y) => x >= 0 && x < width && y >= 0 && y < height && opaque(rgba, y * width + x)
  const edge = (a, b, direction) => {
    if (!edges.has(a)) edges.set(a, [])
    edges.get(a).push({ b, direction })
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!get(x, y)) continue
      const a = y * stride + x, b = a + 1, c = a + stride, d = c + 1
      if (!get(x, y - 1)) edge(a, b, 0)
      if (!get(x + 1, y)) edge(b, d, 1)
      if (!get(x, y + 1)) edge(d, c, 2)
      if (!get(x - 1, y)) edge(c, a, 3)
    }
  }
  const point = index => [index % stride, Math.floor(index / stride)]
  const loops = []
  while (edges.size) {
    const start = edges.keys().next().value
    let at = start, previous
    const path = []
    do {
      const choices = edges.get(at)
      if (!choices?.length) break
      const right = choices.findIndex(entry => entry.direction === (previous + 1) % 4)
      const [{ b, direction }] = choices.splice(Math.max(0, right), 1)
      if (!choices.length) edges.delete(at)
      path.push({ at, direction })
      previous = direction
      at = b
    } while (at !== start && path.length < 100000)
    if (at !== start || path.length < 4) continue
    const corners = path.filter((entry, index) => entry.direction !== path.at(index - 1).direction).map(entry => point(entry.at))
    const signed = area(corners)
    if (Math.abs(signed) >= 5) loops.push({ points: corners, signed })
  }
  const shells = loops.filter(loop => loop.signed > 0).sort((a, b) => b.signed - a.signed)
    .slice(0, 32).map(loop => ({ ...loop, holes: [] }))
  for (const loop of loops.filter(loop => loop.signed < 0)) {
    const parent = shells.findLast(shell => inside(loop.points[0], shell.points))
    if (parent && parent.holes.length < 40) parent.holes.push(loop.points)
  }
  return shells
}

export async function extrudePhoto(file, heightM, depthM) {
  const source = await decodeLocalImage(file, 1200)
  const rgba = source.getContext('2d').getImageData(0, 0, source.width, source.height).data
  let left = source.width, top = source.height, right = -1, bottom = -1, transparent = false
  for (let i = 0; i < source.width * source.height; i++) {
    if (!opaque(rgba, i)) { transparent = true; continue }
    const x = i % source.width, y = Math.floor(i / source.width)
    left = Math.min(left, x); right = Math.max(right, x)
    top = Math.min(top, y); bottom = Math.max(bottom, y)
  }
  if (!transparent || right - left < 2 || bottom - top < 2) {
    throw new Error('Нужен PNG с прозрачным фоном и отчётливым силуэтом.')
  }
  const image = document.createElement('canvas')
  image.width = right - left + 1
  image.height = bottom - top + 1
  image.getContext('2d').drawImage(source, left, top, image.width, image.height, 0, 0, image.width, image.height)
  const mask = document.createElement('canvas')
  const factor = Math.min(1, 192 / Math.max(image.width, image.height))
  mask.width = Math.max(1, Math.round(image.width * factor))
  mask.height = Math.max(1, Math.round(image.height * factor))
  const ctx = mask.getContext('2d')
  ctx.drawImage(image, 0, 0, mask.width, mask.height)
  const shells = traceSilhouette(ctx.getImageData(0, 0, mask.width, mask.height).data, mask.width, mask.height)
  if (!shells.length) throw new Error('Контур слишком тонкий или маленький. Возьмите изображение с отчётливым силуэтом.')
  const widthM = heightM * image.width / image.height
  const path = (shape, points) => {
    points.forEach(([x, y], i) => shape[i ? 'lineTo' : 'moveTo']((x / mask.width - .5) * widthM, (1 - y / mask.height) * heightM))
    shape.closePath()
    return shape
  }
  const shapes = shells.map(({ points, holes }) => {
    const shape = path(new Shape(), points)
    shape.holes = holes.map(hole => path(new Path(), hole))
    return shape
  })
  const geometry = new ExtrudeGeometry(shapes, { depth: depthM, bevelEnabled: false })
  const { position, normal, uv } = geometry.attributes
  geometry.clearGroups()
  let start = 0, materialIndex = Math.abs(normal.getZ(0)) > .9 ? 1 : 0
  for (let i = 0; i < position.count; i += 3) {
    const next = Math.abs(normal.getZ(i)) > .9 ? 1 : 0
    if (next !== materialIndex) {
      geometry.addGroup(start, i - start, materialIndex)
      start = i
      materialIndex = next
    }
    if (next) for (let j = i; j < i + 3; j++) {
      // Both faces use the same projection so the image follows the silhouette.
      uv.setXY(j, position.getX(j) / widthM + .5, position.getY(j) / heightM)
    }
  }
  geometry.addGroup(start, position.count - start, materialIndex)
  const map = new Texture(image)
  map.colorSpace = SRGBColorSpace
  map.needsUpdate = true
  const side = new MeshStandardMaterial({ color: '#52647a', roughness: .82 })
  const faces = new MeshStandardMaterial({ map, roughness: .82 })
  const scene = new Group()
  scene.add(new Mesh(geometry, [side, faces]))
  try {
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
    return await new GLTFExporter().parseAsync(scene, { binary: true })
  } finally {
    geometry.dispose(); side.dispose(); faces.dispose(); map.dispose()
  }
}
