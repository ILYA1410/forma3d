import { AnimationClip, AnimationMixer, Euler, Quaternion, QuaternionKeyframeTrack, VectorKeyframeTrack } from 'three'

export const maxFrameTime = 60
const triple = (value, min = -1e6) => Array.isArray(value) && value.length === 3 &&
  value.every(n => Number.isFinite(n) && n >= min && n <= 1e6)

export function validFrames(frames, group) {
  return Array.isArray(frames) && frames.length <= 120 && frames.every((frame, index) =>
    frame && Number.isFinite(frame.time) && frame.time >= 0 && frame.time <= maxFrameTime &&
    (!index || frame.time > frames[index - 1].time) && triple(frame.position) &&
    triple(frame.rotation) && triple(frame.scale, .000001) &&
    (!group || frame.scale.every(value => value === frame.scale[0])))
}

export function captureFrame(node, time) {
  const frames = node.userData.editor.frames ?? []
  if (!Number.isFinite(time) || time < 0 || time > maxFrameTime || (frames.length >= 120 && !frames.some(f => f.time === time))) {
    throw new Error('Допустимо до 120 кадров на объект. Время от 0 до 60 секунд.')
  }
  const frame = { time, position: node.position.toArray(), rotation: node.rotation.toArray().slice(0, 3), scale: node.scale.toArray() }
  if (!validFrames([frame], node.userData.editor.kind === 'group')) throw new Error('Для кадра нужен положительный масштаб.')
  node.userData.editor.frames = [...frames.filter(entry => entry.time !== time), frame].sort((a, b) => a.time - b.time)
}

export function buildClip(root) {
  const tracks = []
  const quaternion = new Quaternion()
  const euler = new Euler()
  root.traverse(node => {
    const frames = node.userData.editor?.frames
    if (!frames || frames.length < 2) return
    const times = frames.map(frame => frame.time)
    tracks.push(
      new VectorKeyframeTrack(node.uuid + '.position', times, frames.flatMap(frame => frame.position)),
      new QuaternionKeyframeTrack(node.uuid + '.quaternion', times, frames.flatMap(frame =>
        quaternion.setFromEuler(euler.set(...frame.rotation)).toArray())),
      new VectorKeyframeTrack(node.uuid + '.scale', times, frames.flatMap(frame => frame.scale)),
    )
  })
  return tracks.length ? new AnimationClip('Ключевые кадры', -1, tracks) : null
}

export function playback(root) {
  const clip = root.animations[0]
  if (!clip) return null
  const mixer = new AnimationMixer(root)
  mixer.clipAction(clip).play()
  return {
    duration: clip.duration,
    update: delta => mixer.update(delta),
    seek: seconds => mixer.setTime(seconds),
    dispose() { mixer.stopAllAction(); mixer.uncacheRoot(root) },
  }
}
