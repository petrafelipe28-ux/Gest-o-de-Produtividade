/** Counts canonical records in memory, never the browser's current page. */
export function summarizeLaunches(records: Array<{ data: string }>, now = new Date()) {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
  const today = format.format(now);
  return { data: today, total: records.length, totalHoje: records.filter(record => {
    const date = new Date(record.data);
    return Number.isFinite(date.getTime()) && format.format(date) === today;
  }).length };
}
