// Google Agenda DENTRO da Agenda do portal (07/12/2026) — só leitura, só para a própria pessoa.
// A pessoa cola o "Endereço secreto no formato iCal" do Google (Configurações → sua agenda → Integrar agenda).
// O link fica em agenda_google (RLS sem política: só esta função, com a chave de serviço, lê). Nunca volta ao navegador.
//   POST {acao:'status'}               → { conectado, salvo_em, ultimo_ok, ultimo_erro }
//   POST {acao:'salvar', url}          → testa o link e grava
//   POST {acao:'remover'}
//   POST {acao:'eventos', de, ate}     → eventos da pessoa entre as datas (AAAA-MM-DD, horário de São Paulo), recorrências expandidas
// SQL: portal/sql/2026-12-07-agenda-google.sql
const C = require('./nf-core.js');   // só o abrir() (CORS + login); nada de nota fiscal aqui

const TZ_SP = 'America/Sao_Paulo';
const MAX_BYTES = 15e6;

function normalizarUrl(u) {
  let s = String(u || '').trim().replace(/^webcal:\/\//i, 'https://');
  let url; try { url = new URL(s); } catch (e) { return null; }
  if (url.protocol !== 'https:' || url.hostname !== 'calendar.google.com' || !/^\/calendar\/ical\/[^/]+\/[^/]+\/[^/]+\.ics$/.test(url.pathname)) return null;
  return url.toString();
}

async function baixar(url) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect: 'follow' });
    if (r.status === 404) throw new Error('o Google não achou esta agenda (link errado ou redefinido)');
    if (!r.ok) throw new Error('o Google respondeu ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error('agenda grande demais');
    const txt = buf.toString('utf8');
    if (!/BEGIN:VCALENDAR/.test(txt)) throw new Error('o link não devolveu uma agenda (.ics)');
    return txt;
  } catch (e) { throw new Error(e.name === 'AbortError' ? 'o Google demorou demais para responder' : e.message); }
  finally { clearTimeout(t); }
}

// ── leitura do .ics ──
function linhas(txt) { return txt.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/); }
function prop(l) {
  const i = l.indexOf(':'); if (i < 0) return null;
  const [nome, ...ps] = l.slice(0, i).split(';'), params = {};
  for (const p of ps) { const j = p.indexOf('='); if (j > 0) params[p.slice(0, j).toUpperCase()] = p.slice(j + 1).replace(/^"|"$/g, ''); }
  return { nome: nome.toUpperCase(), params, valor: l.slice(i + 1) };
}
const desesc = s => String(s || '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();

function tzOffset(ms, tz) {   // ms de diferença entre a hora local em tz e UTC
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - ms;
}
function localParaUtc(c, tz) {   // c = {y,m,d,h,mi,s} na parede de tz
  const g = Date.UTC(c.y, c.m - 1, c.d, c.h, c.mi, c.s);
  let ms = g - tzOffset(g, tz); ms = g - tzOffset(ms, tz); return ms;
}
function tzValido(tz) { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch (e) { return false; } }

// valor de data do iCal → { diaTodo, c (componentes na parede), tz }  (UTC 'Z' vira parede de SP)
function lerData(p, tzPadrao) {
  if (!p) return null;
  const v = p.valor.trim(), m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const c = { y: +m[1], m: +m[2], d: +m[3], h: +(m[4] || 0), mi: +(m[5] || 0), s: +(m[6] || 0) };
  if (!m[4]) return { diaTodo: true, c, tz: TZ_SP };
  if (m[7]) return { diaTodo: false, c: paredeEm(Date.UTC(c.y, c.m - 1, c.d, c.h, c.mi, c.s), TZ_SP), tz: TZ_SP };
  const tz = p.params.TZID && tzValido(p.params.TZID) ? p.params.TZID : tzPadrao;
  if (tz === TZ_SP) return { diaTodo: false, c, tz };
  return { diaTodo: false, c: paredeEm(localParaUtc(c, tz), TZ_SP), tz: TZ_SP, origTz: tz, origC: c };
}
function paredeEm(ms, tz) { const x = new Date(ms + tzOffset(ms, tz)); return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate(), h: x.getUTCHours(), mi: x.getUTCMinutes(), s: x.getUTCSeconds() }; }
const isoD = c => `${c.y}-${String(c.m).padStart(2, '0')}-${String(c.d).padStart(2, '0')}`;
const hhmm = c => `${String(c.h).padStart(2, '0')}:${String(c.mi).padStart(2, '0')}`;
const chave = (c, diaTodo) => diaTodo ? isoD(c) : isoD(c) + 'T' + hhmm(c);
const diaNum = c => Date.UTC(c.y, c.m - 1, c.d) / 864e5;
const deDiaNum = (n, h) => { const x = new Date(n * 864e5); return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate(), h: h.h, mi: h.mi, s: h.s }; };

// ── recorrência (RRULE) na parede do horário inicial ──
const DOW = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
function ocorrencias(ini, rrule, ateDia) {
  const R = Object.fromEntries(rrule.split(';').map(x => x.split('=')).map(([k, v]) => [k.toUpperCase(), v]));
  const freq = R.FREQ, step = Math.max(1, +R.INTERVAL || 1), count = +R.COUNT || 0;
  let ateUntil = Infinity;
  if (R.UNTIL) { const u = lerData({ valor: R.UNTIL, params: {} }, TZ_SP); if (u) ateUntil = diaNum(u.c) + (u.diaTodo ? 0.9999 : (u.c.h * 60 + u.c.mi) / 1440); }
  const byday = (R.BYDAY || '').split(',').filter(Boolean).map(s => { const m = s.match(/^([+-]?\d+)?([A-Z]{2})$/); return m ? { n: m[1] ? +m[1] : 0, dow: DOW[m[2]] } : null; }).filter(Boolean);
  const bymd = (R.BYMONTHDAY || '').split(',').filter(Boolean).map(Number);
  const d0 = diaNum(ini), minFrac = (ini.h * 60 + ini.mi) / 1440, out = [];
  let n = 0;
  const aceita = dn => {
    if (dn < d0) return true;
    if (dn + minFrac > ateUntil) return false;
    if (count && n >= count) return false;
    n++; if (dn <= ateDia) out.push(deDiaNum(dn, ini)); return dn <= ateDia;
  };
  const diasNoMes = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  for (let k = 0, guarda = 0; guarda < 6000; k += step, guarda++) {
    let cand = [];
    if (freq === 'DAILY') cand = [d0 + k];
    else if (freq === 'WEEKLY') {
      const dowIni = new Date(d0 * 864e5).getUTCDay(), seg = d0 - ((dowIni + 6) % 7) + k * 7;
      const dows = byday.length ? byday.map(b => b.dow) : [dowIni];
      cand = dows.map(w => seg + ((w + 6) % 7)).sort((a, b) => a - b);
    } else if (freq === 'MONTHLY' || freq === 'YEARLY') {
      const tot = freq === 'MONTHLY' ? (ini.m - 1 + k) : (ini.m - 1 + 12 * k);
      const y = ini.y + Math.floor(tot / 12), m = (tot % 12) + 1, dm = diasNoMes(y, m), base = Date.UTC(y, m - 1, 1) / 864e5;
      if (freq === 'MONTHLY' && byday.length) {
        for (const b of byday) {
          const dias = []; for (let d = 1; d <= dm; d++) if (new Date((base + d - 1) * 864e5).getUTCDay() === b.dow) dias.push(d);
          if (!b.n) dias.forEach(d => cand.push(base + d - 1));
          else { const d = b.n > 0 ? dias[b.n - 1] : dias[dias.length + b.n]; if (d) cand.push(base + d - 1); }
        }
      } else if (freq === 'MONTHLY' && bymd.length) bymd.forEach(d => { const dd = d < 0 ? dm + d + 1 : d; if (dd >= 1 && dd <= dm) cand.push(base + dd - 1); });
      else if (ini.d <= dm) cand = [base + ini.d - 1];
      cand.sort((a, b) => a - b);
    } else return [ini];   // frequência que não tratamos: só a primeira
    let seguir = true;
    for (const dn of cand) if (!aceita(dn)) { seguir = false; break; }
    if (!seguir || (cand.length && cand[0] > ateDia + 1)) break;
  }
  return out;
}

function eventosNoPeriodo(txt, de, ate) {
  const L = linhas(txt);
  let tzPadrao = TZ_SP;
  const xw = L.find(l => l.startsWith('X-WR-TIMEZONE:')); if (xw) { const t = xw.slice(14).trim(); if (tzValido(t)) tzPadrao = t; }
  const evs = []; let cur = null;
  for (const l of L) {
    if (l === 'BEGIN:VEVENT') { cur = { exd: [] }; continue; }
    if (l === 'END:VEVENT') { if (cur) evs.push(cur); cur = null; continue; }
    if (!cur) continue;
    const p = prop(l); if (!p) continue;
    if (p.nome === 'EXDATE') p.valor.split(',').forEach(v => cur.exd.push({ valor: v, params: p.params }));
    else if (!(p.nome in cur)) cur[p.nome] = p;
  }
  const dDe = diaNum({ y: +de.slice(0, 4), m: +de.slice(5, 7), d: +de.slice(8, 10) }), dAte = diaNum({ y: +ate.slice(0, 4), m: +ate.slice(5, 7), d: +ate.slice(8, 10) });
  // substituições de uma ocorrência (RECURRENCE-ID): tiram a original e entram como evento avulso
  const subst = new Set();
  for (const e of evs) if (e['RECURRENCE-ID'] && e.UID) { const r = lerData(e['RECURRENCE-ID'], tzPadrao); if (r) subst.add(e.UID.valor + '|' + chave(r.c, r.diaTodo)); }
  const out = [];
  const emitir = (e, c, diaTodo, durMin, durDias) => {
    const titulo = desesc(e.SUMMARY && e.SUMMARY.valor) || '(sem título)', local = desesc(e.LOCATION && e.LOCATION.valor);
    if (diaTodo) {
      for (let i = 0; i < Math.max(1, durDias); i++) { const dn = diaNum(c) + i; if (dn >= dDe && dn <= dAte) out.push({ data: isoD(deDiaNum(dn, { h: 0, mi: 0, s: 0 })), hora_inicio: '', hora_fim: '', titulo, local, dia_todo: true }); }
      return;
    }
    const dn = diaNum(c); if (dn < dDe || dn > dAte) return;
    const fimMin = c.h * 60 + c.mi + durMin, hf = durMin > 0 && fimMin < 1440 ? `${String(Math.floor(fimMin / 60)).padStart(2, '0')}:${String(fimMin % 60).padStart(2, '0')}` : '';
    out.push({ data: isoD(c), hora_inicio: hhmm(c), hora_fim: hf, titulo, local, dia_todo: false });
  };
  for (const e of evs) {
    if (e.STATUS && /CANCELLED/i.test(e.STATUS.valor)) continue;
    const ini = lerData(e.DTSTART, tzPadrao); if (!ini) continue;
    const fim = lerData(e.DTEND, tzPadrao);
    let durMin = 0, durDias = 1;
    if (fim) { if (ini.diaTodo) durDias = diaNum(fim.c) - diaNum(ini.c); else durMin = Math.round((diaNum(fim.c) - diaNum(ini.c)) * 1440 + (fim.c.h * 60 + fim.c.mi) - (ini.c.h * 60 + ini.c.mi)); }
    else if (e.DURATION) { const m = e.DURATION.valor.match(/P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/); if (m) { durDias = (+m[1] || 0) * 7 + (+m[2] || 0) || 1; durMin = ((+m[1] || 0) * 7 + (+m[2] || 0)) * 1440 + (+m[3] || 0) * 60 + (+m[4] || 0); } }
    if (e.RRULE && !e['RECURRENCE-ID']) {
      // recorrência: expande na parede do fuso original (reunião das 10h em outro fuso continua às 10h de lá) e converte para SP
      const base = ini.origC || ini.c, tz = ini.origTz || TZ_SP;
      const ex = new Set(e.exd.map(x => lerData(x, tzPadrao)).filter(Boolean).map(x => chave(x.c, x.diaTodo)));
      for (const oc of ocorrencias(base, e.RRULE.valor, dAte + 1)) {
        const c = ini.origTz ? paredeEm(localParaUtc(oc, tz), TZ_SP) : oc;
        const k = chave(c, ini.diaTodo);
        if (ex.has(k) || (e.UID && subst.has(e.UID.valor + '|' + k))) continue;
        emitir(e, c, ini.diaTodo, durMin, durDias);
      }
    } else emitir(e, ini.c, ini.diaTodo, durMin, durDias);
  }
  return out.sort((a, b) => (a.data + (a.hora_inicio || '00:00')).localeCompare(b.data + (b.hora_inicio || '00:00')));
}

exports.eventosNoPeriodo = eventosNoPeriodo;   // para teste local
exports.handler = async (event) => {
  const a = await C.abrir(event, 'agenda_google_pode'); if (a.fim) return a.fim;
  const { resp, rest, body } = a, quem = String(a.quem || '').trim().toLowerCase();
  if (!quem) return resp(401, { ok: false, erro: 'login' });
  const q = `agenda_google?email=eq.${encodeURIComponent(quem)}`;
  const marcar = o => rest(q, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(o) }).catch(() => {});
  try {
    if (body.acao === 'status') {
      const [r] = await rest(q + '&select=salvo_em,ultimo_ok,ultimo_erro').then(r => r.json());
      return resp(200, { ok: true, conectado: !!r, ...(r || {}) });
    }
    if (body.acao === 'remover') { await rest(q, { method: 'DELETE' }); return resp(200, { ok: true }); }
    if (body.acao === 'salvar') {
      const url = normalizarUrl(body.url);
      if (!url) return resp(400, { ok: false, erro: 'cole o "Endereço secreto no formato iCal" do Google (começa com https://calendar.google.com/calendar/ical/ e termina em .ics)' });
      const txt = await baixar(url);
      const hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), daqui = new Date(Date.now() + 27 * 864e5).toISOString().slice(0, 10);
      const n = eventosNoPeriodo(txt, hoje, daqui).length;
      const r = await rest('agenda_google?on_conflict=email', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ email: quem, url, salvo_em: new Date().toISOString(), ultimo_ok: new Date().toISOString(), ultimo_erro: null }) });
      if (!r.ok) return resp(500, { ok: false, erro: 'não gravou (' + r.status + ')' });
      return resp(200, { ok: true, proximos: n });
    }
    if (body.acao === 'eventos') {
      const de = String(body.de || ''), ate = String(body.ate || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(de) || !/^\d{4}-\d{2}-\d{2}$/.test(ate) || ate < de) return resp(400, { ok: false, erro: 'período' });
      const [r] = await rest(q + '&select=url').then(r => r.json());
      if (!r) return resp(200, { ok: true, conectado: false, eventos: [] });
      try {
        const eventos = eventosNoPeriodo(await baixar(r.url), de, ate).slice(0, 400);
        marcar({ ultimo_ok: new Date().toISOString(), ultimo_erro: null });
        return resp(200, { ok: true, conectado: true, eventos });
      } catch (e) { marcar({ ultimo_erro: String(e.message).slice(0, 200) }); return resp(200, { ok: false, conectado: true, erro: e.message, eventos: [] }); }
    }
    return resp(400, { ok: false, erro: 'ação' });
  } catch (e) { return resp(500, { ok: false, erro: String(e.message).slice(0, 200) }); }
};
