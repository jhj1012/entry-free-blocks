/*
 * 엔트리 블록 컨테이너 도우미 - 페이지 스크립트 (MAIN world)
 *
 * 엔트리 블록 편집기에서 명령 블록 하나를 "블록 컨테이너"(하드웨어 블록)의 값 칸에
 * 끌어다 놓을 수 있게 하고, 컨테이너 블록을 놓는 작은 패널을 추가한다.
 * 작품에는 평범한 엔트리 블록만 저장된다. 이 스크립트는 편집 도우미일 뿐이다.
 *
 * 모든 패치는 "덧붙이기"만 한다: 단일 명령 블록을 끌 때만 추가 동작을 하고,
 * 그 밖의 드래그는 원래 함수가 그대로 처리한다.
 */
(function () {
    'use strict';

    if (window.__entryBlockContainer) {
        return;
    }
    const VERSION = '1.0.0';
    const api = { version: VERSION, enabled: false, reason: '' };
    window.__entryBlockContainer = api;

    // 칸에 명령 블록을 받을 수 있는 컨테이너 블록 (칸 수는 'Block' 파라미터 수)
    const CONTAINERS = {
        roboid_cheese_neopixel_set_led_range_to_rgb: { slots: 7, label: '치즈 스틱' },
        robokit_rs_set_dotmatrix_row: { slots: 16, label: '로보킷' },
    };
    const CONTINUE_TYPE = 'continue_repeat';

    const originals = {};
    let filtering = false; // 'string' 자석을 컨테이너 칸으로만 거를 때 true
    let disabledByError = false;

    function log(...args) {
        console.info('[블록 컨테이너]', ...args);
    }

    // ---------------------------------------------------------------- 버전 확인

    function src(fn) {
        try {
            return Function.prototype.toString.call(fn);
        } catch (e) {
            return '';
        }
    }

    function has(fn, ...parts) {
        if (typeof fn !== 'function') {
            return false;
        }
        const s = src(fn);
        return parts.every((p) => s.indexOf(p) !== -1);
    }

    // 패치하는 메서드가 모두 있고 모양이 예상과 같은지 본다. 하나라도 다르면 이유를 돌려준다.
    function checkVersion() {
        const E = window.Entry;
        if (!E || !E.Board || !E.BlockView || !E.Block || !E.FieldBlock) {
            return 'Entry 클래스 없음';
        }
        const B = E.Board.prototype;
        const BV = E.BlockView.prototype;
        const BL = E.Block.prototype;
        const FB = E.FieldBlock.prototype;
        const checks = [
            ['Board.generateCodeMagnetMap', has(B.generateCodeMagnetMap, '_getCodeBlocks', '_magnetMap', 'magnet')],
            ['Board._getCodeBlocks', has(B._getCodeBlocks, 'string', 'getThreads')],
            ['Board._getFieldBlockMetaData', has(B._getFieldBlockMetaData, 'acceptType', 'startBlock', '_valueBlock')],
            ['Board.getNearestMagnet', has(B.getNearestMagnet, '_magnetMap')],
            ['Board.setMagnetedBlock', has(B.setMagnetedBlock, 'magneting')],
            ['BlockView._getMagnetsInThread', has(BV._getMagnetsInThread, 'magnet', 'getLastBlock')],
            ['BlockView._updateCloseBlock', has(BV._updateCloseBlock, 'magnetsOfThread', '_getMagnetsInThread', 'getNearestMagnet')],
            ['BlockView.terminateDrag', has(BV.terminateDrag, 'magnetedBlockView', 'insertBlock')],
            ['Block.doInsert', has(BL.doInsert, '"basic"', '.insert(', '.replace(')],
            ['Block.replace', has(BL.replace, 'cut', 'getThread', 'replace')],
            ['Block.getBlockType', typeof BL.getBlockType === 'function'],
            ['Block.getNextBlock', typeof BL.getNextBlock === 'function'],
            ['FieldBlock.replace', has(FB.replace, 'updateValueBlock', 'isPrimitive')],
            ['FieldBlock.updateValueBlock', typeof FB.updateValueBlock === 'function'],
            ['FieldBlock.getCount', typeof FB.getCount === 'function'],
            ['FieldBlock.getThread', typeof FB.getThread === 'function'],
        ];
        const bad = checks.filter((c) => !c[1]).map((c) => c[0]);
        if (bad.length) {
            return '바뀐 메서드: ' + bad.join(', ');
        }
        for (const type in CONTAINERS) {
            const schema = E.block && E.block[type];
            if (!schema || !Array.isArray(schema.params)) {
                return '블록 없음: ' + type;
            }
            const slots = schema.params.filter((p) => p && p.type === 'Block' && p.accept === 'string');
            if (slots.length !== CONTAINERS[type].slots) {
                return '칸 수가 바뀜: ' + type;
            }
        }
        if (!E.block[CONTINUE_TYPE]) {
            return '블록 없음: ' + CONTINUE_TYPE;
        }
        return '';
    }

    // ---------------------------------------------------------------- 판정

    // 컨테이너 칸에 넣을 수 있는 드래그인가: 명령 블록 하나 (아래 블록 없음, 안에 블록 없음).
    // 끝 블록(이번 반복 건너뛰기 등)은 포함, 시작(모자) 블록은 제외.
    function isSingleCommandDrag(view) {
        if (!api.enabled || !view) {
            return false;
        }
        const block = view.block;
        const magnet = view.magnet;
        if (!block || !magnet) {
            return false;
        }
        if (magnet.string || magnet.boolean || magnet.param) {
            return false; // 값 블록: 엔트리가 원래 처리
        }
        if (!magnet.previous) {
            return false; // 시작 블록
        }
        if (block.getBlockType() !== 'basic') {
            return false;
        }
        if (block.getNextBlock()) {
            return false; // 블록 묶음
        }
        if (block.statements && block.statements.length) {
            return false; // 만약, 반복 등
        }
        const schema = block._schema || {};
        if (schema.statements && schema.statements.length) {
            return false;
        }
        return true;
    }

    // 값 칸(FieldBlock)이 컨테이너 블록의 칸인가
    function isContainerSlot(fieldBlock) {
        if (!fieldBlock || !(fieldBlock instanceof window.Entry.FieldBlock)) {
            return false;
        }
        if (fieldBlock.acceptType !== 'string') {
            return false;
        }
        const parent = fieldBlock._block;
        return !!(parent && CONTAINERS[parent.type]);
    }

    // ---------------------------------------------------------------- 패치

    function disable(err) {
        if (disabledByError) {
            return;
        }
        disabledByError = true;
        api.enabled = false;
        api.reason = '오류: ' + (err && err.message ? err.message : String(err));
        console.warn('[블록 컨테이너] 오류가 나서 끕니다.', err);
        showStatus('오류가 나서 칸에 넣기 기능을 껐어요. 새로고침하면 다시 켜집니다.', true);
    }

    // generateCodeMagnetMap 의 정렬/구간 처리를 그대로 따라 한다.
    function buildMagnetList(metaData) {
        metaData.sort((a, b) => a.point - b.point);
        metaData.unshift({ point: -Number.MAX_VALUE, blocks: [] });
        for (let i = 1; i < metaData.length; i++) {
            const pointData = metaData[i];
            let includeData = pointData;
            const block = pointData.startBlock;
            if (block) {
                const limit = pointData.endPoint;
                let index = i;
                while (limit > includeData.point) {
                    includeData.blocks.push(block);
                    index++;
                    includeData = metaData[index];
                    if (!includeData) {
                        break;
                    }
                }
                delete pointData.startBlock;
            }
            pointData.endPoint = Number.MAX_VALUE;
            metaData[i - 1].endPoint = pointData.point;
        }
        return metaData;
    }

    function installPatches() {
        const E = window.Entry;
        const B = E.Board.prototype;
        const BV = E.BlockView.prototype;
        const BL = E.Block.prototype;
        const FB = E.FieldBlock.prototype;

        originals.getCount = FB.getCount;
        originals.generateCodeMagnetMap = B.generateCodeMagnetMap;
        originals._getFieldBlockMetaData = B._getFieldBlockMetaData;
        originals._getMagnetsInThread = BV._getMagnetsInThread;
        originals.doInsert = BL.doInsert;

        // 1. 단일 명령 블록을 끌 때 'string' 자석(값 칸)도 모은다. (2. 컨테이너 칸만)
        B.generateCodeMagnetMap = function () {
            const result = originals.generateCodeMagnetMap.apply(this, arguments);
            try {
                const dragBlock = this.dragBlock;
                if (this.code && this._magnetMap && isSingleCommandDrag(dragBlock)) {
                    let metaData;
                    filtering = true;
                    try {
                        metaData = this._getCodeBlocks(this.code, 'string');
                    } finally {
                        filtering = false;
                    }
                    this._magnetMap.string = buildMagnetList(metaData);
                }
            } catch (e) {
                filtering = false;
                disable(e);
            }
            return result;
        };

        // 2. 위에서 모을 때만 컨테이너 칸이 아닌 자리를 뺀다. (재귀 호출에도 적용됨)
        B._getFieldBlockMetaData = function () {
            const result = originals._getFieldBlockMetaData.apply(this, arguments);
            if (!filtering) {
                return result;
            }
            return result.filter((m) => !m.startBlock || isContainerSlot(m.startBlock.thread));
        };

        // 1. 끄는 블록이 찾는 자석 종류에 'string' 을 맨 앞에 더한다 (칸 위에서는 칸이 먼저).
        BV._getMagnetsInThread = function () {
            const magnet = originals._getMagnetsInThread.apply(this, arguments);
            try {
                if (isSingleCommandDrag(this)) {
                    return Object.assign({ string: {} }, magnet);
                }
            } catch (e) {
                disable(e);
            }
            return magnet;
        };

        // 3. 명령 블록을 컨테이너 칸의 블록 위에 놓으면 끼우기(insert) 대신 바꾸기(replace).
        //    되돌리기/다시 실행은 칸을 가리키는 주소로 오므로 칸(FieldBlock) 자체가 올 수도 있다.
        BL.doInsert = function (targetBlock) {
            try {
                if (api.enabled && targetBlock && targetBlock !== this && this.getBlockType() === 'basic') {
                    if (targetBlock instanceof E.Block && isContainerSlot(targetBlock.thread)) {
                        return this.replace(targetBlock);
                    }
                    if (isContainerSlot(targetBlock)) {
                        return this.replace(targetBlock); // replace 는 targetBlock.getThread() 를 쓴다
                    }
                }
            } catch (e) {
                disable(e);
            }
            return originals.doInsert.apply(this, arguments);
        };

        // 4. 칸에 든 명령 블록의 '블록 수'를 1로 센다. 원래는 칸이면 늘 0이라
        //    되돌리기/다시 실행 기록에 0이 들어가 블록이 빈 묶음으로 떨어져 나가지 못한다.
        FB.getCount = function (block) {
            try {
                if (
                    api.enabled &&
                    block &&
                    block.thread === this && // 끌기 시작하면 칸은 이미 기본값 블록으로 바뀌어 있다
                    isContainerSlot(this) &&
                    block.getBlockType() === 'basic'
                ) {
                    return 1;
                }
            } catch (e) {
                disable(e);
            }
            return originals.getCount.apply(this, arguments);
        };
    }

    // ---------------------------------------------------------------- 패널

    let panel = null;
    let statusEl = null;
    let placeCount = 0;

    function showStatus(text, isError) {
        if (!statusEl) {
            return;
        }
        statusEl.textContent = text || '';
        statusEl.style.display = text ? 'block' : 'none';
        statusEl.style.color = isError ? '#c62828' : '#555';
    }

    function textParam(value) {
        return { type: 'text', params: [value] };
    }

    function containerJSON(type, withContinue) {
        const schema = window.Entry.block[type];
        const params = schema.params.map((p) => (p && p.type === 'Block' ? textParam('') : null));
        if (withContinue) {
            const slots = params.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
            params[slots[slots.length - 1]] = { type: CONTINUE_TYPE };
        }
        return { type, params };
    }

    // 보이는 보드 안에서, 지금 있는 블록들 아래의 빈 곳. 자리가 없으면 왼쪽 위.
    function freeSpot(board) {
        const scale = board.scale || 1;
        const step = (placeCount++ % 6) * 24;
        let top = 70;
        try {
            const off = board.offset();
            const group = board.svgBlockGroup; // 블록은 여기 그려진다 (svgThreadGroup 은 비어 있음)
            const rect = group && group.getBoundingClientRect();
            if (rect && rect.height > 0) {
                const below = rect.bottom - off.top + 30;
                if (below > 0 && below < off.height - 80) {
                    top = Math.max(top, below);
                    placeCount = 0;
                    return { x: 40 / scale, y: top / scale };
                }
            }
        } catch (e) {
            /* 기본 위치 사용 */
        }
        return { x: (40 + step) / scale, y: (top + step) / scale };
    }

    function placeContainer(type, withContinue) {
        const E = window.Entry;
        try {
            const ws = E.getMainWS && E.getMainWS();
            const board = ws && ws.board;
            if (!board || !board.code) {
                showStatus('먼저 오브젝트를 선택하세요.', true);
                return;
            }
            if (ws.getMode() !== E.Workspace.MODE_BOARD) {
                showStatus('블록 코딩 모드에서만 쓸 수 있어요.', true);
                return;
            }
            const block = containerJSON(type, withContinue);
            const pos = freeSpot(board);
            block.x = pos.x;
            block.y = pos.y;
            E.do('addThread', [block]);
            showStatus('');
        } catch (e) {
            console.warn('[블록 컨테이너] 블록을 놓지 못했습니다.', e);
            showStatus('블록을 놓지 못했어요: ' + (e && e.message), true);
        }
    }

    function makeButton(text, title, onClick) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = text;
        b.title = title;
        b.style.cssText =
            'display:block;width:100%;margin:4px 0 0;padding:5px 8px;border:1px solid #c9d3e0;' +
            'border-radius:6px;background:#fff;color:#333;font-size:12px;cursor:pointer;text-align:left;';
        b.addEventListener('mouseenter', () => (b.style.background = '#eef4ff'));
        b.addEventListener('mouseleave', () => (b.style.background = '#fff'));
        b.addEventListener('click', onClick);
        return b;
    }

    function buildPanel() {
        const root = document.createElement('div');
        root.id = 'entry-block-container-panel';
        root.style.cssText =
            'position:absolute;top:8px;right:64px;z-index:20;width:214px;padding:6px 8px 8px;' +
            'background:rgba(255,255,255,0.96);border:1px solid #c9d3e0;border-radius:8px;' +
            'box-shadow:0 2px 6px rgba(0,0,0,0.12);font:12px/1.4 "NanumGothic","Malgun Gothic",sans-serif;' +
            'color:#333;user-select:none;';

        const head = document.createElement('div');
        head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;cursor:pointer;';
        const title = document.createElement('b');
        title.textContent = '블록 컨테이너';
        const toggle = document.createElement('span');
        toggle.textContent = '▾';
        toggle.style.cssText = 'padding:0 2px;color:#666;';
        head.appendChild(title);
        head.appendChild(toggle);

        const body = document.createElement('div');
        body.appendChild(
            makeButton('치즈 스틱 컨테이너 (7칸)', '빈 치즈 스틱 컨테이너를 놓습니다. 실행이 끝나면 이번 반복을 끝냅니다.', () =>
                placeContainer('roboid_cheese_neopixel_set_led_range_to_rgb', false)
            )
        );
        body.appendChild(
            makeButton('로보킷 컨테이너 (16칸)', '빈 로보킷 컨테이너를 놓습니다. 실행 뒤 아래 블록으로 이어집니다.', () =>
                placeContainer('robokit_rs_set_dotmatrix_row', false)
            )
        );
        body.appendChild(
            makeButton(
                '치즈 스틱 + 이번 반복 건너뛰기',
                '마지막 칸에 "이번 반복 건너뛰기"가 들어 있는 치즈 스틱 컨테이너를 놓습니다. 반복이 프레임을 기다리지 않습니다.',
                () => placeContainer('roboid_cheese_neopixel_set_led_range_to_rgb', true)
            )
        );
        const help = document.createElement('div');
        help.style.cssText = 'margin-top:6px;color:#666;font-size:11px;';
        help.textContent = '명령 블록을 하나씩 칸에 끌어다 놓으세요. 만약·반복 블록은 넣을 수 없어요.';
        body.appendChild(help);

        statusEl = document.createElement('div');
        statusEl.style.cssText = 'display:none;margin-top:6px;font-size:11px;';
        body.appendChild(statusEl);

        let open = true;
        head.addEventListener('click', () => {
            open = !open;
            body.style.display = open ? 'block' : 'none';
            toggle.textContent = open ? '▾' : '▸';
        });

        // 패널 위 마우스 동작이 보드로 전달되지 않게
        ['mousedown', 'touchstart', 'wheel', 'contextmenu'].forEach((t) =>
            root.addEventListener(t, (e) => e.stopPropagation())
        );

        root.appendChild(head);
        root.appendChild(body);
        return { root, body };
    }

    function attachPanel() {
        const E = window.Entry;
        const ws = E.getMainWS && E.getMainWS();
        const board = ws && ws.board;
        const svg = board && board.svgDom && board.svgDom[0];
        const host = svg && svg.parentElement; // .entryBoardWrapper
        if (!host) {
            return false;
        }
        if (panel && panel.root.isConnected && panel.root.parentElement === host) {
            return true;
        }
        if (!panel) {
            panel = buildPanel();
        }
        if (getComputedStyle(host).position === 'static') {
            host.style.position = 'relative';
        }
        host.appendChild(panel.root);
        if (!api.enabled) {
            panel.body.querySelectorAll('button').forEach((b) => (b.disabled = true));
            showStatus(api.reason ? '엔트리가 바뀌어 이 확장을 쓸 수 없어요. 확장 업데이트를 기다려 주세요.' : '', true);
        }
        return true;
    }

    // ---------------------------------------------------------------- 시작

    function ready() {
        const E = window.Entry;
        return !!(E && E.Board && E.BlockView && E.Block && E.FieldBlock && E.block && E.getMainWS && E.getMainWS());
    }

    function start() {
        const reason = checkVersion();
        if (reason) {
            api.enabled = false;
            api.reason = reason;
            console.warn('[블록 컨테이너] 엔트리 버전이 달라 기능을 끕니다:', reason);
        } else {
            installPatches();
            api.enabled = true;
            log('켜짐 (v' + VERSION + ')');
        }
        attachPanel();
        // 편집기가 보드를 다시 만들면 패널도 다시 붙인다.
        setInterval(() => {
            try {
                attachPanel();
            } catch (e) {
                /* 무시 */
            }
        }, 2000);
    }

    // 편집기(Entry)가 준비될 때까지 가볍게 확인한다.
    const waitTimer = setInterval(() => {
        if (ready()) {
            clearInterval(waitTimer);
            try {
                start();
            } catch (e) {
                console.warn('[블록 컨테이너] 시작하지 못했습니다.', e);
            }
        }
    }, 1000);
})();
