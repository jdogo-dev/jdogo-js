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

/**
 * The value holds something JSON has no form for (a Date, a Map, a Set, a BigInt, a function, a symbol,
 * an object with toJSON), so it cannot be written without changing it. Convert it first, for example a Date
 * to an ISO string.
 */
export class EncodeError extends JDogoError {}
