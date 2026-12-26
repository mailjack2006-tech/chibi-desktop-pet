// Shared Theme-Synced Accessible Calendar Popover (Zero External Dependencies, CSP-Safe)
// Provides complete WAI-ARIA dialog/grid roles, roving tabindex arrow-key navigation,
// Tab focus trap, focusout / window.blur dismissal, and ISO YYYY-MM-DD format validation.
(function (root) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const DP_WEEKDAY_FALLBACKS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  const DP_MONTH_FALLBACKS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  let headingIdSeq = 0;

  function interpolateFallback(template, vars) {
    if (!vars || typeof vars !== 'object') return String(template);
    return String(template).replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(vars, name) && vars[name] !== undefined && vars[name] !== null
        ? String(vars[name])
        : match
    );
  }

  function resolveTranslator(customT) {
    if (typeof customT === 'function') return customT;
    if (root && root.ChibiI18n && typeof root.ChibiI18n.t === 'function') {
      return (key, vars) => root.ChibiI18n.t(key, vars);
    }
    return null;
  }

  function createDpText(customT, keyPrefix = 'control.datePicker.') {
    return function dpText(key, fallback, vars) {
      const fullKey = keyPrefix === 'control.datePicker.' ? `control.datePicker.${key}` : `${keyPrefix}${key}`;
      const trFn = resolveTranslator(customT);
      if (trFn) {
        const translated = trFn(fullKey, vars);
        if (translated && translated !== fullKey) return translated;
      }
      return interpolateFallback(fallback, vars);
    };
  }

  function createDateIconSvg(kind, size = 14) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const addEl = (tag, attrs) => {
      const node = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
      svg.appendChild(node);
    };

    if (kind === 'calendar') {
      addEl('rect', { x: 3, y: 4, width: 18, height: 18, rx: 2.5 });
      addEl('line', { x1: 16, y1: 2, x2: 16, y2: 6 });
      addEl('line', { x1: 8, y1: 2, x2: 8, y2: 6 });
      addEl('line', { x1: 3, y1: 10, x2: 21, y2: 10 });
    } else if (kind === 'prev') {
      addEl('polyline', { points: '15 18 9 12 15 6' });
    } else if (kind === 'next') {
      addEl('polyline', { points: '9 18 15 12 9 6' });
    } else if (kind === 'prev-year') {
      addEl('polyline', { points: '11 17 6 12 11 7' });
      addEl('polyline', { points: '18 17 13 12 18 7' });
    } else if (kind === 'next-year') {
      addEl('polyline', { points: '13 17 18 12 13 7' });
      addEl('polyline', { points: '6 17 11 12 6 7' });
    } else if (kind === 'caret') {
      svg.setAttribute('class', 'dp-title-caret');
      addEl('polyline', { points: '6 9 12 15 18 9' });
    }
    return svg;
  }

  function parseIsoDate(raw) {
    const m = String(raw || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const dt = new Date(0);
    dt.setFullYear(year, month - 1, day);
    dt.setHours(0, 0, 0, 0);
    if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) return null;
    return { year, month: month - 1, day };
  }

  function formatIsoDate(year, monthIndex, day) {
    return `${String(year).padStart(4, '0')}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function getTodayDateParts() {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
  }

  function getDaysInMonth(year, monthIndex) {
    const dt = new Date(0);
    dt.setFullYear(year, monthIndex + 1, 0);
    return dt.getDate();
  }

  function getFirstWeekday(year, monthIndex) {
    const dt = new Date(0);
    dt.setFullYear(year, monthIndex, 1);
    return dt.getDay();
  }

  function clampYear(y) {
    return Math.max(1, Math.min(9999, y));
  }

  function addDaysToParts(parts, deltaDays) {
    const dt = new Date(0);
    dt.setFullYear(parts.year, parts.month, parts.day + deltaDays);
    const y = dt.getFullYear();
    if (y < 1) return { year: 1, month: 0, day: 1 };
    if (y > 9999) return { year: 9999, month: 11, day: 31 };
    return { year: y, month: dt.getMonth(), day: dt.getDate() };
  }

  function addMonthsToParts(parts, deltaMonths) {
    let y = parts.year;
    let m = parts.month + deltaMonths;
    while (m < 0) {
      m += 12;
      y -= 1;
    }
    while (m > 11) {
      m -= 12;
      y += 1;
    }
    if (y < 1) {
      y = 1;
      m = 0;
    } else if (y > 9999) {
      y = 9999;
      m = 11;
    }
    const maxD = getDaysInMonth(y, m);
    return { year: y, month: m, day: Math.min(parts.day, maxD) };
  }

  function validateDateInput(inputEl, wrapEl, opts = {}) {
    if (!inputEl || !wrapEl) return true;
    const trimmed = String(inputEl.value || '').trim();
    const isInvalid = trimmed.length > 0 && !parseIsoDate(trimmed);
    if (opts && opts.onlyClear && isInvalid) return false;
    wrapEl.classList.toggle('is-invalid', isInvalid);
    inputEl.classList.toggle('is-invalid', isInvalid);
    if (isInvalid) {
      inputEl.setAttribute('aria-invalid', 'true');
    } else {
      inputEl.removeAttribute('aria-invalid');
    }
    return !isInvalid;
  }

  function createDatePickerController(popoverEl, scrollEl, opts = {}) {
    const dpText = createDpText(opts && opts.t, (opts && opts.keyPrefix) || 'control.datePicker.');

    if (!popoverEl) {
      return {
        open: () => {},
        toggle: () => {},
        close: () => {},
        focusPopover: () => {},
        isOpen: () => false,
        isAttachedTo: () => false,
        syncFromInput: () => {},
        refreshLocale: () => {},
        getPopoverId: () => '',
        destroy: () => {},
      };
    }

    let openState = false;
    let activeInput = null;
    let activeWrap = null;
    let activeTrigger = null;
    let mode = 'day'; // 'day' | 'month' | 'year'
    const initialToday = getTodayDateParts();
    let viewYear = initialToday.year;
    let viewMonth = initialToday.month;
    let focusedDate = { ...initialToday };
    let yearPageStart = Math.max(1, Math.min(9988, initialToday.year - 4));
    let suppressSync = false;
    let suppressFocusOut = false;
    let focusOutTimer = null;

    const popoverId = popoverEl.id || `chibi-date-popover-${++headingIdSeq}`;
    if (!popoverEl.id) popoverEl.id = popoverId;
    const headingId = `${popoverId}-heading`;

    // Ensure strict WAI-ARIA Dialog attributes on popover container
    popoverEl.setAttribute('role', 'dialog');
    popoverEl.setAttribute('aria-modal', 'true');
    popoverEl.setAttribute('aria-hidden', 'true');
    if (!popoverEl.hasAttribute('tabindex')) {
      popoverEl.setAttribute('tabindex', '-1');
    }

    // Build static popover frame once (all dynamic labels use textContent)
    popoverEl.textContent = '';

    const head = document.createElement('div');
    head.className = 'dp-head';

    const leftGroup = document.createElement('div');
    leftGroup.className = 'dp-nav-group';
    const btnPrevYear = document.createElement('button');
    btnPrevYear.type = 'button';
    btnPrevYear.className = 'dp-nav-btn';
    btnPrevYear.appendChild(createDateIconSvg('prev-year', 13));
    const btnPrev = document.createElement('button');
    btnPrev.type = 'button';
    btnPrev.className = 'dp-nav-btn';
    btnPrev.appendChild(createDateIconSvg('prev', 13));
    leftGroup.appendChild(btnPrevYear);
    leftGroup.appendChild(btnPrev);

    const btnTitle = document.createElement('button');
    btnTitle.type = 'button';
    btnTitle.className = 'dp-title-btn';
    btnTitle.setAttribute('aria-expanded', 'false');
    const titleLabel = document.createElement('span');
    titleLabel.id = headingId;
    titleLabel.setAttribute('aria-live', 'polite');
    titleLabel.setAttribute('aria-atomic', 'true');
    btnTitle.appendChild(titleLabel);
    btnTitle.appendChild(createDateIconSvg('caret', 11));

    const rightGroup = document.createElement('div');
    rightGroup.className = 'dp-nav-group';
    const btnNext = document.createElement('button');
    btnNext.type = 'button';
    btnNext.className = 'dp-nav-btn';
    btnNext.appendChild(createDateIconSvg('next', 13));
    const btnNextYear = document.createElement('button');
    btnNextYear.type = 'button';
    btnNextYear.className = 'dp-nav-btn';
    btnNextYear.appendChild(createDateIconSvg('next-year', 13));
    rightGroup.appendChild(btnNext);
    rightGroup.appendChild(btnNextYear);

    head.appendChild(leftGroup);
    head.appendChild(btnTitle);
    head.appendChild(rightGroup);

    const body = document.createElement('div');
    body.className = 'dp-body';

    const foot = document.createElement('div');
    foot.className = 'dp-foot';
    const btnClear = document.createElement('button');
    btnClear.type = 'button';
    btnClear.className = 'dp-foot-btn';
    const btnToday = document.createElement('button');
    btnToday.type = 'button';
    btnToday.className = 'dp-foot-btn dp-foot-today';
    foot.appendChild(btnClear);
    foot.appendChild(btnToday);

    popoverEl.appendChild(head);
    popoverEl.appendChild(body);
    popoverEl.appendChild(foot);

    function isWithinDatePicker(node) {
      return Boolean(
        node &&
          (popoverEl.contains(node) || (activeWrap && activeWrap.contains(node)))
      );
    }

    function clearFocusOutTimer() {
      if (focusOutTimer) {
        clearTimeout(focusOutTimer);
        focusOutTimer = null;
      }
    }

    function syncFocusedDateToView() {
      const maxD = getDaysInMonth(viewYear, viewMonth);
      focusedDate = {
        year: viewYear,
        month: viewMonth,
        day: Math.max(1, Math.min(maxD, (focusedDate && focusedDate.day) || 1)),
      };
    }

    function getFocusableInPopover() {
      return Array.from(
        popoverEl.querySelectorAll('button:not([disabled]):not([hidden])')
      ).filter((el) => el.tabIndex >= 0);
    }

    function focusPopover() {
      if (!openState) return;
      let target = null;
      if (mode === 'day') {
        target =
          body.querySelector('.dp-day[tabindex="0"]:not([disabled])') ||
          body.querySelector('.dp-day:not([disabled])');
      } else {
        target =
          body.querySelector('.dp-ym-btn[tabindex="0"]:not([disabled])') ||
          body.querySelector('.dp-ym-btn:not([disabled])');
      }
      if (!target) {
        const focusables = getFocusableInPopover();
        target = focusables[0] || popoverEl;
      }
      if (target && typeof target.focus === 'function') {
        target.focus();
      }
    }

    function commitValue(nextVal) {
      if (!activeInput) return;
      const prevVal = activeInput.value;
      activeInput.value = nextVal;
      validateDateInput(activeInput, activeWrap);
      if (prevVal !== nextVal) {
        suppressSync = true;
        try {
          activeInput.dispatchEvent(new Event('input', { bubbles: true }));
          activeInput.dispatchEvent(new Event('change', { bubbles: true }));
        } finally {
          suppressSync = false;
        }
      }
    }

    function position() {
      if (!openState || !activeWrap) return;
      if (!activeWrap.isConnected) {
        close(false);
        return;
      }
      const anchorRect = activeWrap.getBoundingClientRect();
      if (scrollEl) {
        const paneRect = scrollEl.getBoundingClientRect();
        if (anchorRect.bottom <= paneRect.top + 4 || anchorRect.top >= paneRect.bottom - 4) {
          close(false);
          return;
        }
      }

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const edge = 12;
      const gap = 6;
      const popW = popoverEl.offsetWidth || 266;
      const popH = popoverEl.offsetHeight || 288;

      const spaceBelow = vh - edge - (anchorRect.bottom + gap);
      const spaceAbove = anchorRect.top - gap - edge;
      const placedAbove = spaceBelow < popH && spaceAbove > spaceBelow;

      let top = placedAbove ? anchorRect.top - gap - popH : anchorRect.bottom + gap;
      top = Math.max(edge, Math.min(Math.max(edge, vh - edge - popH), top));

      let left = anchorRect.left;
      if (left + popW > vw - edge) {
        left = anchorRect.right - popW;
      }
      left = Math.max(edge, Math.min(Math.max(edge, vw - edge - popW), left));

      popoverEl.classList.toggle('is-above', placedAbove);
      popoverEl.style.left = `${Math.round(left)}px`;
      popoverEl.style.top = `${Math.round(top)}px`;
    }

    function render() {
      if (!openState) return;
      suppressFocusOut = true;
      try {
        const today = getTodayDateParts();
        const selected = activeInput ? parseIsoDate(activeInput.value) : null;

        popoverEl.setAttribute('aria-label', dpText('openCalendar', 'Open calendar'));
        btnClear.textContent = dpText('btnClear', 'Clear');
        btnToday.textContent = dpText('btnToday', 'Today');

        const showYearJump = mode === 'day';
        btnPrevYear.hidden = !showYearJump;
        btnNextYear.hidden = !showYearJump;
        btnTitle.classList.toggle('is-expanded', mode !== 'day');
        btnTitle.setAttribute('aria-expanded', mode !== 'day' ? 'true' : 'false');

        const prevYearLbl = dpText('prevYear', 'Previous year');
        const nextYearLbl = dpText('nextYear', 'Next year');
        btnPrevYear.title = prevYearLbl;
        btnPrevYear.setAttribute('aria-label', prevYearLbl);
        btnNextYear.title = nextYearLbl;
        btnNextYear.setAttribute('aria-label', nextYearLbl);

        body.textContent = '';

        if (mode === 'day') {
          if (!focusedDate || focusedDate.year !== viewYear || focusedDate.month !== viewMonth) {
            syncFocusedDateToView();
          }
          const targetFocusIso = formatIsoDate(focusedDate.year, focusedDate.month, focusedDate.day);

          const monthText = dpText(`m${viewMonth + 1}`, DP_MONTH_FALLBACKS[viewMonth]);
          titleLabel.textContent = dpText('monthYearTitle', '{month} {year}', {
            year: viewYear,
            month: monthText,
          });
          const switchLbl = dpText('switchToMonths', 'Switch year & month');
          btnTitle.title = switchLbl;
          btnTitle.setAttribute('aria-label', switchLbl);

          const prevMonthLbl = dpText('prevMonth', 'Previous month');
          const nextMonthLbl = dpText('nextMonth', 'Next month');
          btnPrev.title = prevMonthLbl;
          btnPrev.setAttribute('aria-label', prevMonthLbl);
          btnNext.title = nextMonthLbl;
          btnNext.setAttribute('aria-label', nextMonthLbl);

          const calendarGrid = document.createElement('div');
          calendarGrid.className = 'dp-calendar-grid';
          calendarGrid.setAttribute('role', 'grid');
          calendarGrid.setAttribute('aria-labelledby', headingId);

          const weekdaysRow = document.createElement('div');
          weekdaysRow.className = 'dp-weekdays';
          weekdaysRow.setAttribute('role', 'row');
          for (let wd = 0; wd < 7; wd++) {
            const wdEl = document.createElement('div');
            wdEl.className = 'dp-weekday';
            wdEl.setAttribute('role', 'columnheader');
            wdEl.textContent = dpText(`wd${wd}`, DP_WEEKDAY_FALLBACKS[wd]);
            weekdaysRow.appendChild(wdEl);
          }
          calendarGrid.appendChild(weekdaysRow);

          const grid = document.createElement('div');
          grid.className = 'dp-grid';
          grid.setAttribute('role', 'rowgroup');

          const firstWd = getFirstWeekday(viewYear, viewMonth);
          const daysInCur = getDaysInMonth(viewYear, viewMonth);
          const prevY = viewMonth === 0 ? viewYear - 1 : viewYear;
          const prevM = viewMonth === 0 ? 11 : viewMonth - 1;
          const daysInPrev = prevY >= 1 ? getDaysInMonth(prevY, prevM) : 31;
          const nextY = viewMonth === 11 ? viewYear + 1 : viewYear;
          const nextM = viewMonth === 11 ? 0 : viewMonth + 1;

          for (let week = 0; week < 6; week++) {
            const row = document.createElement('div');
            row.className = 'dp-row';
            row.setAttribute('role', 'row');

            for (let col = 0; col < 7; col++) {
              const i = week * 7 + col;
              let cellY;
              let cellM;
              let cellD;
              let isOutside = false;

              if (i < firstWd) {
                cellY = prevY;
                cellM = prevM;
                cellD = daysInPrev - firstWd + 1 + i;
                isOutside = true;
              } else if (i < firstWd + daysInCur) {
                cellY = viewYear;
                cellM = viewMonth;
                cellD = i - firstWd + 1;
              } else {
                cellY = nextY;
                cellM = nextM;
                cellD = i - (firstWd + daysInCur) + 1;
                isOutside = true;
              }

              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'dp-day';
              btn.setAttribute('role', 'gridcell');
              btn.textContent = String(cellD);

              if (cellY < 1 || cellY > 9999) {
                btn.disabled = true;
                btn.tabIndex = -1;
                btn.setAttribute('aria-disabled', 'true');
                btn.setAttribute('aria-selected', 'false');
                btn.classList.add('is-outside');
              } else {
                const iso = formatIsoDate(cellY, cellM, cellD);
                const isSelected = Boolean(
                  selected && cellY === selected.year && cellM === selected.month && cellD === selected.day
                );
                btn.dataset.iso = iso;
                btn.tabIndex = iso === targetFocusIso ? 0 : -1;
                btn.setAttribute('aria-label', iso);
                btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
                if (isOutside) btn.classList.add('is-outside');
                if (cellY === today.year && cellM === today.month && cellD === today.day) {
                  btn.classList.add('is-today');
                  btn.setAttribute('aria-current', 'date');
                }
                if (isSelected) {
                  btn.classList.add('is-selected');
                }
                btn.addEventListener('focus', () => {
                  focusedDate = { year: cellY, month: cellM, day: cellD };
                  grid.querySelectorAll('.dp-day').forEach((el) => {
                    el.tabIndex = el === btn ? 0 : -1;
                  });
                });
                btn.addEventListener('click', () => {
                  commitValue(iso);
                  close(true);
                });
              }
              row.appendChild(btn);
            }
            grid.appendChild(row);
          }

          calendarGrid.appendChild(grid);
          body.appendChild(calendarGrid);
        } else if (mode === 'month') {
          titleLabel.textContent = dpText('yearTitle', '{year}', { year: viewYear });
          const switchLbl = dpText('switchToYears', 'Switch year range');
          btnTitle.title = switchLbl;
          btnTitle.setAttribute('aria-label', switchLbl);

          btnPrev.title = prevYearLbl;
          btnPrev.setAttribute('aria-label', prevYearLbl);
          btnNext.title = nextYearLbl;
          btnNext.setAttribute('aria-label', nextYearLbl);

          const grid = document.createElement('div');
          grid.className = 'dp-ym-grid';
          grid.setAttribute('role', 'grid');
          grid.setAttribute('aria-labelledby', headingId);

          for (let r = 0; r < 4; r++) {
            const row = document.createElement('div');
            row.className = 'dp-row';
            row.setAttribute('role', 'row');
            for (let c = 0; c < 3; c++) {
              const m = r * 3 + c;
              const isSelected = Boolean(
                (selected && viewYear === selected.year && m === selected.month) || (!selected && m === viewMonth)
              );
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'dp-ym-btn';
              btn.setAttribute('role', 'gridcell');
              btn.dataset.month = String(m);
              btn.tabIndex = m === viewMonth ? 0 : -1;
              btn.textContent = dpText(`m${m + 1}`, DP_MONTH_FALLBACKS[m]);
              btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
              if (viewYear === today.year && m === today.month) {
                btn.classList.add('is-current');
                btn.setAttribute('aria-current', 'true');
              }
              if (isSelected) {
                btn.classList.add('is-selected');
              }
              btn.addEventListener('focus', () => {
                viewMonth = m;
                grid.querySelectorAll('.dp-ym-btn').forEach((el) => {
                  el.tabIndex = el === btn ? 0 : -1;
                });
              });
              btn.addEventListener('click', () => {
                viewMonth = m;
                syncFocusedDateToView();
                mode = 'day';
                render();
                position();
                focusPopover();
              });
              row.appendChild(btn);
            }
            grid.appendChild(row);
          }
          body.appendChild(grid);
        } else {
          const endYear = Math.min(9999, yearPageStart + 11);
          const activeFocusYear = Math.max(yearPageStart, Math.min(endYear, viewYear));
          titleLabel.textContent = `${yearPageStart} – ${endYear}`;
          const backLbl = dpText('backToCalendar', 'Back to calendar');
          btnTitle.title = backLbl;
          btnTitle.setAttribute('aria-label', backLbl);

          const prevDecLbl = dpText('prevDecade', 'Previous 12 years');
          const nextDecLbl = dpText('nextDecade', 'Next 12 years');
          btnPrev.title = prevDecLbl;
          btnPrev.setAttribute('aria-label', prevDecLbl);
          btnNext.title = nextDecLbl;
          btnNext.setAttribute('aria-label', nextDecLbl);

          const grid = document.createElement('div');
          grid.className = 'dp-ym-grid';
          grid.setAttribute('role', 'grid');
          grid.setAttribute('aria-labelledby', headingId);

          for (let r = 0; r < 4; r++) {
            const row = document.createElement('div');
            row.className = 'dp-row';
            row.setAttribute('role', 'row');
            for (let c = 0; c < 3; c++) {
              const y = yearPageStart + r * 3 + c;
              if (y > endYear) break;
              const isSelected = Boolean((selected && y === selected.year) || (!selected && y === viewYear));
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'dp-ym-btn';
              btn.setAttribute('role', 'gridcell');
              btn.dataset.year = String(y);
              btn.tabIndex = y === activeFocusYear ? 0 : -1;
              btn.textContent = String(y);
              btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
              if (y === today.year) {
                btn.classList.add('is-current');
                btn.setAttribute('aria-current', 'true');
              }
              if (isSelected) {
                btn.classList.add('is-selected');
              }
              btn.addEventListener('focus', () => {
                viewYear = y;
                grid.querySelectorAll('.dp-ym-btn').forEach((el) => {
                  el.tabIndex = el === btn ? 0 : -1;
                });
              });
              btn.addEventListener('click', () => {
                viewYear = y;
                mode = 'month';
                render();
                position();
                focusPopover();
              });
              row.appendChild(btn);
            }
            if (row.childElementCount > 0) grid.appendChild(row);
          }
          body.appendChild(grid);
        }
      } finally {
        suppressFocusOut = false;
      }
    }

    function moveFocusedDay(nextParts) {
      if (!openState || mode !== 'day' || !nextParts) return;
      focusedDate = {
        year: clampYear(nextParts.year),
        month: nextParts.month,
        day: nextParts.day,
      };
      const targetIso = formatIsoDate(focusedDate.year, focusedDate.month, focusedDate.day);
      if (focusedDate.year !== viewYear || focusedDate.month !== viewMonth) {
        viewYear = focusedDate.year;
        viewMonth = focusedDate.month;
        render();
        position();
      } else {
        body.querySelectorAll('.dp-day').forEach((el) => {
          el.tabIndex = el.dataset.iso === targetIso ? 0 : -1;
        });
      }
      const nextBtn = body.querySelector(`.dp-day[data-iso="${targetIso}"]:not([disabled])`);
      if (nextBtn) nextBtn.focus();
    }

    function moveFocusedMonth(delta) {
      if (!openState || mode !== 'month') return;
      let y = viewYear;
      let m = viewMonth + delta;
      while (m < 0) {
        m += 12;
        y -= 1;
      }
      while (m > 11) {
        m -= 12;
        y += 1;
      }
      if (y < 1) {
        y = 1;
        m = 0;
      } else if (y > 9999) {
        y = 9999;
        m = 11;
      }
      const yearChanged = y !== viewYear;
      viewYear = y;
      viewMonth = m;
      if (yearChanged) {
        render();
        position();
      } else {
        body.querySelectorAll('.dp-ym-btn').forEach((el) => {
          el.tabIndex = Number(el.dataset.month) === viewMonth ? 0 : -1;
        });
      }
      const nextBtn = body.querySelector(`.dp-ym-btn[data-month="${viewMonth}"]`);
      if (nextBtn) nextBtn.focus();
    }

    function moveFocusedYear(delta) {
      if (!openState || mode !== 'year') return;
      const nextY = clampYear(viewYear + delta);
      viewYear = nextY;
      let pageChanged = false;
      if (nextY < yearPageStart) {
        yearPageStart = Math.max(1, Math.floor((nextY - 1) / 12) * 12 + 1);
        pageChanged = true;
      } else if (nextY > Math.min(9999, yearPageStart + 11)) {
        yearPageStart = Math.min(9988, Math.floor((nextY - 1) / 12) * 12 + 1);
        pageChanged = true;
      }
      if (pageChanged) {
        render();
        position();
      } else {
        body.querySelectorAll('.dp-ym-btn').forEach((el) => {
          el.tabIndex = Number(el.dataset.year) === viewYear ? 0 : -1;
        });
      }
      const nextBtn = body.querySelector(`.dp-ym-btn[data-year="${viewYear}"]`);
      if (nextBtn) nextBtn.focus();
    }

    function shiftMonth(delta) {
      let y = viewYear;
      let m = viewMonth + delta;
      while (m < 0) {
        m += 12;
        y -= 1;
      }
      while (m > 11) {
        m -= 12;
        y += 1;
      }
      if (y < 1) {
        y = 1;
        m = 0;
      } else if (y > 9999) {
        y = 9999;
        m = 11;
      }
      viewYear = y;
      viewMonth = m;
      syncFocusedDateToView();
    }

    btnPrevYear.addEventListener('click', () => {
      viewYear = clampYear(viewYear - 1);
      syncFocusedDateToView();
      render();
    });

    btnNextYear.addEventListener('click', () => {
      viewYear = clampYear(viewYear + 1);
      syncFocusedDateToView();
      render();
    });

    btnPrev.addEventListener('click', () => {
      if (mode === 'day') {
        shiftMonth(-1);
      } else if (mode === 'month') {
        viewYear = clampYear(viewYear - 1);
      } else {
        yearPageStart = Math.max(1, yearPageStart - 12);
      }
      render();
    });

    btnNext.addEventListener('click', () => {
      if (mode === 'day') {
        shiftMonth(1);
      } else if (mode === 'month') {
        viewYear = clampYear(viewYear + 1);
      } else {
        yearPageStart = Math.min(9988, yearPageStart + 12);
      }
      render();
    });

    btnTitle.addEventListener('click', () => {
      if (mode === 'day') {
        mode = 'month';
      } else if (mode === 'month') {
        yearPageStart = Math.max(1, Math.min(9988, viewYear - 4));
        mode = 'year';
      } else {
        mode = 'day';
        syncFocusedDateToView();
      }
      render();
      position();
    });

    btnClear.addEventListener('click', () => {
      commitValue('');
      close(true);
    });

    btnToday.addEventListener('click', () => {
      const td = getTodayDateParts();
      commitValue(formatIsoDate(td.year, td.month, td.day));
      close(true);
    });

    const onPopoverKeyDown = (e) => {
      if (!openState) return;
      if (e.key === 'Tab') {
        const focusables = getFocusableInPopover();
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const curIdx = focusables.indexOf(document.activeElement);
        e.preventDefault();
        if (curIdx === -1) {
          focusables[e.shiftKey ? focusables.length - 1 : 0].focus();
        } else {
          const nextIdx = (curIdx + (e.shiftKey ? -1 : 1) + focusables.length) % focusables.length;
          focusables[nextIdx].focus();
        }
        return;
      }

      const target = e.target;
      if (mode === 'day' && (target === popoverEl || (target && target.classList && target.classList.contains('dp-day')))) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          moveFocusedDay(addDaysToParts(focusedDate, -1));
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          moveFocusedDay(addDaysToParts(focusedDate, 1));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          moveFocusedDay(addDaysToParts(focusedDate, -7));
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          moveFocusedDay(addDaysToParts(focusedDate, 7));
        } else if (e.key === 'Home') {
          e.preventDefault();
          const dt = new Date(0);
          dt.setFullYear(focusedDate.year, focusedDate.month, focusedDate.day);
          moveFocusedDay(addDaysToParts(focusedDate, -dt.getDay()));
        } else if (e.key === 'End') {
          e.preventDefault();
          const dt = new Date(0);
          dt.setFullYear(focusedDate.year, focusedDate.month, focusedDate.day);
          moveFocusedDay(addDaysToParts(focusedDate, 6 - dt.getDay()));
        } else if (e.key === 'PageUp') {
          e.preventDefault();
          moveFocusedDay(addMonthsToParts(focusedDate, e.shiftKey ? -12 : -1));
        } else if (e.key === 'PageDown') {
          e.preventDefault();
          moveFocusedDay(addMonthsToParts(focusedDate, e.shiftKey ? 12 : 1));
        } else if ((e.key === 'Enter' || e.key === ' ') && target === popoverEl) {
          e.preventDefault();
          commitValue(formatIsoDate(focusedDate.year, focusedDate.month, focusedDate.day));
          close(true);
        }
      } else if (mode === 'month' && target && target.classList && target.classList.contains('dp-ym-btn')) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          moveFocusedMonth(-1);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          moveFocusedMonth(1);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          moveFocusedMonth(-3);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          moveFocusedMonth(3);
        } else if (e.key === 'Home') {
          e.preventDefault();
          moveFocusedMonth(-viewMonth);
        } else if (e.key === 'End') {
          e.preventDefault();
          moveFocusedMonth(11 - viewMonth);
        } else if (e.key === 'PageUp') {
          e.preventDefault();
          moveFocusedMonth(-12);
        } else if (e.key === 'PageDown') {
          e.preventDefault();
          moveFocusedMonth(12);
        }
      } else if (mode === 'year' && target && target.classList && target.classList.contains('dp-ym-btn')) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          moveFocusedYear(-1);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          moveFocusedYear(1);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          moveFocusedYear(-3);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          moveFocusedYear(3);
        } else if (e.key === 'Home') {
          e.preventDefault();
          moveFocusedYear(yearPageStart - viewYear);
        } else if (e.key === 'End') {
          e.preventDefault();
          moveFocusedYear(Math.min(9999, yearPageStart + 11) - viewYear);
        } else if (e.key === 'PageUp') {
          e.preventDefault();
          moveFocusedYear(-12);
        } else if (e.key === 'PageDown') {
          e.preventDefault();
          moveFocusedYear(12);
        }
      }
    };
    popoverEl.addEventListener('keydown', onPopoverKeyDown);

    function open(inputEl, wrapEl, triggerEl, openOpts = {}) {
      if (!inputEl || !wrapEl) return;
      clearFocusOutTimer();
      if (openState && activeInput === inputEl) {
        position();
        if (openOpts && openOpts.focusPopover) focusPopover();
        return;
      }
      if (openState && activeInput && activeInput !== inputEl) {
        close(false);
      }
      activeInput = inputEl;
      activeWrap = wrapEl;
      activeTrigger = triggerEl || null;
      openState = true;
      mode = 'day';

      const parsed = parseIsoDate(inputEl.value);
      const base = parsed || getTodayDateParts();
      viewYear = base.year;
      viewMonth = base.month;
      focusedDate = { year: base.year, month: base.month, day: base.day };

      activeWrap.classList.add('is-open');
      if (activeTrigger) {
        activeTrigger.setAttribute('aria-expanded', 'true');
        activeTrigger.setAttribute('aria-controls', popoverId);
      }
      activeInput.setAttribute('aria-controls', popoverId);
      popoverEl.classList.add('is-open');
      popoverEl.setAttribute('aria-hidden', 'false');
      render();
      position();
      if (openOpts && openOpts.focusPopover) {
        focusPopover();
      }
    }

    function close(restoreFocus = false) {
      clearFocusOutTimer();
      if (!openState) return;
      const prevInput = activeInput;
      const prevTrigger = activeTrigger;
      openState = false;
      popoverEl.classList.remove('is-open', 'is-above');
      popoverEl.setAttribute('aria-hidden', 'true');
      if (activeWrap) activeWrap.classList.remove('is-open');
      if (activeTrigger) activeTrigger.setAttribute('aria-expanded', 'false');
      activeInput = null;
      activeWrap = null;
      activeTrigger = null;
      if (restoreFocus) {
        if (prevInput && prevInput.isConnected) {
          prevInput.focus();
        } else if (prevTrigger && prevTrigger.isConnected) {
          prevTrigger.focus();
        }
      }
    }

    function toggle(inputEl, wrapEl, triggerEl, toggleOpts = {}) {
      if (openState && activeInput === inputEl) {
        close(false);
      } else {
        open(inputEl, wrapEl, triggerEl, toggleOpts);
      }
    }

    function syncFromInput(inputEl) {
      if (suppressSync || !openState || activeInput !== inputEl) return;
      const parsed = parseIsoDate(inputEl.value);
      if (parsed) {
        viewYear = parsed.year;
        viewMonth = parsed.month;
        focusedDate = { year: parsed.year, month: parsed.month, day: parsed.day };
        if (mode !== 'day') mode = 'day';
      }
      render();
      position();
    }

    function refreshLocale() {
      document.querySelectorAll('.plugin-date-btn').forEach((btn) => {
        const lbl = dpText('openCalendar', 'Open calendar');
        btn.title = lbl;
        btn.setAttribute('aria-label', lbl);
      });
      document.querySelectorAll('.plugin-date-input[data-default-placeholder="1"]').forEach((el) => {
        el.placeholder = dpText('placeholder', 'YYYY-MM-DD');
      });
      if (openState) {
        render();
        position();
      }
    }

    const onDocPointerDown = (e) => {
      if (!openState) return;
      const target = e.target;
      if (popoverEl.contains(target)) return;
      if (activeWrap && activeWrap.contains(target)) return;
      close(false);
    };
    const onDocFocusIn = (e) => {
      clearFocusOutTimer();
      if (!openState || suppressFocusOut) return;
      if (!isWithinDatePicker(e.target)) {
        close(false);
      }
    };
    const onDocFocusOut = (e) => {
      if (!openState || suppressFocusOut) return;
      if (!isWithinDatePicker(e.target)) return;
      if (isWithinDatePicker(e.relatedTarget)) return;
      if (e.relatedTarget) {
        close(false);
        return;
      }
      clearFocusOutTimer();
      focusOutTimer = setTimeout(() => {
        focusOutTimer = null;
        if (!openState || suppressFocusOut) return;
        if (!isWithinDatePicker(document.activeElement)) {
          close(false);
        }
      }, 0);
    };
    const onDocKeyDown = (e) => {
      if (!openState) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(true);
      }
    };
    const onWinBlur = () => {
      if (openState) close(false);
    };
    const onVisibilityChange = () => {
      if (document.hidden && openState) close(false);
    };
    const onWinResize = () => {
      if (openState) position();
    };
    const onScroll = () => {
      if (openState) position();
    };

    document.addEventListener('pointerdown', onDocPointerDown, true);
    document.addEventListener('focusin', onDocFocusIn, true);
    document.addEventListener('focusout', onDocFocusOut, true);
    document.addEventListener('keydown', onDocKeyDown, true);
    window.addEventListener('blur', onWinBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('resize', onWinResize);
    if (scrollEl) {
      scrollEl.addEventListener('scroll', onScroll, { passive: true });
    }

    function destroy() {
      close(false);
      popoverEl.removeEventListener('keydown', onPopoverKeyDown);
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      document.removeEventListener('focusin', onDocFocusIn, true);
      document.removeEventListener('focusout', onDocFocusOut, true);
      document.removeEventListener('keydown', onDocKeyDown, true);
      window.removeEventListener('blur', onWinBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('resize', onWinResize);
      if (scrollEl) {
        scrollEl.removeEventListener('scroll', onScroll);
      }
    }

    return {
      open,
      toggle,
      close,
      focusPopover,
      isOpen: () => openState,
      isAttachedTo: (containerEl) => Boolean(openState && activeInput && containerEl && containerEl.contains(activeInput)),
      syncFromInput,
      refreshLocale,
      getPopoverId: () => popoverId,
      destroy,
    };
  }

  function createDateField(controller, opts = {}) {
    const dpText = createDpText(opts && opts.t, (opts && opts.keyPrefix) || 'control.datePicker.');
    const resolvedVal = opts && opts.value !== undefined && opts.value !== null ? opts.value : '';
    const customPlaceholder = opts && typeof opts.placeholder === 'string' ? opts.placeholder : '';

    const wrap = document.createElement('div');
    wrap.className = 'plugin-date-wrap';

    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'plugin-date-input';
    inp.autocomplete = 'off';
    inp.spellcheck = false;
    inp.maxLength = 10;
    inp.inputMode = 'numeric';
    inp.setAttribute('aria-haspopup', 'dialog');
    const popId = controller && typeof controller.getPopoverId === 'function' ? controller.getPopoverId() : '';
    if (popId) inp.setAttribute('aria-controls', popId);
    if (customPlaceholder) {
      inp.placeholder = customPlaceholder;
    } else {
      inp.placeholder = dpText('placeholder', 'YYYY-MM-DD');
      inp.dataset.defaultPlaceholder = '1';
    }
    inp.value = String(resolvedVal);
    validateDateInput(inp, wrap);

    const triggerBtn = document.createElement('button');
    triggerBtn.type = 'button';
    triggerBtn.className = 'plugin-date-btn';
    const openLbl = dpText('openCalendar', 'Open calendar');
    triggerBtn.title = openLbl;
    triggerBtn.setAttribute('aria-label', openLbl);
    triggerBtn.setAttribute('aria-haspopup', 'dialog');
    triggerBtn.setAttribute('aria-expanded', 'false');
    if (popId) triggerBtn.setAttribute('aria-controls', popId);
    triggerBtn.appendChild(createDateIconSvg('calendar', 14));

    inp.addEventListener('click', () => {
      if (controller) controller.open(inp, wrap, triggerBtn, { focusPopover: false });
    });
    inp.addEventListener('input', () => {
      validateDateInput(inp, wrap, { onlyClear: true });
      if (controller) controller.syncFromInput(inp);
    });
    inp.addEventListener('blur', () => {
      validateDateInput(inp, wrap);
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (controller && (!controller.isOpen() || !controller.isAttachedTo(wrap))) {
          controller.open(inp, wrap, triggerBtn, { focusPopover: true });
        } else if (controller) {
          controller.focusPopover();
        }
      } else if (e.key === 'Enter' && controller && controller.isOpen()) {
        e.preventDefault();
        validateDateInput(inp, wrap);
        controller.close(false);
      }
    });
    triggerBtn.addEventListener('click', () => {
      if (controller) controller.toggle(inp, wrap, triggerBtn, { focusPopover: true });
    });
    triggerBtn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (controller) controller.open(inp, wrap, triggerBtn, { focusPopover: true });
      }
    });

    wrap.appendChild(inp);
    wrap.appendChild(triggerBtn);
    return { wrap, input: inp, triggerBtn };
  }

  const api = {
    parseIsoDate,
    formatIsoDate,
    getTodayDateParts,
    getDaysInMonth,
    getFirstWeekday,
    clampYear,
    addDaysToParts,
    addMonthsToParts,
    validateDateInput,
    createDatePickerController,
    createDateField,
  };

  root.ChibiDatePicker = api;
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
