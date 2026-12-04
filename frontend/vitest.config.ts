import {defineConfig} from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins:[react()],
  test:{
    environment:'jsdom',
    include:['test/components/**/*.test.tsx'],
    setupFiles:['./test/components/setup.ts'],
    clearMocks:true,
    // Keep full keyboard/typing assertions within their original timeout on local Windows hosts.
    // Parallel jsdom files compete for CPU and make unrelated long evidence-entry tests time out.
    fileParallelism:false,
  },
});
