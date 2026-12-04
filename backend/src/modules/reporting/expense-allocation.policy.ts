/** DEC-REPORT-02: pure provisional policy, no persistence or confirmed expense source. */
export function provisionalSharedAllocation(amountCents:bigint,onlineSaleCents:bigint,posSaleCents:bigint){
 if(amountCents<0n||onlineSaleCents<0n||posSaleCents<0n)throw new RangeError('Use nonnegative expense and SALE basis, never net revenue after returns.');
 const denominator=onlineSaleCents+posSaleCents;
 if(denominator===0n)return {online:0n,pos:0n,unallocated:amountCents,status:'UNALLOCATED' as const};
 // Half-up to one currency cent; POS receives the exact residual, not independent rounding.
 const online=(2n*amountCents*onlineSaleCents+denominator)/(2n*denominator);
 return {online,pos:amountCents-online,unallocated:0n,status:'PROVISIONAL' as const};
}
