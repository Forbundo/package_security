export async function PATCH() {
  try {
    await doWork();
  } catch (error) {
    return NextResponse.json(
      { error: error.message },
      { status: 400 }
    );
  }
}
