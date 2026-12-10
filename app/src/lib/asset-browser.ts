import { extname, isAbsolute, relative, resolve, sep } from 'path'
import { open, realpath } from 'fs/promises'
import { promisify } from 'util'
import { unzip } from 'zlib'
import { git } from './git'
import { Repository } from '../models/repository'

export const AssetKinds = [
  'NBT',
  'Models',
  'Sounds',
  'JSON',
  'Textures',
  'Animations',
  'Other',
] as const
export type AssetKind = typeof AssetKinds[number]

/** Narrow a type-filter value received from the browser. */
export function isAssetKind(value: string): value is AssetKind {
  return AssetKinds.some(kind => kind === value)
}

/** Classify repository assets without opening them. */
export function assetKind(path: string): AssetKind {
  const normalized = path.replace(/\\/g, '/').toLowerCase()
  const extension = extname(path).toLowerCase()
  if (
    ['.nbt', '.dat', '.schematic', '.schem', '.litematic'].includes(extension)
  ) {
    return 'NBT'
  }
  if (
    extension === '.bbmodel' ||
    normalized.endsWith('.geo.json') ||
    /(?:^|\/)assets\/[^/]+\/models\/.*\.json$/.test(normalized)
  ) {
    return 'Models'
  }
  if (normalized.endsWith('.animation.json')) {
    return 'Animations'
  }
  if (extension === '.png') {
    return 'Textures'
  }
  if (['.ogg', '.wav', '.mp3', '.flac'].includes(extension)) {
    return 'Sounds'
  }
  return extension === '.json' || extension === '.mcmeta' ? 'JSON' : 'Other'
}

/** Include tracked and untracked files, respecting Git ignore rules. */
export async function listAssets(
  repository: Repository
): Promise<ReadonlyArray<string>> {
  const result = await git(
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--'],
    repository.path,
    'listAssets'
  )
  return [...new Set(result.stdout.split('\0').filter(Boolean))].sort()
}

/** Read a bounded regular file, refusing symlinks which escape the repository. */
export async function readAsset(root: string, path: string): Promise<Buffer> {
  const base = await realpath(root)
  const fullPath = await realpath(resolve(base, path))
  const relativePath = relative(base, fullPath)
  if (
    relativePath === '..' ||
    relativePath.startsWith(`..${sep}`) ||
    isAbsolute(relativePath)
  ) {
    throw new Error('Asset is outside the repository')
  }
  const file = await open(fullPath, 'r')
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > 16 * 1024 * 1024) {
      throw new Error('Preview requires a regular file smaller than 16 MiB')
    }
    const buffer = Buffer.alloc(stat.size + 1)
    let bytesRead = 0
    while (bytesRead < buffer.length) {
      const result = await file.read(
        buffer,
        bytesRead,
        buffer.length - bytesRead,
        bytesRead
      )
      if (result.bytesRead === 0) {
        break
      }
      bytesRead += result.bytesRead
    }
    if (bytesRead > stat.size) {
      throw new Error('Asset changed while loading; refresh and try again')
    }
    return buffer.subarray(0, bytesRead)
  } finally {
    await file.close()
  }
}

/** Parse Java big-endian NBT, preserving tag names, types and exact long values. */
export async function parseNBT(input: Buffer): Promise<unknown> {
  const data =
    input[0] === 0x1f || input[0] === 0x78
      ? await promisify(unzip)(input, { maxOutputLength: 16 * 1024 * 1024 })
      : input
  let offset = 0
  let remaining = 100000
  const take = (size: number) => {
    if (size < 0 || offset + size > data.length) {
      throw new Error('Truncated or invalid NBT')
    }
    const start = offset
    offset += size
    return start
  }
  const byte = () => data.readUInt8(take(1))
  const int = () => data.readInt32BE(take(4))
  const readString = () => {
    const length = data.readUInt16BE(take(2))
    return data.toString('utf8', take(length), offset)
  }
  const names = [
    'End',
    'Byte',
    'Short',
    'Int',
    'Long',
    'Float',
    'Double',
    'Byte Array',
    'String',
    'List',
    'Compound',
    'Int Array',
    'Long Array',
  ]
  const payload = (type: number, depth: number): unknown => {
    if (--remaining < 0 || depth > 64) {
      throw new Error('NBT exceeds preview complexity limit')
    }
    switch (type) {
      case 1:
        return data.readInt8(take(1))
      case 2:
        return data.readInt16BE(take(2))
      case 3:
        return int()
      case 4:
        return data.readBigInt64BE(take(8)).toString()
      case 5:
        return data.readFloatBE(take(4))
      case 6:
        return data.readDoubleBE(take(8))
      case 8:
        return readString()
      case 10: {
        const tags = []
        for (let tag = byte(); tag !== 0; tag = byte()) {
          const name = readString()
          tags.push({ name, type: names[tag], value: payload(tag, depth + 1) })
        }
        return tags
      }
      case 7:
      case 9:
      case 11:
      case 12: {
        const child = type === 9 ? byte() : type === 7 ? 1 : type === 11 ? 3 : 4
        const length = int()
        if (
          child > 12 ||
          length < 0 ||
          length > remaining ||
          (child === 0 && length > 0)
        ) {
          throw new Error('Invalid NBT array or list length')
        }
        const values = Array.from({ length }, () => payload(child, depth + 1))
        return type === 9 ? { elementType: names[child], values } : values
      }
      default:
        throw new Error(`Unsupported NBT tag ${type}`)
    }
  }
  const type = byte()
  if (type !== 10) {
    throw new Error(
      'Expected a Java NBT root compound; Bedrock NBT is not supported'
    )
  }
  const name = readString()
  const value = payload(type, 0)
  if (offset !== data.length) {
    throw new Error('Unexpected bytes after NBT root')
  }
  return { name, type: 'Compound', value }
}
