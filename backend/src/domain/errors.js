'use strict';
// Error raised when a domain rule is violated (e.g. ending a lab that is not active).

class DomainError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}

module.exports = { DomainError };
