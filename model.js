import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { contourGeometry, extrude, validContour, fitExtrudedUVs } from './contour.js'
import { applySurface, prepareTextureImage, retainTextureImages, validSurface } from './surfaces.js'
import { buildClip, validFrames } from './animation.js'
import { sculptGeometry } from './sculpt.js'

const star = Array.from({ length: 10 }, (_, index) => {
  const angle = Math.PI / 2 + index * Math.PI / 5
  const radius = index % 2 ? .052 : .114
  return [radius * Math.cos(angle), radius * Math.sin(angle)]
})
const tube = new THREE.Shape().absarc(0, 0, .105, 0, 2 * Math.PI, false)
tube.holes.push(new THREE.Path().absarc(0, 0, .073, 0, 2 * Math.PI, true))

export const projectType = 'forma-3d'
export const primitives = {
  cube: { label: 'Куб', color: '#a8da94', geometry: new THREE.BoxGeometry(.2, .2, .2) },
  sphere: { label: 'Сфера', color: '#e7a280', geometry: new THREE.SphereGeometry(.1, 28, 18) },
  cylinder: { label: 'Цилиндр', color: '#8abebd', geometry: new THREE.CylinderGeometry(.085, .085, .2, 28) },
  cone: { label: 'Конус', color: '#d8bb82', geometry: new THREE.ConeGeometry(.1, .2, 28) },
  torus: { label: 'Тор', color: '#aeb3e4', geometry: new THREE.TorusGeometry(.083, .022, 12, 36) },
  pyramid: { label: 'Пирамида', color: '#e5a4b6', geometry: new THREE.ConeGeometry(.14, .2, 4, 1, false, Math.PI / 4) },
  rounded: { label: 'Скруглённый блок', color: '#accca0', geometry: new RoundedBoxGeometry(.2, .2, .2, 3, .035) },
  capsule: { label: 'Капсула', color: '#e8b48d', geometry: new THREE.CapsuleGeometry(.064, .108, 8, 24) },
  hexagon: { label: 'Шестигранник', color: '#adbee6', geometry: new THREE.CylinderGeometry(.1, .1, .16, 6) },
  wedge: { label: 'Клин', color: '#d6b779', geometry: extrude([[-.1, -.075], [.1, -.075], [-.1, .075]], .16) },
  tube: { label: 'Труба', color: '#8bc0bf', geometry: fitExtrudedUVs(new THREE.ExtrudeGeometry(tube, { depth: .16, bevelEnabled: false, curveSegments: 20 }).center()).rotateX(-Math.PI / 2) },
  star: { label: 'Звезда', color: '#e5a2b9', geometry: extrude(star, .055) },
}
const assets = new Map()
const originalMaterials = new WeakMap()
export function editableSurface(node) { return node && node.userData.editor.kind !== 'group' }

export function applyNodeSurface(node) {
  const data = node.userData.editor
  node.traverse(mesh => {
    if (!mesh.isMesh || !mesh.material) return
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      applySurface(material, data, originalMaterials.get(material))
    }
  })
}
const id = () => THREE.MathUtils.generateUUID()
export const identity = { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }

export function record(kind, name, values = {}) {
  return { ...identity, id: id(), kind, name, ...values }
}

export function childNodes(node) {
  return node.children.filter(child => child.userData.editor)
}

export function createNode(data) {
  const entry = primitives[data.kind]
  const node = new THREE.Group()
  node.name = data.name
  node.userData.editor = { id: data.id, kind: data.kind, color: data.color, asset: data.asset, points: data.points, depth: data.depth, surface: data.surface,
    frames: data.frames, sculpt: data.sculpt }
  node.visible = !data.hidden
  node.position.fromArray(data.position)
  node.rotation.set(...data.rotation)
  node.scale.fromArray(data.scale)
  if (entry || data.kind === 'contour') {
    const material = new THREE.MeshStandardMaterial({ fog: false })
    applySurface(material, data)
    const base = entry?.geometry ?? contourGeometry(data.points, data.depth)
    const geometry = data.sculpt ? sculptGeometry(base, data.sculpt) : base
    if (!entry && geometry !== base) base.dispose()
    const mesh = new THREE.Mesh(geometry, material)
    mesh.castShadow = true
    mesh.receiveShadow = true
    node.add(mesh)
  } else if (data.kind === 'mesh') {
    node.add(assets.get(data.asset).scene.clone(true))
    const cloneMaterial = original => {
      const material = original.clone()
      originalMaterials.set(material, original)
      return material
    }
    node.traverse(mesh => {
      if (mesh.isMesh) mesh.material = Array.isArray(mesh.material) ? mesh.material.map(cloneMaterial) : cloneMaterial(mesh.material)
    })
    if (data.surface) applyNodeSurface(node)
  } else {
    for (const child of data.children) node.add(createNode(child))
  }
  return node
}

export function describe(node) {
  const data = {
    ...node.userData.editor,
    name: node.name,
    hidden: !node.visible || undefined,
    position: node.position.toArray(),
    rotation: [node.rotation.x, node.rotation.y, node.rotation.z],
    scale: node.scale.toArray(),
  }
  if (data.kind === 'group') data.children = childNodes(node).map(describe)
  return data
}

export function copyRecord(data, rename = true) {
  return { ...data, id: id(), name: rename ? data.name.slice(0, 72) + ' (копия)' : data.name,
    children: data.children?.map(child => copyRecord(child, false)) }
}

export function disposeNode(node) {
  const { kind } = node.userData.editor
  if (primitives[kind] || kind === 'contour') node.children[0].material.dispose()
  if (kind === 'contour' || node.userData.editor.sculpt) node.children[0].geometry.dispose()
  if (kind === 'mesh') node.traverse(mesh => {
    if (!mesh.isMesh) return
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose()
  })
  childNodes(node).forEach(disposeNode)
}

export function exportRoot(content, ground = false) {
  const result = content.clone(true)
  const hidden = []
  result.traverse(object => {
    if (!object.visible) hidden.push(object)
  })
  hidden.forEach(object => object.removeFromParent())
  const clip = buildClip(result)
  result.animations = clip ? [clip] : []
  result.traverse(object => { delete object.userData.editor })
  if (ground) {
    const box = new THREE.Box3().setFromObject(result, true)
    if (!box.isEmpty()) {
      const center = box.getCenter(new THREE.Vector3())
      result.position.set(-center.x, -box.min.y, -center.z)
    }
  }
  result.updateWorldMatrix(false, true)
  return result
}

function encode(buffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384))
  }
  return btoa(binary)
}

function decode(base64) {
  return Uint8Array.from(atob(base64), char => char.charCodeAt(0)).buffer
}

function assetIds(nodes) {
  const references = new Set()
  const visit = node => {
    if (node.asset) references.add(node.asset)
    node.children?.forEach(visit)
  }
  nodes.forEach(visit)
  return references
}

export function retainAssets(snapshots) {
  const retained = new Set(snapshots.flatMap(snapshot => [...assetIds(snapshot.nodes)]))
  const images = new Set()
  const visit = node => {
    if (node.surface?.image) images.add(node.surface.image)
    node.children?.forEach(visit)
  }
  snapshots.forEach(snapshot => snapshot.nodes.forEach(visit))
  retainTextureImages(images)
  for (const [key, asset] of assets) {
    if (retained.has(key)) continue
    const resources = new Set()
    asset.scene.traverse(mesh => {
      if (!mesh.isMesh) return
      resources.add(mesh.geometry)
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        resources.add(material)
        for (const value of Object.values(material)) if (value?.isTexture) resources.add(value)
      }
    })
    resources.forEach(resource => resource.dispose())
    assets.delete(key)
  }
}

export function serialize(snapshot) {
  const embedded = {}
  for (const key of assetIds(snapshot.nodes)) embedded[key] = encode(assets.get(key).buffer)
  return JSON.stringify({ type: projectType, version: 4, ...snapshot, assets: embedded })
}

function check(condition, message = 'Файл проекта повреждён или имеет неизвестный формат.') {
  if (!condition) throw new Error(message)
}

const numberTriple = (value, max) => Array.isArray(value) && value.length === 3 &&
  value.every(n => Number.isFinite(n) && Math.abs(n) <= max)

export async function readProject(file) {
  check(file.size <= 90 * 1024 * 1024, 'Размер файла проекта превышает 90 МБ.')
  const data = JSON.parse(await file.text())
  check(data?.type === projectType)
  check([1, 2, 3, 4].includes(data.version), 'Эта версия файла проекта не поддерживается.')
  check(typeof data.title === 'string' && data.title.trim() && data.title.length <= 100 && Array.isArray(data.nodes))
  check(data.assets && typeof data.assets === 'object' && !Array.isArray(data.assets))
  const ids = new Set()
  const images = new Set()
  const visit = (node, depth) => {
    check(depth <= 40 && ids.size < 2000 && node && typeof node.id === 'string' && node.id.length <= 80 && !ids.has(node.id))
    ids.add(node.id)
    check(typeof node.name === 'string' && node.name.trim() && node.name.length <= 80)
    check(numberTriple(node.position, 1e6) && numberTriple(node.rotation, 1e6) && numberTriple(node.scale, 1e6) && node.scale.every(n => Math.abs(n) >= .000001))
    check(node.hidden === undefined || typeof node.hidden === 'boolean')
    if (node.surface !== undefined) {
      check(node.kind !== 'group' && validSurface(node.surface))
      if (node.surface.image) images.add(node.surface.image)
    }
    if (node.frames !== undefined) check(validFrames(node.frames, node.kind === 'group'))
    if (node.sculpt !== undefined) {
      check((Object.hasOwn(primitives, node.kind) || node.kind === 'contour') &&
        Array.isArray(node.sculpt) && node.sculpt.length <= 180000 &&
        node.sculpt.every(value => Number.isFinite(value) && Math.abs(value) <= 1e5))
    }
    if (node.kind === 'contour') check(validContour(node.points, node.depth))
    else check(node.points === undefined && node.depth === undefined)
    if (node.kind === 'group') {
      check(Array.isArray(node.children) && node.children.length > 0 && node.asset === undefined && node.color === undefined)
      check(node.scale.every(n => n > 0 && Math.abs(n - node.scale[0]) < 1e-6))
      node.children.forEach(child => visit(child, depth + 1))
    } else if (node.kind === 'mesh') {
      check(typeof node.asset === 'string' && Object.hasOwn(data.assets, node.asset) && typeof data.assets[node.asset] === 'string')
      check(node.children === undefined && node.color === undefined)
    } else {
      check((Object.hasOwn(primitives, node.kind) || node.kind === 'contour') && typeof node.color === 'string' && /^#[0-9a-f]{6}$/i.test(node.color))
      check(node.children === undefined && node.asset === undefined)
    }
  }
  data.nodes.forEach(node => visit(node, 0))
  const annotations = data.annotations ?? []
  check(Array.isArray(annotations) && annotations.length <= 120 && annotations.every(stroke =>
    stroke && /^#[0-9a-f]{6}$/i.test(stroke.color) && Array.isArray(stroke.points) &&
    stroke.points.length >= 2 && stroke.points.length <= 600 && stroke.points.every(point => numberTriple(point, 1e5))))
  await Promise.all([...images].map(prepareTextureImage))
  const references = new Map()
  for (const key of assetIds(data.nodes)) {
    const buffer = decode(data.assets[key])
    references.set(key, await parseAsset(buffer))
  }
  const remap = node => {
    if (node.kind === 'mesh') node.asset = references.get(node.asset)
    node.children?.forEach(remap)
  }
  data.nodes.forEach(remap)
  return { title: data.title, nodes: data.nodes, annotations }
}

function assetManifest(buffer) {
  const header = new DataView(buffer)
  const isBinary = buffer.byteLength >= 4 && header.getUint32(0, true) === 0x46546c67
  let jsonBytes = new Uint8Array(buffer)
  if (isBinary) {
    check(buffer.byteLength >= 20 && header.getUint32(4, true) === 2 &&
      header.getUint32(8, true) === buffer.byteLength && header.getUint32(16, true) === 0x4e4f534a &&
      header.getUint32(12, true) <= buffer.byteLength - 20, 'Некорректный файл GLB.')
    jsonBytes = new Uint8Array(buffer, 20, header.getUint32(12, true))
  }
  return JSON.parse(new TextDecoder().decode(jsonBytes))
}

async function parseAsset(buffer) {
  check(buffer.byteLength <= 50 * 1024 * 1024, 'Размер 3D-файла превышает 50 МБ.')
  const manifest = assetManifest(buffer)
  check(manifest?.asset?.version === '2.0', 'Нужен файл glTF или GLB версии 2.0.')
  for (const resource of [...(manifest.buffers ?? []), ...(manifest.images ?? [])]) {
    check(resource.uri === undefined || (typeof resource.uri === 'string' && resource.uri.startsWith('data:')),
      'Модель ссылается на внешние файлы. Сохраните её как GLB или автономный glTF.')
  }
  const unsupported = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu']
  check(!manifest.extensionsRequired?.some(extension => unsupported.includes(extension)),
    'Модель использует обязательное сжатие. Экспортируйте её без Draco, Meshopt и Basis.')
  const manager = new THREE.LoadingManager()
  manager.setURLModifier(url => {
    check(/^(data:|blob:)/.test(url), 'Модель ссылается на внешний ресурс.')
    return url
  })
  const { scene } = await new GLTFLoader(manager).parseAsync(buffer, '')
  const keep = []
  let hasMesh = false
  scene.traverse(object => {
    delete object.userData.editor
    if (object.material) {
      const materials = Array.isArray(object.material) ? object.material : [object.material]
      materials.forEach(material => { material.fog = false })
    }
    if (object.isLight || object.isCamera) keep.push(object)
    if (object.isMesh) {
      check(!object.isSkinnedMesh, 'Для импорта сохраните статическую модель без скелета.')
      hasMesh = true
      object.castShadow = true
      object.receiveShadow = true
    }
  })
  keep.forEach(object => {
    for (const child of [...object.children]) object.parent.attach(child)
    object.removeFromParent()
  })
  check(hasMesh, 'В файле нет геометрии для импорта.')
  const key = id()
  assets.set(key, { scene, buffer })
  return key
}

export async function importModel(file) {
  check(file.size <= 50 * 1024 * 1024, 'Размер 3D-файла превышает 50 МБ.')
  let buffer = await file.arrayBuffer()
  if (/\.obj$/i.test(file.name)) buffer = await convertOBJ(buffer)
  const asset = await parseAsset(buffer)
  const name = file.name.replace(/\.(gltf|glb|obj)$/i, '').trim().slice(0, 80) || 'Модель'
  const box = new THREE.Box3().setFromObject(assets.get(asset).scene, true)
  const center = box.getCenter(new THREE.Vector3())
  check(!box.isEmpty() && Number.isFinite(box.min.y) && center.length() < 1e6,
    'Не удалось определить размеры модели.')
  return record('mesh', name, { asset, position: [-center.x, -box.min.y, -center.z] })
}

async function convertOBJ(buffer) {
  const [{ OBJLoader }, { GLTFExporter }] = await Promise.all([
    import('three/addons/loaders/OBJLoader.js'), import('three/addons/exporters/GLTFExporter.js'),
  ])
  const loaded = new OBJLoader().parse(new TextDecoder().decode(buffer))
  const material = new THREE.MeshStandardMaterial({ color: '#bac8c5', roughness: .8 })
  const scene = new THREE.Group()
  try {
    for (const object of [...loaded.children]) {
      const geometry = object.geometry
      const position = geometry?.getAttribute('position')
      if (!object.isMesh || !position?.count || position.array.some(value => !Number.isFinite(value))) continue
      const mesh = new THREE.Mesh(geometry, material)
      mesh.name = object.name
      scene.add(mesh)
    }
    check(scene.children.length, 'В OBJ нужны грани с корректными координатами.')
    return await new GLTFExporter().parseAsync(scene, { binary: true })
  } finally {
    material.dispose()
    loaded.traverse(object => {
      object.geometry?.dispose()
      if (object.material) {
        for (const entry of Array.isArray(object.material) ? object.material : [object.material]) entry.dispose()
      }
    })
  }
}

function block(kind, name, position, scale, color, rotation = identity.rotation) {
  return record(kind, name, { position, scale, color, rotation })
}

export function exampleScene() {
  const wheel = (x, z) => {
    const label = (x > 0 ? 'Переднее' : 'Заднее') + (z > 0 ? ' правое' : ' левое')
    return record('group', label + ' колесо', { position: [x, .103, z], children: [
      block('cylinder', 'Шина', [0, 0, 0], [1.18, .32, 1.18], '#38464b', [Math.PI / 2, 0, 0]),
      block('cylinder', 'Диск', [0, 0, Math.sign(z)*.034], [.75, .11, .75], '#afc9bd', [Math.PI / 2, 0, 0]),
      block('cylinder', 'Ступица', [0, 0, Math.sign(z)*.047], [.33, .08, .33], '#e5ab66', [Math.PI / 2, 0, 0]),
    ]})
  }
  return { title: 'Учебный марсоход', nodes: [
    block('cube', 'Корпус', [0, .206, 0], [2.96, .6, 1.72], '#abd291'),
    block('cube', 'Верхняя панель', [-.008, .281, 0], [2.67, .18, 1.57], '#d6eaa9'),
    block('cube', 'Панель датчиков', [.22, .315, 0], [.55, .22, 1.26], '#669391'),
    record('group', 'Камера', { position: [-.11, .3, 0], children: [
      block('cylinder', 'Стойка камеры', [0, .091, 0], [.26, .96, .26], '#63827c'),
      block('cube', 'Блок камеры', [.021, .193, 0], [.7, .38, .61], '#e1ac6d'),
      block('cylinder', 'Объектив', [.098, .193, 0], [.27, .13, .27], '#355356', [0, 0, Math.PI / 2]),
    ]}),
    record('group', 'Колёса', { children: [
      wheel(.188, .181), wheel(-.188, .181), wheel(.188, -.181), wheel(-.188, -.181),
    ]}),
    block('cube', 'Передний бампер', [.31, .173, 0], [.22, .18, 1.51], '#73928d'),
  ]}
}
