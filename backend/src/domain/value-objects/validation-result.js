'use strict';
// «datatype» ValidationResult: outcome of a domain validation with a machine-readable reason code.

class ValidationResult {
  constructor(valid, code = null) {
    this.valid = valid;
    this.code = code;
    Object.freeze(this);
  }

  static ok() {
    return new ValidationResult(true);
  }

  static fail(code) {
    return new ValidationResult(false, code);
  }
}

module.exports = { ValidationResult };
