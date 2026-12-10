import * as assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { mkdir, writeFile } from 'fs/promises'
import * as Path from 'path'
import * as THREE from 'three'
import {
  parseAssetModel,
  loadAssetModel,
  javaResourcePath,
  pngDataURL,
  parseModelAnimations,
  sampleModelTrack,
} from '../../src/lib/asset-model'
import { assetKind } from '../../src/lib/asset-browser'
import { buildModelScene } from '../../src/ui/asset-browser/model-scene'
import { createTempDirectory } from '../helpers/temp'

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
  'base64'
)
const cube = {
  from: [0, 0, 0],
  to: [16, 16, 16],
  faces: { south: { texture: '#side', uv: [0, 0, 8, 16], rotation: 90 } },
}

describe('Java and GeckoLib models', () => {
  it('classifies model, texture and animation paths', async () => {
    assert.equal(
      assetKind('src/main/resources/assets/example/models/block/thing.json'),
      'Models'
    )
    assert.equal(assetKind('assets/example/geo/thing.geo.json'), 'Models')
    assert.equal(assetKind('thing.animation.json'), 'Animations')
    assert.equal(assetKind('thing.PNG'), 'Textures')
  })

  it('loads Java parent geometry and child texture aliases within the resource pack', async t => {
    const root = await createTempDirectory(t)
    await mkdir(Path.join(root, 'assets/example/models/block'), {
      recursive: true,
    })
    await mkdir(Path.join(root, 'assets/example/textures/block'), {
      recursive: true,
    })
    await writeFile(
      Path.join(root, 'assets/example/models/block/base.json'),
      JSON.stringify({ elements: [cube], textures: { side: '#all' } })
    )
    await writeFile(
      Path.join(root, 'assets/example/textures/block/red.png'),
      png
    )
    const model = await loadAssetModel(
      root,
      'assets/example/models/block/child.json',
      { parent: 'example:block/base', textures: { all: 'example:block/red' } }
    )
    assert.equal(model.format, 'Java')
    assert.equal(model.cubes.length, 1)
    assert.equal(
      model.textures.find(texture => texture.id === 'side')?.source,
      pngDataURL(png)
    )
    assert.deepEqual(model.warnings, [])
    assert.throws(
      () =>
        javaResourcePath(
          'assets/example/models/thing.json',
          'example:../../secret',
          'textures'
        ),
      /Invalid/
    )
    assert.equal(
      javaResourcePath(
        'src/main/resources/assets/example/models/thing.json',
        'block/stone',
        'textures'
      ),
      'src/main/resources/assets/minecraft/textures/block/stone.png'
    )
  })

  it('rejects Java parent cycles and reports missing or external textures', async t => {
    const root = await createTempDirectory(t)
    await mkdir(Path.join(root, 'assets/example/models'), { recursive: true })
    await writeFile(
      Path.join(root, 'assets/example/models/a.json'),
      '{"parent":"example:b"}'
    )
    await writeFile(
      Path.join(root, 'assets/example/models/b.json'),
      '{"parent":"example:a"}'
    )
    await assert.rejects(
      loadAssetModel(root, 'assets/example/models/a.json', {
        parent: 'example:b',
      }),
      /cycle/
    )
    const model = await loadAssetModel(root, 'thing.bbmodel', {
      meta: { model_format: 'java_block' },
      elements: [cube],
      textures: [{ source: 'https://example.com/texture.png' }],
    })
    assert.ok(
      model.warnings.some(warning => warning.includes('Only local PNG'))
    )
    assert.equal(model.textures[0].source, undefined)
    assert.throws(() => pngDataURL(Buffer.from('<svg/>')), /PNG/)
    const large = Buffer.from(png)
    large.writeUInt32BE(100000, 16)
    assert.throws(() => pngDataURL(large), /dimensions/)
  })

  it('builds rotated per-face UVs and uses the actual texture material', async () => {
    const model = parseAssetModel({
      elements: [cube],
      textures: { side: 'example:block/red' },
    })
    const texture = new THREE.Texture()
    const built = buildModelScene(model, new Map([['side', texture]]))
    const mesh = built.root.children.find(child => child instanceof THREE.Mesh)
    assert.ok(mesh instanceof THREE.Mesh)
    assert.deepEqual(
      Array.from(mesh.geometry.getAttribute('uv').array),
      [0.5, 1, 0.5, 0, 0, 0, 0, 1]
    )
    assert.ok(mesh.material instanceof THREE.MeshBasicMaterial)
    assert.equal(mesh.material.map, texture)
    built.dispose()
    texture.dispose()
  })

  it('applies nested Blockbench group transforms and embedded texture resolution', async t => {
    const root = await createTempDirectory(t)
    const model = await loadAssetModel(root, 'thing.bbmodel', {
      meta: { model_format: 'java_block' },
      resolution: { width: 32, height: 32 },
      textures: [{ source: pngDataURL(png) }],
      elements: [
        {
          uuid: 'cube',
          from: [0, 0, 0],
          to: [2, 2, 2],
          faces: { south: { texture: 0, uv: [0, 0, 32, 32] } },
        },
      ],
      groups: [{ uuid: 'parent', origin: [0, 0, 0], rotation: [0, 0, 90] }],
      outliner: [
        {
          uuid: 'parent',
          children: [{ uuid: 'child', origin: [2, 0, 0], children: ['cube'] }],
        },
      ],
    })
    assert.equal(model.textures[0].width, 32)
    const built = buildModelScene(model)
    const point = built.bones
      .get('child')
      ?.getWorldPosition(new THREE.Vector3())
    assert.ok(point)
    assert.ok(Math.abs(point.x) < 0.000001)
    assert.ok(Math.abs(point.y - 2) < 0.000001)
    built.dispose()
  })

  it('normalizes GeckoLib bones, pivots, inflate, mirror and box/per-face UVs', async () => {
    const model = parseAssetModel({
      'minecraft:geometry': [
        {
          description: { texture_width: 64, texture_height: 32 },
          bones: [
            { name: 'root', pivot: [4, 0, 0], rotation: [0, 0, 90] },
            {
              name: 'child',
              parent: 'root',
              pivot: [4, 2, 0],
              cubes: [
                {
                  origin: [2, 0, 0],
                  size: [2, 2, 2],
                  uv: [0, 0],
                  mirror: true,
                  inflate: 0.5,
                },
                {
                  origin: [0, 0, 0],
                  size: [2, 2, 2],
                  uv: { north: { uv: [0, 0], uv_size: [2, 2] } },
                },
              ],
            },
          ],
        },
      ],
    })
    assert.equal(model.format, 'GeckoLib')
    assert.deepEqual(model.cubes[0].from, [-4, 0, 0])
    assert.equal(model.cubes[0].inflate, 0.5)
    assert.equal(Object.keys(model.cubes[0].faces).length, 6)
    assert.equal(Object.keys(model.cubes[1].faces).length, 1)
    assert.equal(model.textures[0].height, 32)
    const built = buildModelScene(model)
    assert.equal(built.bones.get('child')?.parent, built.bones.get('root'))
    built.dispose()
    assert.throws(
      () => parseAssetModel({ meta: { model_format: 'bedrock' } }),
      /Java and GeckoLib/
    )
  })

  it('samples numeric GeckoLib animation with pre/post values and restores the bind pose', async () => {
    const animations = parseModelAnimations({
      animations: {
        walk: {
          animation_length: 2,
          loop: true,
          bones: {
            root: {
              position: {
                '0': [0, 0, 0],
                '2': { pre: [4, 0, 0], post: [8, 0, 0] },
              },
              rotation: [0, 90, 0],
              scale: 2,
            },
          },
        },
      },
    })
    assert.equal(animations[0].loop, true)
    assert.deepEqual(sampleModelTrack(animations[0].tracks[0], 1), [-2, 0, 0])
    assert.deepEqual(sampleModelTrack(animations[0].tracks[0], 2), [-8, 0, 0])
    const model = parseAssetModel({
      'minecraft:geometry': [{ bones: [{ name: 'root', pivot: [0, 0, 0] }] }],
    })
    const built = buildModelScene(model)
    built.pose(animations[0], 1)
    assert.equal(built.bones.get('root')?.position.x, -2)
    assert.equal(built.bones.get('root')?.scale.x, 2)
    assert.equal(built.bones.get('root')?.rotation.y, -Math.PI / 2)
    built.pose(undefined, 0)
    assert.equal(built.bones.get('root')?.position.x, 0)
    assert.equal(built.bones.get('root')?.scale.x, 1)
    built.dispose()
  })

  it('reports unsupported expressions without evaluating them and supports embedded tracks', async () => {
    const clips = parseModelAnimations({
      animations: {
        idle: {
          bones: { root: { rotation: ['query.anim_time', 0, 0] } },
          sound_effects: {},
        },
      },
    })
    assert.equal(clips[0].tracks.length, 0)
    assert.ok(clips[0].warnings.some(warning => warning.includes('Molang')))
    const embedded = parseModelAnimations(
      {
        animations: [
          {
            name: 'spin',
            length: 1,
            animators: {
              bone: {
                keyframes: [
                  {
                    channel: 'rotation',
                    time: 0,
                    interpolation: 'step',
                    data_points: [{ x: '0', y: '0', z: '0' }],
                  },
                  {
                    channel: 'rotation',
                    time: 1,
                    data_points: [{ x: '0', y: '90', z: '0' }],
                  },
                ],
              },
            },
          },
        ],
      },
      true
    )
    assert.deepEqual(sampleModelTrack(embedded[0].tracks[0], 0.5), [0, 0, 0])
  })
})
