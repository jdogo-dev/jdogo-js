/** Base class for every error JDogo throws about its input. */
export class JDogoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** The text is not valid JDogo (or JSON) and was not read; nothing is guessed. */
export class DecodeError extends JDogoError {}

/** A safety limit was reached: nesting depth, collection size or payload size. */
export class LimitError extends JDogoError {}
