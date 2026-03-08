/**
 * 自定义 Toast 提示 - 替代原生 alert
 * 用法: showToast('消息内容', { type: 'error' })
 * type: 'info' | 'success' | 'warning' | 'error'
 * persistent: true 时显示确认按钮，不自动消失
 */
(function () {
    let container = document.getElementById('toastContainer');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toastContainer';
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    const icons = {
        info: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>',
        success: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>',
        warning: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/></svg>',
        error: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v2z"/></svg>'
    };

    function toMsg(v) {
        if (v == null) return '';
        if (typeof v === 'string') return v;
        if (Array.isArray(v) && v[0] && typeof v[0].msg === 'string') return v[0].msg;
        if (typeof v === 'object' && v.msg) return v.msg;
        return String(v);
    }

    window.showToast = function (message, options = {}) {
        const { type = 'info', persistent = false } = options;
        const msg = toMsg(message);
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        toast.innerHTML = `
            <span class="toast-icon">${icons[type]}</span>
            <div class="toast-content">
                <div class="toast-text">${msg}</div>
                ${persistent ? '<div class="toast-actions"><button class="toast-btn toast-btn-primary">确认</button></div>' : ''}
            </div>
        `;
        container.appendChild(toast);

        const dismiss = () => {
            toast.classList.add('toast-out');
            setTimeout(() => toast.remove(), 250);
        };

        if (persistent) {
            toast.querySelector('.toast-btn').addEventListener('click', dismiss);
        } else {
            setTimeout(dismiss, 3500);
        }

        return toast;
    };

    /**
     * 自定义确认框 - 替代原生 confirm
     * 用法: const ok = await showConfirm('消息', { confirmText: '前往', cancelText: '暂不' });
     */
    window.showConfirm = function (message, options = {}) {
        const { confirmText = '确认', cancelText = '取消' } = options;
        const overlay = document.createElement('div');
        overlay.className = 'confirm-overlay';
        overlay.innerHTML = `
            <div class="confirm-box">
                <div class="confirm-icon">📁</div>
                <p class="confirm-message">${message}</p>
                <div class="confirm-actions">
                    <button class="confirm-btn confirm-btn-cancel">${cancelText}</button>
                    <button class="confirm-btn confirm-btn-primary">${confirmText}</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
        requestAnimationFrame(() => overlay.classList.add('active'));

        return new Promise((resolve) => {
            overlay.querySelector('.confirm-btn-primary').onclick = () => {
                overlay.classList.remove('active');
                setTimeout(() => overlay.remove(), 200);
                resolve(true);
            };
            overlay.querySelector('.confirm-btn-cancel').onclick = () => {
                overlay.classList.remove('active');
                setTimeout(() => overlay.remove(), 200);
                resolve(false);
            };
            overlay.onclick = (e) => {
                if (e.target === overlay) {
                    overlay.classList.remove('active');
                    setTimeout(() => overlay.remove(), 200);
                    resolve(false);
                }
            };
        });
    };
})();
