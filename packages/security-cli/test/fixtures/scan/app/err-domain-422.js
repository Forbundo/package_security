export async function PUT() {
  try {
    await doWork();
  } catch (error) {
    if (error instanceof DomainError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: 422 }
      );
    }
    throw error;
  }
}
