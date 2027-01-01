export function mapOnly(error) {
  const code = error.message.includes("UNIQUE") ? "conflict" : "unknown";
  console.error("failed", error.message);
  return { code };
}
