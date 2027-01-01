export async function GET() {
  try {
    await doWork();
  } catch (error) {
    if (
      error instanceof WorkflowValidationError ||
      error instanceof WorkflowConflictError
    ) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status ?? 400 }
      );
    }
  }
}
