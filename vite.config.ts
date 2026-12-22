import fs from 'node:fs';
import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {defineConfig, loadEnv} from 'vite';

function readWranglerPublicVars(): Record<string, string> {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'wrangler.jsonc'), 'utf8');
    const stripped = raw
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/,\s*([}\]])/g, '$1');
    const parsed = JSON.parse(stripped) as {vars?: Record<string, unknown>};
    const vars: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed.vars ?? {})) {
      if (typeof value === 'string' && value.trim()) vars[key] = value.trim();
    }
    return vars;
  } catch {
    return {};
  }
}

export default defineConfig(({command, mode}) => {
  const env = loadEnv(mode, process.cwd(), '');
  const wranglerVars = readWranglerPublicVars();
  const supabaseUrl =
    process.env.VITE_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    env.VITE_SUPABASE_URL ||
    env.NEXT_PUBLIC_SUPABASE_URL ||
    wranglerVars.VITE_SUPABASE_URL ||
    wranglerVars.NEXT_PUBLIC_SUPABASE_URL ||
    '';
  const supabaseAnonKey =
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    env.VITE_SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    wranglerVars.VITE_SUPABASE_ANON_KEY ||
    wranglerVars.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    '';

  if (command === 'build' && (!supabaseUrl || !supabaseAnonKey)) {
    throw new Error(
      'Refusing to build Vite bundle without public Supabase configuration (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY or wrangler.jsonc vars).',
    );
  }

  return {
    envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
    define: {
      ...(supabaseUrl ? {'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl)} : {}),
      ...(supabaseAnonKey ? {'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(supabaseAnonKey)} : {}),
    },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
