/* One night's money in three pots: cash, bank, card. Used by the cashier page and the owner app, so both show the same table.
   Every sale and every spend is in exactly one pot, so the pots add up to the day:
     cash = the night before + sales that did not reach the bank or the card machine − spends not paid by GPay
     bank = the night before + GPay from customers + the card money of the day before − what was paid by GPay
     card = swipes of the day; the bank gets them the next morning.
   x {p:{cash,bank,card}, c:{cash,bank,card}, sales, spent, gin, dep, un, out}. gin = GPay that came in, dep = cash put into the bank, un = paid by GPay
   and not in the spends, out = paid by GPay and in the spends; without out it is what must have left the bank. Pure sums, no reading. null = cannot be said. */
(function (root) {
  function calc(x) {
    const p = x.p, c = x.c, dep = x.dep || 0, un = x.un || 0, pc = p.card || 0, cc = c.card || 0, out = x.out != null ? x.out : p.bank + pc + x.gin + dep - un - c.bank;
    const sale = x.sales - x.gin - cc, sp = x.spent - out; if (out < -1 || sp < -1 || sale < -1) return null;
    const cash = p.cash + sale - sp - dep, bank = p.bank + pc + x.gin + dep - out - un, R = Math.round;
    return { p: { cash: R(p.cash), bank: R(p.bank), card: R(pc) }, c: { cash: R(c.cash), bank: R(c.bank), card: R(cc) }, sale: { cash: R(sale), bank: R(x.gin), card: R(cc) }, came: R(pc), dep: R(dep), sp: { cash: R(sp), bank: R(out) }, un: R(un), should: { cash: R(cash), bank: R(bank), card: R(cc) }, off: { cash: R(c.cash - cash), bank: R(c.bank - bank) } }; }
  const n = v => Math.abs(Math.round(v)).toLocaleString('en-IN'), sg = v => !v ? '<i>0</i>' : (v < 0 ? '−' : '+') + n(v);
  const df = (v, w) => Math.abs(v) <= 100 ? `<span class="up">✓${v ? ' ' + sg(v) : ''}</span>` : `<span class="${v < 0 ? 'dn' : 'up'}">${v < 0 ? 'short' : w || 'extra'} ${n(v)}</span>`;
  function html(k, o) { if (!k) return ''; o = o || {}; const card = k.p.card || k.c.card, tr = (l, a, b, c, cl) => `<tr${cl ? ` class="${cl}"` : ''}><th scope="row">${l}</th><td>${a}</td><td>${b}</td>${card ? `<td>${c}</td>` : ''}</tr>`;
    return `<table class="pots nostack"><thead><tr><td></td><th scope="col">💵 Cash</th><th scope="col">📱 Bank</th>${card ? '<th scope="col">💳 Card</th>' : ''}</tr></thead><tbody>
      ${tr(o.before || 'Night before', n(k.p.cash), n(k.p.bank), n(k.p.card))}${tr('Sales', sg(k.sale.cash), sg(k.sale.bank), sg(k.sale.card))}${k.came ? tr('Card money came', '', sg(k.came), sg(-k.came)) : ''}${k.dep ? tr(k.dep > 0 ? 'Cash put in bank' : 'Cash from bank', sg(-k.dep), sg(k.dep), '') : ''}
      ${tr('Spends', sg(-k.sp.cash), sg(-k.sp.bank), '')}${k.un ? tr('GPay, not in spends', '', sg(-k.un), '') : ''}${tr('Should be', n(k.should.cash), n(k.should.bank), n(k.should.card), 'potS')}${tr('Counted', n(k.c.cash), n(k.c.bank), o.landed ? n(k.c.card) : '')}${tr('', df(k.off.cash, o.over), df(k.off.bank, o.over), o.landed && k.c.card ? '<span class="up">✓</span>' : k.c.card ? 'to come' : '', 'potD')}</tbody></table>`; }
  if (typeof document !== 'undefined') { const s = document.createElement('style'); s.textContent = '.pots{width:100%;border-collapse:collapse;font-size:clamp(12.5px,3.7vw,15px);font-variant-numeric:tabular-nums;margin:8px 0 2px}.pots th{text-align:left;text-transform:none;letter-spacing:0;color:inherit;font-size:inherit;background:none;font-weight:500;padding:6px 4px 6px 0;line-height:1.25}.pots td{text-align:right;font-weight:600;white-space:nowrap;padding:6px 0 6px 6px}.pots thead th{text-align:right;font-weight:600;white-space:nowrap;padding:0 0 4px 6px;font-size:.95em}.pots i{font-style:normal;font-weight:400;opacity:.55}.pots tr{border:0;background:none}.pots .potS th,.pots .potS td{border-top:1.5px solid currentColor;font-weight:700}.pots .potD th,.pots .potD td{border-top:0}.pots .potD td{padding-top:2px;font-size:.95em;white-space:normal}'; document.head.appendChild(s); }
  const api = { calc, html }; if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MoneyPots = api;
})(typeof window !== 'undefined' ? window : this);
