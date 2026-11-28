// banca:copia-sincronizada — detectores de texto (debug, CLI, conflito, suspeitas) e fim do relatorio.
// Origem: banca-selo-auditoria/scripts/comum/detectores.mjs. Edite la e rode `node tools/sync-comum.mjs`
// (tests/comum.test.mjs confere que a copia da banca-selo-backend esta igual).
import path from 'node:path';
import { SECRETS, segredoNaLinha } from './segredos.mjs';

// ---------- detectores de texto (varredura de codigo: auditoria e backend) ----------
// Padrao de texto e SUSPEITA ate o fp-check confirmar; so DEBUG (fora de CLI) e CONFLICT viram teto.
export const DEBUG = [
  ['console.log', /^\s*console\.(log|debug|dir|trace)\(/, /\.(m?[jt]sx?|cjs|cts|mts)$/i],
  ['debugger', /^\s*debugger\s*;?\s*$/, /\.(m?[jt]sx?|cjs|cts|mts)$/i],
  ['print()', /^\s*print\(/, /\.py$/i],
  ['breakpoint/pdb', /^\s*(breakpoint\(\)|import i?pdb|i?pdb\.set_trace\(\))/, /\.py$/i],
  ['fmt.Println', /^\s*fmt\.Print(ln|f)?\(/, /\.go$/i],
  ['dbg!', /\bdbg!\(/, /\.rs$/i],
  ['var_dump/dd', /^\s*(var_dump|dd|dump)\(/, /\.php$/i],
  ['System.out.println', /^\s*System\.(out|err)\.print(ln)?\(/, /\.(java|kt)$/i],
];
// CLI/script: saida no console e o produto, nao sobra de debug (vira suspeita, nao teto).
// Script rodado direto (__main__) que NAO sobe servidor tambem e CLI.
const CLI = /\bargparse\b|\bimport click\b|\bimport typer\b|\bsys\.argv\b|\bcommander\b|\byargs\b|process\.argv|^#!/m;
const MAIN = /^if __name__ == ["']__main__["']\s*:/m;
const SERVIDOR = /serve_forever|HTTPServer|TCPServer|\.listen\(|app\.run\(|uvicorn|createServer|gunicorn|web\.run_app|FastAPI|Express|gin\.Default|actix_web/;
export const ehCli = (f, txt) =>
  /(^|[\\/])(bin|scripts?|cli|cmd|tools?)[\\/]/i.test(f) || CLI.test(txt.slice(0, 4000)) || (MAIN.test(txt) && !SERVIDOR.test(txt));
export const CONFLICT = /^(<{7}|>{7})( |$)|^={7}$/;
export const SUSPEITAS_COMUNS = [
  // SQL: a linha tem forma de SQL (SELECT..FROM, INSERT INTO, UPDATE x SET, DELETE FROM) E interpolacao
  [
    'sql-montado-com-string',
    /^(?=.*\b(?:SELECT\b.*\bFROM|INSERT\s+INTO|UPDATE\s+[\w."`[\]]+\s+SET|DELETE\s+FROM)\b)(?=.*(?:\$\{|\bf["'][^"']*\{|["'`]\s*\+\s*\w|\w\s*\+\s*["'`]|%\s*\(|["']\s*%\s*\w|\.format\(|#\{))/i,
  ], // banca:ok definicao do detector
  ['catch-vazio', /catch\s*(\([^)]*\))?\s*\{\s*\}|except(\s+[\w.,() ]+)?\s*:\s*pass\b|if err != nil \{\s*\}/], // banca:ok definicao do detector
  [
    'http-sem-timeout',
    /\brequests\.(get|post|put|patch|delete|head|request)\((?!.*\btimeout\b)|\bhttpx\.(get|post|put|patch|delete)\((?!.*\btimeout\b)|\burlopen\((?!.*\btimeout\b)|\bhttp\.Get\(|\bhttp\.DefaultClient\b/,
  ], // banca:ok definicao do detector
  [
    'subprocess-sem-timeout',
    /\bsubprocess\.(run|call|check_call|check_output)\((?!.*\btimeout\b)|\bexecSync\((?!.*\btimeout\b)|\bspawnSync\((?!.*\btimeout\b)/,
  ], // banca:ok definicao do detector
  ['sleep-bloqueante', /\btime\.sleep\(|\bAtomics\.wait\(|\bthread::sleep\(|\bTime\.sleep\b/], // banca:ok definicao do detector
  ['cors-aberto', /Access-Control-Allow-Origin['"]?\s*[,:]\s*['"]\*['"]|cors\(\s*\)|origins?\s*[:=]\s*\[?\s*['"]\*['"]/i], // banca:ok definicao do detector
  ['verificacao-tls-desligada', /verify\s*=\s*False|rejectUnauthorized\s*:\s*false|InsecureSkipVerify\s*:\s*true|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/], // banca:ok definicao do detector
  ['eval/exec', /(?<![\w.])(eval|exec)\(|new Function\(|child_process.*exec\(|shell\s*=\s*True/], // banca:ok definicao do detector
  [
    'desserializacao-insegura',
    /\bpickle\.loads?\(|\byaml\.load\((?![^)]*SafeLoader)|\bunserialize\(|\bObjectInputStream\b|\bmarshal\.loads\(|\bBinaryFormatter\b/,
  ], // banca:ok definicao do detector
  [
    'xss-html-cru',
    /\.innerHTML\s*=(?!\s*["'`][^"'`$]*["'`]\s*;?\s*$)|dangerouslySetInnerHTML|\bv-html=|\|\s*safe\b|\bmark_safe\(|autoescape\s+off|\{\{\{[^}]+\}\}\}|<%-/, // banca:ok definicao do detector
  ],
  ['comando-montado', /\bos\.system\(|\bos\.popen\(|\bRuntime\.getRuntime\(\)\.exec\(|\bexec\.Command\("(sh|bash|cmd)"|\bProcess\.Start\(/], // banca:ok definicao do detector
  [
    'caminho-de-arquivo-do-usuario',
    /\b(open|readFile|readFileSync|createReadStream|send_file|sendFile|File\.ReadAll\w*)\([^)]*\b(req|request)\.(query|params|body|args|GET|POST|files)/,
  ], // banca:ok definicao do detector
  [
    'log-de-segredo',
    /\b(console\.(log|info|warn|error|debug)|logger\.\w+|logging\.\w+|log\.\w+|print)\([^)]*\b(password|passwd|senha|secret|token|api_?key|authorization)\b/i,
  ], // banca:ok definicao do detector
  ['jwt-sem-verificar', /\bjwt\.decode\(\s*[\w.]+\s*\)|verify_signature['"]?\s*:\s*False|\balgorithms\s*=\s*\[\s*['"]none['"]/i], // banca:ok definicao do detector
  [
    'aleatorio-inseguro',
    /Math\.random\(\)[^;\n]*\b(token|senha|password|secret|otp|salt|nonce|codigo)\b|\b(token|senha|password|secret|otp|salt|nonce)\w*\s*=[^;\n]*Math\.random\(\)|\brandom\.(random|randint|choice|choices)\([^)]*\)[^\n]*\b(token|password|secret|otp|salt)\b/i,
  ], // banca:ok definicao do detector
];
// Entrada controlada pelo atacante na mesma linha: a suspeita sobe de prioridade (config, env e
// constantes NAO sao entrada do atacante).
export const ENTRADA =
  /\b(req|request)\.(query|params|body|args|form|json|GET|POST|headers|cookies|files|data)\b|\binput\(|\bsys\.argv\b|\bprocess\.argv\b|\bctx\.(query|params|request)\b|\bc\.(Query|Param|PostForm)\(/;

// Uma linha de codigo: segredo, conflito de merge, sobra de debug (em CLI vira suspeita) e suspeitas.
// ctx: { f, ehTeste, ehC, regras, pularNoTeste: regex das regras ignoradas em arquivo de teste }
// achados: { segredos, conflitos, debug, suspeitas } (arrays, recebem push)
// "banca:ok" na linha = falso positivo justificado de SUSPEITA (o antigo "contrato:ok" ainda vale).
export function analisarLinha(l, at, { f, ehTeste, ehC, regras, pularNoTeste }, achados) {
  const ok = /banca:ok|contrato:ok/.test(l);
  // segredo e sempre verificado: o marcador de falso positivo vale so para suspeita, nunca esconde credencial
  {
    const regra = segredoNaLinha(l);
    if (regra) achados.segredos.push({ at, regra });
  }
  if (CONFLICT.test(l)) achados.conflitos.push({ at });
  const limpa = () => (SECRETS.some(([, re]) => re.test(l)) ? '(linha omitida: parece ter segredo)' : l.trim().slice(0, 120));
  if (!ehTeste && !ok && !/\b(noqa|eslint-disable|nolint)\b/.test(l)) {
    for (const [regra, re, ext] of DEBUG)
      if (ext.test(f) && re.test(l)) {
        (ehC ? achados.suspeitas : achados.debug).push({ at, regra: ehC ? `saida-no-console (${regra}, CLI)` : regra, linha: limpa() });
        break;
      }
  }
  if (ok) return;
  for (const [regra, re] of regras) {
    if (!re.test(l) || (regra === 'eval/exec' && /\.(ya?ml|toml|ini|cfg)$/i.test(f)) || (ehTeste && pularNoTeste.test(regra))) continue;
    achados.suspeitas.push({ at, regra, linha: limpa(), ...(ENTRADA.test(l) ? { entradaDoUsuario: true } : {}) });
  }
}

// Fim do relatorio no console (igual na auditoria e no backend).
export function imprimirFim(L, { naoVerificado, caps, outFile, t0 }) {
  if (naoVerificado.length) L(`\nnao verificado ...\n${naoVerificado.map((x) => '  ' + x).join('\n')}`);
  L('\nTETOS DE NOTA');
  if (!Object.keys(caps).length) L('  nenhum — todas as checagens passaram');
  for (const [k, v] of Object.entries(caps))
    L(
      `  ${k} <= ${v.teto}\n${v.motivos
        .slice(0, 4)
        .map((m) => '    - ' + m)
        .join('\n')}${v.motivos.length > 4 ? `\n    (+${v.motivos.length - 4})` : ''}`,
    );
  L(`\nrelatorio: ${path.relative(process.cwd(), outFile)}  (${((Date.now() - t0) / 1000).toFixed(1)} s)\n`);
}
