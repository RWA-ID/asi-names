# Changelog

## 0.3.0 (2026-12-19)

- `payeeCheck` checks native MPP challenges (`WWW-Authenticate: Payment`), not only x402: the name comes from a `payee-name` auth-param on the challenge (read from the raw header, since mppx drops custom params), and the `recipient` plus every split recipient must be bound to it on `methodDetails.chainId` (Tempo mainnet when a `tempo` challenge names none). Methods `tempo` and `evm`; a method with no onchain recipient (such as `stripe`) declines when a name applies, unless `inconclusive: 'allow'`.
- New `expect` option: pin the payee per origin (a map or a function), so servers that declare no name are checked too. A 402 that declares a different name is refused.
- x402: when several verdicts come back, any `false` wins over `inconclusive`.

## 0.2.1 (2026-12-19)

- Supports mppx 0.23: the `mppx` peer range is now `>=0.22.4 <0.24.0` (was `<0.23.0`). Tested against 0.23.5 (unit, payee and live mainnet tests). No API change; 0.22.x keeps working.

## 0.2.0 (2026-12-02)

- `Asi.Client.payeeCheck`: verify a 402's x402 `payee-name` claim (`.asi` or `.eth`) before mppx pays. Declines, without signing, when the origin that answered or the `payTo` is not bound to the name, or the name is expired; fails closed on unreadable chain state (`inconclusive: 'allow'` to opt out) and when `attach(mppx)` was never called.
- Reads the extension from the 402's `PAYMENT-REQUIRED` header, so a name declared without the x402 `schema` field (which mppx drops) is still checked.
- New dependency: `@x402identity/payee` ^0.4.1 (ENSv2-aware `.eth` reads).

## 0.1.0 (2026-12-02)

- `.asi` name identity for mppx: `Asi.Client.prover`, `Asi.Server.create` (`verifier`, `paymentCheck`).
