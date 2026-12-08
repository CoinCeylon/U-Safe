// U-Safe Midnight contract test witnesses (M097).
//
// The private state of the counter contract is intentionally minimal: only a
// bookkeeping counter that the `increment` circuit does not actually modify.
// `witnesses` is empty because this hello-world contract has no witness
// parameters.

export type CounterPrivateState = {
  privateCounter: number;
};

export const witnesses = {};
