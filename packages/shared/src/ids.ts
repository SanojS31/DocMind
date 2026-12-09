/** True for a 24-character hex string, the format of a MongoDB ObjectId. */
export function isObjectId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{24}$/i.test(value);
}
