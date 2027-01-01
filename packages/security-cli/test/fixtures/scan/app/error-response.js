export async function GET() {
  try {
    await doWork();
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ error: error.message });
  }
}
