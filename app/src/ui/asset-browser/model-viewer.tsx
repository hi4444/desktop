import * as React from 'react'

type Vector = readonly [number, number, number]

function vector(value: unknown): value is Vector {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every(
      n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1000000
    )
  )
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Rotate a point around a Blockbench element's pivot. */
function rotate(point: Vector, rotation: Vector, origin: Vector): Vector {
  const p = point.map((n, i) => n - origin[i])
  for (let axis = 0; axis < 3; axis++) {
    const a = (axis + 1) % 3
    const b = (axis + 2) % 3
    const angle = (rotation[axis] * Math.PI) / 180
    const x = p[a] * Math.cos(angle) - p[b] * Math.sin(angle)
    p[b] = p[a] * Math.sin(angle) + p[b] * Math.cos(angle)
    p[a] = x
  }
  return [p[0] + origin[0], p[1] + origin[1], p[2] + origin[2]]
}

/** Interactive geometry preview. No model scripts or external textures are loaded. */
export function ModelViewer({ value }: { readonly value: unknown }) {
  const [yaw, setYaw] = React.useState(35)
  const [pitch, setPitch] = React.useState(25)
  const [zoom, setZoom] = React.useState(1)
  const changeYaw = React.useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) =>
      setYaw(Number(e.currentTarget.value)),
    []
  )
  const changePitch = React.useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) =>
      setPitch(Number(e.currentTarget.value)),
    []
  )
  const changeZoom = React.useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) =>
      setZoom(Number(e.currentTarget.value)),
    []
  )
  const elements =
    object(value) && Array.isArray(value.elements) ? value.elements : []
  const points: Vector[][] = []
  let skipped = 0
  for (const element of elements.slice(0, 2000)) {
    if (!object(element) || element.visibility === false) {
      continue
    }
    const from = element.from
    const to = element.to
    if (!vector(from) || !vector(to)) {
      skipped++
      continue
    }
    const rotation = vector(element.rotation)
      ? element.rotation
      : ([0, 0, 0] as const)
    const origin = vector(element.origin)
      ? element.origin
      : ([0, 0, 0] as const)
    points.push(
      Array.from({ length: 8 }, (_, i) =>
        rotate(
          [
            i & 1 ? to[0] : from[0],
            i & 2 ? to[1] : from[1],
            i & 4 ? to[2] : from[2],
          ],
          rotation,
          origin
        )
      )
    )
  }
  const all = points.flat()
  const min = [0, 1, 2].map(i => Math.min(...all.map(p => p[i])))
  const max = [0, 1, 2].map(i => Math.max(...all.map(p => p[i])))
  const center: Vector = [
    (min[0] + max[0]) / 2,
    (min[1] + max[1]) / 2,
    (min[2] + max[2]) / 2,
  ]
  const scale = (220 * zoom) / Math.max(1, ...max.map((n, i) => n - min[i]))
  const projected = points.map(cube =>
    cube.map(point => {
      const p = rotate(
        [point[0] - center[0], point[1] - center[1], point[2] - center[2]],
        [pitch, yaw, 0],
        [0, 0, 0]
      )
      return [250 + p[0] * scale, 180 - p[1] * scale, p[2]]
    })
  )
  const faces = [
    [0, 1, 3, 2],
    [4, 6, 7, 5],
    [0, 4, 5, 1],
    [2, 3, 7, 6],
    [0, 2, 6, 4],
    [1, 5, 7, 3],
  ]
  const polygons = projected
    .flatMap(cube =>
      faces.map((face, i) => ({
        points: face.map(n => `${cube[n][0]},${cube[n][1]}`).join(' '),
        depth: face.reduce((sum, n) => sum + cube[n][2], 0),
        shade: 35 + i * 7,
      }))
    )
    .sort((a, b) => a.depth - b.depth)
  return (
    <section>
      <p>
        Geometry preview · {points.length} cubes. Textures, meshes, animations
        and group transforms are not rendered.
      </p>
      {(skipped > 0 || elements.length > 2000) && (
        <p role="status">
          Some elements cannot be previewed or exceed the 2,000 cube limit.
        </p>
      )}
      {points.length === 0 ? (
        <p>No supported cube geometry found. Inspect the model data below.</p>
      ) : (
        <>
          <svg
            viewBox="0 0 500 360"
            className="asset-model"
            role="img"
            aria-label="Blockbench cube geometry"
          >
            {polygons.map((face, i) => (
              <polygon
                key={i}
                points={face.points}
                fill={`hsl(210, 45%, ${face.shade}%)`}
                stroke="currentColor"
                strokeWidth="0.5"
              />
            ))}
          </svg>
          <label>
            Rotate{' '}
            <input
              type="range"
              min="-180"
              max="180"
              value={yaw}
              onChange={changeYaw}
            />
          </label>
          <label>
            Tilt{' '}
            <input
              type="range"
              min="-90"
              max="90"
              value={pitch}
              onChange={changePitch}
            />
          </label>
          <label>
            Zoom{' '}
            <input
              type="range"
              min="0.25"
              max="3"
              step="0.05"
              value={zoom}
              onChange={changeZoom}
            />
          </label>
        </>
      )}
    </section>
  )
}
