import * as THREE from 'three'
import { playback } from './animation.js'
import { android, startAndroidAR } from './android-runtime.js'

export async function supportsWebXR() {
  if (!window.isSecureContext || !navigator.xr) return false
  return navigator.xr.isSessionSupported('immersive-ar').catch(() => false)
}

export function supportsQuickLook() {
  return document.createElement('a').relList.supports('ar')
}

export function createAR(renderer, overlay, hint, { exit, move, manual, up, down, target, animate, record, route, onRoute, onEnd }) {
  const scene = new THREE.Scene()
  const pivot = new THREE.Group()
  scene.add(pivot, new THREE.HemisphereLight(0xe8f6ff, 0xb0a695, 2))
  const light = new THREE.DirectionalLight(0xfff2d6, 2)
  light.position.set(1, 3, 2)
  scene.add(light)
  const ring = new THREE.Mesh(new THREE.RingGeometry(.055, .065, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#c1f3a6', side: THREE.DoubleSide, depthTest: false }))
  ring.renderOrder = 10
  scene.add(ring)
  const poseMatrix = new THREE.Matrix4()
  const normal = new THREE.Vector3()
  const stablePoint = new THREE.Vector3()
  const anchoredPoint = new THREE.Vector3()
  const estimate = new THREE.Vector3()
  let session, source, model, player, anchor, lastHit
  let placed = false, scanning = true, autoPlace = true, stableSince = null, playing = true, previousTime
  let points = [], recording = false, routeTime = null, placementVersion = 0
  let canEstimate = false, adjustable = false, adjustingFrame = null
  const setHint = text => { if (hint.textContent !== text) hint.textContent = text }

  function end(event) {
    const completed = points
    points = []
    recording = false
    routeTime = null
    placementVersion++
    source = lastHit = null
    anchor?.delete()
    anchor = null
    player?.dispose()
    player = null
    model?.removeFromParent()
    model = session = null
    ring.visible = false
    overlay.hidden = true
    previousTime = undefined
    autoPlace = playing = scanning = true
    placed = false
    stableSince = null
    canEstimate = adjustable = false
    adjustingFrame = null
    move.hidden = animate.hidden = record.hidden = route.hidden = manual.hidden = up.hidden = down.hidden = target.hidden = true
    animate.textContent = 'Пауза'
    route.textContent = 'Смотреть маршрут'
    onEnd?.(event?.detail)
    if (completed.length >= 2) {
      onRoute(completed.map(point => point.clone().sub(completed[0]).toArray()))
    }
  }

  function place(approximate = false) {
    if (!model || !scanning || !(approximate ? canEstimate : ring.visible)) return
    const hit = approximate ? null : lastHit
    const activeSession = session
    pivot.position.copy(approximate ? estimate : ring.position)
    pivot.visible = true
    placed = true
    scanning = autoPlace = false
    ring.visible = false
    move.hidden = record.hidden = false
    manual.hidden = target.hidden = true
    adjustable = approximate
    up.hidden = down.hidden = !adjustable
    animate.hidden = !player
    route.hidden = points.length < 2
    const wasRecording = recording
    adjustingFrame = null
    if (recording) {
      adjustingFrame = pivot.position.clone()
      points.push(adjustingFrame)
      route.hidden = false
      recording = false
    }
    setHint(wasRecording ? 'Кадр записан. Можно добавить следующий или посмотреть маршрут.'
      : approximate ? 'Модель установлена вручную. Подстройте высоту кнопками «Выше» и «Ниже».'
        : 'Модель установлена. Обойдите её или выберите «Переставить модель».')
    const version = ++placementVersion
    if (hit?.createAnchor) {
      try {
        hit.createAnchor().then(value => {
          if (session !== activeSession || version !== placementVersion || scanning || routeTime !== null) value.delete()
          else { anchor?.delete(); anchor = value }
        }).catch(() => {})
      } catch { /* World-space placement still works without an anchor. */ }
    }
  }

  for (const button of [exit, move, manual, up, down, animate, record, route]) button.addEventListener('beforexrselect', event => event.preventDefault())
  if (android) overlay.addEventListener('click', event => {
    if (!event.target.closest('button, a')) place()
  })
  exit.onclick = () => session?.end().catch(() => {})
  manual.onclick = () => place(true)
  function adjustHeight(offset) {
    if (!adjustable || scanning || routeTime !== null) return
    pivot.position.y += offset
    if (adjustingFrame) adjustingFrame.y += offset
  }
  up.onclick = () => adjustHeight(.05)
  down.onclick = () => adjustHeight(-.05)
  move.onclick = () => {
    stopRoute()
    anchor?.delete()
    anchor = null
    scanning = true
    autoPlace = false
    stableSince = null
    move.hidden = record.hidden = route.hidden = up.hidden = down.hidden = true
    setHint('Наведите камеру на новую точку и коснитесь экрана')
  }
  function stopRoute() {
    routeTime = null
    route.textContent = 'Смотреть маршрут'
  }

  record.onclick = () => {
    if (points.length >= 60) { setHint('На маршруте уже 60 кадров'); return }
    stopRoute()
    if (!points.length) points.push(pivot.position.clone())
    anchor?.delete()
    anchor = null
    recording = scanning = true
    autoPlace = false
    stableSince = null
    move.hidden = record.hidden = route.hidden = up.hidden = down.hidden = true
    setHint('Наведите камеру на следующую точку и коснитесь экрана')
  }

  route.onclick = () => {
    if (routeTime !== null) { stopRoute(); up.hidden = down.hidden = !adjustable; return }
    up.hidden = down.hidden = true
    anchor?.delete()
    anchor = null
    routeTime = 0
    route.textContent = 'Остановить маршрут'
  }

  animate.onclick = () => {
    playing = !playing
    animate.textContent = playing ? 'Пауза' : 'Продолжить'
  }

  return {
    get active() { return Boolean(session) },
    async start(root) {
      overlay.hidden = false
      setHint('Медленно наведите камеру на пол или стол')
      try {
        const requested = android ? await startAndroidAR() : await navigator.xr.requestSession('immersive-ar', {
          optionalFeatures: ['hit-test', 'dom-overlay', 'anchors'],
          domOverlay: { root: overlay },
        })
        session = requested
        requested.addEventListener('end', end, { once: true })
        requested.addEventListener('select', () => place())
        model = root
        player = playback(root)
        pivot.visible = false
        pivot.add(model)
        if (android) return
        renderer.xr.setReferenceSpaceType('local')
        await renderer.xr.setSession(requested)
        if (session !== requested) return
        const space = await requested.requestReferenceSpace('viewer')
        if (requested.requestHitTestSource) {
          const hitSource = await requested.requestHitTestSource({ space, entityTypes: ['plane', 'point'] }).catch(() => null)
          if (session === requested) source = hitSource
        }
      } catch (error) {
        if (session) await session.end().catch(() => {})
        end()
        throw error
      }
    },
    render(camera, frame, time) {
      ring.visible = false
      lastHit = null
      const nativeFrame = android && session?.frame
      const reference = android ? null : renderer.xr.getReferenceSpace()
      if (nativeFrame?.pose) {
        camera.matrixAutoUpdate = false
        camera.matrix.fromArray(nativeFrame.pose)
        camera.matrixWorldNeedsUpdate = true
        camera.projectionMatrix.fromArray(nativeFrame.projection)
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
        if (scanning && nativeFrame.hit) {
          ring.position.fromArray(nativeFrame.hit)
          const point = ring.position.clone()
          lastHit = { createAnchor: () => session.createAnchor(point) }
          ring.visible = true
        }
      }
      if (frame && source && reference && scanning) {
        for (const result of frame.getHitTestResults(source)) {
          const pose = result.getPose(reference)
          if (!pose) continue
          poseMatrix.fromArray(pose.transform.matrix)
          normal.setFromMatrixColumn(poseMatrix, 1)
          if (Math.abs(normal.y) < .64) continue
          ring.position.setFromMatrixPosition(poseMatrix)
          ring.visible = true
          lastHit = result
          break
        }
      }
      if (scanning) {
        const viewer = android ? nativeFrame?.pose : frame && reference && frame.getViewerPose(reference)?.transform.matrix
        canEstimate = Boolean(viewer)
        if (viewer) estimate.set(0, 0, -.9).applyMatrix4(poseMatrix.fromArray(viewer))
        target.hidden = !canEstimate || ring.visible
        manual.hidden = !canEstimate || ring.visible
        if (!ring.visible) stableSince = null
        else if (stableSince === null || stablePoint.distanceTo(ring.position) > .08) {
          stableSince = time
          stablePoint.copy(ring.position)
        }
        setHint(ring.visible ? 'Поверхность найдена. Коснитесь экрана, чтобы поставить модель.'
          : canEstimate ? 'Наведите камеру на пол или стол. Для ручной установки наведите кружок на нужную точку.'
            : 'Медленно проведите камерой над полом или столом')
        if (autoPlace && stableSince !== null && time - stableSince >= 240) place()
      }
      if (frame && reference && anchor) {
        const pose = frame.getPose(anchor.anchorSpace, reference)
        if (pose) pivot.position.copy(anchoredPoint.setFromMatrixPosition(poseMatrix.fromArray(pose.transform.matrix)))
      }
      if (nativeFrame?.anchor && anchor?.key === nativeFrame.anchor[0]) pivot.position.fromArray(nativeFrame.anchor, 1)
      if (android && !nativeFrame?.pose) {
        renderer.setClearAlpha(0)
        renderer.clear()
        return
      }
      const step = previousTime === undefined ? 0 : Math.min(.08, Math.max(0, (time - previousTime) / 1000))
      if (placed && playing) player?.update(step)
      if (routeTime !== null) {
        const end = points.length - 1
        routeTime = (routeTime + step) % (end + .5)
        const segment = Math.min(end - 1, Math.floor(routeTime))
        pivot.position.lerpVectors(points[segment], points[segment + 1], Math.min(1, routeTime - segment))
      }
      previousTime = time
      renderer.render(scene, camera)
    },
  }
}
