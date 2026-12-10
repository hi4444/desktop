// @ts-check

/** Make repository rules available to ESLint integrations without --rulesdir. */
module.exports = {
  rules: {
    'insecure-random': require('./insecure-random'),
    'no-loosely-typed-webcontents-ipc': require('./no-loosely-typed-webcontents-ipc'),
    'react-no-unbound-dispatcher-props': require('./react-no-unbound-dispatcher-props'),
    'react-proper-lifecycle-methods': require('./react-proper-lifecycle-methods'),
    'react-readonly-props-and-state': require('./react-readonly-props-and-state'),
  },
}
