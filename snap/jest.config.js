// snaps-jest 10 pulls in ESM-only deps (@metamask/utils 12 etc.); transpile them to CommonJS for jest 29.
module.exports = {
  preset: '@metamask/snaps-jest',
  transform: {
    '^.+\\.(t|j)sx?$': ['ts-jest', { tsconfig: { module: 'CommonJS', moduleResolution: 'node', esModuleInterop: true, allowJs: true, isolatedModules: true } }],
  },
  transformIgnorePatterns: ['/node_modules/(?!(@metamask|@noble|@scure|@ethereumjs|superstruct|@chainsafe|uuid|nanoid|lodash-es|@ethersproject|immer|eth-[a-z-]+)/)'],
  testTimeout: 60000,
};
