'use strict';
// Secret redaction inside command lines (design class: Redactor; FR-CM-05, PRIV-04).
// Best-effort pattern matching, documented as such: it masks values that LOOK like credentials in common
// forms. It cannot recognise every secret. Text typed at interactive prompts is never captured at all.
const MASK = '***';
const VALUE = String.raw`("[^"]*"|'[^']*'|[^\s"']+)`;   // quoted or bare value
const SECRET_WORD = String.raw`(?:password|passwd|passphrase|pass|pwd|token|secret|api[-_]?key|access[-_]?key|private[-_]?key|client[-_]?secret)`;

// Each rule: name, regex (global, case-insensitive) and a replacer keeping the non-secret part.
const RULES = Object.freeze([
  // --password=x, --password x, -Password x, --api-key x, -pass pass:x (openssl)
  { name: 'option', re: new RegExp(String.raw`(^|\s)(--?${SECRET_WORD}(?:=|\s+))${VALUE}`, 'gi'), keep: (m, a, b) => `${a}${b}${MASK}` },
  // NAME=value where NAME contains a secret word (shell env assignment, also `export`, `set`)
  { name: 'assignment', re: new RegExp(String.raw`(^|[\s;&|(])((?:[A-Za-z_][A-Za-z0-9_]*)?${SECRET_WORD}[A-Za-z0-9_]*=)${VALUE}`, 'gi'), keep: (m, a, b) => `${a}${b}${MASK}` },
  // PowerShell: $env:API_TOKEN = "x"
  { name: 'ps-env', re: new RegExp(String.raw`(\$env:[A-Za-z0-9_]*${SECRET_WORD}[A-Za-z0-9_]*\s*=\s*)${VALUE}`, 'gi'), keep: (m, a) => `${a}${MASK}` },
  // ConvertTo-SecureString "x" -AsPlainText / -String "x"
  { name: 'ps-securestring', re: new RegExp(String.raw`(ConvertTo-SecureString\s+(?:-String\s+)?)${VALUE}`, 'gi'), keep: (m, a) => `${a}${MASK}` },
  // HTTP authorization headers
  { name: 'authorization', re: /(Authorization:\s*(?:Bearer|Basic|Token|Digest)?\s*)([^\s"']+)/gi, keep: (m, a) => `${a}${MASK}` },
  // Credentials in URLs: scheme://user:secret@host
  { name: 'url-credentials', re: /([a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:)([^\s@/]+)(@)/gi, keep: (m, a, b, c) => `${a}${MASK}${c}` },
  // curl/wget -u user:secret, --user=user:secret
  { name: 'user-option', re: new RegExp(String.raw`((?:^|\s)(?:-u|--user)(?:=|\s+)[^\s:"']+:)${VALUE}`, 'g'), keep: (m, a) => `${a}${MASK}` },
  // mysql/mariadb -psecret (attached form only for these clients; `mkdir -p dir` stays untouched)
  { name: 'mysql-p', re: /(\b(?:mysql|mysqldump|mysqladmin|mariadb|mariadb-dump)\b[^\n]*?\s-p)([^\s]+)/gi, keep: (m, a) => `${a}${MASK}` },
  // sshpass -p secret
  { name: 'sshpass', re: /(\bsshpass\s+-p\s*)(\S+)/gi, keep: (m, a) => `${a}${MASK}` },
  // Well-known token formats appearing anywhere
  { name: 'token-format', re: /\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9]{20,})\b/g, keep: () => MASK },
]);

class Redactor {
  // Returns { text, redacted, rules } where rules lists the names of the rules that matched.
  redact(commandLine) {
    let text = String(commandLine);
    const rules = [];
    for (const rule of RULES) {
      rule.re.lastIndex = 0;
      const next = text.replace(rule.re, (...args) => rule.keep(...args));
      if (next !== text) { rules.push(rule.name); text = next; }
    }
    return { text, redacted: rules.length > 0, rules };
  }
}

module.exports = { Redactor, MASK, RULES };
