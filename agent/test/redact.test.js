'use strict';
// Redaction table (FR-CM-05, PRIV-04): every rule masks, false positives stay untouched.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Redactor } = require('../src/redact');

const r = new Redactor();
const masked = [
  ['mysql -u root -psecret123 db', 'mysql -u root -p*** db', 'mysql-p'],
  ['mysqldump --password=hunter22 shop', 'mysqldump --password=*** shop', 'option'],
  ['psql --password "pa ss"', 'psql --password ***', 'option'],
  ['openssl enc -aes256 -pass pass:topsecret -in a', 'openssl enc -aes256 -pass *** -in a', 'option'],
  ['tool --api-key=ABCDEF1234', 'tool --api-key=***', 'option'],
  ['New-LocalUser bob -Password $pw', 'New-LocalUser bob -Password ***', 'option'],
  ['export DB_PASSWORD=hunter2', 'export DB_PASSWORD=***', 'assignment'],
  ['PASSWORD=x make deploy', 'PASSWORD=*** make deploy', 'assignment'],
  ['set token=abc && run', 'set token=*** && run', 'assignment'],
  ['GITHUB_TOKEN=abc123 npm publish', 'GITHUB_TOKEN=*** npm publish', 'assignment'],
  ['AWS_SECRET_ACCESS_KEY="x y z" aws s3 ls', 'AWS_SECRET_ACCESS_KEY=*** aws s3 ls', 'assignment'],
  ['$env:API_TOKEN = "abc"', '$env:API_TOKEN = ***', 'ps-env'],
  ['$s = ConvertTo-SecureString "P@ss" -AsPlainText -Force', '$s = ConvertTo-SecureString *** -AsPlainText -Force', 'ps-securestring'],
  ['curl -H "Authorization: Bearer abc.def.ghi" http://x', 'curl -H "Authorization: Bearer ***" http://x', 'authorization'],
  ['git clone https://alice:s3cr3t@github.com/a/b.git', 'git clone https://alice:***@github.com/a/b.git', 'url-credentials'],
  ['curl -u alice:wonderland http://x', 'curl -u alice:*** http://x', 'user-option'],
  ['sshpass -p letmein ssh host', 'sshpass -p *** ssh host', 'sshpass'],
  ['echo ghp_abcdefghijklmnopqrstuvwxyz0123', 'echo ***', 'token-format'],
  ['curl -d token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abcdefghijklmnop', 'curl -d token=***', 'assignment'],
];

test('each secret pattern is masked and the event is marked redacted', () => {
  for (const [input, expected, rule] of masked) {
    const out = r.redact(input);
    assert.equal(out.text, expected, input);
    assert.equal(out.redacted, true, input);
    assert.ok(out.rules.includes(rule), `${input}: ${out.rules}`);
  }
});

test('ordinary commands are left exactly as typed (no false positives)', () => {
  const plain = [
    'mkdir -p src/lib', 'ls -la', 'gcc -o main main.c -pthread', 'git commit -m "fix password check"',
    'grep -r password .', 'echo $TOKEN', 'npm i --save express', 'python3 -m pip install passlib',
    'cat ~/.ssh/known_hosts', 'Get-ChildItem -Path C:\\Users', 'ssh user@host', 'curl https://example.com/a:b@c',
    'export PATH=$PATH:/opt/bin', 'echo "it\'s $HOME" && printf \'été ✓\\n\'',
  ];
  for (const cmd of plain) {
    const out = r.redact(cmd);
    assert.equal(out.text, cmd, cmd);
    assert.equal(out.redacted, false, `${cmd}: ${out.rules}`);
  }
});

test('several secrets in one line are all masked; repeated calls are stable', () => {
  const line = 'DB_PASS=a mysql -pb --password=c http://u:d@h';
  const out = r.redact(line);
  for (const s of ['=a ', '-pb', '=c', ':d@']) assert.ok(!out.text.includes(s), out.text);
  assert.deepEqual(r.redact(line), out);
});
