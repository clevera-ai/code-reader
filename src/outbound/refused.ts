/** Clevera or GitHub said no, with a sentence that is meant for the person who reads the run. */
export class Refused extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "Refused";
    this.code = code;
  }
}
