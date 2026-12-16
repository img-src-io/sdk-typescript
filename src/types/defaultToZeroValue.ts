import { type Unrecognized, unrecognized } from "./unrecognized.js";

/** Marks a zero value the SDK filled in for a missing field. */
export function defaultToZeroValue<T>(value: T): Unrecognized<T> {
  return unrecognized(value);
}
