import * as THREE from 'three'
import {
  IAssetModel,
  IModelAnimation,
  IModelBone,
  ModelFaceName,
  ModelVector,
  sampleModelTrack,
} from '../../lib/asset-model'

const radians = Math.PI / 180
const corners: Readonly<Record<ModelFaceName, ReadonlyArray<number>>> = {
  north: [3, 2, 0, 1],
  south: [6, 7, 5, 4],
  east: [7, 3, 1, 5],
  west: [2, 6, 4, 0],
  up: [2, 3, 7, 6],
  down: [4, 5, 1, 0],
}

export interface IModelScene {
  readonly root: THREE.Group
  readonly bones: ReadonlyMap<string, THREE.Group>
  readonly warnings: ReadonlyArray<string>
  readonly pose: (animation: IModelAnimation | undefined, time: number) => void
  readonly dispose: () => void
}

/** Build geometry, UVs and bone transforms independently of WebGL. */
export function buildModelScene(
  model: IAssetModel,
  textures: ReadonlyMap<string, THREE.Texture> = new Map()
): IModelScene {
  const root = new THREE.Group()
  const bones = new Map<string, THREE.Group>()
  const basePositions = new Map<string, THREE.Vector3>()
  const definitions = new Map(model.bones.map(bone => [bone.id, bone]))
  const warnings = new Set<string>()
  const geometries: THREE.BufferGeometry[] = []
  const materials = new Map<string, THREE.MeshBasicMaterial>()
  const rad = (v: ModelVector) =>
    new THREE.Euler(v[0] * radians, v[1] * radians, v[2] * radians, 'ZYX')
  const createBone = (
    definition: IModelBone,
    ancestors: ReadonlySet<string>
  ): THREE.Group | undefined => {
    if (ancestors.has(definition.id) || ancestors.size >= 64) {
      warnings.add('Cyclic or excessively deep bone hierarchy skipped.')
      return undefined
    }
    const existing = bones.get(definition.id)
    if (existing) {
      return existing
    }
    const parentDefinition = definition.parent
      ? definitions.get(definition.parent)
      : undefined
    const parent = parentDefinition
      ? createBone(parentDefinition, new Set([...ancestors, definition.id]))
      : undefined
    const group = new THREE.Group()
    group.name = definition.name
    group.visible = definition.visible
    const pivot =
      parent && parentDefinition ? parentDefinition.pivot : [0, 0, 0]
    group.position.set(
      definition.pivot[0] - pivot[0],
      definition.pivot[1] - pivot[1],
      definition.pivot[2] - pivot[2]
    )
    group.rotation.copy(rad(definition.rotation))
    basePositions.set(definition.id, group.position.clone())
    bones.set(definition.id, group)
    ;(parent ?? root).add(group)
    return group
  }
  for (const bone of model.bones) {
    createBone(bone, new Set())
  }
  for (const cube of model.cubes) {
    const bone = cube.bone ? bones.get(cube.bone) : undefined
    const bonePivot =
      cube.bone && bone ? definitions.get(cube.bone)?.pivot : undefined
    const points = Array.from({ length: 8 }, (_, i) => {
      const point = new THREE.Vector3(
        (i & 1 ? cube.to[0] + cube.inflate : cube.from[0] - cube.inflate) -
          cube.pivot[0],
        (i & 2 ? cube.to[1] + cube.inflate : cube.from[1] - cube.inflate) -
          cube.pivot[1],
        (i & 4 ? cube.to[2] + cube.inflate : cube.from[2] - cube.inflate) -
          cube.pivot[2]
      )
      if (cube.rescale) {
        const axis = cube.rotation.findIndex(n => n !== 0)
        if (axis >= 0) {
          const factor =
            1 /
            Math.max(0.01, Math.abs(Math.cos(cube.rotation[axis] * radians)))
          point.multiply(
            new THREE.Vector3(
              axis === 0 ? 1 : factor,
              axis === 1 ? 1 : factor,
              axis === 2 ? 1 : factor
            )
          )
        }
      }
      return point
        .applyEuler(rad(cube.rotation))
        .add(new THREE.Vector3(...cube.pivot))
        .sub(new THREE.Vector3(...(bonePivot ?? ([0, 0, 0] as const))))
    })
    for (const [name, indices] of Object.entries(corners)) {
      const face = cube.faces[name as ModelFaceName]
      if (!face) {
        continue
      }
      const texture = model.textures.find(t => t.id === face.texture)
      const materialKey = texture?.id ?? ''
      let material = materials.get(materialKey)
      if (!material) {
        const map = textures.get(materialKey)
        material = new THREE.MeshBasicMaterial({
          map: map ?? null,
          color: map ? 0xffffff : 0xb3c8dd,
          side: THREE.DoubleSide,
          alphaTest: 0.1,
        })
        materials.set(materialKey, material)
      }
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          indices.flatMap(n => points[n].toArray()),
          3
        )
      )
      const [u0, v0, u1, v1] = face.uv
      const uv = [
        [u0, v0],
        [u1, v0],
        [u1, v1],
        [u0, v1],
      ]
      const rotation = ((Math.round(face.rotation / 90) % 4) + 4) % 4
      geometry.setAttribute(
        'uv',
        new THREE.Float32BufferAttribute(
          uv.flatMap((_, i) => {
            const p = uv[(i + rotation) % 4]
            return [
              p[0] / (texture?.width ?? 16),
              1 - p[1] / (texture?.height ?? 16),
            ]
          }),
          2
        )
      )
      geometry.setIndex([0, 2, 1, 0, 3, 2])
      geometry.computeVertexNormals()
      geometries.push(geometry)
      ;(bone ?? root).add(new THREE.Mesh(geometry, material))
    }
  }
  const pose = (animation: IModelAnimation | undefined, time: number) => {
    for (const [id, group] of bones) {
      const definition = definitions.get(id)
      if (!definition) {
        continue
      }
      const base = basePositions.get(id)
      if (base) {
        group.position.copy(base)
      }
      group.rotation.copy(rad(definition.rotation))
      group.scale.set(1, 1, 1)
    }
    for (const track of animation?.tracks ?? []) {
      const bone =
        bones.get(track.bone) ??
        [...bones.values()].find(b => b.name === track.bone)
      if (!bone) {
        continue
      }
      const sampled = sampleModelTrack(track, time)
      if (track.channel === 'position') {
        bone.position.add(new THREE.Vector3(...sampled))
      } else if (track.channel === 'scale') {
        bone.scale.set(...sampled)
      } else {
        bone.rotation.x += sampled[0] * radians
        bone.rotation.y += sampled[1] * radians
        bone.rotation.z += sampled[2] * radians
      }
    }
    root.updateMatrixWorld(true)
  }
  root.updateMatrixWorld(true)
  return {
    root,
    bones,
    warnings: [...warnings],
    pose,
    dispose: () => {
      geometries.forEach(g => g.dispose())
      materials.forEach(m => m.dispose())
    },
  }
}
