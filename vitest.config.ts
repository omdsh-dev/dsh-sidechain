import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const browserModulesStub = fileURLToPath(new URL('./tests/browser-modules.stub.ts', import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@deepseek-ai/dsh-client-ui-primitives': browserModulesStub,
      '@deepseek-ai/dsh-client-ui-slots': fileURLToPath(import.meta.resolve('@deepseek-ai/dsh-client-ui-slots/src/client/index.ts')),
    },
  },
  test: {
    include: ['tests/**/*.spec.ts'],
  },
})
