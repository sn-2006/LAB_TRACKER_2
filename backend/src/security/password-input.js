'use strict';
// Reading a new password for the admin tools (D11, PRIV-05 spirit):
//   - never from command-line arguments (visible in shell history and process lists)
//   - either piped on stdin (--stdin; one line, trailing newline removed) or typed at a hidden prompt
//   - the value is never echoed or logged
const readline = require('readline');

async function readPasswordFromStdin(stream = process.stdin) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const text = Buffer.concat(chunks).toString('utf8');
  return text.replace(/\r?\n$/, '');
}

function promptHidden(question, { input = process.stdin, output = process.stdout } = {}) {
  if (!input.isTTY) return Promise.reject(new Error('No interactive terminal: pipe the password with --stdin'));
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input, output, terminal: true });
    output.write(question);
    rl._writeToOutput = () => {}; // suppress echo of typed characters
    rl.question('', (answer) => {
      rl.close();
      output.write('\n');
      resolve(answer);
    });
  });
}

// Interactive: asks twice and requires both entries to match.
async function promptNewPassword() {
  const first = await promptHidden('New password: ');
  const second = await promptHidden('Repeat new password: ');
  if (first !== second) throw new Error('The two entries do not match');
  return first;
}

module.exports = { readPasswordFromStdin, promptHidden, promptNewPassword };
