        // 滑动条数值联动显示
        const confSlider = document.getElementById('confSlider');
        const confValue = document.getElementById('confValue');
        confSlider.addEventListener('input', (e) => { confValue.innerText = Number(e.target.value).toFixed(2); });

        const iouSlider = document.getElementById('iouSlider');
        const iouValue = document.getElementById('iouValue');
        iouSlider.addEventListener('input', (e) => { iouValue.innerText = Number(e.target.value).toFixed(2); });

        // 模拟检测按钮交互
        const startBtn = document.getElementById('startDetectBtn');
        const scanLine = document.getElementById('scanLine');
        
        startBtn.addEventListener('click', () => {
            if(startBtn.innerText === '检测中...') return;
            
            startBtn.innerText = '检测中...';
            startBtn.style.opacity = '0.7';
            scanLine.style.display = 'block'; // 开启扫描线动画

            // 模拟 2 秒后检测完成
            setTimeout(() => {
                startBtn.innerText = '开始智能检测';
                startBtn.style.opacity = '1';
                scanLine.style.display = 'none';
                alert('智能检测完成！数据表已更新。');
            }, 2000);
        });

        // AI 助手画中画面板交互
        const aiFab = document.querySelector('.ai-fab');
        const aiPanel = document.getElementById('aiPanel');
        const aiPanelClose = document.getElementById('aiPanelClose');

        if (aiFab && aiPanel && aiPanelClose) {
            aiFab.addEventListener('click', () => {
                aiPanel.classList.add('active');
            });

            aiPanelClose.addEventListener('click', () => {
                aiPanel.classList.remove('active');
            });
        }
