import { ExtrudeGeometry, Shape } from 'three'

export const contourStep = .025
const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
const between = (a, b, c) => c.every((value, index) => value >= Math.min(a[index], b[index]) && value <= Math.max(a[index], b[index]))

function intersects(a, b, c, d) {
  const turns = [cross(a, b, c), cross(a, b, d), cross(c, d, a), cross(c, d, b)]
  if (turns[0] * turns[1] < 0 && turns[2] * turns[3] < 0) return true
  return (turns[0] === 0 && between(a, b, c)) || (turns[1] === 0 && between(a, b, d)) ||
    (turns[2] === 0 && between(c, d, a)) || (turns[3] === 0 && between(c, d, b))
}

export function validContour(points, depth) {
  if (!Array.isArray(points) || points.length < 3 || points.length > 24 ||
    !Number.isFinite(depth) || depth < .005 || depth > 1 ||
    !points.every(point => Array.isArray(point) && point.length === 2 &&
      point.every(value => Number.isInteger(value) && Math.abs(value) <= 6))) return false
  if (new Set(points.map(point => point.join(','))).size !== points.length) return false
  let area = 0
  for (let i = 0; i < points.length; i++) {
    const next = (i + 1) % points.length
    const a = points[i]
    const b = points[next]
    area += a[0] * b[1] - a[1] * b[0]
    for (let j = i + 2; j < points.length; j++) {
      const end = (j + 1) % points.length
      if (end !== i && intersects(a, b, points[j], points[end])) return false
    }
    const c = points[(i + 2) % points.length]
    if (cross(a, b, c) === 0 && !between(a, c, b)) return false
  }
  return area !== 0
}

export function extrude(points, depth) {
  const shape = new Shape()
  points.forEach(([x, y], index) => shape[index === 0 ? 'moveTo' : 'lineTo'](x, y))
  shape.closePath()
  const geometry = new ExtrudeGeometry(shape, { depth, bevelEnabled: false })
  geometry.center()
  return fitExtrudedUVs(geometry)
}

export function fitExtrudedUVs(geometry) {
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox
  const positions = geometry.attributes.position
  const normals = geometry.attributes.normal
  const uv = geometry.attributes.uv
  for (let i = 0; i < positions.count; i++) {
    const values = [positions.getX(i), positions.getY(i), positions.getZ(i)]
    const axes = Math.abs(normals.getZ(i)) > .5 ? [0, 1] :
      Math.abs(normals.getX(i)) > Math.abs(normals.getY(i)) ? [2, 1] : [0, 2]
    const [u, v] = axes.map(axis => {
      const name = 'xyz'[axis]
      return (values[axis] - min[name]) / (max[name] - min[name] || 1)
    })
    uv.setXY(i, u, v)
  }
  return geometry
}

export function contourGeometry(points, depth) {
  return extrude(points.map(point => point.map(value => value * contourStep)), depth)
}

export function buildContourInput(container, onChange) {
  const points = []
  const grid = document.createElement('div')
  grid.className = 'sketch-grid'
  grid.setAttribute('role', 'group')
  grid.setAttribute('aria-label', 'Сетка точек контура')
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 260
  canvas.setAttribute('aria-hidden', 'true')
  const ctx = canvas.getContext('2d')
  const buttons = new Map()
  const pixel = value => 10 + (value + 6) * 20
  function draw() {
    onChange()
    ctx.clearRect(0, 0, 260, 260)
    ctx.beginPath()
    points.forEach(([x, y], index) => ctx[index ? 'lineTo' : 'moveTo'](pixel(x), pixel(-y)))
    ctx.strokeStyle = '#198563'
    ctx.lineWidth = 3
    ctx.stroke()
    if (points.length > 2) {
      ctx.beginPath()
      ctx.moveTo(pixel(points.at(-1)[0]), pixel(-points.at(-1)[1]))
      ctx.lineTo(pixel(points[0][0]), pixel(-points[0][1]))
      ctx.setLineDash([4, 4])
      ctx.stroke()
      ctx.setLineDash([])
    }
    for (const button of buttons.values()) button.setAttribute('aria-pressed', 'false')
    points.forEach(point => buttons.get(point.join(',')).setAttribute('aria-pressed', 'true'))
  }
  grid.append(canvas)
  for (let y = 6; y >= -6; y--) {
    for (let x = -6; x <= 6; x++) {
      const key = x + ',' + y
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'sketch-point'
      button.title = key
      button.setAttribute('aria-label', 'Точка ' + x + ', ' + y)
      button.setAttribute('aria-pressed', 'false')
      button.onclick = () => {
        if (points.length && points.at(-1).join(',') === key) points.pop()
        else if (points.length < 24 && !points.some(point => point.join(',') === key)) points.push([x, y])
        draw()
      }
      buttons.set(key, button)
      grid.append(button)
    }
  }
  const depth = document.createElement('input')
  depth.type = 'number'
  depth.min = '0.5'
  depth.max = '100'
  depth.step = '0.5'
  depth.value = '5'
  depth.oninput = onChange
  depth.setAttribute('aria-label', 'Толщина контура в сантиметрах')
  const label = document.createElement('label')
  label.className = 'sketch-depth'
  label.append('Толщина, см ', depth)
  container.append(grid, label)
  return {
    get points() { return points },
    get depth() { return depth.valueAsNumber / 100 },
    undo() { points.pop(); draw() },
  }
}
