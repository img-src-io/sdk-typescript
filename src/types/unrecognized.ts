declare const __brand: unique symbol;
export type Unrecognized<T> = T & { [__brand]: "unrecognized" };

/** Marks a value the API sent that the SDK did not expect (e.g. an unknown enum member). */
export function unrecognized<T>(value: T): Unrecognized<T> {
  return value as Unrecognized<T>;
}
