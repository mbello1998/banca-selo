// banca:copia-sincronizada — padroes de segredo (alta precisao) e historico do git.
// Origem: banca-selo-auditoria/scripts/comum/segredos.mjs. Edite la e rode `node tools/sync-comum.mjs`
// (tests/comum.test.mjs confere que a copia da banca-selo-backend esta igual).
import { git } from './git.mjs';
import { SKIP_SEGREDO } from './arquivos.mjs';

// ---------- segredos ----------
// So padroes de alta precisao (provedor + formato). O valor NUNCA vai para a saida.
export const SECRETS = [
  ['chave-aws', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['token-github', /\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/],
  ['token-gitlab', /\bglpat-[A-Za-z0-9_-]{20,}\b/],
  ['chave-openai/anthropic', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}\b/],
  ['token-huggingface', /\bhf_[A-Za-z0-9]{34,}\b/],
  ['chave-stripe', /\b[rs]k_live_[A-Za-z0-9]{20,}\b/],
  ['token-slack', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b|\bxapp-\d-[A-Z0-9]+-\d+-[a-f0-9]{20,}\b/],
  [
    'webhook-slack/discord',
    /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]{20,}|https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{50,}/,
  ],
  ['token-telegram', /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/],
  ['chave-google', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['segredo-oauth-google', /\bGOCSPX-[A-Za-z0-9_-]{20,}\b/],
  ['token-npm', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['token-pypi', /\bpypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{50,}\b/],
  ['chave-sendgrid', /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/],
  ['chave-twilio', /\bSK[0-9a-f]{32}\b/],
  ['chave-azure-storage', /AccountKey=[A-Za-z0-9+/]{86}==/],
  ['chave-privada', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP |ENCRYPTED )?PRIVATE KEY-----/],
  ['senha-em-url', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@'"]+:[^\s@'"$<{]{3,}@[^\s'"]+/i],
  [
    'segredo-literal',
    /\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|senha)\b["']?\s*[:=]\s*["'][^"'\s$<{]{8,}["']/i,
  ],
];
export const PLACEHOLDER = /(?:x{4,}|\*{3,}|changeme|change_me|example|exemplo|placeholder|your[_-]|seu[_-]|<[^>]+>|dummy|fake|redacted|\.\.\.)/i;
// regra do segredo achado na linha (ou null), ignorando exemplo e leitura de variavel de ambiente
export function segredoNaLinha(l) {
  for (const [regra, re] of SECRETS) {
    const m = l.match(re);
    if (m && !PLACEHOLDER.test(m[0]) && !/process\.env|os\.environ|getenv|env\(/.test(l)) return regra;
  }
  return null;
}
// arquivos de texto que nao sao codigo mas guardam segredo com frequencia (so a varredura de segredo le)
export const TEXTO_SEGREDO = /\.(jsonc?|json5|md|mdx|txt|xml|ipynb|ya?ml|toml|ini|cfg|conf|properties|env|tfvars|http|rest)$|(^|[\\/])\.env(\.[\w.-]+)?$/i;
export const LOCKFILE =
  /(^|[\\/])(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock|uv\.lock|Cargo\.lock|go\.sum|composer\.lock|Gemfile\.lock|bun\.lock)$/;

// Linhas adicionadas no historico recente (git log -p) com cara de segredo.
// Segredo apagado do arquivo continua no historico: precisa ser revogado.
export function segredosNoHistorico({ n = 200, cwd = process.cwd() } = {}) {
  const r = git(['log', `-n${n}`, '-p', '-U0', '--no-color', '--no-ext-diff', '--no-textconv', '--format=__C__%h'], { cwd });
  if (r.status !== 0) return { verificado: false, achados: [] };
  const achados = [],
    vistos = new Set();
  let commit = null,
    arq = null;
  for (const l of (r.stdout || '').split(/\r?\n/)) {
    if (l.startsWith('__C__')) {
      commit = l.slice(5);
      continue;
    }
    const f = l.match(/^\+\+\+ b\/(.+)$/);
    if (f) {
      arq = f[1];
      continue;
    }
    // dependencia de terceiros (node_modules, vendor, venv...) nao e codigo do projeto.
    // O marcador de falso positivo NAO vale aqui: comentario nenhum esconde segredo.
    if (!l.startsWith('+') || l.startsWith('+++') || !arq || LOCKFILE.test(arq) || arq.split('/').some((p) => SKIP_SEGREDO.test(p))) continue;
    const regra = segredoNaLinha(l.slice(1));
    if (regra && !vistos.has(arq + regra)) {
      vistos.add(arq + regra);
      achados.push({ at: `${arq} @ ${commit}`, regra });
    }
  }
  return { verificado: true, commits: n, achados };
}
