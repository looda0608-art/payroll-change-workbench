/*!
 * Payroll Change & Retro-Pay Workbench — calculation engine
 * Pure functions only: no DOM, no network, no storage.
 * Runs in the browser (window.__payrollEngine), QuickJS and Node (module.exports).
 *
 * All money is rounded to cents at the end of each computed figure.
 * Every date is handled in UTC so a browser's timezone can never shift a boundary.
 */
(function (root, factory) {
  var api = factory();
  if (root) root.__payrollEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ────────────────────────────── constants ────────────────────────────── */

  var FREQ = {
    weekly:      { label: 'Weekly',       periods: 52, days: 7 },
    biweekly:    { label: 'Biweekly',     periods: 26, days: 14 },
    semimonthly: { label: 'Semi-monthly', periods: 24 },
    monthly:     { label: 'Monthly',      periods: 12 }
  };

  var METHODS = {
    workdays: { label: 'Working days in the pay period', short: 'Working days' },
    calendar: { label: 'Calendar days in the pay period', short: 'Calendar days' },
    daily260: { label: 'Fixed daily rate (annual ÷ 260)', short: 'Annual ÷ 260' }
  };

  var SS_WAGE_BASE = { 2026: 184500, 2027: 192300 };

  var RATES = {
    socialSecurity: 0.062,
    medicare: 0.0145,
    additionalMedicare: 0.009,
    additionalMedicareThreshold: 200000,
    supplementalFlat: 0.22,
    supplementalHigh: 0.37,
    supplementalThreshold: 1000000,
    workdaysPerYear: 260,
    hoursPerYear: 2080
  };

  var CHANGE_TYPES = {
    raise:    { label: 'Salary change',       hint: 'New annual salary effective on the date (increase or decrease).' },
    bonus:    { label: 'One-time earning',    hint: 'Bonus, commission, stipend — supplemental wages.' },
    deduction: { label: 'One-time deduction', hint: 'Reimbursement recovery, advance repayment, correction.' },
    unpaid:   { label: 'Unpaid leave',        hint: 'Unpaid days deducted from salary (exempt rules: full days).' }
  };

  /* ────────────────────────────── helpers ────────────────────────────── */

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    var s = String(v === undefined || v === null ? '' : v).replace(/[,\s$₩]/g, '');
    if (s === '' || s === '-' || s === '.') return 0;
    var n = parseFloat(s);
    return isFinite(n) ? n : 0;
  }

  function r2(x) {
    if (!isFinite(x)) return 0;
    return Math.round((x + (x >= 0 ? 1e-9 : -1e-9)) * 100) / 100;
  }

  function dISO(d) { return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }

  function parseDate(v) {
    if (!v) return null;
    if (v instanceof Date) return isNaN(v.getTime()) ? null : new Date(Date.UTC(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate()));
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(v).trim());
    if (!m) return null;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (isNaN(d.getTime())) return null;
    if (d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null; // 2026-02-31 etc.
    return d;
  }

  function addDays(d, n) { var x = new Date(d.getTime()); x.setUTCDate(x.getUTCDate() + n); return x; }
  function cmp(a, b) { return a < b ? -1 : (a > b ? 1 : 0); }
  function maxD(a, b) { return cmp(a, b) >= 0 ? a : b; }
  function minD(a, b) { return cmp(a, b) <= 0 ? a : b; }
  function daysBetween(a, b) { return Math.round((b.getTime() - a.getTime()) / 86400000); }
  function endOfMonth(y, mo) { return new Date(Date.UTC(y, mo + 1, 0)); }
  function isWeekend(d) { var w = d.getUTCDay(); return w === 0 || w === 6; }
  function monthName(i) { return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][i]; }
  function fmtDate(d) { return d ? monthName(d.getUTCMonth()) + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear() : ''; }
  function fmtRange(a, b) { return fmtDate(a) + ' – ' + fmtDate(b); }

  /* ────────────────────────────── pay periods ────────────────────────────── */

  /**
   * The pay period that contains (or, for weekly/biweekly, starts at) `startLike`.
   * Semi-monthly snaps to the 1st–15th or 16th–end-of-month period;
   * monthly snaps to the calendar month.
   */
  function periodFor(startLike, freq) {
    var d = parseDate(startLike);
    if (!d || !FREQ[freq]) return null;
    var y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate();
    if (freq === 'monthly') return { start: new Date(Date.UTC(y, m, 1)), end: endOfMonth(y, m) };
    if (freq === 'semimonthly') {
      if (day <= 15) return { start: new Date(Date.UTC(y, m, 1)), end: new Date(Date.UTC(y, m, 15)) };
      return { start: new Date(Date.UTC(y, m, 16)), end: endOfMonth(y, m) };
    }
    return { start: d, end: addDays(d, freq === 'weekly' ? 6 : 13) };
  }

  function prevPeriod(period, freq) {
    if (freq === 'monthly') {
      var y = period.start.getUTCFullYear(), m = period.start.getUTCMonth();
      return { start: new Date(Date.UTC(y, m - 1, 1)), end: endOfMonth(y, m - 1) };
    }
    if (freq === 'semimonthly') {
      var s = period.start;
      if (s.getUTCDate() === 16) return { start: new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), 1)), end: new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), 15)) };
      var back = addDays(s, -1);
      return { start: new Date(Date.UTC(back.getUTCFullYear(), back.getUTCMonth(), 16)), end: endOfMonth(back.getUTCFullYear(), back.getUTCMonth()) };
    }
    var e = addDays(period.start, -1);
    return { start: addDays(e, freq === 'weekly' ? -6 : -13), end: e };
  }

  function nextPeriod(period, freq) { return periodFor(addDays(period.end, 1), freq); }

  /** How many pay periods of `freq` cover a 12-month span (used for display only). */
  function periodsPerYear(freq) { return FREQ[freq] ? FREQ[freq].periods : 26; }

  /* ────────────────────────────── day counting ────────────────────────────── */

  function holidaySet(list) {
    var set = Object.create(null);
    (list || []).forEach(function (h) { var d = parseDate(h); if (d) set[dISO(d)] = true; });
    return set;
  }

  function makeMatcher(useWorkdays, holSet) {
    return function (d) {
      if (useWorkdays && (isWeekend(d) || holSet[dISO(d)])) return false;
      return true;
    };
  }

  function leaveMatcher(ranges) {
    if (!ranges || !ranges.length) return function () { return false; };
    return function (d) {
      for (var i = 0; i < ranges.length; i++) {
        if (cmp(d, ranges[i].start) >= 0 && cmp(d, ranges[i].end) <= 0) return true;
      }
      return false;
    };
  }

  function countDays(a, b, matcher) {
    if (cmp(a, b) > 0) return 0;
    var n = 0;
    for (var d = a; cmp(d, b) <= 0; d = addDays(d, 1)) if (matcher(d)) n++;
    return n;
  }

  /* ────────────────────────────── salary timeline ────────────────────────────── */

  /**
   * Effective-dated salary versions for one employee.
   * index 0 is the salary on record (already paid) from the hire date.
   */
  function buildTimeline(emp, onlyApplied) {
    var timeline = [{ date: null, salary: num(emp.salary), applied: true, kind: 'base' }];
    (emp.changes || []).forEach(function (c) {
      if (!c || c.type !== 'raise') return;
      var d = parseDate(c.date);
      if (!d) return;
      if (onlyApplied && !c.applied) return;
      timeline.push({ date: d, salary: num(c.salary), applied: !!c.applied, kind: 'raise', note: c.note || '' });
    });
    timeline.sort(function (a, b) {
      if (!a.date) return -1;
      if (!b.date) return 1;
      return cmp(a.date, b.date);
    });
    return timeline;
  }

  function rateAt(timeline, d) {
    var rate = timeline[0].salary;
    for (var i = 1; i < timeline.length; i++) {
      if (cmp(timeline[i].date, d) <= 0) rate = timeline[i].salary; else break;
    }
    return rate;
  }

  /** Split [start, end] at the timeline's effective dates; returns [{start, end, rate}]. */
  function segmentsOf(start, end, timeline) {
    if (cmp(start, end) > 0) return [];
    var bounds = [start];
    for (var i = 1; i < timeline.length; i++) {
      var d = timeline[i].date;
      if (d && cmp(d, start) > 0 && cmp(d, end) <= 0) {
        if (!bounds.length || cmp(bounds[bounds.length - 1], d) !== 0) bounds.push(d);
      }
    }
    var segs = [];
    for (var j = 0; j < bounds.length; j++) {
      var s = bounds[j];
      var e = (j + 1 < bounds.length) ? addDays(bounds[j + 1], -1) : end;
      segs.push({ start: s, end: e, rate: rateAt(timeline, s) });
    }
    return segs;
  }

  /* ────────────────────────────── pay maths ────────────────────────────── */

  /**
   * Pay for one window of a pay period.
   * `window` is [start, end]; the denominator always comes from the full pay period.
   */
  function payWindow(state) {
    var period = state.period, freq = state.freq, method = state.method;
    var matcherWork = state.matcher;
    var leave = state.leaveMatcher;
    var segs = segmentsOf(state.window[0], state.window[1], state.timeline);
    var denomDays = state.denomDays;
    var periods = periodsPerYear(freq);
    var out = { pay: 0, raw: 0, days: 0, segments: [] };

    segs.forEach(function (seg) {
      var days = countDays(seg.start, seg.end, function (d) { return matcherWork(d) && !leave(d); });
      var pay;
      if (method === 'daily260') {
        pay = (seg.rate / RATES.workdaysPerYear) * days;
      } else {
        var periodBase = seg.rate / periods;
        pay = denomDays > 0 ? periodBase * days / denomDays : 0;
      }
      out.raw += pay;
      out.pay += r2(pay);            // sum the rounded segment figures so the table always adds up
      out.days += days;
      out.segments.push({ start: seg.start, end: seg.end, rate: seg.rate, days: days, pay: r2(pay) });
    });
    out.pay = r2(out.pay);
    return out;                         // out.raw keeps full precision for retro arithmetic
  }

  function leavesOf(list) {
    return (list || []).map(function (c) {
      if (!c || c.type !== 'unpaid') return null;
      var s = parseDate(c.date || c.start);
      if (!s) return null;
      var e = parseDate(c.end) || s;
      if (cmp(e, s) < 0) e = s;
      return { start: s, end: e };
    }).filter(Boolean);
  }

  /* ────────────────────────────── per-employee ────────────────────────────── */

  function computeEmployee(emp, ctx) {
    var period = ctx.period, freq = ctx.freq, method = ctx.method, holSet = ctx.holSet, taxYear = ctx.taxYear;
    var useWorkdays = method !== 'calendar';
    var baseMatcher = makeMatcher(useWorkdays, holSet);
    var allDays = makeMatcher(false, holSet);
    var denomDays = countDays(period.start, period.end, baseMatcher);
    var denomAll = countDays(period.start, period.end, allDays);

    var warnings = [];
    var id = String(emp.id || '').trim();
    var name = String(emp.name || '').trim();
    var annual = num(emp.salary);
    var hire = parseDate(emp.hireDate), term = parseDate(emp.termDate);

    if (!name) warnings.push({ level: 'warn', text: 'This row has no employee name — it will still be calculated, but the CSV and notice will show a blank name.' });
    if (!annual) warnings.push({ level: 'warn', text: 'Annual salary is 0 — this employee gets no salary pay. Enter the annual salary on record.' });
    if (emp.hireDate && !hire) warnings.push({ level: 'warn', text: 'Hire date "' + emp.hireDate + '" is not a valid date (use YYYY-MM-DD) — it is being ignored.' });
    if (emp.termDate && !term) warnings.push({ level: 'warn', text: 'Termination date "' + emp.termDate + '" is not a valid date (use YYYY-MM-DD) — it is being ignored.' });
    if (hire && term && cmp(term, hire) < 0) warnings.push({ level: 'warn', text: 'Termination date is before the hire date — check both dates.' });

    /* --- change rows: validation --- */
    var raises = (emp.changes || []).filter(function (c) { return c && c.type === 'raise'; });
    var seenRaiseDates = {};
    raises.forEach(function (c) {
      var d = parseDate(c.date);
      if (!d) { warnings.push({ level: 'warn', text: 'A salary change row has no valid effective date and is ignored.' }); return; }
      var key = dISO(d);
      if (seenRaiseDates[key]) warnings.push({ level: 'warn', text: 'Two salary changes share the effective date ' + fmtDate(d) + ' — only the later row is used.' });
      seenRaiseDates[key] = true;
      if (hire && cmp(d, hire) < 0) warnings.push({ level: 'warn', text: 'Salary change effective ' + fmtDate(d) + ' is before the hire date ' + fmtDate(hire) + ' — it is treated as the starting rate.' });
      if (term && cmp(d, term) > 0) warnings.push({ level: 'info', text: 'Salary change effective ' + fmtDate(d) + ' falls after the termination date ' + fmtDate(term) + ' — it has no effect on any pay.' });
      if (num(c.salary) === 0) warnings.push({ level: 'warn', text: 'The salary change effective ' + fmtDate(d) + ' has no new annual salary — that period is being paid at $0.' });
    });

    /* --- one-time items --- */
    var oneTime = [];
    (emp.changes || []).forEach(function (c) {
      if (!c || (c.type !== 'bonus' && c.type !== 'deduction')) return;
      var d = parseDate(c.date);
      if (!d) return;
      oneTime.push({ type: c.type, date: d, amount: Math.abs(num(c.amount)), label: (c.note || CHANGE_TYPES[c.type].label), applied: !!c.applied });
    });

    /* --- employment window in this period --- */
    var wStart = hire && cmp(hire, period.start) > 0 ? hire : period.start;
    var wEnd = term && cmp(term, period.end) < 0 ? term : period.end;
    var hasPay = cmp(wStart, wEnd) <= 0;
    if (!hasPay) {
      if (term && cmp(term, period.start) < 0) warnings.push({ level: 'info', text: 'Terminated before this pay period (' + fmtDate(term) + ') — no regular pay here. Any retro pay due is still shown.' });
      else if (hire && cmp(hire, period.end) > 0) warnings.push({ level: 'info', text: 'Hire date ' + fmtDate(hire) + ' is after this pay period — nothing to pay this period.' });
    }

    var timelineShould = buildTimeline(emp, false);
    var timelinePaid = buildTimeline(emp, true);
    var leave = leavesOf(emp.changes);
    var noLeave = function () { return false; };

    /* --- regular pay this period --- */
    var segs = [];
    var regular = 0, winFull = 0, periodFull = 0;
    if (hasPay) {
      var kw = { period: period, freq: freq, method: method, matcher: baseMatcher, denomDays: denomDays };
      var withLeave = payWindow(Object.assign({}, kw, { window: [wStart, wEnd], timeline: timelineShould, leaveMatcher: leaveMatcher(leave) }));
      var withoutLeave = payWindow(Object.assign({}, kw, { window: [wStart, wEnd], timeline: timelineShould, leaveMatcher: noLeave }));
      var full = payWindow(Object.assign({}, kw, { window: [period.start, period.end], timeline: timelineShould, leaveMatcher: noLeave }));
      regular = withLeave.pay;
      winFull = withoutLeave.pay;
      periodFull = full.pay;
      segs = withLeave.segments;
    } else {
      // still report what a full period would have been, for the "vs full period" column
      var kw2 = { period: period, freq: freq, method: method, matcher: baseMatcher, denomDays: denomDays };
      periodFull = payWindow(Object.assign({}, kw2, { window: [period.start, period.end], timeline: timelineShould, leaveMatcher: noLeave })).pay;
    }

    var leaveLoss = r2(Math.max(0, winFull - regular));
    if (leaveLoss >= 0.005) warnings.push({ level: 'info', text: 'Unpaid days reduce salary pay by $' + leaveLoss.toFixed(2) + '. For an exempt salaried employee this is only allowed as a whole-day deduction in a 29 CFR 541.602(b) situation (first/last week, unpaid FMLA leave, or full-day personal or sickness absence under a bona fide policy).' });
    var prorationLoss = r2(Math.max(0, periodFull - winFull));

    /* --- retro pay: raises that should already have been paid --- */
    var pending = raises.filter(function (c) {
      var d = parseDate(c.date);
      return d && !c.applied && cmp(d, period.start) < 0;
    }).map(function (c) { return { date: parseDate(c.date), salary: num(c.salary) } })
      .sort(function (a, b) { return cmp(a.date, b.date); });

    var retroPeriods = [];
    var retroRate = 0;
    var truncated = false;
    if (pending.length) {
      var first = pending[0].date;
      var chain = [];
      var p = prevPeriod(period, freq);
      var guard = 0;
      while (guard++ < 120 && cmp(p.end, period.start) < 0) {
        chain.push(p);
        if (cmp(p.start, first) <= 0) break;
        p = prevPeriod(p, freq);
      }
      if (guard >= 120) truncated = true;
      chain.reverse();
      chain.forEach(function (q) {
        var qDenom = countDays(q.start, q.end, baseMatcher);
        var qkw = { period: q, freq: freq, method: method, matcher: baseMatcher, denomDays: qDenom };
        var qwStart = hire && cmp(hire, q.start) > 0 ? hire : q.start;
        var qwEnd = term && cmp(term, q.end) < 0 ? term : q.end;
        if (cmp(qwStart, qwEnd) > 0) return;
        var should = payWindow(Object.assign({}, qkw, { window: [qwStart, qwEnd], timeline: timelineShould, leaveMatcher: leaveMatcher(leave) })).raw;
        var paid = payWindow(Object.assign({}, qkw, { window: [qwStart, qwEnd], timeline: timelinePaid, leaveMatcher: leaveMatcher(leave) })).raw;
        var delta = r2(should - paid);
        if (Math.abs(delta) >= 0.005) {
          retroPeriods.push({ start: q.start, end: q.end, should: r2(should), paid: r2(paid), delta: delta, denomDays: qDenom });
          retroRate += delta;
        }
      });
      if (truncated) warnings.push({ level: 'warn', text: 'The retro window is longer than 120 pay periods — only the most recent 120 are covered.' });
    }
    retroRate = r2(retroRate);

    /* --- one-time items in / before this period --- */
    var bonus = 0, deduction = 0, retroOneTime = 0;
    var oneTimeThis = [];
    oneTime.forEach(function (it) {
      var inPeriod = cmp(it.date, period.start) >= 0 && cmp(it.date, period.end) <= 0;
      var before = cmp(it.date, period.start) < 0;
      if (inPeriod) {
        if (term && cmp(it.date, term) > 0) {
          warnings.push({ level: 'info', text: it.label + ' (' + fmtDate(it.date) + ') is dated after the termination date — dropped from this run.' });
          return;
        }
        oneTimeThis.push(it);
        if (it.type === 'bonus') bonus += it.amount; else deduction += it.amount;
      } else if (before) {
        if (it.applied) return; // already paid with an earlier payroll
        if (it.type === 'bonus') retroOneTime += it.amount; else retroOneTime -= it.amount;
        warnings.push({ level: 'info', text: it.label + ' dated ' + fmtDate(it.date) + ' is before this pay period and is included as unpaid one-time pay. Tick “already paid” on that row if payroll already ran it.' });
      } else {
        warnings.push({ level: 'info', text: it.label + ' dated ' + fmtDate(it.date) + ' is after this pay period — nothing is paid for it in this run.' });
      }
    });
    bonus = r2(bonus); deduction = r2(deduction); retroOneTime = r2(retroOneTime);

    /* --- totals + payroll taxes --- */
    var retroPay = r2(retroRate + retroOneTime);
    var gross = r2(regular + bonus + retroRate + retroOneTime - deduction);
    if (gross < 0) warnings.push({ level: 'warn', text: 'Gross pay is negative for this employee — a deduction or retro correction is larger than the pay. Check the one-time rows.' });

    var ytd = num(emp.ytdGross);
    var ssBase = SS_WAGE_BASE[taxYear] || SS_WAGE_BASE[2026];
    var ssTaxableGross = Math.max(0, Math.min(ytd + Math.max(0, gross), ssBase) - Math.min(ytd, ssBase));
    var ssTax = r2(ssTaxableGross * RATES.socialSecurity);
    var medicare = r2(Math.max(0, gross) * RATES.medicare);
    var addlBase = Math.max(0, Math.min(ytd + Math.max(0, gross), 1e12) - Math.max(ytd, RATES.additionalMedicareThreshold));
    var addlMedicare = r2(Math.max(0, addlBase) * RATES.additionalMedicare);
    var fica = r2(ssTax + medicare + addlMedicare);

    var suppAmount = r2(Math.max(0, bonus) + Math.max(0, retroRate) + Math.max(0, retroOneTime));
    var suppLow = Math.min(suppAmount, Math.max(0, RATES.supplementalThreshold));
    var suppHigh = Math.max(0, suppAmount - RATES.supplementalThreshold);
    var suppWithholding = r2(suppLow * RATES.supplementalFlat + suppHigh * RATES.supplementalHigh);

    /* --- typo guards on the resulting gross --- */
    var normalPeriod = r2(rateAt(timelineShould, period.start) / periodsPerYear(freq));
    var explained = prorationLoss + leaveLoss;                 // a short period that the dates already explain
    if (hasPay && normalPeriod > 0) {
      if (gross > normalPeriod * 1.5) warnings.push({ level: 'warn', text: 'Gross pay $' + gross.toFixed(2) + ' is more than 1.5× a normal period ($' + normalPeriod.toFixed(2) + ') — check for a typo in a bonus, retro or salary figure.' });
      else if (gross < normalPeriod * 0.5 && gross > 0 && explained < normalPeriod * 0.4) warnings.push({ level: 'warn', text: 'Gross pay $' + gross.toFixed(2) + ' is less than half a normal period ($' + normalPeriod.toFixed(2) + ') and nothing on this row explains it — check the hire date, termination date and unpaid leave days.' });
    }
    if (ytd + Math.max(0, gross) > ssBase && ytd < ssBase) {
      warnings.push({ level: 'info', text: 'Social Security wage base crossed: $' + ssTaxableGross.toFixed(2) + ' of this period is subject to the 6.2% tax (year-to-date $' + ytd.toFixed(2) + ' of the $' + ssBase + ' base). Following periods are Social Security–free.' });
    }
    if (ytd >= ssBase) warnings.push({ level: 'info', text: 'Year-to-date gross is already over the $' + ssBase + ' Social Security base — no Social Security tax is withheld from this period.' });

    var changeRows = [];
    raises.forEach(function (c) {
      var d = parseDate(c.date);
      if (!d) return;
      changeRows.push({ type: 'raise', date: d, salary: num(c.salary), applied: !!c.applied, note: c.note || '' });
    });
    oneTime.forEach(function (it) { changeRows.push({ type: it.type, date: it.date, amount: it.amount, note: it.label, applied: it.applied }); });
    leave.forEach(function (l) { changeRows.push({ type: 'unpaid', date: l.start, end: l.end }); });
    changeRows.sort(function (a, b) { return cmp(a.date, b.date); });

    return {
      id: id,
      name: name,
      annualSalary: annual,
      hireDate: hire,
      termDate: term,
      ytdGross: ytd,
      hasPay: hasPay,
      segments: segs,
      regular: regular,
      periodFull: r2(periodFull),
      prorationLoss: prorationLoss,
      leaveLoss: leaveLoss,
      retroPeriods: retroPeriods,
      retroRate: retroRate,
      retroOneTime: retroOneTime,
      retroPay: retroPay,
      oneTimeThis: oneTimeThis,
      bonus: bonus,
      deduction: deduction,
      gross: gross,
      ssTaxable: r2(ssTaxableGross),
      ssTax: ssTax,
      medicare: medicare,
      addlMedicare: addlMedicare,
      fica: fica,
      supplementalAmount: suppAmount,
      supplementalWithholding: suppWithholding,
      warnings: warnings,
      changeRows: changeRows,
      hasActivity: Math.abs(regular) + Math.abs(bonus) + Math.abs(deduction) + Math.abs(retroRate) + Math.abs(retroOneTime) > 0.004 ||
                   prorationLoss > 0.004 || leaveLoss > 0.004
    };
  }

  /* ────────────────────────────── report ────────────────────────────── */

  function normaliseState(state) {
    var s = state || {};
    var freq = FREQ[s.frequency] ? s.frequency : 'biweekly';
    var method = METHODS[s.method] ? s.method : 'workdays';
    var taxYear = s.taxYear === 2027 ? 2027 : 2026;
    return {
      frequency: freq,
      method: method,
      taxYear: taxYear,
      periodStart: s.periodStart || dISO(new Date()),
      company: s.company || '',
      holidays: (s.holidays || []).filter(Boolean),
      employees: (s.employees || []).map(function (e) {
        return {
          id: e.id || '',
          name: e.name || '',
          salary: num(e.salary),
          hireDate: e.hireDate || '',
          termDate: e.termDate || '',
          ytdGross: num(e.ytdGross),
          changes: (e.changes || []).map(function (c) {
            return {
              type: c.type || 'raise',
              date: c.date || '',
              end: c.end || '',
              salary: c.salary === undefined ? '' : c.salary,
              amount: c.amount === undefined ? '' : c.amount,
              note: c.note || '',
              applied: !!c.applied
            };
          })
        };
      })
    };
  }

  function computeReport(state, override) {
    var s = normaliseState(state);
    var method = (override && METHODS[override.method]) ? override.method : s.method;
    var period = periodFor(s.periodStart, s.frequency);
    if (!period) return { ok: false, error: 'Enter a valid pay period start date (YYYY-MM-DD).', state: s };
    var holSet = holidaySet(s.holidays);
    var ctx = { period: period, freq: s.frequency, method: method, holSet: holSet, taxYear: s.taxYear };
    var rows = s.employees.map(function (e) { return computeEmployee(e, ctx); });

    var totals = {
      employees: rows.length,
      paid: 0, regular: 0, retroRate: 0, retroOneTime: 0, retroPay: 0, bonus: 0, deduction: 0,
      gross: 0, fica: 0, ssTaxable: 0, supplementalAmount: 0, supplementalWithholding: 0,
      prorationLoss: 0, leaveLoss: 0, periodFull: 0, warnings: 0
    };
    rows.forEach(function (r) {
      if (r.hasPay || r.hasActivity) totals.paid++;
      totals.regular += r.regular;
      totals.retroRate += r.retroRate;
      totals.retroOneTime += r.retroOneTime;
      totals.retroPay += r.retroPay;
      totals.bonus += r.bonus;
      totals.deduction += r.deduction;
      totals.gross += r.gross;
      totals.fica += r.fica;
      totals.ssTaxable += r.ssTaxable;
      totals.supplementalAmount += r.supplementalAmount;
      totals.supplementalWithholding += r.supplementalWithholding;
      totals.prorationLoss += r.prorationLoss;
      totals.leaveLoss += r.leaveLoss;
      totals.periodFull += r.periodFull;
      totals.warnings += r.warnings.filter(function (w) { return w.level === 'warn'; }).length;
    });
    Object.keys(totals).forEach(function (k) { if (k !== 'employees' && k !== 'paid' && k !== 'warnings') totals[k] = r2(totals[k]); });

    var periodWarnings = [];
    if (period.start.getUTCFullYear() !== period.end.getUTCFullYear()) {
      periodWarnings.push({ level: 'warn', text: 'This pay period crosses New Year. Wages are taxed in the year they are paid: split the run at December 31 so the Social Security wage base, the $1,000,000 supplemental threshold, the year-to-date figures and the W-2 year all stay with the right calendar year.' });
    }
    if (s.frequency === 'semimonthly' || s.frequency === 'monthly') {
      periodWarnings.push({ level: 'info', text: 'Semi-monthly and monthly periods hold a different number of working days each (a 1st–15th period is shorter than a 16th–end period), so the same raise costs a few dollars more in the longer one. That is why the denominator is always the period, never the month.' });
    }

    return {
      ok: true,
      period: period,
      periodWarnings: periodWarnings,
      periodStart: dISO(period.start),
      periodEnd: dISO(period.end),
      frequency: s.frequency,
      method: method,
      taxYear: s.taxYear,
      holidays: s.holidays,
      rows: rows,
      totals: totals
    };
  }

  /** Same inputs under each proration method — the teaching comparison. */
  function compareMethods(state) {
    var out = {};
    ['workdays', 'calendar', 'daily260'].forEach(function (m) {
      var rep = computeReport(state, { method: m });
      out[m] = rep.ok ? { regular: rep.totals.regular, retro: rep.totals.retroRate, gross: rep.totals.gross, full: rep.totals.periodFull } : null;
    });
    return out;
  }

  /* ────────────────────────────── CSV ────────────────────────────── */

  function csvCell(v) {
    var s = v === undefined || v === null ? '' : String(v);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function dollars(n) { return (Math.round(n * 100) / 100).toFixed(2); }

  /**
   * importCsv: one row per earning/deduction line (what most payroll importers map).
   * summaryCsv: one row per employee (for a quick review or a spreadsheet paste).
   */
  function toCSV(report, format) {
    if (!report || !report.ok) return '';
    var fmt = format === 'summary' ? 'summary' : 'import';
    var lines = [];
    if (fmt === 'summary') {
      lines.push(['employee_id', 'employee_name', 'pay_period_start', 'pay_period_end', 'annual_salary',
        'regular_pay', 'retro_pay', 'one_time_earnings', 'deductions', 'gross_pay',
        'ss_taxable_wages', 'social_security', 'medicare', 'supplemental_wages', 'supplemental_withholding_est', 'memo'].join(','));
      report.rows.forEach(function (r) {
        if (!r.hasActivity) return;
        var memo = [];
        if (r.prorationLoss > 0.004) memo.push('proration -' + dollars(r.prorationLoss));
        if (r.leaveLoss > 0.004) memo.push('unpaid leave -' + dollars(r.leaveLoss));
        if (r.retroPeriods.length) memo.push('retro covers ' + r.retroPeriods.length + ' period(s)');
        lines.push([r.id, r.name, report.periodStart, report.periodEnd, dollars(r.annualSalary),
          dollars(r.regular), dollars(r.retroRate + r.retroOneTime), dollars(r.bonus), dollars(r.deduction), dollars(r.gross),
          dollars(r.ssTaxable), dollars(r.ssTax), dollars(r.medicare + r.addlMedicare), dollars(r.supplementalAmount),
          dollars(r.supplementalWithholding), memo.join('; ')].map(csvCell).join(','));
      });
      return lines.join('\r\n') + '\r\n';
    }

    lines.push(['employee_id', 'employee_name', 'pay_period_start', 'pay_period_end', 'entry_type', 'code', 'description', 'hours', 'amount', 'tax_treatment', 'memo'].join(','));
    report.rows.forEach(function (r) {
      if (!r.hasActivity) return;
      var push = function (type, code, desc, amount, tax, memo) {
        lines.push([r.id, r.name, report.periodStart, report.periodEnd, type, code, desc, '', dollars(amount), tax, memo || ''].map(csvCell).join(','));
      };
      if (Math.abs(r.regular) >= 0.005) {
        var memo = [];
        if (r.prorationLoss > 0.004) memo.push('hire/termination proration -' + dollars(r.prorationLoss));
        if (r.leaveLoss > 0.004) memo.push('unpaid leave -' + dollars(r.leaveLoss));
        push('earning', 'REG', 'Regular salary (prorated)', r.regular, 'regular', memo.join('; '));
      }
      if (Math.abs(r.retroRate) >= 0.005) {
        push('earning', 'RETRO', 'Retroactive salary difference', r.retroRate, 'supplemental',
          r.retroPeriods.length + ' period(s) ' + r.retroPeriods.map(function (p) { return dISO(p.start); }).join(', '));
      }
      if (Math.abs(r.retroOneTime) >= 0.005) {
        push(r.retroOneTime >= 0 ? 'earning' : 'deduction', 'RETRO1X', 'Prior-dated one-time item', Math.abs(r.retroOneTime), 'supplemental', 'dated before this pay period');
      }
      if (Math.abs(r.bonus) >= 0.005) push('earning', 'BONUS', 'One-time earning', r.bonus, 'supplemental', '');
      if (Math.abs(r.deduction) >= 0.005) push('deduction', 'ADJ', 'One-time deduction', r.deduction, 'deduction', '');
    });
    return lines.join('\r\n') + '\r\n';
  }

  /* ────────────────────────────── plain-text summary ────────────────────────────── */

  function money(n) { return '$' + (Math.round(n * 100) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  function summaryText(report) {
    if (!report || !report.ok) return '';
    var t = report.totals;
    var out = [];
    out.push('Payroll change run · ' + fmtRange(report.period.start, report.period.end) + ' · ' + FREQ[report.frequency].label);
    out.push('Proration method: ' + METHODS[report.method].label);
    out.push('Employees with pay: ' + t.paid + ' of ' + t.employees);
    out.push('Regular ' + money(t.regular) + ' · Retro ' + money(t.retroPay) + ' · One-time ' + money(t.bonus) + ' · Deductions ' + money(t.deduction));
    out.push('Gross ' + money(t.gross) + ' · Employee FICA ' + money(t.fica) + ' · Supplemental withholding est. ' + money(t.supplementalWithholding));
    if (t.prorationLoss || t.leaveLoss) out.push('Adjustments: proration −' + money(t.prorationLoss) + ' · unpaid leave −' + money(t.leaveLoss));
    report.rows.forEach(function (r) {
      if (!r.hasActivity) return;
      out.push('— ' + (r.name || '(no name)') + (r.id ? ' [' + r.id + ']' : '') + ': regular ' + money(r.regular) +
        (Math.abs(r.retroRate + r.retroOneTime) >= 0.005 ? ', retro ' + money(r.retroRate + r.retroOneTime) : '') +
        (Math.abs(r.bonus) >= 0.005 ? ', one-time ' + money(r.bonus) : '') +
        (Math.abs(r.deduction) >= 0.005 ? ', deduction −' + money(r.deduction) : '') +
        ' → gross ' + money(r.gross));
    });
    return out.join('\n');
  }

  return {
    FREQ: FREQ,
    METHODS: METHODS,
    CHANGE_TYPES: CHANGE_TYPES,
    RATES: RATES,
    SS_WAGE_BASE: SS_WAGE_BASE,
    dISO: dISO,
    parseDate: parseDate,
    addDays: addDays,
    fmtDate: fmtDate,
    fmtRange: fmtRange,
    daysBetween: daysBetween,
    periodFor: periodFor,
    prevPeriod: prevPeriod,
    nextPeriod: nextPeriod,
    periodsPerYear: periodsPerYear,
    holidaySet: holidaySet,
    countDays: countDays,
    makeMatcher: makeMatcher,
    buildTimeline: buildTimeline,
    rateAt: rateAt,
    segmentsOf: segmentsOf,
    leavesOf: leavesOf,
    computeEmployee: computeEmployee,
    normaliseState: normaliseState,
    computeReport: computeReport,
    compareMethods: compareMethods,
    toCSV: toCSV,
    summaryText: summaryText,
    money: money,
    round2: r2
  };
});
