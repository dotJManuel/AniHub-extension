// Próxima emisión estimada a partir del `broadcast` de MAL (día de la semana + hora, en horario de Japón, UTC+9).
// MAL no da el número del próximo episodio ni su fecha exacta: esto es solo el siguiente "hueco" semanal. Segundos Unix o null.
export function nextBroadcastAt(broadcast, nowMs = Date.now()) {
  const day = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(String(broadcast?.day_of_the_week || '').toLowerCase());
  const m = /^(\d{1,2}):(\d{2})/.exec(broadcast?.start_time || '');
  if (day < 0 || !m) return null;
  const JST = 9 * 3600 * 1000;
  const jst = new Date(nowMs + JST); // los getUTC* de esta fecha equivalen a la hora de pared en Japón
  let delta = day - jst.getUTCDay();
  const slot = Date.UTC(jst.getUTCFullYear(), jst.getUTCMonth(), jst.getUTCDate() + delta, Number(m[1]), Number(m[2])) - JST;
  let at = slot;
  while (at <= nowMs) at += 7 * 86400 * 1000;
  return Math.floor(at / 1000);
}

// Fecha + hora de Japón (JST, UTC+9) a segundos Unix: "2027-01-10" + "23:30". null si falta algo.
export function jstToUnix(date, time) {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
  const t = /^(\d{1,2}):(\d{2})/.exec(time || '');
  if (!d || !t) return null;
  return Math.floor((Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]) - 9 * 3600 * 1000) / 1000);
}
