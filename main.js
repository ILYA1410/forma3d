import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { projectedPanorama } from './panorama-projection.js'
import { panoramas } from './panoramas.js'
import { createAR, supportsQuickLook, supportsWebXR } from './ar.js'
import { android, writeAndroidFile } from './android-runtime.js'
import { captureFrame, playback } from './animation.js'
import { decodeLocalImage, extrudePhoto } from './photo.js'
import { brush, sculptGeometry } from './sculpt.js'
import { icon } from './icons.js'
import { getPalette, palettes, savePalette } from './appearance.js'
import { buildContourInput, contourGeometry, validContour } from './contour.js'
import { createExample, examples } from './examples.js'
import { finishes, patterns, prepareTextureImage, surfaceValues } from './surfaces.js'
import { applyNodeSurface, childNodes, copyRecord, createNode, describe, disposeNode, editableSurface, exportRoot,
  importModel, primitives, readProject, record, retainAssets, serialize } from './model.js'

const $ = id => document.getElementById(id)
const status = message => { $('status').textContent = message }
document.querySelectorAll('[data-icon]').forEach(element => element.insertAdjacentHTML('afterbegin', icon(element.dataset.icon)))
const exampleImages = import.meta.glob('./src/examples/*.webp', { eager: true, query: '?url', import: 'default' })

const initialPalette = getPalette()
document.documentElement.dataset.palette = initialPalette
$('close-dialog').onclick = () => $('dialog').close()

function dialog(title, text, wide = false) {
  $('dialog').classList.toggle('wide-dialog', wide)
  $('dialog-title').textContent = title
  const paragraph = document.createElement('p')
  paragraph.textContent = text
  const actions = document.createElement('div')
  actions.className = 'dialog-buttons'
  $('dialog-body').replaceChildren(paragraph, actions)
  if (!$('dialog').open) $('dialog').showModal()
  return actions
}

function action(container, label, onClick, primary = false) {
  const button = document.createElement('button')
  button.textContent = label
  button.className = primary ? 'primary' : 'outline'
  button.onclick = onClick
  container.append(button)
  return button
}

function start() {
  const viewport = $('viewport')
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.xr.enabled = true
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  viewport.append(renderer.domElement)
  const canvas = renderer.domElement
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#233238')
  scene.fog = new THREE.Fog('#233238', 2.5, 9)
  const content = new THREE.Group()
  scene.add(content)
  const gridVisibility = { value: 1 }
  const gridColor = new THREE.Color()
  const floorMaterial = new THREE.MeshStandardMaterial({ color: '#26383d', roughness: 1 })
  floorMaterial.onBeforeCompile = shader => {
    shader.uniforms.gridVisibility = gridVisibility
    shader.uniforms.gridColor = { value: gridColor }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 floorPosition;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloorPosition = (modelMatrix * vec4(position, 1.0)).xz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', [
        '#include <common>',
        'varying vec2 floorPosition;',
        'uniform float gridVisibility;',
        'uniform vec3 gridColor;',
        'float gridLine(vec2 cell) {',
        '  vec2 width = max(fwidth(cell), vec2(0.0001));',
        '  vec2 distance = abs(fract(cell + 0.5) - 0.5) / width;',
        '  float fade = 1.0 - smoothstep(0.18, 0.55, max(width.x, width.y));',
        '  return (1.0 - smoothstep(0.05, 1.0, min(distance.x, distance.y))) * fade;',
        '}',
      ].join('\n'))
      .replace('#include <color_fragment>', [
        '#include <color_fragment>',
        'float gridStrength = max(gridLine(floorPosition * 10.0) * 0.22, gridLine(floorPosition * 2.0) * 0.40);',
        'diffuseColor.rgb = mix(diffuseColor.rgb, gridColor, gridStrength * gridVisibility);',
      ].join('\n'))
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(28, 28), floorMaterial)
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -.004
  floor.receiveShadow = true
  scene.add(floor)
  const hemisphere = new THREE.HemisphereLight(0xf0fff9, 0xaeb9c1, 1.75)
  const sun = new THREE.DirectionalLight(0xffedce, 2.1)
  sun.position.set(-1.4, 2.7, 1.8)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -1.5, right: 1.5, top: 1.5, bottom: -1.5, near: .1, far: 7 })
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.bias = -.00012
  sun.shadow.normalBias = .006
  const fill = new THREE.DirectionalLight(0xc5e7fe, .75)
  fill.position.set(1, 1, -2)
  scene.add(hemisphere, sun, fill)
  const perspective = new THREE.PerspectiveCamera(38, 1, .008, 180)
  const orthographic = new THREE.OrthographicCamera(-1, 1, 1, -1, .001, 180)
  const directions = {
    top: new THREE.Vector3(0, 1, 0),
    front: new THREE.Vector3(0, 0, 1),
    right: new THREE.Vector3(1, 0, 0),
  }
  let camera = perspective
  let aspect = 1, orthoRadius = .5
  const xrCamera = new THREE.PerspectiveCamera(38, 1, .008, 80)
  const orbit = new OrbitControls(camera, canvas)
  orbit.enableDamping = true
  orbit.dampingFactor = .16
  orbit.minDistance = .06
  orbit.maxDistance = 120
  orbit.maxPolarAngle = Math.PI / 2
  const transform = new TransformControls(camera, canvas)
  transform.setSize(.83)
  scene.add(transform)
  const highlights = new THREE.Group()
  const highlightMaterial = new THREE.LineBasicMaterial({ color: '#d8ffaf', transparent: true, opacity: .8 })
  const outlineGeometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1))
  scene.add(highlights)
  const ar = createAR(renderer, $('xr-overlay'), $('xr-hint'), {
    exit: $('xr-exit'), manual: $('xr-manual'), up: $('xr-up'), down: $('xr-down'), target: $('xr-target'), move: $('xr-move'), animate: $('xr-animate'),
    record: $('xr-record'), route: $('xr-route'), onRoute: saveARoute,
    onEnd: message => queueMicrotask(() => {
      resize()
      updatePanel()
      if (message) dialog('Камера закрыта', message)
    }),
  })
  const notes = new THREE.Group()
  notes.name = 'Аннотации'
  scene.add(notes)
  const plainBackground = scene.background
  const plainFog = scene.fog
  let annotations = [], preview, editMode = 'object'
  let gesture

  let title, saved, current, undoStack = [], redoStack = []
  let selected = [], expanded = new Set()
  let mode = 'translate', busy = false, renderPending = true
  let scaleStart, pointer, transformedPointer = false

  function requestRender() { renderPending = true }
  orbit.addEventListener('change', requestRender)
  transform.addEventListener('change', requestRender)
  function updateProjection() {
    perspective.aspect = aspect
    orthographic.left = -orthoRadius * aspect
    orthographic.right = orthoRadius * aspect
    orthographic.top = orthoRadius
    orthographic.bottom = -orthoRadius
    camera.updateProjectionMatrix()
  }

  function applyPalette(key) {
    const palette = palettes[key]
    document.documentElement.dataset.palette = key
    plainBackground.set(palette.scene)
    plainFog.color.set(palette.scene)
    floorMaterial.color.set(palette.floor)
    gridColor.set(palette.lines)
    highlightMaterial.color.set(palette.highlight)
    $('palette').title = 'Цветовая палитра · ' + palette.label
    document.querySelector('meta[name="theme-color"]').content =
      getComputedStyle(document.documentElement).getPropertyValue('--chrome').trim()
    requestRender()
  }

  $('palette').onclick = () => {
    const actions = dialog('Цветовая палитра', 'Выберите оформление редактора. Цвета деталей сохранятся.')
    for (const [key, palette] of Object.entries(palettes)) {
      const button = action(actions, palette.label, () => {
        applyPalette(key)
        savePalette(key)
        $('dialog').close()
      })
      const swatch = document.createElement('span')
      swatch.className = 'swatch'
      swatch.style.background = palette.swatch
      button.prepend(swatch)
      button.setAttribute('aria-pressed', String(document.documentElement.dataset.palette === key))
    }
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = viewport
    if (!width || !height || renderer.xr.isPresenting) return
    aspect = width / height
    updateProjection()
    renderer.setSize(width, height, false)
    requestRender()
  }
  resize()
  new ResizeObserver(resize).observe(viewport)
  renderer.setAnimationLoop((time, frame) => {
    if (ar.active) {
      ar.render(xrCamera, frame, time)
      return
    }
    const changed = orbit.update()
    if (preview) {
      const step = preview.last === undefined ? 0 : Math.min(.08, Math.max(0, (time - preview.last) / 1000))
      preview.last = time
      preview.time += step
      preview.player.update(step)
      $('key-progress').value = (preview.time % preview.player.duration).toFixed(1) + ' с'
    }
    if (renderPending || changed || preview) {
      renderPending = false
      renderer.render(scene, camera)
    }
  })


  function snapshot() { return { title, nodes: childNodes(content).map(describe), annotations } }
  function hash(state) { return JSON.stringify(state) }
  function dirty() { return hash(current) !== saved }
  function releaseUnusedAssets() { retainAssets([current, ...undoStack, ...redoStack]) }

  function commit(message) {
    stopPreview()
    const next = snapshot()
    if (hash(next) !== hash(current)) {
      undoStack.push(current)
      if (undoStack.length > 40) undoStack.shift()
      current = next
      redoStack = []
      releaseUnusedAssets()
    }
    syncPanoramaGround()
    updatePanel()
    requestRender()
    if (message) status(message)
  }

  function hydrate(state, selectionIds = [], keepExpanded = false) {
    stopPreview()
    const replacement = state.nodes.map(createNode)
    transform.detach()
    childNodes(content).forEach(node => { node.removeFromParent(); disposeNode(node) })
    replacement.forEach(node => content.add(node))
    title = state.title
    annotations = state.annotations ?? []
    refreshNotes()
    if (!keepExpanded) expanded = new Set()
    const lookup = new Map()
    content.traverse(node => {
      const data = node.userData.editor
      if (data) lookup.set(data.id, node)
    })
    select(selectionIds.map(id => lookup.get(id)).filter(Boolean))
    syncPanoramaGround()
  }

  function load(state, showExample = false) {
    hydrate(state, showExample ? [state.nodes[0].id] : [])
    undoStack = []
    redoStack = []
    current = snapshot()
    saved = hash(current)
    releaseUnusedAssets()
    frameObjects(content, true)
    updatePanel()
    status(showExample ? 'Открыт учебный пример' : 'Проект открыт')
  }

  function historyStep(from, to, message) {
    if (busy || transform.dragging || !from.length) return
    const next = from.pop()
    to.push(current)
    current = next
    hydrate(next, selected.map(node => node.userData.editor.id), true)
    updatePanel()
    status(message)
  }

  function saveARoute(positions) {
    const parts = childNodes(content)
    if (!parts.length) return
    const group = createNode(record('group', 'Движение из AR', {
      children: [],
      frames: positions.map((position, time) => ({ time, position, rotation: [0, 0, 0], scale: [1, 1, 1] })),
    }))
    content.add(group)
    parts.forEach(part => group.add(part))
    select([group])
    if (mobileLayout.matches) setMobilePanel('timeline')
    else $('timeline').open = true
    commit('Маршрут из AR записан')
  }

  function updateTimeline() {
    const key = selected.length === 1 ? selected[0] : null
    const frames = key?.userData.editor.frames ?? []
    const list = $('key-frames')
    const previous = list.value
    list.replaceChildren(new Option(frames.length ? 'Выбрать' : 'Кадров нет', ''))
    frames.forEach(frame => list.add(new Option(frame.time + ' с', frame.time)))
    list.value = frames.some(frame => String(frame.time) === previous) ? previous : ''
    $('key-add').disabled = !key || Boolean(preview)
    $('key-remove').disabled = list.value === '' || Boolean(preview)
    list.disabled = !frames.length || Boolean(preview)
    let animated = false
    content.traverse(node => { if (node.visible && node.userData.editor?.frames?.length >= 2) animated = true })
    $('key-play').disabled = !preview && !animated
  }

  function stopPreview() {
    if (!preview) return
    preview.player.dispose()
    preview.root.removeFromParent()
    preview = null
    content.visible = highlights.visible = true
    updateTransform()
    $('key-play').textContent = 'Пуск'
    $('key-progress').value = ''
    updateTimeline()
    requestRender()
  }

  $('key-play').onclick = () => {
    if (preview) { stopPreview(); return }
    const root = exportRoot(content)
    const player = playback(root)
    if (!player) return
    preview = { root, player, time: 0 }
    player.seek(0)
    content.visible = highlights.visible = false
    scene.add(root)
    updateTransform()
    $('key-play').textContent = 'Стоп'
    updateTimeline()
    requestRender()
  }

  $('key-add').onclick = () => {
    const node = selected[0]
    if (!node || selected.length !== 1) return
    try {
      const time = Math.round($('frame-time').valueAsNumber * 1000) / 1000
      captureFrame(node, time)
      commit('Записан кадр на ' + time + ' с')
      $('key-frames').value = String(time)
      $('key-remove').disabled = false
      $('frame-time').value = Math.min(60, time + 1)
    } catch (error) { status(error.message) }
  }

  $('key-frames').onchange = () => {
    const node = selected[0]
    const time = $('key-frames').value
    const frame = node?.userData.editor.frames?.find(entry => String(entry.time) === time)
    if (!frame) { updateTimeline(); return }
    $('frame-time').value = frame.time
    node.position.fromArray(frame.position)
    node.rotation.set(...frame.rotation)
    node.scale.fromArray(frame.scale)
    commit('Кадр ' + frame.time + ' с открыт для редактирования')
  }

  $('key-remove').onclick = () => {
    const node = selected[0]
    if (!node || $('key-frames').value === '') return
    const frames = node.userData.editor.frames.filter(entry => String(entry.time) !== $('key-frames').value)
    node.userData.editor.frames = frames.length ? frames : undefined
    commit('Кадр удалён')
  }

  function addNoteLine(stroke) {
    const geometry = new THREE.BufferGeometry().setFromPoints(stroke.points.map(point => new THREE.Vector3().fromArray(point)))
    const material = new THREE.LineBasicMaterial({ color: stroke.color, depthTest: false })
    const line = new THREE.Line(geometry, material)
    line.renderOrder = 20
    notes.add(line)
    return line
  }

  function refreshNotes() {
    for (const line of [...notes.children]) {
      line.geometry.dispose()
      line.material.dispose()
      line.removeFromParent()
    }
    annotations.forEach(addNoteLine)
  }

  $('clear-notes').onclick = () => {
    annotations = []
    refreshNotes()
    commit('Аннотации удалены')
  }

  $('edit-mode').onchange = () => {
    stopPreview()
    editMode = $('edit-mode').value
    $('brush-controls').hidden = editMode !== 'sculpt'
    $('note-controls').hidden = editMode !== 'notes'
    $('tools').hidden = editMode !== 'object'
    canvas.style.cursor = editMode === 'object' ? '' : 'crosshair'
    updateTransform()
    requestRender()
  }

  const mobileLayout = window.matchMedia('(max-width: 900px)')
  const workspace = document.querySelector('.workspace')
  const panelButtons = document.querySelectorAll('.mobile-panels button')
  let desktopTimelineOpen = false
  function setMobilePanel(panel) {
    workspace.dataset.panel = panel
    $('timeline').open = mobileLayout.matches ? panel === 'timeline' : desktopTimelineOpen
    for (const toggle of panelButtons) {
      toggle.setAttribute('aria-expanded', String(toggle.dataset.panel === panel))
    }
  }
  $('timeline').addEventListener('toggle', () => {
    if (!mobileLayout.matches) desktopTimelineOpen = $('timeline').open
  })
  mobileLayout.addEventListener('change', () => setMobilePanel(''))
  for (const button of panelButtons) {
    button.onclick = () => setMobilePanel(workspace.dataset.panel === button.dataset.panel ? '' : button.dataset.panel)
  }
  if (android) globalThis.FormaNativeCallbacks.backAction = () => {
    if (busy) return 'handled'
    if ($('dialog').open) { $('dialog').close(); return 'handled' }
    if (workspace.dataset.panel) { setMobilePanel(''); return 'handled' }
    return dirty() ? 'confirm' : 'exit'
  }

  const environment = $('environment')
  for (const { id, name } of panoramas) environment.add(new Option(name, id))
  const groundPlane = floor.geometry
  const stageDisk = new THREE.CircleGeometry(1, 64)
  const groundShadow = new THREE.ShadowMaterial({ opacity: .27, depthWrite: false })
  let skybox, activePanorama, panoramaRequest = 0
  let sceneGrid = true, panoramaGrid = false

  function syncPanoramaGround() {
    if (!skybox) return
    const box = boundsOf(content)
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    skybox.material.uniforms.panoramaOrigin.value.set(center.x, activePanorama.height - .012, center.z)
    floor.scale.setScalar(Math.max(.44, Math.hypot(size.x, size.z) * .68))
    floor.position.set(center.x, -.004, center.z)
  }

  function syncGroundMaterial() {
    const showGrid = activePanorama ? panoramaGrid : sceneGrid
    gridVisibility.value = Number(showGrid)
    floor.material = activePanorama && !showGrid && !activePanorama.platform ? groundShadow : floorMaterial
    $('grid').setAttribute('aria-pressed', String(showGrid))
  }

  function clearPanorama() {
    if (!skybox) return
    skybox.removeFromParent()
    skybox.material.uniforms.panorama.value.dispose()
    skybox.material.dispose()
    skybox.geometry.dispose()
    skybox = null
    activePanorama = null
    scene.fog = plainFog
    floor.geometry = groundPlane
    floor.scale.setScalar(1)
    floor.position.set(0, -.004, 0)
    delete viewport.dataset.environment
    $('environment-attribution').hidden = true
    syncGroundMaterial()
    requestRender()
  }

  environment.onchange = async () => {
    const request = ++panoramaRequest
    const choice = panoramas.find(entry => entry.id === environment.value)
    if (!choice) {
      clearPanorama()
      status('Открыта обычная сцена')
      return
    }
    status('Загружается панорама…')
    try {
      const texture = await new THREE.TextureLoader().loadAsync(choice.texture)
      if (request !== panoramaRequest) { texture.dispose(); return }
      const nextSkybox = projectedPanorama(texture, choice)
      const firstPanorama = !skybox
      clearPanorama()
      activePanorama = choice
      viewport.dataset.environment = choice.id
      skybox = nextSkybox
      scene.add(skybox)
      scene.fog = null
      floor.geometry = stageDisk
      syncPanoramaGround()
      syncGroundMaterial()
      const credit = $('environment-credit')
      credit.href = choice.source
      credit.textContent = choice.author + (choice.retouched ? ' · Ретушь' : '')
      const license = $('panorama-license')
      license.hidden = !choice.license
      if (choice.license) license.href = choice.license
      $('environment-attribution').hidden = false
      if (firstPanorama && $('view').value === 'perspective') {
        $('view').value = 'low'
        changeView(content)
      } else requestRender()
      status('Открыта панорама «' + choice.name + '»')
    } catch {
      if (request !== panoramaRequest) return
      environment.value = activePanorama?.id ?? ''
      status('Панораму не удалось загрузить')
    }
  }

  function setMode(value) {
    mode = value
    transform.setMode(mode)
    $('tools').querySelectorAll('button').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.mode === value))
    })
    requestRender()
  }

  function select(nodes) {
    selected = nodes
    updateTransform()
    updatePanel()
    requestRender()
  }

  function visibleInScene(node) {
    for (let object = node; object && object !== content; object = object.parent) {
      if (!object.visible) return false
    }
    return true
  }

  function hasVisibleModel() {
    let hasMesh = false
    content.traverseVisible(node => { if (node.isMesh) hasMesh = true })
    return hasMesh
  }

  function updateTransform() {
    if (!preview && editMode === 'object' && selected.length === 1 && visibleInScene(selected[0])) transform.attach(selected[0])
    else transform.detach()
  }

  function choose(node, multiple) {
    if (!node) { if (!multiple) select([]); return }
    if (!multiple) { select([node]); return }
    if (selected.includes(node)) {
      select(selected.filter(item => item !== node))
      return
    }
    if (selected.length && selected[0].parent !== node.parent) {
      status('Для группы выберите детали на одном уровне списка')
      return
    }
    select([...selected, node])
  }

  function boundsOf(object) {
    const box = new THREE.Box3()
    if (!visibleInScene(object)) return box
    const transformed = new THREE.Box3()
    object.updateWorldMatrix(true, true)
    object.traverseVisible(node => {
      if (!node.geometry) return
      if (!node.geometry.boundingBox) node.geometry.computeBoundingBox()
      box.union(transformed.copy(node.geometry.boundingBox).applyMatrix4(node.matrixWorld))
    })
    return box
  }
  function frameObjects(object, resetDirection = false) {
    const box = boundsOf(object)
    const center = box.isEmpty() ? new THREE.Vector3(0, .12, 0) : box.getCenter(new THREE.Vector3())
    const radius = box.isEmpty() ? .25 : box.getSize(new THREE.Vector3()).length() / 2
    const view = $('view').value
    if (camera === orthographic) {
      orthoRadius = Math.max(.09, radius * 1.13 / Math.min(1, aspect))
      camera.zoom = 1
      camera.far = Math.max(180, radius * 5)
      updateProjection()
      orbit.target.copy(center)
      const direction = directions[view]
      camera.position.copy(center).addScaledVector(direction, Math.max(2, radius * 2))
      if (view === 'top') camera.position.z += Math.max(2, radius * 2) * 1e-6
      orbit.update()
      requestRender()
      return
    }
    const useCurrent = !resetDirection && camera.position.distanceTo(orbit.target) > .01
    const direction = useCurrent ? camera.position.clone().sub(orbit.target).normalize()
      : new THREE.Vector3(1.15, view === 'low' ? .14 : .89, 1.56).normalize()
    const halfVertical = THREE.MathUtils.degToRad(camera.fov / 2)
    const halfHorizontal = Math.atan(Math.tan(halfVertical) * camera.aspect)
    const distance = Math.max(.22, radius / Math.sin(Math.min(halfVertical, halfHorizontal)) * 1.1)
    orbit.maxDistance = Math.max(120, distance * 2)
    camera.far = Math.max(180, distance * 3)
    camera.updateProjectionMatrix()
    camera.position.copy(center).addScaledVector(direction, distance)
    orbit.target.copy(center)
    orbit.update()
    requestRender()
  }

  function changeView(object = selected.length === 1 && visibleInScene(selected[0]) ? selected[0] : content) {
    camera = directions[$('view').value] ? orthographic : perspective
    orbit.object = camera
    orbit.enableRotate = camera === perspective
    transform.camera = camera
    resize()
    frameObjects(object, true)
  }

  function renderHighlights() {
    highlights.clear()
    for (const node of selected) {
      const box = boundsOf(node)
      if (box.isEmpty()) continue
      const border = new THREE.LineSegments(outlineGeometry, highlightMaterial)
      box.getCenter(border.position)
      box.getSize(border.scale).addScalar(.007)
      highlights.add(border)
    }
    requestRender()
  }

  function updatePanel() {
    updateTimeline()
    $('project-title').textContent = title
    $('empty-view').hidden = content.children.length > 0
    $('undo').disabled = !undoStack.length || busy
    $('redo').disabled = !redoStack.length || busy
    const hasModel = hasVisibleModel()
    $('export').disabled = !hasModel || busy
    $('ar').disabled = !hasModel || busy || ar.active
    $('visibility').disabled = selected.length === 0
    $('ground').disabled = !selected.some(visibleInScene)
    $('align').disabled = selected.filter(visibleInScene).length < 2
    $('group').disabled = selected.length < 2
    $('ungroup').disabled = selected.length !== 1 || selected[0].userData.editor.kind !== 'group'
    $('duplicate').disabled = selected.length === 0
    $('delete').disabled = selected.length === 0
    const focusedRow = document.activeElement?.dataset.rowId
    const focusedToggle = document.activeElement?.classList.contains('object-toggle')
    let focusTarget, count = 0
    const fragment = document.createDocumentFragment()
    const rowFor = (node, depth, visible) => {
      count++
      const data = node.userData.editor
      const isGroup = data.kind === 'group'
      if (visible) {
        const row = document.createElement('div')
        row.className = 'object-row'
        row.dataset.hidden = String(!visibleInScene(node))
        row.style.setProperty('--depth', depth)
        if (isGroup) {
          const toggle = document.createElement('button')
          toggle.className = 'object-toggle'
          toggle.dataset.rowId = data.id
          toggle.setAttribute('aria-label', 'Содержимое группы «' + node.name + '»')
          toggle.setAttribute('aria-expanded', String(expanded.has(data.id)))
          toggle.innerHTML = icon('chevron')
          toggle.onclick = () => {
            if (expanded.has(data.id)) expanded.delete(data.id)
            else expanded.add(data.id)
            updatePanel()
          }
          if (focusedToggle && focusedRow === data.id) focusTarget = toggle
          row.append(toggle)
        }
        const button = document.createElement('button')
        button.dataset.rowId = data.id
        button.className = 'object-select'
        button.title = node.name
        button.setAttribute('aria-pressed', String(selected.includes(node)))
        if (data.color) button.style.setProperty('--object-color', data.color)
        button.innerHTML = icon(data.kind) + '<span></span>'
        button.lastChild.textContent = node.name
        button.onclick = event => choose(node, multiple(event))
        if (!focusedToggle && focusedRow === data.id) focusTarget = button
        const visibility = document.createElement('button')
        visibility.className = 'object-visibility'
        visibility.title = (node.visible ? 'Скрыть «' : 'Показать «') + node.name + '»'
        visibility.setAttribute('aria-label', visibility.title)
        visibility.innerHTML = icon(node.visible ? 'eye' : 'eye-off')
        visibility.onclick = () => changeVisibility([node])
        row.append(button, visibility)
        fragment.append(row)
      }
      if (isGroup) childNodes(node).forEach(child => rowFor(child, depth + 1, visible && expanded.has(data.id)))
    }
    childNodes(content).forEach(node => rowFor(node, 0, true))
    $('count').textContent = count
    $('object-list').replaceChildren(fragment)
    focusTarget?.focus({ preventScroll: true })
    $('properties').hidden = selected.length !== 1
    $('selection-message').hidden = selected.length === 1
    $('selection-message').textContent = selected.length
      ? 'Выбрано объектов: ' + selected.length
      : 'Выберите объект в сцене или списке.'
    if (selected.length === 1) {
      const node = selected[0]
      const data = node.userData.editor
      $('object-name').value = node.name
      $('thickness-field').hidden = data.kind !== 'contour'
      $('thickness').disabled = Boolean(data.sculpt)
      if (data.kind === 'contour') $('thickness').value = Number((data.depth * 100).toFixed(4))
      $('surface-fields').hidden = !editableSurface(node)
      $('color-field').hidden = !data.color
      if (data.color) {
        $('color').value = data.color
        $('color-value').textContent = data.color.toUpperCase()
      }
      if (editableSurface(node)) {
        const surface = surfaceValues(data)
        for (const key of ['finish', 'pattern', 'repeat', 'roughness', 'metalness', 'opacity', 'glow']) $(key).value = surface[key]
        $('repeat').disabled = surface.pattern === 'plain' && !surface.image
        $('clear-texture').hidden = !surface.image
      }
      updateFields()
    }
    renderHighlights()
  }

  const axes = ['x', 'y', 'z']
  const fields = [
    { key: 'position', label: 'Положение · м', step: .01 },
    { key: 'rotation', label: 'Поворот · °', step: 1 },
    { key: 'scale', label: 'Масштаб', step: .05 },
  ]
  const inputs = new Map()
  for (const { key, label, step } of fields) {
    const heading = document.createElement('p')
    heading.className = 'vector-title'
    heading.textContent = label
    const vector = document.createElement('div')
    vector.className = 'vector'
    const entries = axes.map(axis => {
      const field = document.createElement('label')
      field.className = 'axis-input axis-' + axis
      const caption = document.createElement('span')
      caption.textContent = axis.toUpperCase()
      const input = document.createElement('input')
      input.type = 'number'
      input.step = step
      input.addEventListener('change', () => {
        const node = selected[0]
        const value = input.valueAsNumber
        if (!node || !Number.isFinite(value) || Math.abs(value) > 100000 || (key === 'scale' && Math.abs(value) < .001)) {
          updateFields()
          return
        }
        if (key === 'scale' && node.userData.editor.kind === 'group') node.scale.setScalar(Math.abs(value))
        else node[key][axis] = key === 'rotation' ? THREE.MathUtils.degToRad(value) : value
        commit()
      })
      field.append(caption, input)
      vector.append(field)
      return { input, field, caption }
    })
    inputs.set(key, { entries, heading })
    $('transform-fields').append(heading, vector)
  }

  function updateFields() {
    const node = selected[0]
    if (!node || selected.length !== 1) return
    const group = node.userData.editor.kind === 'group'
    for (const { key, label } of fields) {
      const uniform = group && key === 'scale'
      const { entries, heading } = inputs.get(key)
      heading.textContent = uniform ? 'Равномерный масштаб' : label
      entries.forEach(({ input, field, caption }, index) => {
        field.hidden = uniform && index > 0
        caption.textContent = uniform ? '×' : axes[index].toUpperCase()
        input.setAttribute('aria-label', uniform ? 'Равномерный масштаб группы' : label + ' ' + axes[index].toUpperCase())
        const value = node[key][axes[index]]
        input.value = Number((key === 'rotation' ? THREE.MathUtils.radToDeg(value) : value).toFixed(4))
      })
    }
  }

  function addPrimitive(kind, custom) {
    const { label, color, geometry } = custom || primitives[kind]
    const peers = childNodes(content)
    const names = new Set(peers.map(object => object.name))
    let name = label
    for (let index = 2; names.has(name); index++) name = label + ' ' + index
    geometry.computeBoundingBox()
    const position = [0, -geometry.boundingBox.min.y, 0]
    for (let slot = 0; slot <= peers.length; slot++) {
      const column = slot % 5
      position[0] = column === 0 ? 0 : Math.ceil(column / 2) * .25 * (column % 2 ? 1 : -1)
      position[2] = Math.floor(slot / 5) * .25
      if (!peers.some(node => Math.hypot(node.position.x - position[0], node.position.z - position[2]) < .13)) break
    }
    const node = createNode(record(kind, name, { color, position, points: custom?.points, depth: custom?.depth }))
    content.add(node)
    select([node])
    if (peers.length === 0) frameObjects(node)
    commit('Добавлен объект «' + name + '»')
  }

  function changeVisibility(nodes = selected) {
    if (!nodes.length) return
    const show = nodes.every(node => !node.visible)
    nodes.forEach(node => { node.visible = show })
    updateTransform()
    commit(show ? 'Детали показаны' : 'Детали скрыты')
  }

  function dropOnFloor() {
    for (const node of selected) {
      const box = boundsOf(node)
      if (box.isEmpty()) continue
      const position = node.getWorldPosition(new THREE.Vector3())
      position.y -= box.min.y
      node.position.copy(node.parent.worldToLocal(position))
    }
    commit('Детали опущены на пол')
  }

  function align(axis) {
    const nodes = selected.filter(visibleInScene)
    if (nodes.length < 2) return
    const target = boundsOf(nodes[0]).getCenter(new THREE.Vector3())[axis]
    for (const node of nodes.slice(1)) {
      const center = boundsOf(node).getCenter(new THREE.Vector3())
      const position = node.getWorldPosition(new THREE.Vector3())
      position[axis] += target - center[axis]
      node.position.copy(node.parent.worldToLocal(position))
    }
    commit('Детали выровнены по оси ' + axis.toUpperCase())
  }

  function duplicate() {
    if (!selected.length) return
    const copies = selected.map(node => {
      const clone = createNode(copyRecord(describe(node)))
      clone.position.x += .08
      clone.position.z += .08
      node.parent.add(clone)
      return clone
    })
    select(copies)
    commit('Созданы копии')
  }

  function erase() {
    if (!selected.length) return
    let parent = selected[0].parent
    transform.detach()
    for (const node of selected) { node.removeFromParent(); disposeNode(node) }
    while (parent !== content && childNodes(parent).length === 0) {
      const emptyGroup = parent
      parent = emptyGroup.parent
      emptyGroup.removeFromParent()
    }
    select([])
    commit('Объекты удалены')
  }

  function groupObjects() {
    if (selected.length < 2) return
    const parent = selected[0].parent
    const center = new THREE.Vector3()
    selected.forEach(node => center.add(node.position))
    center.multiplyScalar(1 / selected.length)
    const group = createNode(record('group', 'Группа', { position: center.toArray(), children: [] }))
    parent.add(group)
    for (const node of selected) {
      node.position.sub(center)
      const data = node.userData.editor
      if (data.frames) data.frames = data.frames.map(frame => ({ ...frame, position: new THREE.Vector3().fromArray(frame.position).sub(center).toArray() }))
      group.add(node)
    }
    expanded.add(group.userData.editor.id)
    select([group])
    commit('Создана группа')
  }

  function ungroup() {
    const [group] = selected
    if (selected.length !== 1 || group.userData.editor.kind !== 'group') return
    if (group.userData.editor.frames?.length) {
      status('Удалите ключевые кадры группы перед разгруппировкой')
      return
    }
    const parent = group.parent
    const nodes = childNodes(group)
    for (const node of nodes) {
      node.position.multiplyScalar(group.scale.x).applyQuaternion(group.quaternion).add(group.position)
      node.quaternion.premultiply(group.quaternion)
      node.scale.multiplyScalar(group.scale.x)
      const data = node.userData.editor
      if (data.frames) data.frames = data.frames.map(frame => ({
        ...frame,
        position: new THREE.Vector3().fromArray(frame.position).multiplyScalar(group.scale.x).applyQuaternion(group.quaternion).add(group.position).toArray(),
        rotation: new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...frame.rotation)).premultiply(group.quaternion)).toArray().slice(0, 3),
        scale: frame.scale.map(value => value * group.scale.x),
      }))
      parent.add(node)
    }
    group.removeFromParent()
    select(nodes)
    commit('Детали разгруппированы')
  }

  function changeProject(title, proceed) {
    if (!dirty()) { proceed(); return }
    const actions = dialog(title, 'В проекте есть несохранённые изменения.')
    action(actions, 'Сохранить', async () => {
      if (await save()) { $('dialog').close(); proceed() }
    }, true)
    action(actions, 'Продолжить без сохранения', () => { $('dialog').close(); proceed() })
  }

  function download(blob, suffix) {
    const name = title.replace(/[\\/:*?"<>|]/g, '-') + suffix
    if (android) return writeAndroidFile(blob, name)
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = name
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
    return true
  }

  async function save() {
    if (busy) return false
    if (android) { busy = true; updatePanel() }
    try {
      const file = new Blob([serialize(snapshot())], { type: 'application/json' })
      if (file.size > 90 * 1024 * 1024) throw new Error('Размер проекта превышает 90 МБ.')
      const savedState = hash(current)
      if (!await download(file, '.forma.json')) { status('Сохранение отменено'); return false }
      saved = savedState
      status(android ? 'Файл проекта сохранён' : 'Файл проекта скачан')
      return true
    } catch (error) {
      status('Не удалось сохранить проект. ' + error.message)
      return false
    } finally {
      if (android) { busy = false; updatePanel() }
    }
  }

  async function fileAction(file, type) {
    if (!file || busy) return
    busy = true
    updatePanel()
    try {
      if (type === 'project') {
        status('Открываем проект…')
        load(await readProject(file))
      } else {
        status('Загружаем модель…')
        const node = createNode(await importModel(file))
        content.add(node)
        select([node])
        frameObjects(node)
        commit('Модель «' + node.name + '» импортирована')
      }
    } catch (error) {
      releaseUnusedAssets()
      dialog('Не удалось открыть файл', error instanceof SyntaxError ? 'Проверьте формат и содержимое файла.' : error.message)
      status('Открытая сцена сохранена')
    } finally {
      busy = false
      updatePanel()
    }
  }

  async function runExport(format, quickLook = false) {
    if (busy || !hasVisibleModel()) return
    stopPreview()
    busy = true
    updatePanel()
    dialog('Подготовка модели', 'Подготавливаем ' + format.toUpperCase() + '…')
    try {
      const root = exportRoot(content, format === 'usdz')
      let result, type
      if (format === 'obj' || format === 'stl') {
        const { exportMesh } = await import('./mesh-export.js')
        const file = await exportMesh(root, format)
        const written = await download(file, '.' + format)
        $('dialog').close()
        status(written ? 'Модель сохранена в ' + format.toUpperCase() : 'Сохранение отменено')
        return
      }
      if (format === 'usdz') {
        const { USDZExporter } = await import('three/addons/exporters/USDZExporter.js')
        const converted = new Map()
        root.traverse(node => {
          const material = node.material
          if (!node.isMesh || !material?.isMeshBasicMaterial) return
          if (!converted.has(material)) {
            const { color, map, side, alphaTest, transparent, opacity, vertexColors } = material
            converted.set(material, new THREE.MeshStandardMaterial({ color, map, side, alphaTest, transparent, opacity, vertexColors }))
          }
          node.material = converted.get(material)
        })
        try {
          result = await new USDZExporter().parseAsync(root, { maxTextureSize: 1024, quickLookCompatible: true })
        } finally {
          converted.forEach(material => material.dispose())
        }
        type = 'model/vnd.usdz+zip'
      } else {
        const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
        result = await new GLTFExporter().parseAsync(root, { binary: true, animations: root.animations })
        type = 'model/gltf-binary'
      }
      const blob = new Blob([result], { type })
      if (quickLook) {
        const actions = dialog('Модель готова к просмотру', 'Откройте модель и наведите камеру на свободную поверхность.')
        const link = document.createElement('a')
        const image = document.createElement('img')
        link.rel = 'ar'
        link.className = 'primary quick-look'
        link.href = URL.createObjectURL(blob)
        link.download = 'model.usdz'
        link.setAttribute('aria-label', 'Открыть в Quick Look')
        image.alt = ''
        image.src = canvas.toDataURL('image/png')
        link.append(image)
        actions.append(link)
        $('dialog').addEventListener('close', () => {
          setTimeout(() => URL.revokeObjectURL(link.href), 30000)
        }, { once: true })
      } else {
        const written = await download(blob, '.' + format)
        $('dialog').close()
        status(written ? 'Модель сохранена в ' + format.toUpperCase() : 'Сохранение отменено')
      }
    } catch (error) {
      dialog('Модель не экспортирована', error.message)
    } finally {
      busy = false
      updatePanel()
    }
  }

  const xrSupport = !android && supportsWebXR()
  $('ar').onclick = async () => {
    stopPreview()
    if (busy || ar.active || !hasVisibleModel()) return
    if (!android && supportsQuickLook()) {
      runExport('usdz', true)
      return
    }
    if (android || await xrSupport) {
      if (busy || ar.active || !hasVisibleModel()) return
      busy = true
      updatePanel()
      try {
        await ar.start(exportRoot(content, true))
      } catch (error) {
        const actions = dialog('AR не удалось запустить', android ? error.message
          : 'Проверьте разрешение на камеру и поддержку WebXR. Модель можно скачать.')
        action(actions, 'Скачать GLB', () => runExport('glb'))
      } finally {
        busy = false
        updatePanel()
      }
      return
    }
    const actions = dialog('Просмотр на телефоне', 'Сохраните проект и откройте его на телефоне в этом редакторе по HTTPS. Для Android нужен Chrome с ARCore. На iPhone и iPad откройте USDZ в Safari или в приложении «Файлы».')
    action(actions, 'Сохранить проект', save, true)
    action(actions, 'Скачать USDZ', () => runExport('usdz'))
  }

  $('object-name').onchange = event => {
    const node = selected[0]
    if (!node || selected.length !== 1) return
    node.name = event.target.value.trim().slice(0, 80) || node.name
    commit()
  }
  function changeSurface(change) {
    const node = selected[0]
    const data = node?.userData.editor
    if (selected.length !== 1 || !editableSurface(node)) return
    data.surface = change(surfaceValues(data))
    applyNodeSurface(node)
    commit()
  }

  for (const [id, choices] of [['finish', finishes], ['pattern', patterns]]) {
    Object.entries(choices).forEach(([key, value]) => $(id).add(new Option(value.label ?? value, key)))
  }
  $('finish').onchange = event => changeSurface(surface => ({
    ...surface, roughness: undefined, metalness: undefined,
    finish: event.target.value,
    pattern: surface.pattern,
    repeat: surface.repeat,
  }))
  $('pattern').onchange = event => changeSurface(surface => ({ ...surface, pattern: event.target.value, image: undefined }))
  for (const key of ['repeat', 'roughness', 'metalness', 'opacity', 'glow']) {
    $(key).onchange = event => {
      const value = event.target.valueAsNumber
      const valid = key === 'repeat' ? Number.isInteger(value) && value >= 1 && value <= 8 : value >= 0 && value <= 1
      if (valid) changeSurface(surface => ({ ...surface, [key]: value }))
      else updatePanel()
    }
  }
  $('reset-surface').onclick = () => changeSurface(() => undefined)
  $('color').onchange = event => {
    const node = selected[0]
    const data = node?.userData.editor
    if (!data?.color) return
    data.color = event.target.value
    node.children[0].material.color.set(data.color)
    commit()
  }
  for (const [kind, { label }] of Object.entries(primitives)) {
    const button = document.createElement('button')
    button.innerHTML = icon(kind) + label
    button.onclick = () => addPrimitive(kind)
    $('shapes').append(button)
  }
  $('tools').querySelectorAll('button').forEach(button => {
    button.onclick = () => setMode(button.dataset.mode)
  })
  $('view').onchange = () => changeView()
  $('axes').onchange = event => transform.setSpace(event.target.value)
  $('snap').onchange = event => {
    const enabled = event.target.checked
    transform.setTranslationSnap(enabled ? .01 : null)
    transform.setRotationSnap(enabled ? THREE.MathUtils.degToRad(15) : null)
    transform.setScaleSnap(enabled ? .1 : null)
  }
  $('visibility').onclick = () => changeVisibility()
  $('ground').onclick = dropOnFloor
  $('align').onclick = () => {
    const actions = dialog('Выровнять детали', 'Центры выбранных деталей совпадут по одной оси. Первая выбранная деталь останется на месте.')
    for (const axis of axes) action(actions, 'По ' + axis.toUpperCase(), () => { align(axis); $('dialog').close() })
  }
  $('upload-texture').onclick = () => $('texture-file').click()
  $('clear-texture').onclick = () => changeSurface(surface => ({ ...surface, image: undefined }))
  $('texture-file').onchange = async event => {
    const file = event.target.files[0]
    const node = selected[0]
    event.target.value = ''
    if (!file || !editableSurface(node)) return
    try {
      const image = await decodeLocalImage(file, 1024)
      const url = image.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png')
      await prepareTextureImage(url)
      if (selected.length === 1 && node === selected[0]) changeSurface(surface => ({ ...surface, image: url }))
      else releaseUnusedAssets()
    } catch (error) { status('Текстура не загружена. ' + error.message) }
  }

  $('photo').onclick = () => {
    const actions = dialog('Модель из PNG', 'Загрузите силуэт с прозрачным фоном. Редактор добавит толщину и сохранит рисунок с обеих сторон.')
    const file = document.createElement('input')
    file.type = 'file'
    file.accept = 'image/png,.png'
    file.setAttribute('aria-label', 'Файл PNG')
    const inputs = document.createElement('div')
    inputs.className = 'edit-controls'
    const sizeInput = (label, value, max) => {
      const row = document.createElement('label')
      const input = document.createElement('input')
      row.append(label, input)
      input.type = 'number'; input.min = '.5'; input.max = max; input.step = '.5'; input.value = value
      inputs.append(row)
      return input
    }
    const height = sizeInput('Высота, см', 20, 500)
    const depth = sizeInput('Толщина, см', 3, 100)
    const message = document.createElement('p')
    message.setAttribute('role', 'status')
    actions.before(file, inputs, message)
    const add = action(actions, 'Создать модель', async () => {
      const chosen = file.files[0]
      if (!chosen || !height.checkValidity() || !depth.checkValidity() || !height.value || !depth.value) {
        message.textContent = 'Выберите PNG и укажите высоту и толщину.'
        return
      }
      add.disabled = true
      message.textContent = 'Готовим объёмную модель…'
      const project = current
      try {
        const buffer = await extrudePhoto(chosen, height.valueAsNumber / 100, depth.valueAsNumber / 100)
        if (current !== project || !actions.isConnected || !$('dialog').open) return
        await fileAction(new File([buffer], chosen.name.replace(/\.png$/i, '') + '.glb'), 'model')
        if (message.isConnected && $('dialog').open) $('dialog').close()
      } catch (error) {
        message.textContent = error.message
      } finally { add.disabled = false }
    }, true)
  }
  $('contour').onclick = () => {
    const actions = dialog('Нарисовать контур', 'Нажмите точки по порядку, обходя фигуру по краю. Шаг сетки 2,5 см. Задайте толщину и добавьте объёмную деталь.')
    const input = document.createElement('div')
    const message = document.createElement('p')
    message.className = 'sketch-error'
    message.setAttribute('role', 'status')
    actions.before(input, message)
    const sketch = buildContourInput(input, () => { message.textContent = '' })
    action(actions, 'Убрать точку', () => sketch.undo())
    action(actions, 'Добавить деталь', () => {
      const { points, depth } = sketch
      if (!validContour(points, depth)) {
        message.textContent = 'Нужно от 3 до 24 точек без пересечений. Толщина от 0,5 до 100 см.'
        return
      }
      const geometry = contourGeometry(points, depth)
      try {
        addPrimitive('contour', { label: 'Контур', color: '#a8c4e4', geometry, points, depth })
        $('dialog').close()
      } finally {
        geometry.dispose()
      }
    }, true)
  }
  $('thickness').onchange = event => {
    const node = selected[0]
    const data = node?.userData.editor
    if (data?.kind !== 'contour' || data.sculpt) return
    const depth = event.target.valueAsNumber / 100
    if (!validContour(data.points, depth)) { updatePanel(); return }
    const mesh = node.children[0]
    const geometry = contourGeometry(data.points, depth)
    mesh.geometry.dispose()
    mesh.geometry = geometry
    data.depth = depth
    commit('Толщина контура изменена')
  }
  $('grid').onclick = () => {
    if (activePanorama) panoramaGrid = !panoramaGrid
    else sceneGrid = !sceneGrid
    syncGroundMaterial()
    requestRender()
  }
  $('frame').onclick = () => frameObjects(selected.length === 1 ? selected[0] : content)
  $('duplicate').onclick = duplicate
  $('group').onclick = groupObjects
  $('ungroup').onclick = ungroup
  $('delete').onclick = erase
  $('undo').onclick = () => historyStep(undoStack, redoStack, 'Действие отменено')
  $('redo').onclick = () => historyStep(redoStack, undoStack, 'Действие повторено')
  $('save').onclick = save
  $('new').onclick = () => changeProject('Создать новый проект', () => {
    const actions = dialog('Новый проект', 'Введите название проекта.')
    const name = document.createElement('input')
    name.type = 'text'
    name.maxLength = 100
    name.placeholder = 'Новый проект'
    name.setAttribute('aria-label', 'Название проекта')
    actions.before(name)
    const create = () => {
      $('dialog').close()
      load({ title: name.value.trim() || 'Новый проект', nodes: [] })
    }
    action(actions, 'Создать', create, true)
    name.onkeydown = event => { if (event.key === 'Enter') create() }
    name.focus()
  })
  $('example').onclick = () => {
    const actions = dialog('Учебные примеры', 'Выберите сцену. Любую деталь можно изменить и сохранить в свой проект.', true)
    actions.classList.add('example-gallery')
    for (const example of examples) {
      const button = action(actions, example.title, () => {
        $('dialog').close()
        changeProject('Открыть пример', () => load(createExample(example), true))
      })
      button.className = 'example-card'
      button.setAttribute('aria-label', example.title)
      const previewUrl = exampleImages['./src/examples/' + example.key + '.webp']
      if (previewUrl) {
        const image = document.createElement('img')
        image.src = previewUrl
        image.alt = ''
        button.prepend(image)
      }
      const title = document.createElement('strong')
      title.textContent = example.title
      const tip = document.createElement('span')
      tip.textContent = example.tip
      button.lastChild.remove()
      button.append(title, tip)
    }
  }
  $('open').onclick = () => changeProject('Открыть проект', () => $('project-file').click())
  $('import').onclick = () => $('model-file').click()
  $('project-file').onchange = event => {
    fileAction(event.target.files[0], 'project')
    event.target.value = ''
  }
  $('model-file').onchange = event => {
    fileAction(event.target.files[0], 'model')
    event.target.value = ''
  }
  $('export').onclick = () => {
    const actions = dialog('Экспорт модели', 'GLB сохраняет цвета и материалы. OBJ передаёт геометрию, в том числе в Unity. STL сохраняет форму в миллиметрах для подготовки к печати. USDZ открывается в Apple Quick Look. Скрытые детали пропускаются.')
    action(actions, 'Скачать GLB', () => runExport('glb'), true)
    action(actions, 'Скачать OBJ', () => runExport('obj'))
    action(actions, 'Скачать STL', () => runExport('stl'))
    action(actions, 'Скачать USDZ', () => runExport('usdz'))
  }
  $('help').onclick = () => {
    const actions = dialog('Управление', 'Добавьте фигуру и выберите её в сцене. Потяните пустое место для вращения камеры. Правая кнопка мыши сдвигает вид, колесо приближает. На телефоне используйте два пальца для приближения. W, E и R переключают инструменты, F центрирует вид, Delete удаляет объект. Shift и щелчок выбирают несколько деталей. Ctrl+Z отменяет действие.')
    if (android) {
      const notice = document.createElement('p')
      notice.append('Режим дополненной реальности использует Сервисы Google Play для AR, предоставленные Google. Для этих сервисов действуют ')
      const terms = document.createElement('a')
      terms.href = 'https://policies.google.com/terms?hl=ru'
      terms.textContent = 'условия использования'
      const privacy = document.createElement('a')
      privacy.href = 'https://policies.google.com/privacy?hl=ru'
      privacy.textContent = 'политика конфиденциальности Google'
      notice.append(terms, ' и ', privacy, '.')
      actions.before(notice)
    }
  }
  document.addEventListener('keydown', event => {
    if ($('dialog').open || ar.active || busy || gesture || transform.dragging || event.target.matches?.('input, textarea, select, [contenteditable]')) return
    const command = event.ctrlKey || event.metaKey
    const code = event.code
    const shortcuts = command ? {
      KeyZ: () => $(event.shiftKey ? 'redo' : 'undo').click(),
      KeyY: () => $('redo').click(),
      KeyD: duplicate,
      KeyG: groupObjects,
    } : {
      KeyW: () => setMode('translate'),
      KeyE: () => setMode('rotate'),
      KeyR: () => setMode('scale'),
      KeyF: () => $('frame').click(),
      KeyH: () => changeVisibility(),
      Delete: erase,
    }
    if (!event.altKey && shortcuts[code]) {
      event.preventDefault()
      shortcuts[code]()
    }
  })
  window.addEventListener('beforeunload', event => {
    if (dirty()) event.preventDefault()
  })

  transform.addEventListener('dragging-changed', event => { orbit.enabled = !event.value })
  transform.addEventListener('mouseDown', () => {
    transformedPointer = true
    scaleStart = transform.object.scale.clone()
  })
  transform.addEventListener('objectChange', () => {
    const node = transform.object
    if (!node) return
    if (mode === 'scale') {
      if (node.userData.editor.kind === 'group' && scaleStart) {
        const axis = axes.find(axis => Math.abs(node.scale[axis] - scaleStart[axis]) > 1e-8)
        if (axis) node.scale.setScalar(Math.max(.001, Math.min(100000, node.scale[axis])))
      } else {
        axes.forEach(axis => {
          node.scale[axis] = Math.sign(node.scale[axis] || 1) * THREE.MathUtils.clamp(Math.abs(node.scale[axis]), .001, 100000)
        })
      }
    }
    updateFields()
    renderHighlights()
  })
  transform.addEventListener('mouseUp', () => { scaleStart = null; commit() })

  const ray = new THREE.Raycaster()
  const coordinates = new THREE.Vector2()
  const fingers = new Set()
  const notePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  const normalMatrix = new THREE.Matrix3()
  let lastBrushTime = 0

  function pointRay(event) {
    const rect = canvas.getBoundingClientRect()
    coordinates.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2)
    ray.setFromCamera(coordinates, camera)
  }

  function sampleStroke(event) {
    pointRay(event)
    if (gesture.mode === 'notes') {
      if (gesture.stroke.points.length >= 600) return
      const hit = ray.intersectObject(content).find(entry => visibleInScene(entry.object))
      const point = hit?.point ?? ray.ray.intersectPlane(notePlane, new THREE.Vector3())
      if (!point || point.length() > 90 || gesture.last?.distanceTo(point) < .002) return
      gesture.last = point
      gesture.stroke.points.push(point.toArray())
      if (gesture.line) {
        gesture.line.geometry.dispose()
        gesture.line.geometry = new THREE.BufferGeometry().setFromPoints(
          gesture.stroke.points.map(value => new THREE.Vector3().fromArray(value)))
      } else gesture.line = addNoteLine(gesture.stroke)
    } else {
      const now = performance.now()
      if (now - lastBrushTime < 18) return
      const mesh = gesture.node.children[0]
      const hit = ray.intersectObject(mesh, false)[0]
      if (!hit?.face) return
      lastBrushTime = now
      const data = gesture.node.userData.editor
      if (!gesture.prepared && !data.sculpt) {
        const base = mesh.geometry
        mesh.geometry = sculptGeometry(base)
        if (data.kind === 'contour') base.dispose()
      }
      gesture.prepared = true
      normalMatrix.getNormalMatrix(mesh.matrixWorld)
      const normal = hit.face.normal.clone().applyMatrix3(normalMatrix)
      const radius = THREE.MathUtils.clamp($('brush-radius').valueAsNumber || 6, 1, 100) / 100
      if (brush(mesh, hit.point, normal, radius, $('brush-strength').valueAsNumber, $('brush-type').value)) gesture.changed = true
    }
    requestRender()
  }

  function finishStroke(event) {
    if (gesture?.id !== event.pointerId) return
    const completed = gesture
    gesture = null
    orbit.enabled = true
    if (completed.mode === 'notes') {
      if (completed.stroke.points.length < 2) { refreshNotes(); requestRender(); return }
      annotations = [...annotations, completed.stroke]
      commit('Аннотация добавлена')
    } else if (completed.changed) {
      completed.node.userData.editor.sculpt = Array.from(completed.node.children[0].geometry.attributes.position.array)
      commit('Форма изменена кистью')
    }
  }

  function multiple(event) { return event.shiftKey || event.ctrlKey || event.metaKey || $('multi').checked }
  canvas.addEventListener('pointerdown', event => {
    if (preview) return
    if (editMode !== 'object' && event.button === 0 && !event.altKey) {
      if (gesture) return
      const node = selected[0]
      if (editMode === 'notes') {
        if (annotations.length >= 120) { status('В проекте уже 120 аннотаций'); return }
        gesture = { mode: 'notes', id: event.pointerId, stroke: { color: $('note-color').value, points: [] } }
      } else {
        if (selected.length !== 1 || !node.userData.editor.color || !visibleInScene(node)) {
          status('Выберите одну готовую фигуру или деталь из контура')
          return
        }
        gesture = { mode: 'sculpt', id: event.pointerId, node }
        lastBrushTime = -100
      }
      event.preventDefault()
      orbit.enabled = false
      canvas.setPointerCapture(event.pointerId)
      sampleStroke(event)
      return
    }
    fingers.add(event.pointerId)
    if (event.button !== 0 || fingers.size > 1) { pointer = null; return }
    transformedPointer = false
    pointer = [event.clientX, event.clientY]
  }, true)
  canvas.addEventListener('pointermove', event => {
    if (gesture?.id === event.pointerId) sampleStroke(event)
  })
  canvas.addEventListener('lostpointercapture', finishStroke)
  canvas.addEventListener('pointercancel', event => {
    finishStroke(event)
    fingers.delete(event.pointerId)
    pointer = null
    if (transform.dragging) transform.pointerUp(null)
  })
  canvas.addEventListener('pointerup', event => {
    if (gesture?.id === event.pointerId) { finishStroke(event); return }
    fingers.delete(event.pointerId)
    if (!pointer) return
    const moved = Math.hypot(event.clientX - pointer[0], event.clientY - pointer[1])
    pointer = null
    if (moved > 5 || transformedPointer || transform.dragging) return
    pointRay(event)
    const hit = ray.intersectObject(content).find(item => visibleInScene(item.object))
    let node = hit?.object
    while (node && !node.userData.editor) node = node.parent
    if (node) {
      let parent = node.parent
      while (parent !== content) {
        if (!expanded.has(parent.userData.editor.id)) node = parent
        parent = parent.parent
      }
    }
    choose(node, multiple(event))
  })
  applyPalette(initialPalette)
  load(createExample(examples[0]), true)
}

try {
  start()
} catch (error) {
  console.error(error)
  status('Не удалось запустить 3D-редактор')
  dialog('3D-редактор недоступен', 'Откройте страницу в браузере с WebGL 2 и аппаратным ускорением.')
}
