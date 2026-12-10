// @ts-check

import { it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { TSESLint } from '@typescript-eslint/utils'
import plugin from '@typescript-eslint/eslint-plugin'
import { ESLint } from 'eslint'
import assert from 'node:assert/strict'

it('loads all Desktop rules through ordinary ESLint configuration without --rulesdir', async () => {
  // Isolate repository rules from unrelated plugins under the test runner's ESM hooks.
  /** @type {import('eslint').Linter.RulesRecord} */
  const rules = {
    'desktop/insecure-random': 'error',
    'desktop/no-loosely-typed-webcontents-ipc': 'error',
    'desktop/react-no-unbound-dispatcher-props': 'error',
    'desktop/react-proper-lifecycle-methods': 'error',
    'desktop/react-readonly-props-and-state': 'error',
  }
  const eslint = new ESLint({
    useEslintrc: false,
    baseConfig: { plugins: ['desktop'], rules },
  })
  const [result] = await eslint.lintText('Math.random()\n', {
    filePath: 'app/src/example.ts',
  })
  assert.ok(
    result.messages.some(
      message => message.ruleId === 'desktop/insecure-random'
    )
  )
  assert.ok(
    !result.messages.some(message =>
      message.message.includes('Definition for rule')
    )
  )
  const config = await eslint.calculateConfigForFile('app/src/example.ts')
  for (const name of [
    'insecure-random',
    'no-loosely-typed-webcontents-ipc',
    'react-no-unbound-dispatcher-props',
    'react-proper-lifecycle-methods',
    'react-readonly-props-and-state',
  ]) {
    assert.equal(config.rules[`desktop/${name}`][0], 'error')
  }
})

it('preserves empty-interface checks without banning empty object types', () => {
  const ruleTester = new TSESLint.RuleTester({
    parser: fileURLToPath(import.meta.resolve('@typescript-eslint/parser')),
  })

  const options = [{ allowInterfaces: 'never', allowObjectTypes: 'always' }]
  ruleTester.run(
    '@typescript-eslint/no-empty-object-type',
    plugin.rules['no-empty-object-type'],
    {
      valid: [
        'export type Empty = {}',
        'export interface IProps { readonly value: string }',
        `export interface IFirst { readonly first: string }
         export interface ISecond { readonly second: string }
         export interface ICombined extends IFirst, ISecond {}`,
      ].map(code => ({ code, options })),
      invalid: [
        {
          code: 'export interface IEmpty {}',
          options,
          errors: [{ messageId: 'noEmptyInterface' }],
        },
        {
          code: `export interface IBase { readonly value: string }
                 export interface IEmpty extends IBase {}`,
          options,
          errors: [{ messageId: 'noEmptyInterfaceWithSuper' }],
        },
      ],
    }
  )
})
