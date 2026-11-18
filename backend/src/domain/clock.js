'use strict';
// Clock abstraction (design interface Clock): lets time-driven rules be tested without waiting.

class SystemClock {
  now() {
    return new Date();
  }
}

class FixedClock {
  #time;

  constructor(time) {
    this.#time = new Date(time);
  }

  now() {
    return new Date(this.#time.getTime());
  }

  advance(seconds) {
    this.#time = new Date(this.#time.getTime() + seconds * 1000);
  }
}

module.exports = { SystemClock, FixedClock };
