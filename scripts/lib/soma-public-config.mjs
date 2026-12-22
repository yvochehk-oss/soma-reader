import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

function readEnvFile(path) {
  return readFile(path, "utf8").then((text) => {
    const map = {};
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const equals = trimmed.indexOf("=");
      if (equals <= 0) continue;
      const key = trimmed.slice(0, equals).trim();
      let value = trimmed.slice(equals + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      map[key] = value;
    }
    return map;
  }).catch(() => ({}));
}

async function loadEnvFiles() {
  const merged = {};
  for (const candidate of [".env", ".env.local", ".env.production"]) {
    Object.assign(merged, await readEnvFile(resolve(candidate)));
  }
  return merged;
}

async function loadWranglerPublicVars() {
  try {
    const raw = await readFile(resolve("wrangler.jsonc"), "utf8");
    const stripped = raw
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/,\s*([}\]])/g, "$1");
    const parsed = JSON.parse(stripped);
    const vars = {};
    for (const [key, value] of Object.entries(parsed?.vars ?? {})) {
      if (typeof value === "string" && value.trim()) vars[key] = value.trim();
    }
    return vars;
  } catch {
    return {};
  }
}

export async function getSupabasePublicConfig() {
  const [fileEnv, wranglerVars] = await Promise.all([loadEnvFiles(), loadWranglerPublicVars()]);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    || process.env.VITE_SUPABASE_URL
    || fileEnv.NEXT_PUBLIC_SUPABASE_URL
    || fileEnv.VITE_SUPABASE_URL
    || wranglerVars.NEXT_PUBLIC_SUPABASE_URL
    || wranglerVars.VITE_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    || process.env.VITE_SUPABASE_ANON_KEY
    || fileEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY
    || fileEnv.VITE_SUPABASE_ANON_KEY
    || wranglerVars.NEXT_PUBLIC_SUPABASE_ANON_KEY
    || wranglerVars.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error(
      "Supabase public URL/key are required. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in the environment (or .env / wrangler.jsonc) before running this script."
    );
  }
  return { url: url.replace(/\/$/, ""), key };
}
