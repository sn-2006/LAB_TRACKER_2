'use strict';
// Terminal input/output for the agent (design: TerminalIO). The password is read with echo suppressed and
// is never written anywhere (FR-SA-03, PRIV-05).
const readline = require('readline');

class TerminalIO {
  #input;
  #output;

  constructor({ input = process.stdin, output = process.stdout } = {}) {
    this.#input = input;
    this.#output = output;
  }

  print(message = '') {
    this.#output.write(`${message}\n`);
  }

  prompt(question) {
    return new Promise((resolve) => {
      const rl = readline.createInterface({ input: this.#input, output: this.#output, terminal: Boolean(this.#input.isTTY) });
      rl.question(question, (answer) => { rl.close(); resolve(answer.trim()); });
    });
  }

  // Hidden input. Without a terminal (piped input) the line is read as is; nothing is echoed either way.
  promptHidden(question) {
    return new Promise((resolve) => {
      const rl = readline.createInterface({ input: this.#input, output: this.#output, terminal: Boolean(this.#input.isTTY) });
      this.#output.write(question);
      rl._writeToOutput = () => {};
      rl.question('', (answer) => {
        rl.close();
        this.#output.write('\n');
        resolve(answer);
      });
    });
  }
}

// In-memory double for tests: answers are consumed in order, output is collected.
class ScriptedIO {
  constructor(answers = []) { this.answers = answers.slice(); this.lines = []; this.hiddenPrompts = 0; }
  print(message = '') { this.lines.push(String(message)); }
  async prompt() { return this.answers.length ? String(this.answers.shift()) : ''; }
  async promptHidden() { this.hiddenPrompts++; return this.answers.length ? String(this.answers.shift()) : ''; }
  get text() { return this.lines.join('\n'); }
}

module.exports = { TerminalIO, ScriptedIO };
