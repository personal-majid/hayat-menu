/* Every page of the project and how to reach each of its screens. Owner-app pages are read from the app itself, so a new page is
   tested without touching this list; a new .html file that is missing here is reported. */
const D = (o, days) => new Date(Date.now() + 5.5 * 36e5 - 5 * 36e5 - days * 864e5).toISOString().slice(0, 10);
const click = (sel) => async p => { const n = p.locator(sel).first(); if (await n.count()) await n.click({ timeout: 3000 }).catch(() => {}); };
module.exports = {
  day: n => D(0, n),
  skip: { 'googlee7888fd16a6cb9f2.html': 'Google check file' },
  pages: [
    { f: 'index.html', n: 'Website', hash: ['#/', '#/gallery', '#/review', '#/cart', '#/quick', '#/orders', '#/party', '#/admin/menu', '#/admin/pos'], init: { hayat_admin: 1 } },
    { f: 'rider.html', n: 'Rider', rider: 1, enter: [['Today', null], ['Yesterday', click('[data-rt=prev]')]] },
    { f: 'phones.html', n: 'Phones', phones: 1, tabs: '#tabs [data-tab]', also: [['Search', click('#hfind')]] },
    { f: 'cash.html', n: 'Cashier page', tabs: '[data-tab]' },
    { f: 'today.html', n: 'Hayat today' },
    { f: 'kitchen.html', n: 'Kitchen app', init: { 'hk-skipinst': 1 }, hash: ['#/', '#/o', '#/st', '#/s', '#/w', '#/h'], roles: 1 },
    { f: 'captain.html', n: 'Captain' }, { f: 'kds.html', n: 'Kitchen orders', enter: [['Which kitchen', null], ['All kitchens', click('[data-pick=all]')], ['Settings', click('#cfg')]] }, { f: 'clean.html', n: 'Cleaning' }, { f: 'stock.html', n: 'Stock' }, { f: 'waitlist.html', n: 'Waiting list' },
    { f: 'planner.html', n: 'Floor planner' }, { f: 'setup.html', n: 'Setup' }, { f: 'sim.html', n: 'Simulator', tabs: '[data-tab]' }, { f: 'hub.html', n: 'All apps' }, { f: 'dbq.html', n: 'Shop PC files' }, { f: 'apk.html', n: 'Phone apps' },
    { f: 'site3d.html', n: '3D site', heavy: 1 }, { f: 'print.html', n: 'Print' }, { f: 'table-notice.html', n: 'Table card' }, { f: 'go.html', n: 'Link page', query: '?to=menu', leaves: 1 }, { f: 'links.html', n: 'Links' }, { f: 'review.html', n: 'Review' },
    { f: 'catering.html', n: 'Catering' }, { f: 'malappuram.html', n: 'Malappuram' }, { f: 'perinthalmanna.html', n: 'Perinthalmanna' }, { f: 'koottilangadi-mankada.html', n: 'Koottilangadi' }, { f: 'tirurkad.html', n: 'Tirurkad' },
    { f: 'owner.html', n: 'Owner app', owner: 1 },
  ],
};
