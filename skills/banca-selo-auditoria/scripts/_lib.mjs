// Utilitarios dos scripts da banca-selo · auditoria.
// Zero dependencias externas: so Node 18+.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Codigo compartilhado com a banca-selo-backend (scripts/comum/: copia sincronizada, conferida por teste).
export * from './comum/processo.mjs';
export * from './comum/git.mjs';
export * from './comum/arquivos.mjs';
export * from './comum/segredos.mjs';
export * from './comum/plano.mjs';
export * from './comum/detectores.mjs';
