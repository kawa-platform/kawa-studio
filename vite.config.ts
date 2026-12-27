import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

// kawa serves the built assets from its own classpath, under /admin.
const BASE = '/admin/';

/// Matches modules of the given packages, for a code-splitting group.
const nodeModules = (...packages: string[]): RegExp =>
    new RegExp(`[\\\\/]node_modules[\\\\/](${packages.join('|')})[\\\\/]`);

export default defineConfig({
    plugins: [vue()],
    base: BASE,
    resolve: {
        alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    build: {
        outDir: 'dist',
        rolldownOptions: {
            output: {
                codeSplitting: {
                    groups: [
                        { name: 'vendor', test: nodeModules('vue', 'vue-router', 'pinia', 'reka-ui') },
                        { name: 'query', test: nodeModules('@tanstack/vue-query', '@tanstack/vue-table') },
                        {
                            name: 'editor',
                            test: nodeModules('@codemirror/view', '@codemirror/state', '@codemirror/language', '@codemirror/autocomplete'),
                        },
                    ],
                },
            },
        },
    },
    server: {
        port: 5173,
        // The gateway's CORS allowedOrigins and OAuth redirectUris only list :5173, so fail
        // instead of silently falling back to :5174 when the port is taken.
        strictPort: true,
    },
    test: {
        environment: 'jsdom',
        include: ['src/**/*.spec.ts'],
        // Vitest forces `base` to '/', so give the code under test the real BASE_URL.
        env: { BASE_URL: BASE },
    },
});
