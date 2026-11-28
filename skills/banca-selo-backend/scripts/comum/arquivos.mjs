// banca:copia-sincronizada — varredura de pastas, arquivo de teste e impressao digital do codigo.
// Origem: banca-selo-auditoria/scripts/comum/arquivos.mjs. Edite la e rode `node tools/sync-comum.mjs`
// (tests/comum.test.mjs confere que a copia da banca-selo-backend esta igual).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.mjs';

// ---------- varredura de pastas (sem git ou projeto inteiro) ----------
export const SKIP_DIR =
  /^(node_modules|dist|build|out|\.git|\.next|\.nuxt|\.astro|\.svelte-kit|\.venv|venv|env|__pycache__|target|vendor|coverage|\.mypy_cache|\.pytest_cache|\.ruff_cache|\.turbo|\.cache|\.tox|site-packages|\.gradle|bin|obj|\.dart_tool|\.idea|Pods)$/;
// Na busca de SEGREDO so fica de fora o que e de terceiros ou cache (vendor, venv, node_modules...).
// bin/, env/, build/, out/, target/ e obj/ entram: um token em bin/deploy.sh ou env/prod.yml e real.
export const SKIP_SEGREDO =
  /^(node_modules|vendor|bower_components|\.git|\.venv|venv|site-packages|__pycache__|\.mypy_cache|\.pytest_cache|\.ruff_cache|\.tox|\.gradle|\.dart_tool|Pods|\.turbo|\.cache|\.next|\.nuxt|\.svelte-kit|\.astro|coverage)$/;
// Arquivo de teste (uma definicao so para auditoria, arch, check e mutate).
export const TEST_FILE =
  /(^|[\\/])(tests?|__tests__|spec|fixtures?|testdata)[\\/]|\.(test|spec)\.[a-z]+$|(^|[\\/])test_[^\\/]+\.py$|_test\.(py|go)$|conftest\.py$|Tests?\.(java|kt|cs)$/i;

export function walk(roots = ['.'], { maxFiles = 25000, skip = SKIP_DIR } = {}) {
  const files = [];
  const go = (d, top) => {
    if (files.length >= maxFiles) return;
    if (!fs.existsSync(d)) {
      console.error(`--src: nao achei ${d}`);
      return;
    }
    if (fs.statSync(d).isFile()) return files.push(path.relative(process.cwd(), d));
    // outro repo/worktree dentro deste (tem .git): nao e codigo deste projeto
    if (!top && fs.existsSync(path.join(d, '.git'))) return;
    for (const n of fs.readdirSync(d, { withFileTypes: true })) {
      if (n.isDirectory()) {
        if (!skip.test(n.name)) go(path.join(d, n.name), false);
        continue;
      }
      if (n.isFile()) files.push(path.relative(process.cwd(), path.join(d, n.name)));
    }
  };
  roots.forEach((r) => go(path.resolve(r), true));
  return files;
}

// ---------- impressao digital do codigo (cache das etapas) ----------
// Muda quando qualquer arquivo rastreado/alterado/novo muda. Barato: so HEAD + stat dos alterados.
export function fingerprint(roots = ['.']) {
  const h = crypto.createHash('sha256');
  const head = git(['rev-parse', 'HEAD']);
  if (head.status === 0) {
    h.update(head.stdout.trim());
    const st = git(['status', '--porcelain=v1', '-z', '--untracked-files=all']);
    // out/ e caches de ferramenta mudam a cada execucao: fora da impressao digital
    const ents = (st.stdout || '')
      .split('\0')
      .filter((e) => e && !/^...(out\/|(.*\/)?(__pycache__|\.pytest_cache|\.mypy_cache|\.ruff_cache)\/)/.test(e))
      .sort();
    const root = git(['rev-parse', '--show-toplevel']).stdout.trim();
    for (const e of ents) {
      const f = path.join(root, e.slice(3));
      h.update(e);
      try {
        const s = fs.statSync(f);
        h.update(`${s.size}:${s.mtimeMs}`);
      } catch {
        h.update('removido');
      }
    }
  } else {
    for (const f of walk(roots).sort()) {
      try {
        const s = fs.statSync(f);
        h.update(`${f}:${s.size}:${s.mtimeMs}`);
      } catch {
        h.update(`${f}:removido`);
      }
    }
  }
  return h.digest('hex').slice(0, 16);
}
