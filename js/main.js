// 0. 登录模块
const LOGIN_USER = 'admin';
const LOGIN_PASS = 'admin123';
const LOGIN_KEY = 'bridge_platform_logged_in';

const loginOverlay = document.getElementById('loginOverlay');
const loginForm = document.getElementById('loginForm');
const loginError = document.getElementById('loginError');

const authButton = document.getElementById('authButton');
const authButtonText = document.getElementById('authButtonText');
const authIcon = authButton.querySelector('.auth-icon');

function updateAuthButton(isLoggedIn) {
    if (isLoggedIn) {
        authButtonText.textContent = '退出';
        authIcon.innerHTML = '<path d="M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z"/>';
    } else {
        authButtonText.textContent = '登录';
        authIcon.innerHTML = '<path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/>';
    }
}

function hideLoginOverlay() {
    loginOverlay.classList.add('hidden');
    sessionStorage.setItem(LOGIN_KEY, 'true');
    updateAuthButton(true);
}

function showLoginOverlay() {
    loginOverlay.classList.remove('hidden');
    sessionStorage.removeItem(LOGIN_KEY);
    updateAuthButton(false);
}

// 若已登录过（同会话内），直接隐藏遮罩并更新按钮
if (sessionStorage.getItem(LOGIN_KEY) === 'true') {
    loginOverlay.classList.add('hidden');
    updateAuthButton(true);
} else {
    updateAuthButton(false);
}

authButton.addEventListener('click', () => {
    if (sessionStorage.getItem(LOGIN_KEY) === 'true') {
        showLoginOverlay();
    }
});

loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const username = document.getElementById('loginUsername').value.trim();
    const password = document.getElementById('loginPassword').value;
    loginError.textContent = '';
    if (username === LOGIN_USER && password === LOGIN_PASS) {
        hideLoginOverlay();
    } else {
        loginError.textContent = '账号或密码错误，请重试';
    }
});

// 1. 背景图片网格（完美对齐的无缝滚动版本）
const scrollingBg = document.querySelector('.scrolling-bg');

if (scrollingBg) {
    // 这里放多张背景图片（可以换成你自己的古代物理/桥梁相关图片）
    const bgImages = [
        'sources/images/bg_index/1.png',
        'sources/images/bg_index/2.png',
        'sources/images/bg_index/3.png',
        'sources/images/bg_index/4.png',
        'sources/images/bg_index/5.png',
        'sources/images/bg_index/6.png'
    ];

    // 核心：列数必须是 bgImages 长度（6）的整数倍，保证每一行的图片排列顺序完全一致！
    const cols = 18; // 18列
    const rows = 16; // 16行，生成足够多铺满整个屏幕的对角线
    const totalTiles = cols * rows;

    for (let i = 0; i < totalTiles; i++) {
        const tile = document.createElement('div');
        tile.className = 'bg-tile';
        const imgUrl = bgImages[i % bgImages.length];
        tile.style.backgroundImage = `url('${imgUrl}')`;
        scrollingBg.appendChild(tile);
    }
}

// 1. 卡片内部的鼠标探照灯特效
document.getElementById("cardsContainer").addEventListener("mousemove", e => {
    for (const card of document.querySelectorAll(".nav-card")) {
        const rect = card.getBoundingClientRect(),
              x = e.clientX - rect.left,
              y = e.clientY - rect.top;
        card.style.setProperty("--mouse-x", `${x}px`);
        card.style.setProperty("--mouse-y", `${y}px`);
    }
});

// 2. 核心：四边形粒子散射特效
const trailContainer = document.getElementById('trail-container');
let lastSpawnTime = 0;
let currentHoveredModule = 'default';

// 取消了图片链接，直接用 RGB 颜色区分不同模块
const moduleColors = {
    'default': '203, 166, 247', // 基础紫
    'project': '166, 227, 161', // 管理 - 绿
    'detect':  '243, 139, 168', // 检测 - 红
    'workorder': '249, 226, 175', // 工单派发 - 黄
    'recheck': '137, 180, 250'  // 复检 - 蓝
};

// 监听鼠标悬停的是哪个模块
document.querySelectorAll('.nav-card').forEach(card => {
    card.addEventListener('mouseenter', (e) => {
        currentHoveredModule = e.target.getAttribute('data-module');
    });
    card.addEventListener('mouseleave', () => {
        currentHoveredModule = 'default';
    });
});

// 监听全局鼠标移动，生成四边形轨迹
window.addEventListener('mousemove', (e) => {
    const now = Date.now();
    if (now - lastSpawnTime < 60) return; // 控制生成频率
    lastSpawnTime = now;

    // 创建四边形 div
    const shapeEl = document.createElement('div');
    shapeEl.className = 'trail-shape';
    shapeEl.style.left = `${e.clientX}px`;
    shapeEl.style.top = `${e.clientY}px`;

    // 获取当前模块对应的颜色，并传给 CSS 变量
    const colorRgb = moduleColors[currentHoveredModule];
    shapeEl.style.setProperty('--shape-color', `rgba(${colorRgb}, 0.8)`);
    shapeEl.style.setProperty('--shape-bg', `rgba(${colorRgb}, 0.3)`);

    // 随机散射方向和旋转角度
    const tx = (Math.random() - 0.5) * 200 + 'px'; // X轴散开距离
    const ty = (Math.random() - 0.5) * 200 + 'px'; // Y轴散开距离
    const rot = (Math.random() - 0.5) * 180 + 'deg'; // 随机旋转

    shapeEl.style.setProperty('--tx', tx);
    shapeEl.style.setProperty('--ty', ty);

    shapeEl.style.setProperty('--rot', rot);

    trailContainer.appendChild(shapeEl);

    // 动画结束后移除 DOM
    setTimeout(() => {
        shapeEl.remove();
    }, 1200);
});

// 按钮点击事件绑定
document.getElementById('reportButton').addEventListener('click', () => {
    showToast("即将打开：综合数据分析报告面板", { type: "info" });
});

// 首页卡片跳转：巡检项目管理 -> static/project.html
const projectCard = document.querySelector('.nav-card[data-module="project"]');
if (projectCard) {
    projectCard.addEventListener('click', () => {
        window.location.href = './static/project.html';
    });
}

// 首页卡片跳转：桥梁病害检测 -> static/detect.html
const detectCard = document.querySelector('.nav-card[data-module="detect"]');
if (detectCard) {
    detectCard.addEventListener('click', () => {
        window.location.href = './static/detect.html';
    });
}

// 首页卡片跳转：人工复检校验 -> static/recheck.html
const recheckCard = document.querySelector('.nav-card[data-module="recheck"]');
if (recheckCard) {
    recheckCard.addEventListener('click', () => {
        window.location.href = './static/recheck.html';
    });
}

// 首页卡片跳转：维修工单派发 -> static/work_orders.html
const workorderCard = document.querySelector('.nav-card[data-module="workorder"]');
if (workorderCard) {
    workorderCard.addEventListener('click', () => {
        window.location.href = './static/work_orders.html';
    });
}
