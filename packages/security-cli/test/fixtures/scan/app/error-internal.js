export function mapError(error) {
  const code = error.message.includes("UNIQUE") ? "conflict" : "unknown";
  if (error.message.startsWith("auth:")) {
    return { code: "auth" };
  }
  return { code };
}
