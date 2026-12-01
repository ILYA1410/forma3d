import { BufferAttribute, BufferGeometry, Vector3 } from 'three'

function split(attribute) {
  const array = new Float32Array(attribute.count * attribute.itemSize * 4)
  let offset = 0
  for (let i = 0; i < attribute.count; i += 3) {
    const get = (corner, axis) => attribute.array[(i + corner) * attribute.itemSize + axis]
    const vertices = [[0], [1], [2], [0, 1], [1, 2], [2, 0]]
    for (const vertex of [0, 3, 5, 3, 1, 4, 5, 4, 2, 3, 4, 5]) {
      const indices = vertices[vertex]
      for (let axis = 0; axis < attribute.itemSize; axis++) {
        array[offset++] = indices.length === 1 ? get(indices[0], axis) : (get(indices[0], axis) + get(indices[1], axis)) / 2
      }
    }
  }
  return new BufferAttribute(array, attribute.itemSize)
}

export function sculptGeometry(base, positions) {
  let geometry = base.index ? base.toNonIndexed() : base.clone()
  while (geometry.attributes.position.count < 1200) {
    const result = new BufferGeometry()
    for (const [name, attribute] of Object.entries(geometry.attributes)) result.setAttribute(name, split(attribute))
    geometry.dispose()
    geometry = result
  }
  if (positions) {
    if (positions.length !== geometry.attributes.position.array.length) {
      geometry.dispose()
      throw new Error('Геометрия скульптинга повреждена.')
    }
    geometry.attributes.position.array.set(positions)
  }
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return geometry
}

export function brush(mesh, worldPoint, worldNormal, radius, strength, mode) {
  const attr = mesh.geometry.attributes.position
  const normal = worldNormal.clone().normalize()
  const world = new Vector3(), center = new Vector3()
  let affected = 0
  if (mode === 'smooth') {
    for (let i = 0; i < attr.count; i++) {
      world.fromBufferAttribute(attr, i).applyMatrix4(mesh.matrixWorld)
      if (world.distanceTo(worldPoint) <= radius) { center.add(world); affected++ }
    }
    if (affected) center.divideScalar(affected)
  }
  for (let i = 0; i < attr.count; i++) {
    world.fromBufferAttribute(attr, i).applyMatrix4(mesh.matrixWorld)
    const t = 1 - world.distanceTo(worldPoint) / radius
    if (t <= 0) continue
    if (mode === 'smooth') world.lerp(center, strength * t * t * .18)
    else world.addScaledVector(normal, radius * strength * t * t * (mode === 'push' ? -.14 : .14))
    mesh.worldToLocal(world)
    attr.setXYZ(i, world.x, world.y, world.z)
    affected++
  }
  if (affected) {
    attr.needsUpdate = true
    mesh.geometry.computeVertexNormals()
    mesh.geometry.computeBoundingBox()
    mesh.geometry.computeBoundingSphere()
  }
  return affected > 0
}
