'use strict';
// Lab definition (table lab_sessions), e.g. "OS Lab".

class Lab {
  #labId;
  #labName;

  constructor({ labId, labName = null }) {
    this.#labId = labId;
    this.#labName = labName;
  }

  get labId() { return this.#labId; }
  get labName() { return this.#labName; }
}

module.exports = { Lab };
