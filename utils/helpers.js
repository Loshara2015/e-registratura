function formatDate(d) {
    if (!d) return '';
    if (d instanceof Date) {
        d = d.toISOString().substring(0, 10);
    }
    const parts = String(d).substring(0, 10).split('-');
    return parts[2] + '.' + parts[1] + '.' + parts[0];
}

function today() {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
}

function statusClass(statusId) {
    switch (statusId) {
        case 1: return 'st-plan';
        case 2: return 'st-arrived';
        case 3: return 'st-progress';
        case 4: return 'st-done';
        case 5:
        case 6:
        case 8: return 'st-cancel';
        default: return '';
    }
}

module.exports = { formatDate, today, statusClass };
