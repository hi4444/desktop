import * as assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import * as React from 'react'
import { mkdir, writeFile } from 'fs/promises'
import * as Path from 'path'
import { exec } from 'dugite'
import { AssetBrowser } from '../../../src/ui/asset-browser'
import { ModelViewer } from '../../../src/ui/asset-browser/model-viewer'
import { listAssets } from '../../../src/lib/asset-browser'
import { setupEmptyRepository } from '../../helpers/repositories'
import { fireEvent, render, screen, waitFor } from '../../helpers/ui/render'

describe('asset browser', () => {
  it('lists tracked and untracked assets, honors ignore rules and filters full paths', async t => {
    const repository = await setupEmptyRepository(t)
    await mkdir(Path.join(repository.path, 'sounds'))
    await writeFile(Path.join(repository.path, 'sounds', 'step.ogg'), '')
    await writeFile(
      Path.join(repository.path, 'pack.json'),
      '{"name":"Example"}'
    )
    await writeFile(Path.join(repository.path, 'ignored.json'), '{}')
    await writeFile(Path.join(repository.path, '.gitignore'), 'ignored.json\n')
    const added = await exec(['add', '--', 'pack.json'], repository.path)
    assert.equal(added.exitCode, 0)
    const paths = await listAssets(repository)
    assert.ok(paths.includes('pack.json'))
    assert.ok(paths.includes('sounds/step.ogg'))
    assert.ok(!paths.includes('ignored.json'))
    render(<AssetBrowser repository={repository} />)
    await screen.findByRole('button', { name: 'pack.json' })
    fireEvent.change(screen.getByRole('combobox', { name: 'Asset type' }), {
      target: { value: 'Sounds' },
    })
    assert.equal(screen.queryByRole('button', { name: 'pack.json' }), null)
    assert.ok(screen.getByRole('button', { name: 'sounds/step.ogg' }))
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Search asset paths' }),
      { target: { value: 'missing' } }
    )
    assert.ok(screen.getByText('No matching assets.'))
  })

  it('previews JSON, displays invalid input, and refreshes after external changes', async t => {
    const repository = await setupEmptyRepository(t)
    const filePath = Path.join(repository.path, 'pack.json')
    await writeFile(filePath, '{"name":"Example"}')
    render(<AssetBrowser repository={repository} />)
    fireEvent.click(await screen.findByRole('button', { name: 'pack.json' }))
    await screen.findByText('"Example"')
    fireEvent.click(screen.getByRole('button', { name: 'Raw view' }))
    assert.ok(screen.getByText('{"name":"Example"}'))
    await writeFile(filePath, '{broken')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    await waitFor(() =>
      assert.match(screen.getByRole('alert').textContent ?? '', /Invalid JSON/)
    )
    assert.ok(screen.getByText('{broken'))
  })

  it('rotates cube geometry and keeps unsupported models inspectable', async () => {
    const view = render(
      <ModelViewer
        value={{ elements: [{ from: [0, 0, 0], to: [16, 8, 4] }] }}
      />
    )
    const before = view.container
      .querySelector('polygon')
      ?.getAttribute('points')
    fireEvent.change(screen.getByRole('slider', { name: 'Rotate' }), {
      target: { value: '90' },
    })
    assert.notEqual(
      view.container.querySelector('polygon')?.getAttribute('points'),
      before
    )
    view.rerender(<ModelViewer value={{ elements: [{ type: 'mesh' }] }} />)
    assert.ok(
      screen.getByText(
        'No supported cube geometry found. Inspect the model data below.'
      )
    )
  })

  it('loads audio controls and releases object URLs when switching assets', async t => {
    const repository = await setupEmptyRepository(t)
    await writeFile(Path.join(repository.path, 'step.ogg'), 'OggS')
    await writeFile(Path.join(repository.path, 'pack.json'), '{}')
    const revoked: string[] = []
    t.mock.method(URL, 'createObjectURL', () => 'blob:test-audio')
    t.mock.method(URL, 'revokeObjectURL', (url: string) => revoked.push(url))
    const view = render(<AssetBrowser repository={repository} />)
    fireEvent.click(await screen.findByRole('button', { name: 'step.ogg' }))
    await waitFor(() =>
      assert.equal(
        view.container.querySelector('audio')?.getAttribute('src'),
        'blob:test-audio'
      )
    )
    assert.equal(view.container.querySelector('audio')?.controls, true)
    fireEvent.click(screen.getByRole('button', { name: 'pack.json' }))
    await screen.findByRole('button', { name: 'Raw view' })
    assert.deepEqual(revoked, ['blob:test-audio'])
  })
})
