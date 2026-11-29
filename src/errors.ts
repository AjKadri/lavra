/** A dependency is down, slow or answered nonsense. Always leads to `unknown`, never `pass`. */
export class Unavailable extends Error {
  constructor(dependency: string, detail: string) {
    super(`${dependency} unavailable: ${detail}`);
    this.name = 'Unavailable';
  }
}
/** The input itself is not something we can check. */
export class BadInput extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BadInput';
  }
}
