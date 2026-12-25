/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PLAYER_ORIGIN?: string;
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
