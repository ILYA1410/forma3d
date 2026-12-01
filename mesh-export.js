export async function exportMesh(root, format) {
  const replacements = []
  root.traverse(node => {
    if (!node.isMesh || node.matrixWorld.determinant() >= 0) return
    const geometry = node.geometry.clone()
    const index = geometry.getIndex()
    const indices = index ? index.array : Array.from({ length: geometry.attributes.position.count }, (_, i) => i)
    for (let i = 0; i + 2 < indices.length; i += 3) {
      const value = indices[i + 1]
      indices[i + 1] = indices[i + 2]
      indices[i + 2] = value
    }
    if (!index) geometry.setIndex(indices)
    node.geometry = geometry
    replacements.push(geometry)
  })
  try {
    if (format === 'obj') {
      const { OBJExporter } = await import('three/addons/exporters/OBJExporter.js')
      return new Blob([new OBJExporter().parse(root)], { type: 'model/obj' })
    }
    const { STLExporter } = await import('three/addons/exporters/STLExporter.js')
    root.scale.setScalar(1000)
    root.rotation.x = Math.PI / 2
    root.updateWorldMatrix(false, true)
    return new Blob([new STLExporter().parse(root, { binary: true })], { type: 'model/stl' })
  } finally {
    replacements.forEach(geometry => geometry.dispose())
  }
}
