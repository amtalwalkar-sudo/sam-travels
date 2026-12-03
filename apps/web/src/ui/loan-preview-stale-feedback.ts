type PreviewKind = "prepayment" | "settlement";

export async function clearStaleLoanPreview(
  error: unknown,
  kind: PreviewKind,
  clearPreview: () => void,
  clearDraft: () => Promise<unknown>,
  setMessage: (message: string) => void,
): Promise<boolean> {
  const code = kind === "prepayment"
    ? "finance_loan_prepayment_preview_stale"
    : "finance_payment_settlement_preview_stale";
  if (!(error instanceof Error) || !error.message.includes(code)) return false;
  clearPreview();
  await clearDraft();
  setMessage(kind === "prepayment"
    ? "Loan or payment history changed after this preview. Refresh the prepayment preview before confirming."
    : "Loan or payment history changed after this preview. Refresh the settlement amount before confirming.");
  return true;
}
