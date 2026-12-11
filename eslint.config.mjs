import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Keamanan (fase 2e): browser tidak boleh akses Supabase langsung. Semua data lewat app/api/* (requireApiAuth)
// dengan client service role di lib/supabaseAdmin.ts (server-only). Lihat README "Security model".
const SUPABASE_CLIENT_ONLY_IN_ADMIN = {
  name: "@supabase/supabase-js",
  importNames: ["createClient"],
  message: "Buat client Supabase hanya di lib/supabaseAdmin.ts (server). Browser memakai API /api/* lewat lib/apiClient.ts.",
};
const NO_ANON_CLIENT = {
  group: ["**/supabaseClient", "**/supabaseClient.*"],
  message: "Anon client sudah dihapus (fase 2e). Pakai route /api/* + lib/apiClient.ts.",
};
const NO_ADMIN_IN_CLIENT = {
  name: "@/lib/supabaseAdmin",
  message: "supabaseAdmin (service role) hanya untuk kode server: route handler, server component, lib/*Data.ts.",
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["**/*.{ts,tsx,js,mjs}"],
    ignores: ["lib/supabaseAdmin.ts", "scripts/**"],
    rules: {
      "no-restricted-imports": ["error", { paths: [SUPABASE_CLIENT_ONLY_IN_ADMIN], patterns: [NO_ANON_CLIENT] }],
    },
  },
  {
    // Komponen client: juga dilarang import supabaseAdmin (aturan di atas di-override, jadi diulang di sini)
    files: ["components/**/*.{ts,tsx}", "app/**/*Client.tsx", "lib/apiClient.ts", "lib/storage.ts"],
    rules: {
      "no-restricted-imports": ["error", { paths: [SUPABASE_CLIENT_ONLY_IN_ADMIN, NO_ADMIN_IN_CLIENT], patterns: [NO_ANON_CLIENT] }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
