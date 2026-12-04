// Impacchetta il pannello Sveltia CMS (e le librerie che usa) in public/admin/cms/.
// Così il pannello non scarica codice da CDN esterni (unpkg, jsdelivr): niente terzi che vedono
// chi apre il pannello, e nessun codice altrui eseguito con la sessione di chi scrive.
// Gira da solo prima di `npm run dev` e `npm run build`.
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const radice = fileURLToPath(new URL('..', import.meta.url));
const uscita = fileURLToPath(new URL('../public/admin/cms/', import.meta.url));

try {
  rmSync(uscita, { recursive: true, force: true });
} catch {
  // Su Windows la cartella può essere bloccata da un'anteprima aperta: Vite la sovrascrive
}

await build({
  configFile: false,
  root: radice,
  base: './',
  logLevel: 'warn',
  publicDir: false,
  build: {
    outDir: uscita,
    emptyOutDir: false,
    sourcemap: false,
    chunkSizeWarningLimit: 10000,
    rollupOptions: {
      input: fileURLToPath(new URL('./pannello-entry.js', import.meta.url)),
      output: { entryFileNames: 'pannello.js', chunkFileNames: 'parti/[name]-[hash].js', assetFileNames: 'parti/[name]-[hash][extname]' },
    },
  },
});
console.log('pannello impacchettato in public/admin/cms/');
