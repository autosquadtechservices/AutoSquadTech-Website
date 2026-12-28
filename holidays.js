// ===== AutoSquad public holidays =====
// The company's 12 public holidays for each year (Hyderabad, Telangana). To change one, edit its line
// here and publish: every portal page uses this list. Dates are written year-month-day.
// provisional: true = the date depends on the moon and can still move by a day.
// Sources: Telangana G.O.Rt.No.1716 (2026) and G.O.Rt.No.1743 (2027). May Day and Telangana Formation
// Day come from section 31 of the Telangana Shops and Establishments Act, 1988.
const ASQ_PUBLIC_HOLIDAYS = [
    { date: '2026-01-15', name: 'Sankranti' },
    { date: '2026-01-26', name: 'Republic Day' },
    { date: '2026-03-19', name: 'Ugadi' },
    { date: '2026-03-21', name: 'Ramzan (Eid-ul-Fitr)' },
    { date: '2026-05-01', name: 'May Day' },
    { date: '2026-06-02', name: 'Telangana Formation Day' },
    { date: '2026-08-15', name: 'Independence Day' },
    { date: '2026-09-14', name: 'Vinayaka Chavithi' },
    { date: '2026-10-02', name: 'Gandhi Jayanthi' },
    { date: '2026-10-20', name: 'Dussehra (Vijaya Dasami)' },
    { date: '2026-11-08', name: 'Deepavali' },
    { date: '2026-12-25', name: 'Christmas' },

    { date: '2027-01-15', name: 'Sankranti' },
    { date: '2027-01-26', name: 'Republic Day' },
    { date: '2027-03-10', name: 'Ramzan (Eid-ul-Fitr)', provisional: true },
    { date: '2027-04-07', name: 'Ugadi' },
    { date: '2027-05-01', name: 'May Day' },
    { date: '2027-06-02', name: 'Telangana Formation Day' },
    { date: '2027-08-15', name: 'Independence Day' },
    { date: '2027-09-04', name: 'Vinayaka Chavithi' },
    { date: '2027-10-02', name: 'Gandhi Jayanthi' },
    { date: '2027-10-09', name: 'Dussehra (Vijaya Dasami)' },
    { date: '2027-10-29', name: 'Deepavali' },
    { date: '2027-12-25', name: 'Christmas' }
];

// The public holiday on a date such as '2026-12-25', or undefined
function asqPublicHoliday(d) { return ASQ_PUBLIC_HOLIDAYS.find(h => h.date === d); }

// Leave days between two dates, both included. Sundays (weekly off) and public holidays are not counted.
function asqLeaveDays(from, to) {
    let n = 0;
    for (const d = new Date(from + 'T12:00'), end = new Date(to + 'T12:00'); d <= end; d.setDate(d.getDate() + 1)) {
        const day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
        if (d.getDay() !== 0 && !asqPublicHoliday(day)) n++;
    }
    return n;
}

// Draws the "Public holidays" card. The page needs #phCard with #phTabs, #phNext and #phList inside.
function asqShowPublicHolidays() {
    const $ = id => document.getElementById(id), now = new Date();
    const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    const day = (d, o) => new Date(d + 'T00:00').toLocaleDateString(undefined, o);
    const years = [...new Set(ASQ_PUBLIC_HOLIDAYS.map(h => h.date.slice(0, 4)))];
    const next = ASQ_PUBLIC_HOLIDAYS.find(h => h.date >= today);
    let year = years.includes(today.slice(0, 4)) ? today.slice(0, 4) : years[years.length - 1];
    $('phNext').textContent = !next ? '' : next.date === today ? 'Today is a public holiday: ' + next.name
        : 'Next: ' + next.name + ', ' + day(next.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    function draw() {
        $('phTabs').innerHTML = years.map(y => `<button class="ghost small${y === year ? ' on' : ''}" data-y="${y}" aria-pressed="${y === year}">${y}</button>`).join('');
        $('phList').innerHTML = ASQ_PUBLIC_HOLIDAYS.filter(h => h.date.startsWith(year)).map(h => {
            const sunday = new Date(h.date + 'T00:00').getDay() === 0;
            return `<li class="${h.date < today ? 'past' : h === next ? 'next' : ''}"><b>${day(h.date, { day: 'numeric', month: 'short' })}</b>
              <div><div class="ph-name">${h.name}</div><div class="ph-day">${day(h.date, { weekday: 'long' })}${sunday ? ' (weekly off)' : ''}${h.provisional ? ' · Provisional, depends on the moon' : ''}</div></div></li>`;
        }).join('');
    }
    $('phTabs').addEventListener('click', e => { const b = e.target.closest('button[data-y]'); if (b) { year = b.dataset.y; draw(); } });
    draw();
}
