/**
 * 下拉式日期选择器 - 点击输入框弹出日历
 * createDateDropdown(containerEl, { value, onChange, placeholder })
 * 返回 { getValue, setValue }
 */
function createDateDropdown(container, options = {}) {
    const { value = '', onChange, placeholder = '请选择日期', minDate, maxDate } = options;
    let currentValue = value;
    let viewYear = new Date().getFullYear();
    let viewMonth = new Date().getMonth();
    let dropdown = null;

    const pad = (n) => String(n).padStart(2, '0');
    const toStr = (d) => d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : '';

    function buildCalendar(highlightDate) {
        const first = new Date(viewYear, viewMonth, 1);
        const startPad = (first.getDay() + 6) % 7;
        const last = new Date(viewYear, viewMonth + 1, 0);
        const days = last.getDate();
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        let html = `
            <div class="cal-dropdown-header">
                <button type="button" class="cal-nav" data-dir="-1">‹</button>
                <span class="cal-title">${viewYear}年${viewMonth + 1}月</span>
                <button type="button" class="cal-nav" data-dir="1">›</button>
            </div>
            <div class="cal-weekdays">
                <span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span>
            </div>
            <div class="cal-grid">
        `;
        for (let i = 0; i < startPad; i++) html += '<span class="cal-day cal-empty"></span>';
        for (let d = 1; d <= days; d++) {
            const dt = new Date(viewYear, viewMonth, d);
            dt.setHours(0, 0, 0, 0);
            const ds = toStr(dt);
            let cls = 'cal-day';
            if (dt.getTime() === today.getTime()) cls += ' cal-today';
            if (highlightDate && ds === highlightDate) cls += ' cal-selected';
            if (minDate && dt < new Date(minDate)) cls += ' cal-disabled';
            if (maxDate && dt > new Date(maxDate)) cls += ' cal-disabled';
            html += `<span class="${cls}" data-date="${ds}">${d}</span>`;
        }
        html += '</div>';
        return html;
    }

    function showDropdown(anchor) {
        if (dropdown) {
            dropdown.remove();
            dropdown = null;
            return;
        }
        const rect = anchor.getBoundingClientRect();
        dropdown = document.createElement('div');
        dropdown.className = 'cal-dropdown-panel';
        dropdown.style.position = 'fixed';
        dropdown.style.left = rect.left + 'px';
        dropdown.style.top = (rect.bottom + 4) + 'px';
        dropdown.style.zIndex = '10001';
        dropdown.innerHTML = buildCalendar(currentValue);
        document.body.appendChild(dropdown);

        const close = () => {
            if (dropdown) {
                dropdown.remove();
                dropdown = null;
            }
        };

        function bindNavEvents() {
            dropdown.querySelectorAll('.cal-nav').forEach(btn => {
                btn.onclick = (e) => {
                    e.stopPropagation();
                    const dir = parseInt(btn.dataset.dir);
                    viewMonth += dir;
                    if (viewMonth > 11) { viewYear++; viewMonth = 0; }
                    if (viewMonth < 0) { viewYear--; viewMonth = 11; }
                    dropdown.innerHTML = buildCalendar(currentValue);
                    bindNavEvents();
                    bindDayEvents();
                };
            });
        }
        function bindDayEvents() {
            dropdown.querySelectorAll('.cal-day:not(.cal-empty):not(.cal-disabled)').forEach(cell => {
                cell.onclick = (e) => {
                    e.stopPropagation();
                    currentValue = cell.dataset.date;
                    anchor.value = currentValue;
                    anchor.dataset.value = currentValue;
                    if (onChange) onChange(currentValue);
                    close();
                };
            });
        }
        bindNavEvents();
        bindDayEvents();

        const onOutside = (e) => {
            if (!dropdown) {
                document.removeEventListener('click', onOutside);
                return;
            }
            if (!dropdown.contains(e.target) && e.target !== anchor) {
                close();
                document.removeEventListener('click', onOutside);
            }
        };
        setTimeout(() => document.addEventListener('click', onOutside), 10);
    }

    container.innerHTML = '';
    const input = document.createElement('input');
    input.type = 'text';
    input.readOnly = true;
    input.placeholder = placeholder;
    input.value = value;
    input.dataset.value = value;
    input.className = 'date-dropdown-input';
    input.onclick = (e) => {
        e.preventDefault();
        showDropdown(input);
    };
    input.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            showDropdown(input);
        }
    };
    container.appendChild(input);

    return {
        getValue: () => currentValue,
        setValue(v) {
            currentValue = v || '';
            input.value = v || '';
            input.dataset.value = v || '';
        }
    };
}
