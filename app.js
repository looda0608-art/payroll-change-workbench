/* Payroll Change & Retro-Pay Workbench — UI layer */
(function () {
  'use strict';

  var E = window.__payrollEngine;
  var $ = function (id) { return document.getElementById(id); };
  var STORE_KEY = 'pcw.v1';
  var uidSeq = 1;

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function todayISO() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function money(n) {
    var v = Math.round((n || 0) * 100) / 100;
    var neg = v < 0;
    var s = Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '−$' : '$') + s;
  }
  function money0(n) {
    var v = Math.round(n || 0);
    return (v < 0 ? '−$' : '$') + Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function plain(n) { return Math.round((n || 0) * 100) / 100; }

  /* ────────────────────────────── state ────────────────────────────── */

  var state = {
    company: '',
    frequency: 'biweekly',
    periodStart: todayISO(),
    method: 'workdays',
    taxYear: 2026,
    holidays: [],
    employees: []
  };
  var selected = null;        // employee uid being edited
  var expanded = {};          // uid -> true when the result detail row is open

  function nextUid() { return 'u' + (uidSeq++); }

  function makeEmployee(o) {
    return Object.assign({
      _uid: nextUid(), id: '', name: '', salary: '', hireDate: '', termDate: '', ytdGross: '',
      changes: []
    }, o || {});
  }

  function makeChange(type) {
    return { type: type || 'raise', date: '', end: '', salary: '', amount: '', note: '', applied: false };
  }

  function stateForEngine() {
    return {
      company: state.company,
      frequency: state.frequency,
      periodStart: state.periodStart,
      method: state.method,
      taxYear: state.taxYear,
      holidays: state.holidays,
      employees: state.employees.map(function (e) {
        return {
          id: e.id, name: e.name, salary: e.salary, hireDate: e.hireDate, termDate: e.termDate,
          ytdGross: e.ytdGross, changes: e.changes
        };
      })
    };
  }

  function findEmp(uid) {
    for (var i = 0; i < state.employees.length; i++) if (state.employees[i]._uid === uid) return state.employees[i];
    return null;
  }

  /* ────────────────────────────── sample ────────────────────────────── */

  function buildSample() {
    var p = E.periodFor(state.periodStart, state.frequency);
    if (!p) return;
    var start = p.start, end = p.end;
    var len = E.daysBetween(start, end) + 1;
    var clamp = function (i) { return Math.max(0, Math.min(len - 1, Math.round(i))); };
    var at = function (i) { return E.dISO(E.addDays(start, clamp(i))); };
    var mid = clamp(len * 0.55);
    var back = function (days) { return E.dISO(E.addDays(start, -days)); };

    state.employees = [
      makeEmployee({
        id: 'E-1042', name: 'Maya Chen', salary: 78000, hireDate: back(1200), ytdGross: 58500,
        changes: [
          { type: 'raise', date: at(mid), salary: 80730, note: '3.5% merit', applied: false },
          { type: 'bonus', date: at(mid - 2), amount: 500, note: 'Spot bonus', applied: false }
        ]
      }),
      makeEmployee({
        id: 'E-2087', name: 'Andre Silva', salary: 96000, hireDate: back(800), ytdGross: 72000,
        changes: [
          { type: 'raise', date: back(45), salary: 100800, note: 'Promotion', applied: false },
          { type: 'unpaid', date: at(3), end: at(4), note: 'Unpaid personal leave' }
        ]
      }),
      makeEmployee({
        id: 'E-3301', name: 'Priya Raman', salary: 62400, hireDate: at(len - 3), ytdGross: 0, changes: []
      }),
      makeEmployee({
        id: 'E-4510', name: 'Tom Becker', salary: 85000, hireDate: back(600), termDate: at(len - 4), ytdGross: 63750, changes: []
      }),
      makeEmployee({
        id: 'E-5520', name: 'Lena Ortiz', salary: 120000, hireDate: back(1500), ytdGross: 182000, changes: []
      })
    ];
    selected = state.employees[0]._uid;
  }

  /* ────────────────────────────── boot ────────────────────────────── */

  function boot() {
    var p = E.periodFor(todayISO(), state.frequency);
    state.periodStart = E.dISO(p.start);
    buildSample();
    bind();
    renderAll();
  }

  function bind() {
    ['company', 'frequency', 'periodStart', 'method', 'taxYear', 'holidays'].forEach(function (id) {
      var el = $(id);
      el.addEventListener('input', function () { onSetupChange(id, el.value); });
      el.addEventListener('change', function () { onSetupChange(id, el.value); });
    });
    $('prevPeriodBtn').addEventListener('click', function () { stepPeriod(-1); });
    $('nextPeriodBtn').addEventListener('click', function () { stepPeriod(1); });
    $('addEmpBtn').addEventListener('click', addEmployee);
    $('sampleBtn').addEventListener('click', function () { buildSample(); renderAll(); });
    $('clearBtn').addEventListener('click', clearAll);
    $('saveBtn').addEventListener('click', saveLocal);
    $('restoreBtn').addEventListener('click', restoreLocal);

    $('dupEmpBtn').addEventListener('click', duplicateEmployee);
    $('delEmpBtn').addEventListener('click', deleteEmployee);
    $('closeEditorBtn').addEventListener('click', function () { selected = null; renderAll(); });
    ['fId', 'fName', 'fSalary', 'fHire', 'fTerm', 'fYtd'].forEach(function (id) {
      var el = $(id);
      el.addEventListener('input', function () { onFieldChange(id, el.value); });
      el.addEventListener('change', function () { onFieldChange(id, el.value); });
    });
    $('addChangeBtn').addEventListener('click', addChange);

    $('csvFormat').addEventListener('change', renderExport);
    $('csvBtn').addEventListener('click', downloadCsv);
    $('copyCsvBtn').addEventListener('click', function () { copyText(currentCsv(), 'CSV copied.'); });
    $('copySummaryBtn').addEventListener('click', function () { copyText(E.summaryText(report), 'Summary copied.'); });
    $('printBtn').addEventListener('click', printNotices);

    $('sbar').addEventListener('click', function () {
      var el = $('results');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function onSetupChange(id, value) {
    if (id === 'company') state.company = value;
    else if (id === 'frequency') { state.frequency = value; }
    else if (id === 'periodStart') { state.periodStart = value; }
    else if (id === 'method') state.method = value;
    else if (id === 'taxYear') state.taxYear = parseInt(value, 10) === 2027 ? 2027 : 2026;
    else if (id === 'holidays') {
      state.holidays = value.split(/[,\s]+/).map(function (s) { return s.trim(); }).filter(function (s) { return /^\d{4}-\d{1,2}-\d{1,2}$/.test(s); });
    }
    renderComputed();
  }

  function stepPeriod(dir) {
    var p = E.periodFor(state.periodStart, state.frequency);
    if (!p) return;
    var np = dir < 0 ? E.prevPeriod(p, state.frequency) : E.nextPeriod(p, state.frequency);
    state.periodStart = E.dISO(np.start);
    $('periodStart').value = state.periodStart;
    renderComputed();
  }

  /* ────────────────────────────── roster ────────────────────────────── */

  function addEmployee() {
    var e = makeEmployee({ id: 'E-' + (1000 + state.employees.length + 1), name: '' });
    state.employees.push(e);
    selected = e._uid;
    renderAll();
    var f = $('fName');
    if (f) { f.focus(); f.select && f.select(); }
  }

  function duplicateEmployee() {
    var src = findEmp(selected);
    if (!src) return;
    var copy = makeEmployee(JSON.parse(JSON.stringify({
      id: src.id ? src.id + '-C' : '', name: src.name ? src.name + ' (copy)' : '', salary: src.salary,
      hireDate: src.hireDate, termDate: src.termDate, ytdGross: src.ytdGross, changes: src.changes
    })));
    copy.changes = src.changes.map(function (c) { return Object.assign({}, c); });
    state.employees.push(copy);
    selected = copy._uid;
    renderAll();
  }

  function deleteEmployee() {
    var i = -1;
    state.employees.forEach(function (e, k) { if (e._uid === selected) i = k; });
    if (i < 0) return;
    state.employees.splice(i, 1);
    selected = null;
    renderAll();
  }

  function clearAll() {
    state.employees = [];
    selected = null;
    renderAll();
  }

  function onFieldChange(id, value) {
    var e = findEmp(selected);
    if (!e) return;
    if (id === 'fId') e.id = value;
    else if (id === 'fName') e.name = value;
    else if (id === 'fSalary') e.salary = value;
    else if (id === 'fHire') e.hireDate = value;
    else if (id === 'fTerm') e.termDate = value;
    else if (id === 'fYtd') e.ytdGross = value;
    renderComputed();
    if (id === 'fName' || id === 'fId') {
      var title = $('editorName');
      if (title) title.textContent = (e.name || '(no name)') + (e.id ? ' · ' + e.id : '');
    }
  }

  function addChange() {
    var e = findEmp(selected);
    if (!e) return;
    var p = E.periodFor(state.periodStart, state.frequency);
    e.changes.push(makeChange('raise'));
    if (e.changes.length === 1 && p) e.changes[0].date = E.dISO(E.addDays(p.start, 0));
    renderChanges();
    renderComputed();
  }

  /* ────────────────────────────── render ────────────────────────────── */

  var report = null;
  var comparison = null;

  function renderAll() {
    renderSetup();
    renderEditor();
    renderComputed();
  }

  function renderSetup() {
    var p = E.periodFor(state.periodStart, state.frequency);
    $('company').value = state.company;
    $('frequency').value = state.frequency;
    $('method').value = state.method;
    $('taxYear').value = String(state.taxYear);
    if (document.activeElement !== $('periodStart')) $('periodStart').value = state.periodStart;
    if (document.activeElement !== $('holidays')) $('holidays').value = state.holidays.join(', ');
    if (!p) { $('periodOut').textContent = 'Enter a valid period start'; return; }
    var cal = E.countDays(p.start, p.end, E.makeMatcher(false, {}));
    var holSet = E.holidaySet(state.holidays);
    var work = E.countDays(p.start, p.end, E.makeMatcher(true, holSet));
    $('periodOut').textContent = E.fmtRange(p.start, p.end) + ' · ' + cal + ' calendar days · ' + work + ' working days';
  }

  function renderComputed() {
    var st = stateForEngine();
    report = E.computeReport(st);
    comparison = report && report.ok ? E.compareMethods(st) : null;
    renderSetup();
    renderRoster();
    renderResults();
    renderMethods();
    renderExport();
    renderEditorChecks();
    renderSbar();
  }

  function renderRoster() {
    var body = $('rosterBody');
    if (!report || !report.ok) { body.innerHTML = ''; return; }
    if (!state.employees.length) {
      body.innerHTML = '<tr><td colspan="6" class="dim" style="text-align:left;padding:14px 2px">No employees yet — press <b>+ Add employee</b> or <b>Load 5-person sample</b>.</td></tr>';
      return;
    }
    var html = '';
    report.rows.forEach(function (r, i) {
      var emp = state.employees[i];
      if (!emp) return;
      var changes = (emp.changes || []).length;
      var term = r.termDate ? E.fmtDate(r.termDate) : '';
      var hire = r.hireDate ? E.fmtDate(r.hireDate) : '';
      var hireCell = (hire || '—') + (term ? ' → ' + term : '');
      var warn = r.warnings.filter(function (w) { return w.level === 'warn'; }).length;
      html += '<tr class="clickable' + (emp._uid === selected ? ' hl' : '') + '" data-uid="' + emp._uid + '">' +
        '<td data-label="Employee"><b>' + esc(r.name || '(no name)') + '</b>' +
          '<span class="sub">' + esc(r.id || 'no ID') + (warn ? '<span class="pill warn">' + warn + ' check' + (warn > 1 ? 's' : '') + '</span>' : '') + '</span></td>' +
        '<td data-label="Annual salary" class="num">' + money(r.annualSalary) + '</td>' +
        '<td data-label="Hire / term">' + esc(hireCell) + '</td>' +
        '<td data-label="Changes" class="num">' + changes + '</td>' +
        '<td data-label="This period" class="num strong">' + money(r.gross) + '</td>' +
        '<td class="act"><button class="btn small" type="button" data-edit="' + emp._uid + '">Edit</button></td>' +
        '</tr>';
    });
    body.innerHTML = html;
    Array.prototype.forEach.call(body.querySelectorAll('[data-edit]'), function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        selectEmployee(btn.getAttribute('data-edit'));
      });
    });
    Array.prototype.forEach.call(body.querySelectorAll('tr[data-uid]'), function (tr) {
      tr.addEventListener('click', function () { selectEmployee(tr.getAttribute('data-uid')); });
    });
  }

  function selectEmployee(uid) {
    selected = uid;
    renderEditor();
    renderRoster();
    if (window.innerWidth <= 640) {
      var card = $('editor');
      if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function renderEditor() {
    var card = $('editor');
    var emp = findEmp(selected);
    if (!emp) { card.classList.add('hidden'); return; }
    card.classList.remove('hidden');
    $('editorName').textContent = (emp.name || '(no name)') + (emp.id ? ' · ' + emp.id : '');
    $('fId').value = emp.id;
    $('fName').value = emp.name;
    $('fSalary').value = emp.salary;
    $('fHire').value = emp.hireDate;
    $('fTerm').value = emp.termDate;
    $('fYtd').value = emp.ytdGross;
    renderChanges();
    renderEditorChecks();
  }

  function renderChanges() {
    var emp = findEmp(selected);
    var body = $('changeBody');
    if (!emp || !emp.changes.length) {
      body.innerHTML = '<tr><td colspan="7" class="dim" style="text-align:left">No changes for this employee in or before this pay period.</td></tr>';
      return;
    }
    var html = '';
    emp.changes.forEach(function (c, i) {
      var amountLabel = c.type === 'raise' ? 'New annual salary' : 'Amount ($)';
      var amountValue = c.type === 'raise' ? c.salary : c.amount;
      html += '<tr data-ci="' + i + '">' +
        '<td data-label="Type"><select data-k="type" aria-label="Change type">' +
          ['raise', 'bonus', 'deduction', 'unpaid'].map(function (t) {
            return '<option value="' + t + '"' + (c.type === t ? ' selected' : '') + '>' + E.CHANGE_TYPES[t].label + '</option>';
          }).join('') +
        '</select></td>' +
        '<td data-label="Effective"><input type="date" data-k="date" aria-label="Effective date" value="' + esc(c.date) + '"></td>' +
        '<td data-label="End (leave)" class="' + (c.type === 'unpaid' ? '' : 'empty-cell') + '">' +
          '<input type="date" data-k="end" aria-label="Leave end date" value="' + esc(c.end) + '"' + (c.type === 'unpaid' ? '' : ' disabled') + '></td>' +
        '<td data-label="' + amountLabel + '"><input type="number" min="0" step="100" inputmode="decimal" aria-label="' + amountLabel + '" data-k="' + (c.type === 'raise' ? 'salary' : 'amount') + '" value="' + esc(amountValue) + '"></td>' +
        '<td data-label="Note"><input type="text" maxlength="60" aria-label="Note" data-k="note" value="' + esc(c.note) + '"></td>' +
        '<td data-label="Already paid"><input type="checkbox" data-k="applied"' + (c.applied ? ' checked' : '') + ' aria-label="Already paid in an earlier payroll"></td>' +
        '<td class="del-cell"><button class="iconbtn" type="button" data-del="' + i + '" aria-label="Remove this change">✕</button></td>' +
        '</tr>';
    });
    body.innerHTML = html;

    Array.prototype.forEach.call(body.querySelectorAll('input,select'), function (el) {
      var tr = el.closest('tr');
      var idx = parseInt(tr.getAttribute('data-ci'), 10);
      var key = el.getAttribute('data-k');
      var handler = function () {
        var c = emp.changes[idx];
        if (!c) return;
        if (el.type === 'checkbox') c[key] = el.checked;
        else c[key] = el.value;
        if (key === 'type') {
          // switching between a raise and a one-time row resets the amount field
          if (c.type === 'raise') { c.salary = c.salary || ''; c.amount = ''; c.end = ''; }
          else if (c.type === 'unpaid') { c.amount = ''; c.salary = ''; }
          else { c.salary = ''; c.end = ''; }
          renderChanges();
        }
        renderComputed();
      };
      el.addEventListener('input', handler);
      el.addEventListener('change', handler);
    });
    Array.prototype.forEach.call(body.querySelectorAll('[data-del]'), function (btn) {
      btn.addEventListener('click', function () {
        emp.changes.splice(parseInt(btn.getAttribute('data-del'), 10), 1);
        renderChanges();
        renderComputed();
      });
    });
  }

  function renderEditorChecks() {
    var box = $('empCheck');
    var emp = findEmp(selected);
    if (!emp || !report || !report.ok) { box.classList.add('hidden'); return; }
    var idx = state.employees.indexOf(emp);
    var row = report.rows[idx];
    if (!row || !row.warnings.length) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    box.innerHTML = '<strong>Checks for this employee</strong><ul>' + row.warnings.map(function (w) {
      return '<li>' + esc(w.text) + '</li>';
    }).join('') + '</ul>';
  }

  function renderResults() {
    if (!report || !report.ok) {
      $('verdictBig').textContent = 'Check the pay period';
      $('verdictSub').textContent = report ? report.error : 'Enter a valid pay period start date.';
      $('statGrid').innerHTML = '';
      $('resultBody').innerHTML = '';
      $('checkList').innerHTML = '';
      return;
    }
    var t = report.totals;
    var active = report.rows.filter(function (r) { return r.hasActivity; });
    var v = $('verdict');
    v.classList.remove('warn');
    $('verdictBig').textContent = money(t.gross) + ' gross for ' + t.paid + ' employee' + (t.paid === 1 ? '' : 's');
    var subParts = [
      'Regular ' + money(t.regular),
      'Retro ' + money(t.retroPay),
      'One-time ' + money(t.bonus),
      'Deductions ' + money(t.deduction),
      'Employee FICA ' + money(t.fica)
    ];
    $('verdictSub').textContent = subParts.join(' · ');
    if (t.warnings) v.classList.add('warn');

    var stats = [
      { k: 'Employees paid', v: String(t.paid), s: 'of ' + t.employees + ' on the roster', cls: 'acc' },
      { k: 'Regular pay', v: money(t.regular), s: t.prorationLoss || t.leaveLoss ? 'proration −' + money(t.prorationLoss) + ' · leave −' + money(t.leaveLoss) : 'full periods at the rates in effect', cls: '' },
      { k: 'Retro pay', v: money(t.retroPay), s: Math.abs(t.retroOneTime) >= 0.005 ? 'incl. ' + money(t.retroOneTime) + ' prior-dated one-time' : 'supplemental wages · 22% reference', cls: '' },
      { k: 'Gross this period', v: money(t.gross), s: 'supplemental w/h est. ' + money(t.supplementalWithholding), cls: 'pos' }
    ];
    $('statGrid').innerHTML = stats.map(function (s) {
      return '<div class="stat ' + s.cls + '"><div class="k">' + esc(s.k) + '</div><div class="v">' + esc(s.v) + '</div><div class="s">' + esc(s.s) + '</div></div>';
    }).join('');

    var body = $('resultBody');
    if (!report.rows.length) {
      body.innerHTML = '<tr><td colspan="7" class="dim" style="text-align:left;padding:14px 2px">Add an employee to see the calculation.</td></tr>';
    } else {
      var html = '';
      report.rows.forEach(function (r, i) {
        var emp = state.employees[i];
        var open = expanded[emp._uid];
        var warn = r.warnings.filter(function (w) { return w.level === 'warn'; }).length;
        var info = r.warnings.length - warn;
        html += '<tr class="clickable' + (r.hasActivity ? '' : ' zero') + '" data-uid="' + emp._uid + '">' +
          '<td data-label="Employee"><b>' + esc(r.name || '(no name)') + '</b><span class="sub">' + esc(r.id || 'no ID') +
            (r.hasPay ? '' : ' · no regular pay') + '</span></td>' +
          '<td data-label="Regular" class="num">' + money(r.regular) + '</td>' +
          '<td data-label="Retro" class="num">' + (Math.abs(r.retroPay) >= 0.005 ? money(r.retroPay) : '—') + '</td>' +
          '<td data-label="One-time" class="num">' + (Math.abs(r.bonus) >= 0.005 ? money(r.bonus) : '—') + '</td>' +
          '<td data-label="Deductions" class="num">' + (Math.abs(r.deduction) >= 0.005 ? money(-r.deduction) : '—') + '</td>' +
          '<td data-label="Gross" class="num strong">' + money(r.gross) + '</td>' +
          '<td data-label="Checks">' + (warn ? '<span class="pill warn">' + warn + ' check' + (warn > 1 ? 's' : '') + '</span>' : (info ? '<span class="pill off">' + info + ' note' + (info > 1 ? 's' : '') + '</span>' : '<span class="pill ok">ok</span>')) + '</td>' +
          '</tr>';
        html += '<tr class="detail-row" data-detail="' + emp._uid + '"' + (open ? '' : ' hidden') + '><td colspan="7">' + detailHtml(r) + '</td></tr>';
      });
      body.innerHTML = html;
      Array.prototype.forEach.call(body.querySelectorAll('tr.clickable'), function (tr) {
        tr.addEventListener('click', function () {
          var uid = tr.getAttribute('data-uid');
          expanded[uid] = !expanded[uid];
          renderResults();
        });
      });
    }
    renderChecks();
  }

  function detailHtml(r) {
    var out = '<div class="detail-grid">';

    out += '<div class="dbox"><h4>Earnings</h4><ul>';
    if (r.segments.length) {
      r.segments.forEach(function (s) {
        out += '<li>' + esc(E.fmtRange(s.start, s.end)) + ' · ' + money(s.rate) + '/yr · <b>' + s.days + ' day' + (s.days === 1 ? '' : 's') + '</b> = <b>' + money(s.pay) + '</b></li>';
      });
    } else {
      out += '<li>No regular pay in this period.</li>';
    }
    out += '<li>Regular pay <b>' + money(r.regular) + '</b> (full period would be ' + money(r.periodFull) + ')</li>';
    if (r.prorationLoss >= 0.005) out += '<li>Hire / termination proration −' + money(r.prorationLoss) + '</li>';
    if (r.leaveLoss >= 0.005) out += '<li>Unpaid leave −' + money(r.leaveLoss) + '</li>';
    if (Math.abs(r.bonus) >= 0.005) out += '<li>One-time earning +' + money(r.bonus) + '</li>';
    if (Math.abs(r.deduction) >= 0.005) out += '<li>One-time deduction −' + money(r.deduction) + '</li>';
    out += '</ul></div>';

    out += '<div class="dbox"><h4>Retro pay</h4>';
    if (!r.retroPeriods.length && Math.abs(r.retroOneTime) < 0.005) {
      out += '<p>No retro pay: every salary change in this run is effective inside this pay period or already paid.</p>';
    } else {
      out += '<ul>';
      r.retroPeriods.forEach(function (p) {
        out += '<li>' + esc(E.fmtRange(p.start, p.end)) + ' · should ' + money(p.should) + ' − paid ' + money(p.paid) + ' = <b>' + money(p.delta) + '</b></li>';
      });
      if (Math.abs(r.retroOneTime) >= 0.005) out += '<li>Prior-dated one-time item <b>' + money(r.retroOneTime) + '</b></li>';
      out += '<li>Retro total <b>' + money(r.retroPay) + '</b></li>';
      out += '</ul>';
    }
    out += '</div>';

    out += '<div class="dbox"><h4>Payroll tax reference</h4><ul>' +
      '<li>Gross <b>' + money(r.gross) + '</b></li>' +
      '<li>Social Security taxable ' + money(r.ssTaxable) + ' → ' + money(r.ssTax) + '</li>' +
      '<li>Medicare ' + money(r.medicare) + (r.addlMedicare >= 0.005 ? ' + additional ' + money(r.addlMedicare) : '') + '</li>' +
      '<li>Employee FICA total <b>' + money(r.fica) + '</b></li>' +
      '<li>Supplemental wages ' + money(r.supplementalAmount) + ' → 22% reference ' + money(r.supplementalWithholding) + '</li>' +
      '<li>Year-to-date gross before this period ' + money(r.ytdGross) + '</li>' +
      '</ul></div>';

    out += '<div class="dbox"><h4>Checks</h4>';
    if (!r.warnings.length) out += '<p>Nothing flagged for this employee.</p>';
    else {
      out += '<ul>';
      r.warnings.forEach(function (w) { out += '<li>' + (w.level === 'warn' ? '⚠ ' : '• ') + esc(w.text) + '</li>'; });
      out += '</ul>';
    }
    out += '</div>';

    out += '</div>';
    return out;
  }

  function renderChecks() {
    var box = $('checkList');
    if (!report || !report.ok) { box.innerHTML = ''; return; }
    var items = [];
    (report.periodWarnings || []).forEach(function (w) {
      items.push({ who: 'This pay period', level: w.level, text: w.text });
    });
    report.rows.forEach(function (r) {
      r.warnings.forEach(function (w) {
        items.push({ who: r.name || '(no name)', level: w.level, text: w.text });
      });
    });
    if (!items.length) {
      box.innerHTML = '<ul class="flaglist"><li class="clear"><span class="ic">✓</span><span>No duplicate effective dates, no dates after termination, no unusual jumps. This run is clean.</span></li></ul>';
      return;
    }
    items.sort(function (a, b) { return (a.level === 'warn' ? -1 : 0) - (b.level === 'warn' ? -1 : 0); });
    box.innerHTML = '<ul class="flaglist">' + items.map(function (it) {
      return '<li class="' + it.level + '"><span class="ic">' + (it.level === 'warn' ? '⚠' : '•') + '</span>' +
        '<span><span class="who">' + esc(it.who) + '</span> — ' + esc(it.text) + '</span></li>';
    }).join('') + '</ul>';
  }

  function renderMethods() {
    var body = $('methodBody');
    if (!comparison || !report || !report.ok) { body.innerHTML = ''; $('methodNote').textContent = ''; return; }
    var sel = report.totals.gross;
    var html = '';
    ['workdays', 'calendar', 'daily260'].forEach(function (m) {
      var c = comparison[m];
      if (!c) return;
      var diff = c.gross - sel;
      html += '<tr' + (m === state.method ? ' class="hl"' : '') + '>' +
        '<td data-label="Method">' + esc(E.METHODS[m].label) + (m === state.method ? ' <span class="pill ok">selected</span>' : '') + '</td>' +
        '<td data-label="Regular" class="num">' + money(c.regular) + '</td>' +
        '<td data-label="Retro" class="num">' + money(c.retro) + '</td>' +
        '<td data-label="Gross" class="num strong">' + money(c.gross) + '</td>' +
        '<td data-label="Full period" class="num">' + money(c.full) + '</td>' +
        '<td data-label="vs selected" class="num">' + (Math.abs(diff) < 0.005 ? '—' : (diff > 0 ? '+' : '') + money(diff)) + '</td>' +
        '</tr>';
    });
    body.innerHTML = html;
    var a = comparison.workdays, b = comparison.calendar, cc = comparison.daily260;
    var spread = Math.max(a.gross, b.gross, cc.gross) - Math.min(a.gross, b.gross, cc.gross);
    var note = 'Across this roster the three methods spread by ' + money(spread) + ' of gross pay. ';
    if (spread < 0.005) {
      note += 'They agree here because no employment window or leave falls on a day the methods count differently.';
    } else {
      note += 'Working days and the annual ÷ 260 rate agree on a full biweekly period and part company around holidays and short periods; calendar days pay less on every mid-period change because there are more of them. Pick the method your payroll system already uses and document it.';
    }
    $('methodNote').textContent = note;
  }

  /* ────────────────────────────── export ────────────────────────────── */

  function currentCsv() {
    return report && report.ok ? E.toCSV(report, $('csvFormat').value) : '';
  }

  function renderExport() {
    var pre = $('csvPreview');
    var csv = currentCsv();
    if (!csv) { pre.textContent = 'Nothing to export yet.'; return; }
    var lines = csv.replace(/\r\n$/, '').split('\r\n');
    var shown = lines.slice(0, 6).join('\n');
    if (lines.length > 6) shown += '\n… ' + (lines.length - 6) + ' more line' + (lines.length - 6 === 1 ? '' : 's');
    pre.textContent = shown;
  }

  function downloadCsv() {
    var csv = currentCsv();
    if (!csv) return;
    var fmt = $('csvFormat').value;
    var name = 'payroll-' + (fmt === 'summary' ? 'review' : 'import') + '_' + report.periodStart + '_' + report.periodEnd + '.csv';
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    $('csvMsg').textContent = 'Downloaded ' + name;
  }

  function copyText(text, okMsg) {
    var msg = $('csvMsg');
    if (!text) { msg.textContent = 'Nothing to copy.'; return; }
    var done = function () { msg.textContent = okMsg; setTimeout(function () { msg.textContent = ''; }, 3000); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { legacyCopy(text); done(); });
    } else { legacyCopy(text); done(); }
  }

  function legacyCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }

  function printNotices() {
    if (!report || !report.ok) return;
    var area = $('printArea');
    var html = '';
    var shown = 0;
    report.rows.forEach(function (r) {
      if (!r.hasActivity) return;
      shown++;
      html += noticeHtml(r);
    });
    if (!shown) {
      html = '<div class="notice"><h1>No pay changes in this period</h1><p>Nothing to print for ' + esc(E.fmtRange(report.period.start, report.period.end)) + '.</p></div>';
    }
    area.innerHTML = html;
    window.print();
  }

  function noticeHtml(r) {
    var co = state.company || 'Payroll change notice';
    var rows = [];
    var pStart = report.period.start, pEnd = report.period.end;
    if (r.hireDate && r.hireDate.getTime() >= pStart.getTime() && r.hireDate.getTime() <= pEnd.getTime()) {
      rows.push(['Hire', E.fmtDate(r.hireDate), 'Employment started — salary prorated from this date', 'prorated']);
    }
    if (r.termDate && r.termDate.getTime() >= pStart.getTime()) {
      rows.push(['Termination', E.fmtDate(r.termDate), 'Last day worked — paid through this date', 'final pay']);
    } else if (r.termDate) {
      rows.push(['Termination', E.fmtDate(r.termDate), 'Last day worked (before this pay period)', '—']);
    }
    (r.changeRows || []).forEach(function (c) {
      if (c.type === 'raise') {
        rows.push(['Salary change', E.fmtDate(c.date), 'New annual salary ' + money(c.salary) + (c.note ? ' — ' + c.note : ''), c.applied ? 'already paid' : 'effective']);
      } else if (c.type === 'bonus') {
        rows.push(['One-time earning', E.fmtDate(c.date), (c.note || 'Bonus') + ' ' + money(c.amount), 'supplemental']);
      } else if (c.type === 'deduction') {
        rows.push(['One-time deduction', E.fmtDate(c.date), (c.note || 'Adjustment') + ' −' + money(c.amount), '']);
      } else if (c.type === 'unpaid') {
        rows.push(['Unpaid leave', E.fmtRange(c.date, c.end || c.date), 'Unpaid days deducted from salary', '']);
      }
    });
    var h = '<div class="notice">';
    h += '<div class="nhead"><span class="co">' + esc(co) + '</span><span>PAY CHANGE NOTICE</span></div>';
    h += '<h1>' + esc(r.name || '(no name)') + (r.id ? ' · ' + esc(r.id) : '') + '</h1>';
    h += '<p class="meta">Pay period ' + esc(E.fmtRange(report.period.start, report.period.end)) + ' · ' +
      esc(E.FREQ[report.frequency].label) + ' · proration by ' + esc(E.METHODS[report.method].label.toLowerCase()) +
      ' · prepared ' + esc(E.fmtDate(E.parseDate(todayISO()))) + ' · ' + report.taxYear + ' tax year</p>';

    if (rows.length) {
      h += '<table><thead><tr><th>Change</th><th>Date</th><th>Detail</th><th>Status</th></tr></thead><tbody>';
      rows.forEach(function (x) { h += '<tr><td>' + esc(x[0]) + '</td><td>' + esc(x[1]) + '</td><td>' + esc(x[2]) + '</td><td>' + esc(x[3]) + '</td></tr>'; });
      h += '</tbody></table>';
    } else {
      h += '<p class="meta">No changes recorded for this employee in this period.</p>';
    }

    h += '<table><thead><tr><th>This pay period</th><th class="num">Amount</th></tr></thead><tbody>';
    h += '<tr><td>Regular salary' + (r.prorationLoss >= 0.005 ? ' after hire/termination proration (−' + money(r.prorationLoss) + ')' : '') +
      (r.leaveLoss >= 0.005 ? ' and unpaid leave (−' + money(r.leaveLoss) + ')' : '') + '</td><td class="num">' + money(r.regular) + '</td></tr>';
    if (Math.abs(r.retroRate) >= 0.005) h += '<tr><td>Retroactive salary difference</td><td class="num">' + money(r.retroRate) + '</td></tr>';
    if (Math.abs(r.retroOneTime) >= 0.005) h += '<tr><td>Prior-dated one-time item</td><td class="num">' + money(r.retroOneTime) + '</td></tr>';
    if (Math.abs(r.bonus) >= 0.005) h += '<tr><td>One-time earning</td><td class="num">' + money(r.bonus) + '</td></tr>';
    if (Math.abs(r.deduction) >= 0.005) h += '<tr><td>One-time deduction</td><td class="num">−' + money(r.deduction) + '</td></tr>';
    h += '<tr class="tot"><td>Gross pay</td><td class="num">' + money(r.gross) + '</td></tr>';
    h += '<tr><td>Social Security taxable wages / 6.2%</td><td class="num">' + money(r.ssTaxable) + ' / ' + money(r.ssTax) + '</td></tr>';
    h += '<tr><td>Medicare 1.45%' + (r.addlMedicare >= 0.005 ? ' + 0.9% additional' : '') + '</td><td class="num">' + money(r.medicare + r.addlMedicare) + '</td></tr>';
    if (r.supplementalAmount >= 0.005) h += '<tr><td>Supplemental wages — federal withholding reference at 22%</td><td class="num">' + money(r.supplementalWithholding) + '</td></tr>';
    h += '</tbody></table>';

    if (r.retroPeriods.length) {
      h += '<table><thead><tr><th>Retro covered period</th><th class="num">Should have paid</th><th class="num">Paid</th><th class="num">Difference</th></tr></thead><tbody>';
      r.retroPeriods.forEach(function (p) {
        h += '<tr><td>' + esc(E.fmtRange(p.start, p.end)) + '</td><td class="num">' + money(p.should) + '</td><td class="num">' + money(p.paid) + '</td><td class="num">' + money(p.delta) + '</td></tr>';
      });
      h += '<tr class="tot"><td>Total retro pay</td><td class="num"></td><td class="num"></td><td class="num">' + money(r.retroRate) + '</td></tr>';
      h += '</tbody></table>';
    }

    h += '<div class="sig"><span>Employee signature</span><span>Date</span></div>';
    h += '<p class="nfoot">This is a payroll change notice, not a pay statement. Federal income tax withholding, state and local tax, benefit deductions and any state final-pay rule are applied by your employer\'s payroll system and may change the net amount. Figures for retirement-plan or other benefit changes are not included. Keep this notice with the payroll file for the period.</p>';
    h += '</div>';
    return h;
  }

  /* ────────────────────────────── localStorage ────────────────────────────── */

  function saveLocal() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        company: state.company, frequency: state.frequency, periodStart: state.periodStart,
        method: state.method, taxYear: state.taxYear, holidays: state.holidays,
        employees: state.employees.map(function (e) {
          return { id: e.id, name: e.name, salary: e.salary, hireDate: e.hireDate, termDate: e.termDate, ytdGross: e.ytdGross, changes: e.changes };
        })
      }));
      $('saveMsg').textContent = 'Saved in this browser only.';
      setTimeout(function () { $('saveMsg').textContent = ''; }, 3500);
    } catch (err) {
      $('saveMsg').textContent = 'Could not save (storage blocked).';
    }
  }

  function restoreLocal() {
    var raw;
    try { raw = localStorage.getItem(STORE_KEY); } catch (err) { raw = null; }
    if (!raw) { $('saveMsg').textContent = 'Nothing saved in this browser yet.'; setTimeout(function () { $('saveMsg').textContent = ''; }, 3500); return; }
    try {
      var s = JSON.parse(raw);
      state.company = s.company || '';
      state.frequency = s.frequency || 'biweekly';
      state.periodStart = s.periodStart || todayISO();
      state.method = s.method || 'workdays';
      state.taxYear = s.taxYear === 2027 ? 2027 : 2026;
      state.holidays = s.holidays || [];
      state.employees = (s.employees || []).map(function (e) { return makeEmployee(e); });
      selected = state.employees.length ? state.employees[0]._uid : null;
      renderAll();
      $('saveMsg').textContent = 'Restored ' + state.employees.length + ' employees.';
      setTimeout(function () { $('saveMsg').textContent = ''; }, 3500);
    } catch (err) {
      $('saveMsg').textContent = 'Saved data could not be read.';
    }
  }

  /* ────────────────────────────── sticky bar ────────────────────────────── */

  function renderSbar() {
    var bar = $('sbar');
    if (!report || !report.ok) { bar.classList.remove('on'); return; }
    bar.classList.add('on');
    document.body.classList.add('sbar-open');
    $('sbarV').textContent = money(report.totals.gross);
    $('sbarT').textContent = report.totals.paid + ' paid · retro ' + money(report.totals.retroPay);
  }

  /* expose a couple of hooks for the browser test harness */
  window.__pcw = {
    getState: function () { return state; },
    getReport: function () { return report; },
    getCsv: currentCsv,
    isOk: function (uid) { return document.querySelector('tr[data-uid="' + uid + '"]') !== null; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
