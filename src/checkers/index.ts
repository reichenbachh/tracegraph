import type { Checker } from "../check.js";
import { inventedValue } from "./invented-value.js";
import { loop } from "./loop.js";

/** Every built-in checker. New checkers are added here. */
export const checkers: Checker[] = [loop, inventedValue];
