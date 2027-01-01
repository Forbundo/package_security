export function handler(err, res) {
  return res.status(500).json({ error: err.message });
}

export function nextHandler(err) {
  return NextResponse.json({ error: err.message }, { status: 500 });
}
