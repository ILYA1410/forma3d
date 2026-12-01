export const android = globalThis.FormaAndroid ?? null

let active, clock = 0
const writes = new Map()

if (android) {
  globalThis.FormaNativeCallbacks = {
    ready(id) {
      if (active?.id === id) active.resolve(active)
    },
    frame(id, frame) {
      if (active?.id === id) active.frame = frame
    },
    closed(id, message) {
      if (active?.id !== id) return
      const session = active
      active = null
      delete document.documentElement.dataset.androidAr
      session.reject(new Error(message || 'Камера закрыта'))
      session.dispatchEvent(new CustomEvent('end', { detail: message }))
    },
    exportFinished(id, result) {
      const write = writes.get(id)
      writes.delete(id)
      if (result === 'saved') write?.resolve(true)
      else if (result === 'cancelled') write?.resolve(false)
      else write?.reject(new Error('Android не смог записать файл.'))
    },
  }
}

export function startAndroidAR() {
  return new Promise((resolve, reject) => {
    const id = ++clock
    const session = new EventTarget()
    let anchorId = 0
    session.id = id
    session.resolve = resolve
    session.reject = reject
    session.end = async () => android.closeCamera(id)
    session.clearFrame = () => { session.frame = null }
    session.createAnchor = async point => {
      const key = ++anchorId
      android.setAnchor(id, key, point.x, point.y, point.z)
      return { key, delete: () => android.clearAnchor(id, key) }
    }
    active = session
    document.documentElement.dataset.androidAr = ''
    try {
      android.openCamera(id)
    } catch (error) {
      active = null
      delete document.documentElement.dataset.androidAr
      reject(error)
    }
  })
}

export async function writeAndroidFile(blob, fileName) {
  const id = ++clock
  if (!android.beginExport(id, blob.size)) throw new Error('Файл слишком большой или уже открыто окно сохранения.')
  try {
    for (let offset = 0; offset < blob.size; offset += 96 * 1024) {
      const bytes = new Uint8Array(await blob.slice(offset, offset + 96 * 1024).arrayBuffer())
      let data = ''
      for (let first = 0; first < bytes.length; first += 8192) {
        data += String.fromCharCode(...bytes.subarray(first, first + 8192))
      }
      if (!android.appendExport(id, btoa(data))) throw new Error('Не удалось подготовить файл.')
    }
    return await new Promise((resolve, reject) => {
      writes.set(id, { resolve, reject })
      android.finishExport(id, fileName, blob.type)
    })
  } catch (error) {
    writes.delete(id)
    android.cancelExport(id)
    throw error
  }
}
