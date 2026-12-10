import * as React from 'react'
import { basename, dirname, extname } from 'path'
import { Repository } from '../../models/repository'
import {
  assetKind,
  AssetKind,
  AssetKinds,
  isAssetKind,
  listAssets,
  parseNBT,
  readAsset,
} from '../../lib/asset-browser'
import { ModelViewer } from './model-viewer'
import { isAssetModel, pngDataURL } from '../../lib/asset-model'
export { ModelViewer }

/** Expandable JSON/NBT data, with lazy child rendering and bounded collections. */
function DataTree({
  value,
  name = 'root',
  depth = 0,
}: {
  readonly value: unknown
  readonly name?: string
  readonly depth?: number
}) {
  const [expanded, setExpanded] = React.useState(depth === 0)
  const toggleExpanded = React.useCallback(
    () => setExpanded(current => !current),
    []
  )
  if (typeof value !== 'object' || value === null) {
    return (
      <div className="asset-value">
        <strong>{name}: </strong>
        {String(JSON.stringify(value))}
      </div>
    )
  }
  const entries = Object.entries(value)
  return (
    <div className="asset-tree">
      <button type="button" aria-expanded={expanded} onClick={toggleExpanded}>
        {expanded ? '▾' : '▸'} {name} ({entries.length})
      </button>
      {expanded &&
        depth < 64 &&
        entries
          .slice(0, 500)
          .map(([key, child]) => (
            <DataTree key={key} name={key} value={child} depth={depth + 1} />
          ))}
      {expanded && entries.length > 500 && (
        <p>Showing first 500 entries. Use raw view for the full document.</p>
      )}
      {expanded && depth >= 64 && (
        <p>Tree depth limit reached. Use raw view.</p>
      )}
    </div>
  )
}

interface IPreview {
  readonly path: string
  readonly value?: unknown
  readonly raw?: string
  readonly audio?: string
  readonly image?: string
  readonly error?: string
}

/** Repository-wide, read-only asset browser. */
export function AssetBrowser({
  repository,
}: {
  readonly repository: Repository
}) {
  const [paths, setPaths] = React.useState<ReadonlyArray<string>>([])
  const [query, setQuery] = React.useState('')
  const [kind, setKind] = React.useState<AssetKind | 'All'>('All')
  const [selected, setSelected] = React.useState('')
  const [preview, setPreview] = React.useState<IPreview | null>(null)
  const [error, setError] = React.useState('')
  const [loading, setLoading] = React.useState(true)
  const [revision, setRevision] = React.useState(0)
  const [raw, setRaw] = React.useState(false)
  const changeQuery = React.useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.currentTarget.value),
    []
  )
  const changeKind = React.useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      const value = e.currentTarget.value
      if (value === 'All' || isAssetKind(value)) {
        setKind(value)
      }
    },
    []
  )
  const refresh = React.useCallback(
    () => setRevision(current => current + 1),
    []
  )
  const selectAsset = React.useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) =>
      setSelected(e.currentTarget.dataset.path ?? ''),
    []
  )
  const toggleRaw = React.useCallback(() => setRaw(current => !current), [])
  const audioError = React.useCallback(
    () =>
      setPreview({
        path: selected,
        error:
          'This sound could not be decoded. The codec may not be supported.',
      }),
    [selected]
  )
  React.useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    listAssets(repository)
      .then(files => {
        if (!cancelled) {
          setPaths(files)
          setLoading(false)
        }
      })
      .catch(e => {
        if (!cancelled) {
          setError(String(e))
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [repository.path, revision])
  React.useEffect(() => {
    let cancelled = false
    let audioURL: string | undefined
    setPreview(null)
    setRaw(false)
    if (selected !== '') {
      const load = async () => {
        try {
          const buffer = await readAsset(repository.path, selected)
          const category = assetKind(selected)
          if (cancelled) {
            return
          }
          if (category === 'Sounds') {
            const mime =
              extname(selected).toLowerCase() === '.ogg'
                ? 'audio/ogg'
                : extname(selected).toLowerCase() === '.mp3'
                ? 'audio/mpeg'
                : extname(selected).toLowerCase() === '.flac'
                ? 'audio/flac'
                : 'audio/wav'
            audioURL = URL.createObjectURL(
              new Blob([new Uint8Array(buffer)], { type: mime })
            )
            setPreview({ path: selected, audio: audioURL })
          } else if (category === 'Textures') {
            setPreview({ path: selected, image: pngDataURL(buffer) })
          } else if (category === 'NBT') {
            const value = await parseNBT(buffer)
            if (!cancelled) {
              setPreview({
                path: selected,
                value,
                raw: JSON.stringify(value, null, 2),
              })
            }
          } else if (
            category === 'JSON' ||
            category === 'Models' ||
            category === 'Animations'
          ) {
            const text = buffer.toString('utf8').replace(/^\uFEFF/, '')
            try {
              setPreview({ path: selected, value: JSON.parse(text), raw: text })
            } catch (e) {
              setPreview({
                path: selected,
                raw: text,
                error: `Invalid JSON: ${String(e)}`,
              })
            }
          } else {
            setPreview({
              path: selected,
              error: 'No specialized viewer for this file type.',
            })
          }
        } catch (e) {
          if (!cancelled) {
            setPreview({ path: selected, error: String(e) })
          }
        }
      }
      void load()
    }
    return () => {
      cancelled = true
      if (audioURL !== undefined) {
        URL.revokeObjectURL(audioURL)
      }
    }
  }, [repository.path, selected, revision])
  const filtered = paths.filter(
    path =>
      (kind === 'All' || assetKind(path) === kind) &&
      path.toLowerCase().includes(query.toLowerCase())
  )
  const groups = new Map<string, string[]>()
  for (const path of filtered.slice(0, 3000)) {
    const group = `${assetKind(path)} / ${dirname(path)}`
    const existing = groups.get(group) ?? []
    existing.push(path)
    groups.set(group, existing)
  }
  return (
    <div className="asset-browser">
      <aside className="asset-files" aria-label="Repository assets">
        <div className="asset-tools">
          <input
            aria-label="Search asset paths"
            placeholder="Search asset paths"
            value={query}
            onChange={changeQuery}
          />
          <select aria-label="Asset type" value={kind} onChange={changeKind}>
            {['All', ...AssetKinds].map(type => (
              <option key={type}>{type}</option>
            ))}
          </select>
          <button type="button" onClick={refresh}>
            Refresh
          </button>
        </div>
        <p role="status">
          {loading ? 'Loading assets…' : `${filtered.length} files`}
        </p>
        {error && <p role="alert">{error}</p>}
        {!loading && filtered.length === 0 && <p>No matching assets.</p>}
        {filtered.length > 3000 && (
          <p>Showing first 3,000 matches. Narrow your search to see more.</p>
        )}
        {[...groups]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([group, files]) => (
            <section key={group}>
              <h3>{group}</h3>
              {files.map(path => (
                <button
                  type="button"
                  key={path}
                  aria-label={path}
                  data-path={path}
                  aria-pressed={selected === path}
                  onClick={selectAsset}
                >
                  {basename(path)}
                </button>
              ))}
            </section>
          ))}
      </aside>
      <main className="asset-preview" aria-label="Asset preview">
        <h2>{selected || 'Repository assets'}</h2>
        {!selected && (
          <p>
            Browse files from the working directory. Select an NBT, Blockbench,
            sound or JSON asset to preview it.
          </p>
        )}
        {selected && preview === null && <p role="status">Loading preview…</p>}
        {preview?.error && <p role="alert">{preview.error}</p>}
        {preview?.image && (
          <img
            className="asset-texture"
            src={preview.image}
            alt={preview.path}
          />
        )}
        {preview?.audio && (
          // Arbitrary repository sound assets do not have a caption track.
          // eslint-disable-next-line jsx-a11y/media-has-caption
          <audio
            key={preview.audio}
            controls={true}
            preload="metadata"
            src={preview.audio}
            onError={audioError}
          />
        )}
        {preview?.raw !== undefined && (
          <>
            <button type="button" aria-pressed={raw} onClick={toggleRaw}>
              {raw ? 'Structured view' : 'Raw view'}
            </button>
            {raw || preview.error ? (
              <pre>{preview.raw}</pre>
            ) : (
              <>
                {(assetKind(preview.path) === 'Models' ||
                  isAssetModel(preview.value)) && (
                  <ModelViewer
                    key={`${preview.path}:${revision}`}
                    value={preview.value}
                    repositoryPath={repository.path}
                    path={preview.path}
                    paths={paths}
                  />
                )}
                {assetKind(preview.path) === 'Animations' && (
                  <p>
                    Select a GeckoLib model and choose this file in its
                    Animation file menu to preview these clips.
                  </p>
                )}
                <DataTree key={preview.path} value={preview.value} />
              </>
            )}
          </>
        )}
      </main>
    </div>
  )
}
