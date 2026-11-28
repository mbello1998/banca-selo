// Ajudantes dos testes (identico nas 3 skills; tools/sync-comum.mjs copia).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SKILL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const script = (nome) => path.join(SKILL, 'scripts', nome);

// Segredos falsos montados em tempo de execucao: nada com cara de token fica versionado no repo.
export const fake = {
  github: () => 'gh' + 'p_' + 'A1b2C3d4'.repeat(5),
  aws: () => 'AK' + 'IA' + 'ABCDEFGHIJKLMNOP',
  urlComSenha: () => 'https://usuario:' + 'senha' + '123@host.local/',
  slackHook: () => 'https://hooks.slack' + '.com/services/T0000/B0000/' + 'x1Y2z3'.repeat(4),
};

// Pasta temporaria com os arquivos dados ({ 'a/b.txt': 'conteudo' }); git opcional.
export function fixture(files, { git = false, commits } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'banca-teste-'));
  const escrever = (fs2) => {
    for (const [f, c] of Object.entries(fs2)) {
      const p = path.join(dir, f);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      if (c === null) fs.rmSync(p, { force: true });
      else fs.writeFileSync(p, c);
    }
  };
  escrever(files);
  if (git) {
    const g = (...a) =>
      spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, encoding: 'utf8', timeout: 30000 });
    g('init', '-q');
    if (commits)
      for (const c of commits) {
        escrever(c);
        g('add', '-A');
        g('commit', '-q', '-m', 'teste', '--allow-empty');
      }
  }
  return { dir, limpar: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

// Roda um script da skill na pasta dada; devolve codigo, saida e o JSON gerado (se houver).
export function rodar(nome, argv = [], { cwd, env, json, timeout = 120000 } = {}) {
  const r = spawnSync(process.execPath, [script(nome), ...argv], { cwd, encoding: 'utf8', env: { ...process.env, ...env }, timeout });
  const out = (r.stdout || '') + (r.stderr || '');
  let dados = null;
  if (json) {
    try {
      dados = JSON.parse(fs.readFileSync(path.join(cwd, json), 'utf8'));
    } catch {
      dados = null; /* banca:ok o teste confere o null */
    }
  }
  return { code: r.status, out, json: dados };
}

// Igual ao rodar, mas sem travar o processo do teste: use quando o teste serve HTTP no proprio processo
// (com spawnSync o servidor do teste nunca responde).
export function rodarAsync(nome, argv = [], { cwd, env, json, timeout = 180000 } = {}) {
  return new Promise((ok) => {
    const p = spawn(process.execPath, [script(nome), ...argv], { cwd, env: { ...process.env, ...env } });
    let out = '';
    p.stdout.on('data', (d) => {
      out += d;
    });
    p.stderr.on('data', (d) => {
      out += d;
    });
    const t = setTimeout(() => p.kill(), timeout);
    p.on('close', (code) => {
      clearTimeout(t);
      let dados = null;
      if (json) {
        try {
          dados = JSON.parse(fs.readFileSync(path.join(cwd, json), 'utf8'));
        } catch {
          dados = null; /* banca:ok o teste confere o null */
        }
      }
      ok({ code, out, json: dados });
    });
  });
}

// PATH so com a pasta do node: simula maquina sem mvn/python/go etc.
export const pathSoNode = () => ({ PATH: path.dirname(process.execPath), Path: path.dirname(process.execPath) });
