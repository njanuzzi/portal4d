import { defineConfig } from 'vitest/config';

// Config próprio (não estende vite.config.ts) — os testes são lógica pura,
// sem precisar do plugin React nem do watcher do Vite, e carregar o
// vite.config.ts aqui deixava o processo do `vitest run` sem fechar no final.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
  },
});
