import { describe, it } from 'node:test'
import * as assert from 'node:assert/strict'
import { gzipSync, deflateSync } from 'zlib'
import { assetKind, parseNBT, readAsset } from '../../src/lib/asset-browser'
import { mkdtemp, writeFile, rm, mkdir } from 'fs/promises'
import * as Path from 'path'
import { tmpdir } from 'os'

describe('repository asset previews', () => {
  it('classifies case-insensitive Minecraft asset extensions', async () => {
    assert.equal(assetKind('a/MODEL.BBMODEL'), 'Models')
    assert.equal(assetKind('sounds/block/a.ogg'), 'Sounds')
    assert.equal(assetKind('level.dat'), 'NBT')
    assert.equal(assetKind('pack.mcmeta'), 'JSON')
    assert.equal(assetKind('code.ts'), 'Other')
  })

  it('preserves NBT tag types and exact signed long values in raw and compressed files', async () => {
    const data = Buffer.from('0a0000040001787fffffffffffffff00', 'hex')
    const expected = {
      name: '',
      type: 'Compound',
      value: [{ name: 'x', type: 'Long', value: '9223372036854775807' }],
    }
    for (const input of [data, gzipSync(data), deflateSync(data)]) {
      assert.deepEqual(await parseNBT(input), expected)
    }
  })

  it('rejects truncated, unsupported, oversized and trailing NBT payloads', async () => {
    for (const hex of [
      '0a000003000178',
      '01000000',
      '0a00000d00017800',
      '0a0000070001787fffffff00',
      '0a000000ff',
    ]) {
      await assert.rejects(parseNBT(Buffer.from(hex, 'hex')))
    }
    const nested = Buffer.concat([
      Buffer.from('0a0000', 'hex'),
      ...Array.from({ length: 66 }, () => Buffer.from('0a0000', 'hex')),
      Buffer.alloc(67),
    ])
    await assert.rejects(parseNBT(nested), /complexity/)
  })

  it('preserves list element types and parses all numeric and array payloads', async () => {
    const data = Buffer.from(
      '0a000001000162ff02000173fffe03000169fffffffd050001663f8000000600016440000000000000000700016200000002ff0108000173000268690900016c030000000200000001000000020b00016100000001ffffffff0c00017a00000001fffffffffffffffe00',
      'hex'
    )
    assert.deepEqual(await parseNBT(data), {
      name: '',
      type: 'Compound',
      value: [
        { name: 'b', type: 'Byte', value: -1 },
        { name: 's', type: 'Short', value: -2 },
        { name: 'i', type: 'Int', value: -3 },
        { name: 'f', type: 'Float', value: 1 },
        { name: 'd', type: 'Double', value: 2 },
        { name: 'b', type: 'Byte Array', value: [-1, 1] },
        { name: 's', type: 'String', value: 'hi' },
        {
          name: 'l',
          type: 'List',
          value: { elementType: 'Int', values: [1, 2] },
        },
        { name: 'a', type: 'Int Array', value: [-1] },
        { name: 'z', type: 'Long Array', value: ['-2'] },
      ],
    })
  })

  it('reads repository files and refuses paths outside the root', async () => {
    const root = await mkdtemp(Path.join(tmpdir(), 'desktop-assets-'))
    try {
      await mkdir(Path.join(root, 'repo'))
      await writeFile(Path.join(root, 'repo', 'pack.json'), '{}')
      await writeFile(Path.join(root, 'outside.json'), 'secret')
      assert.equal(
        (await readAsset(Path.join(root, 'repo'), 'pack.json')).toString(),
        '{}'
      )
      await assert.rejects(
        readAsset(Path.join(root, 'repo'), '../outside.json'),
        /outside/
      )
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
