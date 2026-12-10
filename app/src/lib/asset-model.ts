import { dirname, resolve } from 'path'
import { readAsset } from './asset-browser'

export type ModelVector = readonly [number, number, number]
export type ModelUV = readonly [number, number, number, number]
export type ModelFaceName = 'north' | 'south' | 'east' | 'west' | 'up' | 'down'
export const ModelFaceNames: ReadonlyArray<ModelFaceName> = [
  'north',
  'south',
  'east',
  'west',
  'up',
  'down',
]
export const ZeroVector: ModelVector = [0, 0, 0]

export interface IModelFace {
  readonly uv: ModelUV
  readonly rotation: number
  readonly texture: string
}
export interface IModelCube {
  readonly from: ModelVector
  readonly to: ModelVector
  readonly pivot: ModelVector
  readonly rotation: ModelVector
  readonly inflate: number
  readonly rescale: boolean
  readonly bone?: string
  readonly faces: Readonly<Partial<Record<ModelFaceName, IModelFace>>>
}
export interface IModelBone {
  readonly id: string
  readonly name: string
  readonly parent?: string
  readonly pivot: ModelVector
  readonly rotation: ModelVector
  readonly visible: boolean
}
export interface IModelTexture {
  readonly id: string
  readonly name: string
  readonly source?: string
  readonly width: number
  readonly height: number
}
export interface IModelKeyframe {
  readonly time: number
  readonly value: ModelVector
  readonly post: ModelVector
  readonly interpolation: 'linear' | 'step' | 'catmullrom'
}
export interface IModelTrack {
  readonly bone: string
  readonly channel: 'rotation' | 'position' | 'scale'
  readonly frames: ReadonlyArray<IModelKeyframe>
}
export interface IModelAnimation {
  readonly name: string
  readonly length: number
  readonly loop: boolean
  readonly tracks: ReadonlyArray<IModelTrack>
  readonly warnings: ReadonlyArray<string>
}
export interface IAssetModel {
  readonly format: 'Blockbench' | 'Java' | 'GeckoLib'
  readonly cubes: ReadonlyArray<IModelCube>
  readonly bones: ReadonlyArray<IModelBone>
  readonly textures: ReadonlyArray<IModelTexture>
  readonly animations: ReadonlyArray<IModelAnimation>
  readonly warnings: ReadonlyArray<string>
}

export function modelObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    Math.abs(value) <= 1000000
    ? value
    : fallback
}
export function modelVector(value: unknown): ModelVector | undefined {
  return Array.isArray(value) &&
    value.length === 3 &&
    value.every(
      n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1000000
    )
    ? [value[0], value[1], value[2]]
    : undefined
}
function pair(value: unknown): readonly [number, number] | undefined {
  return Array.isArray(value) &&
    value.length === 2 &&
    value.every(
      n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1000000
    )
    ? [value[0], value[1]]
    : undefined
}
function uvRect(value: unknown): ModelUV | undefined {
  return Array.isArray(value) &&
    value.length === 4 &&
    value.every(
      n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1000000
    )
    ? [value[0], value[1], value[2], value[3]]
    : undefined
}
function dimensions(value: unknown, fallback: number): number {
  return Math.max(1, Math.min(8192, finite(value, fallback)))
}
function geckoVector(value: ModelVector): ModelVector {
  return [value[0] === 0 ? 0 : -value[0], value[1], value[2]]
}
function geckoRotation(value: ModelVector): ModelVector {
  return [
    value[0] === 0 ? 0 : -value[0],
    value[1] === 0 ? 0 : -value[1],
    value[2],
  ]
}

/** Java's implicit face UVs, in the model's 16-unit texture space. */
export function defaultFaceUV(
  face: ModelFaceName,
  from: ModelVector,
  to: ModelVector
): ModelUV {
  switch (face) {
    case 'north':
      return [16 - to[0], 16 - to[1], 16 - from[0], 16 - from[1]]
    case 'south':
      return [from[0], 16 - to[1], to[0], 16 - from[1]]
    case 'west':
      return [from[2], 16 - to[1], to[2], 16 - from[1]]
    case 'east':
      return [16 - to[2], 16 - to[1], 16 - from[2], 16 - from[1]]
    case 'up':
      return [from[0], from[2], to[0], to[2]]
    case 'down':
      return [from[0], 16 - to[2], to[0], 16 - from[2]]
  }
}

/** Unwrap box UVs to the same per-face representation as Java/Blockbench faces. */
function boxFaces(
  offset: readonly [number, number],
  size: ModelVector,
  mirror: boolean
): Record<ModelFaceName, IModelFace> {
  const [u, v] = offset
  const [x, y, z] = size
  const rects: Record<ModelFaceName, ModelUV> = {
    east: [u, v + z, u + z, v + z + y],
    north: [u + z, v + z, u + z + x, v + z + y],
    west: [u + z + x, v + z, u + 2 * z + x, v + z + y],
    south: [u + 2 * z + x, v + z, u + 2 * z + 2 * x, v + z + y],
    up: [u + z + x, v + z, u + z, v],
    down: [u + z + 2 * x, v, u + z + x, v + z],
  }
  if (mirror) {
    const east = rects.east
    rects.east = rects.west
    rects.west = east
  }
  const result = {} as Record<ModelFaceName, IModelFace>
  for (const name of ModelFaceNames) {
    const r = rects[name]
    result[name] = {
      uv: mirror ? [r[2], r[1], r[0], r[3]] : r,
      rotation: 0,
      texture: '0',
    }
  }
  return result
}

/** Parse numeric tracks without evaluating Molang or executing model content. */
export function parseModelAnimations(
  value: unknown,
  blockbench = false
): ReadonlyArray<IModelAnimation> {
  if (!modelObject(value)) {
    return []
  }
  const source = value.animations
  const entries: ReadonlyArray<readonly [string, unknown]> = Array.isArray(
    source
  )
    ? source
        .slice(0, 128)
        .map((v, i) => [
          modelObject(v) && typeof v.name === 'string'
            ? v.name
            : `Animation ${i + 1}`,
          v,
        ])
    : modelObject(source)
    ? Object.entries(source).slice(0, 128)
    : []
  return entries.map(([name, animation]) => {
    const tracks: IModelTrack[] = []
    const warnings = new Set<string>()
    if (!modelObject(animation)) {
      return {
        name,
        length: 1,
        loop: false,
        tracks,
        warnings: ['Invalid animation'],
      }
    }
    const addTrack = (
      bone: string,
      channel: IModelTrack['channel'],
      frames: ReadonlyArray<{
        readonly time: number
        readonly value: unknown
        readonly post?: unknown
        readonly interpolation?: unknown
      }>
    ) => {
      const parsed: IModelKeyframe[] = []
      for (const frame of frames.slice(0, 10000)) {
        const numericVector = (raw: unknown): ModelVector | undefined => {
          const v = modelVector(raw)
          if (v) {
            return v
          }
          if (
            typeof raw === 'number' &&
            Number.isFinite(raw) &&
            Math.abs(raw) <= 1000000
          ) {
            return [raw, raw, raw]
          }
          if (
            typeof raw === 'string' &&
            raw.trim() !== '' &&
            Number.isFinite(Number(raw)) &&
            Math.abs(Number(raw)) <= 1000000
          ) {
            return [Number(raw), Number(raw), Number(raw)]
          }
          if (
            Array.isArray(raw) &&
            raw.length === 3 &&
            raw.every(
              n =>
                typeof n === 'string' &&
                n.trim() !== '' &&
                Number.isFinite(Number(n))
            )
          ) {
            return modelVector(raw.map(Number))
          }
          return undefined
        }
        const v = numericVector(frame.value)
        const post = numericVector(frame.post ?? frame.value)
        if (!v || !post) {
          warnings.add('Molang or nonnumeric keyframes are not previewed.')
          continue
        }
        const convert = (n: ModelVector) =>
          blockbench || channel === 'scale'
            ? n
            : channel === 'position'
            ? geckoVector(n)
            : geckoRotation(n)
        const interpolation =
          frame.interpolation === 'step' || frame.interpolation === 'catmullrom'
            ? frame.interpolation
            : 'linear'
        if (
          frame.interpolation &&
          !['linear', 'step', 'catmullrom'].includes(
            String(frame.interpolation)
          )
        ) {
          warnings.add('Unsupported easing uses linear interpolation.')
        }
        parsed.push({
          time: frame.time,
          value: convert(v),
          post: convert(post),
          interpolation,
        })
      }
      parsed.sort((a, b) => a.time - b.time)
      if (parsed.length > 0) {
        tracks.push({ bone, channel, frames: parsed })
      }
    }
    if (blockbench && modelObject(animation.animators)) {
      for (const [bone, animator] of Object.entries(animation.animators).slice(
        0,
        512
      )) {
        if (!modelObject(animator) || !Array.isArray(animator.keyframes)) {
          continue
        }
        for (const channel of ['position', 'rotation', 'scale'] as const) {
          addTrack(
            bone,
            channel,
            animator.keyframes
              .filter(k => modelObject(k) && k.channel === channel)
              .map(k => {
                const dp =
                  Array.isArray(k.data_points) && modelObject(k.data_points[0])
                    ? k.data_points[0]
                    : {}
                const post =
                  Array.isArray(k.data_points) && modelObject(k.data_points[1])
                    ? k.data_points[1]
                    : dp
                return {
                  time: Math.max(0, finite(k.time)),
                  value: [
                    dp.x ?? (channel === 'scale' ? 1 : 0),
                    dp.y ?? (channel === 'scale' ? 1 : 0),
                    dp.z ?? (channel === 'scale' ? 1 : 0),
                  ],
                  post: [
                    post.x ?? (channel === 'scale' ? 1 : 0),
                    post.y ?? (channel === 'scale' ? 1 : 0),
                    post.z ?? (channel === 'scale' ? 1 : 0),
                  ],
                  interpolation: k.interpolation,
                }
              })
          )
        }
      }
    } else if (modelObject(animation.bones)) {
      for (const [bone, channels] of Object.entries(animation.bones).slice(
        0,
        512
      )) {
        if (!modelObject(channels)) {
          continue
        }
        for (const channel of ['position', 'rotation', 'scale'] as const) {
          const data = channels[channel]
          if (data === undefined) {
            continue
          }
          addTrack(
            bone,
            channel,
            modelObject(data)
              ? Object.entries(data)
                  .filter(
                    ([time]) =>
                      time.trim() !== '' &&
                      Number.isFinite(Number(time)) &&
                      Number(time) >= 0
                  )
                  .map(([time, key]) => ({
                    time: Number(time),
                    value: modelObject(key)
                      ? key.pre ?? key.post ?? key.vector
                      : key,
                    post: modelObject(key)
                      ? key.post ?? key.pre ?? key.vector
                      : key,
                    interpolation: modelObject(key)
                      ? key.easing && key.easing !== 'linear'
                        ? key.easing
                        : key.lerp_mode
                      : 'linear',
                  }))
              : [{ time: 0, value: data }]
          )
        }
      }
    }
    if (
      animation.sound_effects ||
      animation.particle_effects ||
      animation.timeline
    ) {
      warnings.add('Sound, particle and timeline events are not executed.')
    }
    const last = tracks.reduce(
      (maximum, track) =>
        track.frames.reduce((end, frame) => Math.max(end, frame.time), maximum),
      0
    )
    return {
      name,
      length: Math.max(
        0.05,
        finite(animation.animation_length ?? animation.length, last || 1)
      ),
      loop: animation.loop === true || animation.loop === 'loop',
      tracks,
      warnings: [...warnings],
    }
  })
}

/** Sample linear, stepped or Catmull-Rom animation data at a time in seconds. */
export function sampleModelTrack(
  track: IModelTrack,
  time: number
): ModelVector {
  const frames = track.frames
  if (frames.length === 0) {
    return track.channel === 'scale' ? [1, 1, 1] : ZeroVector
  }
  const index = frames.findIndex(f => f.time > time)
  if (index === 0) {
    return frames[0].value
  }
  if (index < 0) {
    return frames[frames.length - 1].post
  }
  const a = frames[index - 1]
  const b = frames[index]
  const t = (time - a.time) / Math.max(0.000001, b.time - a.time)
  if (a.interpolation === 'step') {
    return a.post
  }
  const sample = (axis: number) => {
    if (a.interpolation !== 'catmullrom' && b.interpolation !== 'catmullrom') {
      return a.post[axis] + (b.value[axis] - a.post[axis]) * t
    }
    const p0 = frames[Math.max(0, index - 2)].post[axis]
    const p1 = a.post[axis]
    const p2 = b.value[axis]
    const p3 = frames[Math.min(frames.length - 1, index + 1)].value[axis]
    return (
      0.5 *
      (2 * p1 +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t)
    )
  }
  return [sample(0), sample(1), sample(2)]
}

/** Normalize Blockbench, Java block/item JSON and GeckoLib geometry. */
export function parseAssetModel(value: unknown): IAssetModel {
  if (!modelObject(value)) {
    throw new Error('Expected a model object')
  }
  const meta = modelObject(value.meta) ? value.meta : {}
  if (
    typeof meta.model_format === 'string' &&
    meta.model_format.startsWith('bedrock')
  ) {
    throw new Error('This browser supports Java and GeckoLib models only.')
  }
  const geos = value['minecraft:geometry']
  const geo = Array.isArray(geos) && modelObject(geos[0]) ? geos[0] : undefined
  const bb =
    Array.isArray(value.textures) ||
    Array.isArray(value.outliner) ||
    modelObject(value.meta)
  const format = geo ? 'GeckoLib' : bb ? 'Blockbench' : 'Java'
  const warnings = new Set<string>()
  if (Array.isArray(geos) && geos.length > 1) {
    warnings.add('Only the first geometry in this document is shown.')
  }
  const resolution = modelObject(value.resolution) ? value.resolution : {}
  const description = geo && modelObject(geo.description) ? geo.description : {}
  const width = dimensions(
    geo ? description.texture_width : resolution.width,
    geo ? 64 : 16
  )
  const height = dimensions(
    geo ? description.texture_height : resolution.height,
    geo ? 64 : 16
  )
  const textures: IModelTexture[] = []
  if (Array.isArray(value.textures)) {
    for (const [i, texture] of value.textures.slice(0, 64).entries()) {
      if (!modelObject(texture)) {
        continue
      }
      const source = [texture.source, texture.relative_path, texture.path].find(
        s => typeof s === 'string' && s.length > 0
      )
      textures.push({
        id: String(i),
        name: typeof texture.name === 'string' ? texture.name : `Texture ${i}`,
        source: typeof source === 'string' ? source : undefined,
        width: dimensions(texture.uv_width, width),
        height: dimensions(texture.uv_height, height),
      })
    }
  } else if (modelObject(value.textures)) {
    for (const [id, source] of Object.entries(value.textures).slice(0, 64)) {
      if (typeof source === 'string') {
        textures.push({ id, name: id, source, width: 16, height: 16 })
      }
    }
  }
  if (geo) {
    textures.push({ id: '0', name: 'GeckoLib texture', width, height })
  }
  const bones: IModelBone[] = []
  const assignments = new Map<string, string>()
  if (bb && Array.isArray(value.outliner)) {
    const templates = new Map<string, Record<string, unknown>>()
    if (Array.isArray(value.groups)) {
      for (const g of value.groups) {
        if (modelObject(g) && typeof g.uuid === 'string') {
          templates.set(g.uuid, g)
        }
      }
    }
    const walk = (
      list: ReadonlyArray<unknown>,
      parent: string | undefined,
      depth: number
    ) => {
      if (depth > 64 || bones.length >= 512) {
        warnings.add('Bone hierarchy exceeds the preview limit.')
        return
      }
      for (const item of list.slice(0, 4000)) {
        if (bones.length >= 512) {
          warnings.add('Bone hierarchy exceeds the preview limit.')
          break
        }
        if (typeof item === 'string') {
          if (parent) {
            assignments.set(item, parent)
          }
          continue
        }
        if (!modelObject(item)) {
          continue
        }
        const id =
          typeof item.uuid === 'string' ? item.uuid : `group-${bones.length}`
        if (bones.some(b => b.id === id)) {
          continue
        }
        const group = { ...templates.get(id), ...item }
        bones.push({
          id,
          name: typeof group.name === 'string' ? group.name : id,
          parent,
          pivot: modelVector(group.origin) ?? ZeroVector,
          rotation: modelVector(group.rotation) ?? ZeroVector,
          visible: group.visibility !== false,
        })
        if (Array.isArray(group.children)) {
          walk(group.children, id, depth + 1)
        }
      }
    }
    walk(value.outliner, undefined, 0)
  }
  const cubes: IModelCube[] = []
  const addCube = (
    element: Record<string, unknown>,
    bone?: string,
    gecko = false,
    inheritedMirror = false,
    inheritedInflate = 0
  ) => {
    if (cubes.length >= 2000) {
      warnings.add('Preview is limited to 2,000 cubes.')
      return
    }
    if (element.visibility === false) {
      return
    }
    const origin = modelVector(element.origin)
    const size = modelVector(element.size)
    const from =
      gecko && origin && size
        ? ([-origin[0] - size[0], origin[1], origin[2]] as const)
        : modelVector(element.from)
    const to =
      gecko && origin && size
        ? ([-origin[0], origin[1] + size[1], origin[2] + size[2]] as const)
        : modelVector(element.to)
    if (!from || !to || element.type === 'mesh') {
      warnings.add('Meshes and non-cube elements are not rendered.')
      return
    }
    const rotationData = modelObject(element.rotation)
      ? element.rotation
      : undefined
    const axis = rotationData?.axis
    const angle = finite(rotationData?.angle)
    const rotation: ModelVector = gecko
      ? geckoRotation(modelVector(element.rotation) ?? ZeroVector)
      : modelVector(element.rotation) ??
        (rotationData
          ? [
              axis === 'x' ? angle : finite(rotationData.x),
              axis === 'y' ? angle : finite(rotationData.y),
              axis === 'z' ? angle : finite(rotationData.z),
            ]
          : ZeroVector)
    const pivot = gecko
      ? geckoVector(modelVector(element.pivot) ?? ZeroVector)
      : modelVector(rotationData?.origin ?? element.origin) ?? ZeroVector
    const faces: Partial<Record<ModelFaceName, IModelFace>> = {}
    const box = gecko
      ? pair(element.uv)
      : element.box_uv === true
      ? pair(element.uv_offset)
      : undefined
    if (box) {
      Object.assign(
        faces,
        boxFaces(
          box,
          size ?? [to[0] - from[0], to[1] - from[1], to[2] - from[2]],
          element.mirror === true ||
            element.mirror_uv === true ||
            (element.mirror === undefined && inheritedMirror)
        )
      )
      if (bb && modelObject(element.faces)) {
        for (const name of ModelFaceNames) {
          const face = element.faces[name]
          if (
            modelObject(face) &&
            (typeof face.texture === 'number' ||
              typeof face.texture === 'string')
          ) {
            const current = faces[name]
            if (current) {
              faces[name] = { ...current, texture: String(face.texture) }
            }
          }
        }
      }
    } else {
      const source = gecko ? element.uv : element.faces
      for (const name of ModelFaceNames) {
        const face = modelObject(source) ? source[name] : undefined
        if (
          !modelObject(face) ||
          face.texture === null ||
          face.enabled === false
        ) {
          continue
        }
        const start = pair(face.uv)
        const extent = pair(face.uv_size)
        let uv =
          gecko && start && extent
            ? ([
                start[0],
                start[1],
                start[0] + extent[0],
                start[1] + extent[1],
              ] as const)
            : uvRect(face.uv) ?? defaultFaceUV(name, from, to)
        if (gecko && (name === 'up' || name === 'down')) {
          uv = [uv[2], uv[3], uv[0], uv[1]]
        }
        faces[name] = {
          uv,
          rotation: finite(face.rotation ?? face.uv_rotation),
          texture: gecko ? '0' : String(face.texture ?? '0').replace(/^#/, ''),
        }
      }
      if (!modelObject(source)) {
        for (const name of ModelFaceNames) {
          faces[name] = {
            uv: defaultFaceUV(name, from, to),
            rotation: 0,
            texture: '0',
          }
        }
      }
    }
    cubes.push({
      from,
      to,
      pivot,
      rotation,
      bone,
      faces,
      inflate: finite(element.inflate, inheritedInflate),
      rescale: rotationData?.rescale === true || element.rescale === true,
    })
  }
  if (geo && Array.isArray(geo.bones)) {
    for (const bone of geo.bones.slice(0, 512)) {
      if (!modelObject(bone) || typeof bone.name !== 'string') {
        continue
      }
      if (bones.some(b => b.id === bone.name)) {
        warnings.add(`Duplicate bone ${bone.name} ignored.`)
        continue
      }
      bones.push({
        id: bone.name,
        name: bone.name,
        parent: typeof bone.parent === 'string' ? bone.parent : undefined,
        pivot: geckoVector(modelVector(bone.pivot) ?? ZeroVector),
        rotation: geckoRotation(modelVector(bone.rotation) ?? ZeroVector),
        visible: true,
      })
      if (Array.isArray(bone.cubes)) {
        for (const cube of bone.cubes.slice(0, 2001)) {
          if (modelObject(cube)) {
            addCube(
              cube,
              bone.name,
              true,
              bone.mirror === true,
              finite(bone.inflate)
            )
          }
        }
      }
    }
    if (geo.bones.length > 512) {
      warnings.add('Preview is limited to 512 bones.')
    }
  } else if (Array.isArray(value.elements)) {
    for (const element of value.elements.slice(0, 2001)) {
      if (modelObject(element)) {
        addCube(
          element,
          typeof element.uuid === 'string'
            ? assignments.get(element.uuid)
            : undefined
        )
      }
    }
  }
  if (value.parent && cubes.length === 0) {
    warnings.add('Parent geometry must be available in this repository.')
  }
  return {
    format,
    cubes,
    bones,
    textures,
    animations: parseModelAnimations(value, bb),
    warnings: [...warnings],
  }
}

/** Identify Java model JSON by path or content, while keeping ordinary JSON inspectable. */
export function isAssetModel(value: unknown): boolean {
  return (
    modelObject(value) &&
    (Array.isArray(value.elements) ||
      Array.isArray(value['minecraft:geometry']) ||
      typeof value.parent === 'string' ||
      modelObject(value.meta))
  )
}

/** Resolve resource locations only against the current assets directory. */
export function javaResourcePath(
  modelPath: string,
  resource: string,
  type: 'models' | 'textures'
): string {
  const normalized = modelPath.replace(/\\/g, '/')
  const match = /^(.*(?:^|\/)assets)\/[^/]+\//.exec(normalized)
  if (
    !match ||
    !/^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/.test(resource) ||
    resource.split('/').includes('..')
  ) {
    throw new Error(`Invalid or unresolved resource ${resource}`)
  }
  const colon = resource.indexOf(':')
  const namespace = colon < 0 ? 'minecraft' : resource.slice(0, colon)
  const id = colon < 0 ? resource : resource.slice(colon + 1)
  return `${match[1]}/${namespace}/${type}/${id}${
    type === 'models' ? '.json' : '.png'
  }`
}

/** Validate PNG headers before allowing the browser to allocate an image. */
export function pngDataURL(buffer: Buffer): string {
  if (
    buffer.length < 24 ||
    buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
  ) {
    throw new Error('Expected a PNG texture')
  }
  const width = buffer.readUInt32BE(16)
  const height = buffer.readUInt32BE(20)
  if (
    width < 1 ||
    height < 1 ||
    width > 8192 ||
    height > 8192 ||
    width * height > 16 * 1024 * 1024
  ) {
    throw new Error('Texture exceeds the preview dimensions limit')
  }
  return `data:image/png;base64,${buffer.toString('base64')}`
}

/** Load Java parents and local/embedded PNG textures; never fetch model URLs. */
export async function loadAssetModel(
  root: string,
  path: string,
  input: unknown,
  textureOverride?: string,
  animationInput?: unknown
): Promise<IAssetModel> {
  let value = input
  const warnings: string[] = []
  if (
    modelObject(value) &&
    !Array.isArray(value.textures) &&
    !value['minecraft:geometry']
  ) {
    const seen = new Set<string>()
    const loadParent = async (
      child: Record<string, unknown>,
      depth: number
    ): Promise<Record<string, unknown>> => {
      if (typeof child.parent !== 'string') {
        return child
      }
      if (depth >= 16 || seen.has(child.parent)) {
        throw new Error('Java parent cycle or depth limit reached')
      }
      seen.add(child.parent)
      let parent: unknown
      try {
        parent = JSON.parse(
          (
            await readAsset(
              root,
              javaResourcePath(path, child.parent, 'models')
            )
          ).toString('utf8')
        )
      } catch (e) {
        warnings.push(
          `Parent ${child.parent} could not be loaded: ${String(e)}`
        )
        return child
      }
      if (!modelObject(parent)) {
        return child
      }
      const inherited = await loadParent(parent, depth + 1)
      return {
        ...inherited,
        ...child,
        parent: undefined,
        elements: child.elements ?? inherited.elements,
        textures: {
          ...(modelObject(inherited.textures) ? inherited.textures : {}),
          ...(modelObject(child.textures) ? child.textures : {}),
        },
      }
    }
    value = await loadParent(value, 0)
  }
  const model = parseAssetModel(value)
  let totalTextureBytes = 0
  let totalTexturePixels = 0
  const loaded: IModelTexture[] = []
  for (const texture of model.textures) {
    try {
      let source = textureOverride ?? texture.source
      const seen = new Set<string>()
      while (source?.startsWith('#')) {
        if (seen.has(source)) {
          throw new Error('Texture reference cycle')
        }
        seen.add(source)
        source = model.textures.find(t => t.id === source?.slice(1))?.source
      }
      if (!source) {
        warnings.push(
          `Texture ${texture.name} is unresolved. Choose a repository PNG in Texture override.`
        )
        loaded.push(texture)
        continue
      }
      let buffer: Buffer
      if (source.startsWith('data:image/png;base64,')) {
        if (source.length > 24 * 1024 * 1024) {
          throw new Error('Embedded texture exceeds the size limit')
        }
        buffer = Buffer.from(
          source.slice('data:image/png;base64,'.length),
          'base64'
        )
      } else {
        if (/^[a-z]+:\/\//i.test(source) || source.startsWith('data:')) {
          throw new Error('Only local PNG textures are supported')
        }
        const texturePath =
          textureOverride ??
          (model.format === 'Java'
            ? javaResourcePath(path, source, 'textures')
            : resolve(root, dirname(path), source))
        buffer = await readAsset(root, texturePath)
      }
      totalTextureBytes += buffer.length
      if (totalTextureBytes > 32 * 1024 * 1024) {
        throw new Error('Combined textures exceed the 32 MiB preview limit')
      }
      const dataURL = pngDataURL(buffer)
      totalTexturePixels += buffer.readUInt32BE(16) * buffer.readUInt32BE(20)
      if (totalTexturePixels > 32 * 1024 * 1024) {
        throw new Error(
          'Combined decoded textures exceed the preview pixel limit'
        )
      }
      loaded.push({ ...texture, source: dataURL })
    } catch (e) {
      warnings.push(`Texture ${texture.name}: ${String(e)}`)
      loaded.push({ ...texture, source: undefined })
    }
  }
  // A local override also textures models without a declared texture table.
  if (textureOverride && loaded.length === 0) {
    loaded.push({
      id: '0',
      name: textureOverride,
      source: pngDataURL(await readAsset(root, textureOverride)),
      width: 16,
      height: 16,
    })
  }
  return {
    ...model,
    textures: loaded,
    animations: animationInput
      ? parseModelAnimations(animationInput)
      : model.animations,
    warnings: [...model.warnings, ...warnings],
  }
}
