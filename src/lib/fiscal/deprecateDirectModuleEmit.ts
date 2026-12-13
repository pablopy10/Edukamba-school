/**
 * Política pós-ledger: módulos de domínio (propinas, transporte, etc.)
 * NÃO devem chamar emissão fiscal directa.
 *
 * Usar:
 * - `payLegacyFeeViaLedger` / `payBillingItemNow` (1-clique FR)
 * - `checkoutBillingItems` / POS (consolidação)
 * - `invoiceBillingItemsLater` + `settleFtWithReceipt` (FT → RC)
 *
 * Geradores continuam a escrever `*_fees`; triggers sincronizam `billing_items`.
 */
export const BILLING_LEDGER_PREFERRED = true as const;

export function assertPreferLedgerEmit(context: string): void {
  if (import.meta.env?.DEV) {
    console.info(
      `[billing-ledger] Prefer ledger checkout instead of direct fiscal emit (${context}).`,
    );
  }
}
