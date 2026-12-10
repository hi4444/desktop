import * as React from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import {
  IAssetModel,
  loadAssetModel,
  parseAssetModel,
} from '../../lib/asset-model'
import { readAsset } from '../../lib/asset-browser'
import { buildModelScene } from './model-scene'

interface IModelViewerProps {
  readonly value: unknown
  readonly repositoryPath?: string
  readonly path?: string
  readonly paths?: ReadonlyArray<string>
}
const EmptyPaths: ReadonlyArray<string> = []

/** Textured Java/GeckoLib preview, with local texture and animation selection. */
export function ModelViewer({
  value,
  repositoryPath,
  path = '',
  paths = EmptyPaths,
}: IModelViewerProps) {
  const [model, setModel] = React.useState<IAssetModel | null>(null)
  const [error, setError] = React.useState('')
  const [rendererError, setRendererError] = React.useState('')
  const [texturePath, setTexturePath] = React.useState('')
  const [animationPath, setAnimationPath] = React.useState('')
  const [animationIndex, setAnimationIndex] = React.useState(-1)
  const [time, setTime] = React.useState(0)
  const [playing, setPlaying] = React.useState(false)
  const [speed, setSpeed] = React.useState(1)
  const [wireframe, setWireframe] = React.useState(false)
  const [renderWarnings, setRenderWarnings] = React.useState<
    ReadonlyArray<string>
  >([])
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const runtime = React.useRef<{
    readonly reset: () => void
    readonly update: (time: number, index: number, wireframe: boolean) => void
  } | null>(null)
  const playback = React.useRef({ playing, time, animationIndex, speed })
  playback.current = { playing, time, animationIndex, speed }
  const pngs = paths
    .filter(p => p.toLowerCase().endsWith('.png'))
    .slice(0, 1000)
  const animationFiles = paths
    .filter(p => p.toLowerCase().endsWith('.animation.json'))
    .slice(0, 1000)
  const animation = model?.animations[animationIndex]

  React.useEffect(() => {
    let cancelled = false
    setError('')
    setModel(null)
    setPlaying(false)
    setAnimationIndex(-1)
    setTime(0)
    const load = async () => {
      try {
        const externalAnimation: unknown =
          repositoryPath && animationPath
            ? JSON.parse(
                (await readAsset(repositoryPath, animationPath)).toString(
                  'utf8'
                )
              )
            : undefined
        const loaded = repositoryPath
          ? await loadAssetModel(
              repositoryPath,
              path,
              value,
              texturePath || undefined,
              externalAnimation
            )
          : parseAssetModel(value)
        if (!cancelled) {
          setModel(loaded)
        }
      } catch (e) {
        if (!cancelled) {
          setError(String(e))
        }
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [value, repositoryPath, path, texturePath, animationPath])

  React.useEffect(() => {
    if (!model || !canvas.current || model.cubes.length === 0) {
      return undefined
    }
    setRendererError('')
    if (typeof WebGL2RenderingContext === 'undefined') {
      setRendererError(
        '3D preview requires WebGL. Model data and texture selection remain available.'
      )
      return undefined
    }
    const element = canvas.current
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: element,
        antialias: true,
        alpha: true,
      })
    } catch {
      setRendererError(
        '3D preview requires WebGL. Model data and texture selection remain available.'
      )
      return undefined
    }
    let disposed = false
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    const textures = new Map<string, THREE.Texture>()
    const textureWarnings = new Set<string>()
    const textureLoader = new THREE.TextureLoader()
    for (const texture of model.textures) {
      if (!texture.source?.startsWith('data:image/png;base64,')) {
        continue
      }
      const loaded = textureLoader.load(
        texture.source,
        () => {
          if (disposed) {
            loaded.dispose()
          }
        },
        undefined,
        () => {
          if (!disposed) {
            textureWarnings.add(`Texture ${texture.name} could not be decoded.`)
            setRenderWarnings([...textureWarnings])
          }
        }
      )
      loaded.magFilter = THREE.NearestFilter
      loaded.minFilter = THREE.NearestFilter
      loaded.colorSpace = THREE.SRGBColorSpace
      textures.set(texture.id, loaded)
    }
    const built = buildModelScene(model, textures)
    setRenderWarnings(built.warnings)
    const scene = new THREE.Scene()
    scene.add(built.root)
    const bounds = new THREE.Box3().setFromObject(built.root)
    const center = bounds.isEmpty()
      ? new THREE.Vector3()
      : bounds.getCenter(new THREE.Vector3())
    const size = bounds.isEmpty()
      ? 16
      : Math.max(1, bounds.getSize(new THREE.Vector3()).length())
    const camera = new THREE.PerspectiveCamera(
      40,
      1,
      Math.max(0.01, size / 1000),
      size * 100
    )
    const controls = new OrbitControls(camera, element)
    controls.enableDamping = true
    const reset = () => {
      camera.position
        .copy(center)
        .add(new THREE.Vector3(size, size * 0.7, size))
      controls.target.copy(center)
      controls.update()
    }
    reset()
    const update = (at: number, index: number, showWireframe: boolean) => {
      built.pose(model.animations[index], at)
      built.root.traverse(object => {
        if (
          object instanceof THREE.Mesh &&
          object.material instanceof THREE.MeshBasicMaterial
        ) {
          object.material.wireframe = showWireframe
        }
      })
    }
    runtime.current = { reset, update }
    const resize = () => {
      const width = Math.max(1, element.clientWidth)
      const height = Math.max(1, element.clientHeight)
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    resize()
    let request = 0
    let last = performance.now()
    let lastUpdate = last
    const frame = (now: number) => {
      if (disposed) {
        return
      }
      const state = playback.current
      const clip = model.animations[state.animationIndex]
      if (state.playing && clip) {
        const elapsed = Math.min(0.1, (now - last) / 1000) * state.speed
        const next = state.time + elapsed
        state.time = clip.loop
          ? next % clip.length
          : Math.min(next, clip.length)
        built.pose(clip, state.time)
        if (now - lastUpdate > 60 || (!clip.loop && next >= clip.length)) {
          setTime(state.time)
          lastUpdate = now
          if (!clip.loop && next >= clip.length) {
            setPlaying(false)
          }
        }
      }
      last = now
      controls.update()
      renderer.render(scene, camera)
      request = requestAnimationFrame(frame)
    }
    request = requestAnimationFrame(frame)
    return () => {
      disposed = true
      runtime.current = null
      cancelAnimationFrame(request)
      observer.disconnect()
      controls.dispose()
      built.dispose()
      textures.forEach(t => t.dispose())
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }, [model])

  React.useEffect(() => {
    runtime.current?.update(time, animationIndex, wireframe)
  }, [time, animationIndex, wireframe, model])
  const changeTexture = React.useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) =>
      setTexturePath(e.currentTarget.value),
    []
  )
  const changeAnimationFile = React.useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) =>
      setAnimationPath(e.currentTarget.value),
    []
  )
  const changeAnimation = React.useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      setAnimationIndex(Number(e.currentTarget.value))
      setTime(0)
      setPlaying(false)
    },
    []
  )
  const scrub = React.useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setTime(Number(e.currentTarget.value))
    setPlaying(false)
  }, [])
  const changeSpeed = React.useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) =>
      setSpeed(Number(e.currentTarget.value)),
    []
  )
  const togglePlaying = React.useCallback(() => {
    if (!playing && animation && time >= animation.length) {
      setTime(0)
    }
    setPlaying(current => !current)
  }, [playing, animation, time])
  const toggleWireframe = React.useCallback(
    () => setWireframe(current => !current),
    []
  )
  const resetView = React.useCallback(() => runtime.current?.reset(), [])
  return (
    <section className="asset-model-viewer" aria-label="Model viewer">
      {error && <p role="alert">{error}</p>}
      {!model && !error && <p role="status">Loading model resources…</p>}
      {model && (
        <>
          <p>
            {model.format} · {model.cubes.length} cubes · {model.bones.length}{' '}
            bones ·{' '}
            {model.textures.filter(t => t.source?.startsWith('data:')).length}{' '}
            textures
          </p>
          {[
            ...model.warnings,
            ...renderWarnings,
            ...(animation?.warnings ?? []),
          ].map((warning, i) => (
            <p role="status" key={i}>
              {warning}
            </p>
          ))}
          {model.cubes.length === 0 ? (
            <p>
              No supported cube geometry found. Inspect the model data below.
            </p>
          ) : (
            <>
              <canvas
                ref={canvas}
                className="asset-model"
                aria-label="Textured model preview"
              />
              {rendererError && <p role="status">{rendererError}</p>}
              <p>Drag to orbit, scroll to zoom, right-drag to pan.</p>
              <button type="button" onClick={resetView}>
                Reset camera
              </button>
              <label>
                <input
                  type="checkbox"
                  checked={wireframe}
                  onChange={toggleWireframe}
                />{' '}
                Wireframe
              </label>
            </>
          )}
          {repositoryPath && (
            <div className="asset-model-tools">
              <label>
                Texture override
                <select value={texturePath} onChange={changeTexture}>
                  <option value="">Model textures</option>
                  {pngs.map(p => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Animation file
                <select value={animationPath} onChange={changeAnimationFile}>
                  <option value="">Embedded animations</option>
                  {animationFiles.map(p => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {model.animations.length > 0 && (
            <div className="asset-model-tools">
              <label>
                Animation
                <select value={animationIndex} onChange={changeAnimation}>
                  <option value="-1">Bind pose</option>
                  {model.animations.map((clip, i) => (
                    <option key={i} value={i}>
                      {clip.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={!animation}
                onClick={togglePlaying}
              >
                {playing ? 'Pause' : 'Play'}
              </button>
              <label>
                Time
                <input
                  type="range"
                  min="0"
                  max={animation?.length ?? 1}
                  step="0.01"
                  value={time}
                  disabled={!animation}
                  onChange={scrub}
                />
              </label>
              <output>
                {time.toFixed(2)} / {(animation?.length ?? 0).toFixed(2)} s
              </output>
              <label>
                Speed
                <select value={speed} onChange={changeSpeed}>
                  {[0.25, 0.5, 1, 2].map(rate => (
                    <option key={rate} value={rate}>
                      {rate}×
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </>
      )}
    </section>
  )
}
