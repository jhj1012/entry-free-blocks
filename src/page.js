/*
 * Entry Free Blocks - 페이지 스크립트 (MAIN world)
 *
 * 1. 명령 블록 하나를 블록의 값 칸(숫자·글자 칸, 판단 칸)에 끌어다 놓을 수 있게 한다.
 *    위험한 조합이면 놓은 뒤 경고를 띄운다.
 * 2. 하드웨어 분류에 '장치 고르기' 버튼을 더해, 장치를 연결하지 않아도 고른 장치의 블록을 쓸 수 있게 한다.
 *
 * 작품에는 평범한 엔트리 블록만 저장된다. 패치는 모두 덧붙이기만 한다:
 * 단일 명령 블록을 끌 때만 추가 동작을 하고, 그 밖에는 원래 함수가 그대로 처리한다.
 */
(function () {
    'use strict';

    if (window.__entryFreeBlocks) {
        return;
    }
    const VERSION = '2.2.3';
    const api = { version: VERSION, slots: false, hardware: false, hidden: false, reason: '' };
    window.__entryFreeBlocks = api;

    const TITLE = 'Entry Free Blocks';
    const originals = {};

    // ================================================================ 공통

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

    // 경고는 저절로 사라지지 않고, 눌러야 닫힌다. 새 경고가 뜨면 이 확장의 이전 경고는 닫는다.
    let lastToast = null;

    function warn(message) {
        try {
            const toast = window.Entry && Entry.toast;
            if (toast && toast.warning) {
                if (lastToast && lastToast.parentNode) {
                    lastToast.parentNode.removeChild(lastToast);
                }
                toast.warning(TITLE, message + ' (눌러서 닫기)', true); // true: 자동으로 사라지지 않음
                const list = toast.toasts_;
                lastToast = Array.isArray(list) && list.length ? list[list.length - 1] : null;
                return;
            }
        } catch (e) {
            /* 아래로 */
        }
        console.warn('[' + TITLE + '] ' + message);
    }

    function failSafe(feature, err) {
        api[feature] = false;
        api.reason = feature + ': ' + (err && err.message ? err.message : String(err));
        console.warn('[' + TITLE + '] 오류가 나서 이 기능을 끕니다:', feature, err);
        warn('오류가 나서 이 확장의 일부 기능을 껐어요. 페이지를 새로고침하면 다시 켜집니다.');
    }

    // ================================================================ 1. 값 칸에 명령 블록

    function checkSlotVersion() {
        const E = window.Entry;
        if (!E || !E.Board || !E.BlockView || !E.Block || !E.FieldBlock) {
            return 'Entry 클래스 없음';
        }
        const B = E.Board.prototype;
        const BV = E.BlockView.prototype;
        const BL = E.Block.prototype;
        const FB = E.FieldBlock.prototype;
        const checks = [
            ['Board.generateCodeMagnetMap', has(B.generateCodeMagnetMap, '_getCodeBlocks', '_magnetMap')],
            ['Board._getCodeBlocks', has(B._getCodeBlocks, 'string', 'boolean', 'getThreads')],
            ['Board._getFieldBlockMetaData', has(B._getFieldBlockMetaData, 'acceptType', 'startBlock')],
            ['Board.getNearestMagnet', has(B.getNearestMagnet, '_magnetMap')],
            ['BlockView._getMagnetsInThread', has(BV._getMagnetsInThread, 'magnet', 'getLastBlock')],
            ['BlockView._updateCloseBlock', has(BV._updateCloseBlock, 'magnetsOfThread', '_getMagnetsInThread')],
            ['BlockView.terminateDrag', has(BV.terminateDrag, 'magnetedBlockView', 'insertBlock')],
            ['BlockView.bindPrev', has(BV.bindPrev, '_toLocalCoordinate', 'getNextBlock')],
            ['BlockView.moveBy', typeof BV.moveBy === 'function'],
            ['Block.doInsert', has(BL.doInsert, '"basic"', '.insert(', '.replace(')],
            ['Block.replace', has(BL.replace, 'cut', 'getThread', 'replace')],
            ['Block.getBlockType', typeof BL.getBlockType === 'function'],
            ['Block.getNextBlock', typeof BL.getNextBlock === 'function'],
            ['FieldBlock.replace', has(FB.replace, 'updateValueBlock', 'isPrimitive')],
            ['FieldBlock.getCount', typeof FB.getCount === 'function'],
            ['FieldBlock.getThread', typeof FB.getThread === 'function'],
        ];
        const bad = checks.filter((c) => !c[1]).map((c) => c[0]);
        return bad.length ? '바뀐 메서드: ' + bad.join(', ') : '';
    }

    // 끄는 블록이 명령 블록 하나인가 (아래 블록 없음, 안에 블록 없음, 시작 블록 아님).
    // 안에 블록을 담는 블록(만약, 반복 등)은 칸 안에서 실행하면 탭이 멈추므로 제외한다.
    function isSingleCommandDrag(view) {
        if (!api.slots || !view) {
            return false;
        }
        const block = view.block;
        const magnet = view.magnet;
        if (!block || !magnet) {
            return false;
        }
        if (magnet.string || magnet.boolean || magnet.param) {
            return false; // 값 블록은 엔트리가 원래대로 처리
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
            return false;
        }
        const schema = block._schema || {};
        if (schema.statements && schema.statements.length) {
            return false;
        }
        return true;
    }

    // 값 블록을 끌 때, 원래 갈 수 없는 쪽 칸 종류: 판단 블록 -> 'string'(숫자·글자 칸), 숫자·글자 블록 -> 'boolean'
    function crossSlotType(view) {
        if (!api.slots || !view || !view.magnet || view.magnet.param) {
            return null;
        }
        const m = view.magnet;
        if (m.boolean && !m.string) {
            return 'string';
        }
        if (m.string && !m.boolean) {
            return 'boolean';
        }
        return null;
    }

    // 블록 그림(g.block)이 다른 블록 그림 안에 몇 겹 들어 있는지
    function nestingDepth(view) {
        let n = 0;
        for (let g = view && view.svgGroup && view.svgGroup.parentNode; g && g.closest; g = g.parentNode) {
            g = g.closest('g.block');
            if (!g) {
                break;
            }
            n++;
        }
        return n;
    }

    function valueKindOf(block) {
        const m = block && block.view && block.view.magnet;
        if (!m) {
            return null;
        }
        return m.boolean ? 'boolean' : m.string ? 'string' : null;
    }

    function isValueSlot(fieldBlock) {
        return !!(
            fieldBlock &&
            fieldBlock instanceof window.Entry.FieldBlock &&
            (fieldBlock.acceptType === 'string' || fieldBlock.acceptType === 'boolean')
        );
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

    function installSlotPatches() {
        const E = window.Entry;
        const B = E.Board.prototype;
        const BV = E.BlockView.prototype;
        const BL = E.Block.prototype;
        const FB = E.FieldBlock.prototype;

        originals.generateCodeMagnetMap = B.generateCodeMagnetMap;
        originals._getMagnetsInThread = BV._getMagnetsInThread;
        originals.doInsert = BL.doInsert;
        originals.getCount = FB.getCount;
        originals.bindPrev = BV.bindPrev;
        originals._updateCloseBlock = BV._updateCloseBlock;

        // 엔트리는 명령 블록을 끼우기 전에 bindPrev 로 그 블록의 그림(SVG)을 대상 블록의 그림 안에 넣는다.
        // 대상이 값 칸에 든 블록이면 그림이 서로의 안에 들어가 꼬이고, 다음 끌기에서
        // HierarchyRequestError 로 끌기가 멈춘다. 값 칸에 든 블록 아래에는 아무것도 붙지 않으므로 건너뛴다.
        BV.bindPrev = function (prevBlock) {
            try {
                if (
                    api.slots &&
                    prevBlock instanceof E.Block &&
                    prevBlock !== this.block &&
                    isValueSlot(prevBlock.thread) &&
                    this.block &&
                    this.block.getBlockType() === 'basic'
                ) {
                    return;
                }
            } catch (e) {
                failSafe('slots', e);
            }
            return originals.bindPrev.apply(this, arguments);
        };

        // 명령 블록 하나를 끌 때 값 칸(글자·숫자 칸, 판단 칸) 자석도 모은다.
        B.generateCodeMagnetMap = function () {
            const result = originals.generateCodeMagnetMap.apply(this, arguments);
            try {
                if (this.code && this._magnetMap) {
                    if (isSingleCommandDrag(this.dragBlock)) {
                        this._magnetMap.string = buildMagnetList(this._getCodeBlocks(this.code, 'string'));
                        this._magnetMap.boolean = buildMagnetList(this._getCodeBlocks(this.code, 'boolean'));
                    } else {
                        // 판단 블록은 숫자·글자 칸에도, 숫자·글자 블록은 판단 칸에도
                        const cross = crossSlotType(this.dragBlock);
                        if (cross && !this._magnetMap[cross]) {
                            this._magnetMap[cross] = buildMagnetList(this._getCodeBlocks(this.code, cross));
                        }
                    }
                }
            } catch (e) {
                failSafe('slots', e);
            }
            return result;
        };

        // 끄는 블록이 찾는 자석 종류에 값 칸을 맨 앞에 더한다 (칸 위에서는 칸이 먼저).
        BV._getMagnetsInThread = function () {
            const magnet = originals._getMagnetsInThread.apply(this, arguments);
            try {
                if (isSingleCommandDrag(this)) {
                    return Object.assign({ string: {}, boolean: {} }, magnet);
                }
                const cross = crossSlotType(this);
                if (cross && !magnet[cross]) {
                    // 원래 종류의 칸을 먼저 찾고, 없으면 다른 종류의 칸
                    return Object.assign({}, magnet, { [cross]: {} });
                }
            } catch (e) {
                failSafe('slots', e);
            }
            return magnet;
        };

        // 끄는 블록이 여러 종류의 값 칸을 찾을 때, 엔트리는 종류 순서대로 처음 찾은 칸을 고른다.
        // 그러면 참을 '10 + 10' 안의 10 칸에 놓으려 해도, 같은 종류(판단)인 바깥 칸(10 + 10 전체)이
        // 먼저 잡혀 블록 전체가 바뀐다. 값 칸끼리는 가장 안쪽 칸을 고른다. (view.zIndex 는 블록에 따라
        // 매겨지지 않아(측정) 블록 그림이 다른 블록 그림 안에 몇 겹 들어 있는지로 센다.)
        BV._updateCloseBlock = function () {
            try {
                if (api.slots && this._skeleton && this._skeleton.magnets && (isSingleCommandDrag(this) || crossSlotType(this))) {
                    const board = this.getBoard();
                    const scale = (board || {}).scale === undefined ? 1 : board.scale;
                    const x = this.x / scale;
                    const y = this.y / scale;
                    if (!this.magnetsOfThread) {
                        this.magnetsOfThread = this._getMagnetsInThread();
                    }
                    let best = null;
                    let bestType = null;
                    let bestDepth = -1;
                    for (const type in this.magnetsOfThread) {
                        const found = board.getNearestMagnet(x, type === 'next' ? y + this.getBelowHeight() : y, type);
                        const view = found && found.view;
                        if (!view) {
                            continue;
                        }
                        if (type !== 'string' && type !== 'boolean') {
                            if (!best) {
                                best = view;
                                bestType = type;
                            }
                            break; // 값 칸 다음 종류(previous/next)는 원래 순서대로
                        }
                        const depth = nestingDepth(view);
                        if (!best || depth > bestDepth) {
                            best = view;
                            bestType = type;
                            bestDepth = depth;
                        }
                    }
                    if (best) {
                        return board.setMagnetedBlock(best, bestType);
                    }
                    return board.setMagnetedBlock(null);
                }
            } catch (e) {
                failSafe('slots', e);
            }
            return originals._updateCloseBlock.apply(this, arguments);
        };

        // 명령 블록을 값 칸에 놓으면 끼우기(insert) 대신 바꾸기(replace).
        // 되돌리기/다시 실행은 칸 주소로 오므로 칸(FieldBlock) 자체가 올 수도 있다.
        BL.doInsert = function (targetBlock) {
            try {
                if (api.slots && targetBlock && targetBlock !== this && this.getBlockType() === 'basic') {
                    let slot = null;
                    if (targetBlock instanceof E.Block && isValueSlot(targetBlock.thread)) {
                        slot = targetBlock.thread;
                    } else if (isValueSlot(targetBlock)) {
                        slot = targetBlock;
                    }
                    if (slot) {
                        const old = slot._valueBlock;
                        const result = this.replace(targetBlock); // replace 는 targetBlock.getThread() 를 쓴다
                        moveBumpedAway(old, slot);
                        afterDrop(this, slot);
                        return result;
                    }
                }
            } catch (e) {
                failSafe('slots', e);
            }
            // 값 블록은 엔트리가 원래대로 넣고, 칸 종류가 다르면 알린다
            let oldInSlot = null;
            try {
                const s0 = targetBlock && (isValueSlot(targetBlock) ? targetBlock : targetBlock.thread);
                oldInSlot = isValueSlot(s0) ? s0._valueBlock : null;
            } catch (e) {
                oldInSlot = null;
            }
            const result = originals.doInsert.apply(this, arguments);
            try {
                if (oldInSlot && oldInSlot !== this) {
                    moveBumpedAway(oldInSlot, oldInSlot.thread);
                }
            } catch (e) {
                /* 무시 */
            }
            try {
                if (api.slots && targetBlock && this.getBlockType() !== 'basic') {
                    const slot = isValueSlot(targetBlock) ? targetBlock : targetBlock.thread;
                    const kind = valueKindOf(this);
                    if (isValueSlot(slot) && kind && kind !== slot.acceptType) {
                        afterCrossDrop(kind);
                    }
                }
            } catch (e) {
                /* 알림만 실패: 무시 */
            }
            return result;
        };

        // 칸에 든 명령 블록을 1개로 센다. 원래는 칸이면 늘 0이라
        // 되돌리기/다시 실행 기록에 0이 들어가 블록이 칸에서 떨어져 나가지 못한다.
        FB.getCount = function (block) {
            try {
                if (api.slots && block && block.thread === this && isValueSlot(this) && block.getBlockType() === 'basic') {
                    return 1;
                }
            } catch (e) {
                failSafe('slots', e);
            }
            return originals.getCount.apply(this, arguments);
        };
    }

    // ---------------------------------------------------------------- 위험한 조합 경고
    // 모두 엔트리에서 직접 실행해 확인한 동작 (README '주의할 점' 참고).

    // 칸을 가진 블록(host)의 몇 번째 칸에 넣으면 문제가 되는가
    const HOST_RULES = {
        wait_until_true: { slots: [0], msg: "'~까지 기다리기'가 끝나지 않고, 넣은 블록이 매 프레임 실행돼요." },
        repeat_while_true: {
            slots: [0],
            msg: "'~이 될 때까지' 반복이면 끝나지 않고(넣은 블록이 매번 실행됨), '~인 동안' 반복이면 한 번도 실행되지 않아요.",
        },
        repeat_basic: { slots: [0], msg: '반복 횟수가 0이 되어 안쪽 블록이 실행되지 않아요.' },
        _if: { slots: [0], msg: '조건이 늘 거짓이 되어 안쪽 블록이 실행되지 않아요.' },
        if_else: { slots: [0], msg: "조건이 늘 거짓이 되어 '아니면' 쪽만 실행돼요." },
        locate_xy: { slots: [0, 1], msg: '위치가 숫자가 아니게 되어 오브젝트가 보이지 않게 될 수 있어요.' },
        move_xy_time: { slots: [0], msg: '시간이 숫자가 아니게 되어 블록이 끝나지 않고, 오브젝트 위치가 사라질 수 있어요.' },
        locate_xy_time: { slots: [0], msg: '시간이 숫자가 아니게 되어 블록이 끝나지 않고, 오브젝트 위치가 사라질 수 있어요.' },
        rotate_by_time: { slots: [0], msg: '시간이 숫자가 아니게 되어 블록이 끝나지 않을 수 있어요.' },
        direction_relative_duration: { slots: [0], msg: '시간이 숫자가 아니게 되어 블록이 끝나지 않을 수 있어요.' },
    };

    // 칸에 넣는 블록 자체가 문제가 되는 경우
    const WAITING_TYPES = [
        'wait_second',
        'wait_until_true',
        'move_xy_time',
        'locate_xy_time',
        'rotate_by_time',
        'direction_relative_duration',
        'locate_object_time',
        'dialog_time',
        'ask_and_wait',
        'sound_something_wait_with_block',
        'sound_something_second_wait_with_block',
        'sound_from_to_and_wait',
    ];
    const STOP_TYPES = ['stop_object', 'stop_run'];
    const CLONE_DELETE_TYPES = ['delete_clone'];

    // 칸에서 밀려난 명령 블록은 엔트리가 30px 만 옮겨서 스크립트 위에 겹쳐 '붙은 것처럼' 보인다.
    // 원래 스크립트 아래 빈 곳으로 옮긴다 (값 블록은 엔트리 동작 그대로).
    function moveBumpedAway(old, slot) {
        if (!old || !old.view || old.getBlockType() !== 'basic') {
            return;
        }
        const E = window.Entry;
        const board = old.view.getBoard && old.view.getBoard();
        const hostView = slot && slot._blockView;
        let top = hostView && hostView.svgGroup;
        const blockGroup = board && board.svgBlockGroup;
        while (top && top.parentNode && top.parentNode !== blockGroup) {
            top = top.parentNode;
        }
        setTimeout(() => {
            try {
                if (!old.view || isValueSlot(old.thread) || !(old.thread instanceof E.Thread)) {
                    return; // 다시 칸에 들어갔거나 지워짐
                }
                if (!top || !top.getBoundingClientRect) {
                    return;
                }
                const scale = board.scale || 1;
                const host = top.getBoundingClientRect();
                const me = old.view.svgGroup.getBoundingClientRect();
                const dx = (host.left - me.left) / scale;
                const dy = (host.bottom + 16 - me.top) / scale;
                old.view.moveBy(dx, dy, true);
                old.view.dominate && old.view.dominate();
            } catch (e) {
                /* 위치만 못 옮김: 무시 */
            }
        }, 220); // 엔트리의 bumpAway(150ms) 다음
    }

    let generalNoticeShown = false;
    const crossNoticeShown = {};

    // 판단 값 <-> 숫자·글자 값 (엔트리에서 직접 확인한 동작). 종류마다 한 번씩 알린다.
    function afterCrossDrop(kind) {
        const sm = window.Entry.stateManager;
        if ((sm && (sm.isRestore || sm._isRedoing)) || crossNoticeShown[kind]) {
            return;
        }
        crossNoticeShown[kind] = true;
        if (kind === 'boolean') {
            warn(
                "숫자·글자 칸에 넣은 판단 값은 블록마다 다르게 쓰여요. 참이 1이 되기도 하고(예: 더하기) 0이 되기도 하며(예: 움직이기), 글자로는 'true'/'false'가 돼요."
            );
        } else {
            warn("판단 칸에 넣은 숫자·글자 값은 0, '0', 빈 글자이면 거짓이고, 그 밖의 숫자와 글자는 모두 참이에요.");
        }
    }

    function isHardwareBlock(type) {
        const schema = window.Entry.block[type];
        if (!schema) {
            return false;
        }
        // 엔트리는 블록 분류를 isFor 에 'category_<분류>' 로 적는다 (하드웨어 분류 = arduino)
        return (schema.isFor || []).indexOf('category_arduino') !== -1 || schema.category === 'arduino';
    }

    function slotIndexOf(slot) {
        return slot._index; // 칸 주소(pointer)에 쓰이는 파라미터 번호
    }

    function afterDrop(block, slot) {
        const sm = window.Entry.stateManager;
        if (sm && (sm.isRestore || sm._isRedoing)) {
            return; // 되돌리기/다시 실행 중에는 알리지 않는다
        }
        const messages = [];
        const host = slot._block;
        const rule = host && HOST_RULES[host.type];
        if (rule && rule.slots.indexOf(slotIndexOf(slot)) !== -1) {
            messages.push(rule.msg);
        }
        const type = block.type;
        if (WAITING_TYPES.indexOf(type) !== -1) {
            messages.push('기다리는 블록은 칸 안에서 기다리지 않아요. 첫 단계만 실행하고 바로 넘어가요.');
        }
        if (STOP_TYPES.indexOf(type) !== -1) {
            messages.push("칸 안의 멈추기 블록은 '이 코드'를 멈추지 못하고, '모든 코드'를 고르면 오류로 작품이 멈춰요.");
        }
        if (CLONE_DELETE_TYPES.indexOf(type) !== -1) {
            messages.push('복제본이 칸 안에서 자신을 삭제하면 오류로 작품이 멈춰요.');
        }
        if (isHardwareBlock(type)) {
            messages.push(
                '장치가 연결되어 있지 않으면 이 하드웨어 블록이 끝나지 않고 매 프레임 다시 실행될 수 있어요. 그러면 그 칸을 가진 블록도 다음으로 넘어가지 않아요.'
            );
        }
        if (messages.length) {
            warn(messages.join(' '));
        } else if (!generalNoticeShown) {
            generalNoticeShown = true;
            warn(
                "명령 블록이 든 칸의 값은 '없음'이 돼요(숫자는 0이나 NaN, 글자는 'undefined', 판단은 거짓). 결과를 꼭 확인하세요."
            );
        }
    }

    // ================================================================ 2. 하드웨어 없이 하드웨어 블록

    const HW_CATEGORY = 'arduino';
    const PICK_TYPE = 'efb_hw_pick';
    const CURRENT_TYPE = 'efb_hw_current';
    let selectedName = null;
    let hardwareNoticeShown = false;

    function blockMenu() {
        const ws = window.Entry.getMainWS && window.Entry.getMainWS();
        return ws && ws.blockMenu;
    }

    function checkHardwareVersion() {
        const E = window.Entry;
        const bm = blockMenu();
        if (!E.HARDWARE_LIST || typeof E.HARDWARE_LIST !== 'object') {
            return 'HARDWARE_LIST 없음';
        }
        if (!bm) {
            return '블록 메뉴 없음';
        }
        const needed = ['banClass', 'unbanClass', '_generateHwCode', 'reDraw', 'checkBanClass'];
        const missing = needed.filter((n) => typeof bm[n] !== 'function');
        if (missing.length) {
            return '블록 메뉴 메서드 없음: ' + missing.join(', ');
        }
        if (!Array.isArray(bm._categoryData) || !bm._categoryData.find((c) => c.category === HW_CATEGORY)) {
            return '하드웨어 분류 없음';
        }
        const button = E.block.arduino_open;
        if (!button || button.skeleton !== 'basic_button') {
            return '버튼 블록 모양이 바뀜';
        }
        if (typeof E.addEventListener !== 'function') {
            return '이벤트 없음';
        }
        return '';
    }

    function modules() {
        const seen = new Set(); // 같은 장치가 여러 번 들어 있기도 하다 (이름이 같으면 블록도 같음)
        return Object.values(window.Entry.HARDWARE_LIST || {})
            .filter((m) => m && m.name && !seen.has(m.name) && seen.add(m.name))
            .map((m) => ({
                name: m.name,
                ko: (m.title && (m.title.ko || m.title.en)) || m.name,
                en: (m.title && m.title.en) || '',
            }))
            .sort((a, b) => a.ko.localeCompare(b.ko, 'ko'));
    }

    function currentLabel() {
        if (!selectedName) {
            return '고른 장치: 없음';
        }
        const m = modules().find((x) => x.name === selectedName);
        return '고른 장치: ' + (m ? m.ko : selectedName);
    }

    function defineMenuBlocks() {
        const E = window.Entry;
        const button = E.block.arduino_open;
        const buttonText = (button.params && button.params[0]) || {};
        E.block[PICK_TYPE] = {
            color: button.color || '#eee',
            skeleton: 'basic_button',
            template: '%1',
            isNotFor: [],
            params: [
                {
                    type: 'Text',
                    text: '장치 없이 블록 고르기',
                    color: buttonText.color || '#4f80ff',
                    align: 'center',
                },
            ],
            def: { type: PICK_TYPE },
            events: { mousedown: [() => openPicker()] },
            class: 'efb_hardware',
        };
        E.block[CURRENT_TYPE] = {
            color: 'transparent',
            skeleton: 'basic_text',
            template: '%1',
            isNotFor: [],
            params: [{ type: 'Text', text: currentLabel(), color: '#333', align: 'center', fontSize: 14 }],
            def: { type: CURRENT_TYPE },
            class: 'efb_hardware',
        };
    }

    function ensureMenuEntries() {
        const bm = blockMenu();
        if (!bm || !Array.isArray(bm._categoryData)) {
            return false;
        }
        const cat = bm._categoryData.find((c) => c.category === HW_CATEGORY);
        if (!cat || !Array.isArray(cat.blocks)) {
            return false;
        }
        if (cat.blocks.indexOf(PICK_TYPE) === -1) {
            cat.blocks.unshift(PICK_TYPE, CURRENT_TYPE);
            return true; // 새로 넣음: 다시 그려야 함
        }
        return false;
    }

    function redrawHardwareMenu() {
        const bm = blockMenu();
        if (!bm) {
            return;
        }
        bm.hwCodeOutdated = true;
        bm._generateHwCode(true);
        bm.reDraw();
    }

    // 엔트리가 하드웨어 메뉴를 새로 그릴 때(연결 상태가 바뀔 때)마다 고른 장치를 다시 보이게 한다.
    function applySelection() {
        const bm = blockMenu();
        if (!bm || !api.hardware) {
            return;
        }
        ensureMenuEntries();
        if (selectedName) {
            bm.unbanClass(selectedName, true);
        }
        window.Entry.block[CURRENT_TYPE].params[0].text = currentLabel();
        redrawHardwareMenu();
    }

    function selectModule(name) {
        const bm = blockMenu();
        if (!bm) {
            return;
        }
        const connected = window.Entry.hw && window.Entry.hw.hwModule && window.Entry.hw.hwModule.name;
        if (selectedName && selectedName !== name && selectedName !== connected) {
            bm.banClass(selectedName, true);
        }
        selectedName = name || null;
        applySelection();
        if (selectedName && !hardwareNoticeShown) {
            hardwareNoticeShown = true;
            warn(
                '장치가 연결되어 있지 않으면 많은 하드웨어 블록이 끝나지 않고 매 프레임 다시 실행돼요. ' +
                    '그래서 그 블록의 칸에 든 블록도 매 프레임 실행되고, 코드는 다음 블록으로 넘어가지 않아요. ' +
                    '장치가 연결되어 있으면 블록이 실제로 장치를 움직여요.'
            );
        }
    }

    // ---------------------------------------------------------------- 장치 고르기 창

    let picker = null;

    function closePicker() {
        if (picker) {
            picker.remove();
            picker = null;
            document.removeEventListener('keydown', onPickerKey, true);
        }
    }

    function onPickerKey(e) {
        if (e.key === 'Escape') {
            e.stopPropagation();
            closePicker();
        }
    }

    function openPicker() {
        closePicker();
        const list = modules();

        const overlay = document.createElement('div');
        overlay.id = 'efb-hardware-picker';
        overlay.style.cssText =
            'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,0.35);display:flex;' +
            'align-items:center;justify-content:center;font:14px/1.4 "NanumGothic","Malgun Gothic",sans-serif;';
        overlay.addEventListener('mousedown', (e) => {
            if (e.target === overlay) {
                closePicker();
            }
        });

        const box = document.createElement('div');
        box.style.cssText =
            'width:360px;max-height:70vh;display:flex;flex-direction:column;background:#fff;border-radius:10px;' +
            'box-shadow:0 8px 24px rgba(0,0,0,0.25);overflow:hidden;color:#333;';

        const head = document.createElement('div');
        head.style.cssText = 'padding:14px 16px 8px;font-weight:bold;font-size:15px;';
        head.textContent = '하드웨어 블록 고르기';

        const note = document.createElement('div');
        note.style.cssText = 'padding:0 16px 8px;font-size:12px;color:#666;';
        note.textContent = '고른 장치의 블록이 하드웨어 분류에 나타나요. 장치를 연결하지 않아도 됩니다.';

        const search = document.createElement('input');
        search.type = 'search';
        search.placeholder = '장치 이름 검색 (' + list.length + '개)';
        search.style.cssText =
            'margin:0 16px 8px;padding:7px 10px;border:1px solid #c9d3e0;border-radius:6px;font-size:14px;outline:none;';

        const ul = document.createElement('div');
        ul.style.cssText = 'overflow-y:auto;border-top:1px solid #eee;flex:1;';

        function item(label, sub, name) {
            const row = document.createElement('div');
            row.style.cssText =
                'padding:8px 16px;cursor:pointer;display:flex;justify-content:space-between;gap:8px;' +
                (name === selectedName ? 'background:#eef4ff;font-weight:bold;' : '');
            const a = document.createElement('span');
            a.textContent = label;
            const b = document.createElement('span');
            b.textContent = sub;
            b.style.cssText = 'color:#999;font-size:12px;';
            row.appendChild(a);
            row.appendChild(b);
            row.addEventListener('mouseenter', () => (row.style.background = '#f3f6fb'));
            row.addEventListener('mouseleave', () => (row.style.background = name === selectedName ? '#eef4ff' : ''));
            row.addEventListener('click', () => {
                closePicker();
                selectModule(name);
            });
            return row;
        }

        function render() {
            const q = search.value.trim().toLowerCase();
            ul.textContent = '';
            if (!q) {
                ul.appendChild(item('고르지 않음 (하드웨어 블록 숨기기)', '', null));
            }
            list.filter((m) => !q || m.ko.toLowerCase().includes(q) || m.en.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))
                .forEach((m) => ul.appendChild(item(m.ko, m.en && m.en !== m.ko ? m.en : '', m.name)));
        }
        search.addEventListener('input', render);
        render();

        box.appendChild(head);
        box.appendChild(note);
        box.appendChild(search);
        box.appendChild(ul);
        overlay.appendChild(box);
        // 편집기 단축키로 새지 않게
        ['keydown', 'keyup', 'keypress'].forEach((t) => box.addEventListener(t, (e) => e.stopPropagation()));
        document.body.appendChild(overlay);
        document.addEventListener('keydown', onPickerKey, true);
        picker = overlay;
        setTimeout(() => search.focus(), 0);
    }

    function installHardware() {
        defineMenuBlocks();
        window.Entry.addEventListener('hwChanged', () => {
            // 엔트리 자신의 hwChanged 처리(모든 하드웨어 숨기기)가 끝난 뒤에 다시 적용
            setTimeout(() => {
                try {
                    applySelection();
                } catch (e) {
                    failSafe('hardware', e);
                }
            }, 0);
        });
        applySelection();
        // 편집기가 블록 메뉴를 다시 만들면 버튼을 다시 넣는다.
        setInterval(() => {
            try {
                if (api.hardware && ensureMenuEntries()) {
                    applySelection();
                }
            } catch (e) {
                /* 무시 */
            }
        }, 2000);
    }


    // ================================================================ 3. 숨은 블록
    // 엔트리에 정의되어 있지만 블록 메뉴에 없는 블록 가운데 일반 작품에서 동작하는 것.
    // 이 블록들에는 글자(template)가 없어 빈 모양으로 그려지므로, 동작(func)에 맞춰 글자를 붙인다.
    // new: 보이는 블록에 없는 동작 / old: 보이는 블록과 같은 일을 하는 옛 블록

    const N10 = () => ({ type: 'number', params: ['10'] });
    const HIDDEN_BLOCKS = [
        // 흐름
        { type: 'ai_repeat_until_reach', cat: 'flow', kind: 'new', tpl: '기다리지 않고 계속 반복하기 %1', params: 1 },
        { type: 'hidden_loop', cat: 'flow', kind: 'new', tpl: '실행하지 않기 %2', params: 2 }, // %1 은 사이트에 없는 그림
        { type: 'hidden', cat: 'flow', kind: 'new', tpl: '메모: %1 %2', params: 2, def: ['여기에 적기', null] },
        { type: 'stop_run', cat: 'flow', kind: 'new', tpl: '작품 정지하기 %1', params: 1 },
        // 움직임
        { type: 'rotate_by_angle', cat: 'moving', kind: 'old', tpl: '방향을 %1 만큼 회전하기 %2', params: 2, def: [N10, null] },
        { type: 'rotate_by_angle_dropdown', cat: 'moving', kind: 'old', tpl: '방향을 %1 만큼 회전하기 %2', params: 2 },
        { type: 'rotate_direction', cat: 'moving', kind: 'old', tpl: '이동 방향을 %1 만큼 회전하기 %2', params: 2, def: [N10, null] },
        { type: 'see_angle', cat: 'moving', kind: 'old', tpl: '이동 방향을 %1 (으)로 정하기 %2', params: 2, def: [N10, null] },
        { type: 'see_angle_direction', cat: 'moving', kind: 'old', tpl: '모양이 %1 방향을 보게 하기 %2', params: 2, def: [N10, null] },
        { type: 'see_direction', cat: 'moving', kind: 'old', tpl: '%1 쪽 바라보기 %2', params: 2 },
        { type: 'flip_arrow_horizontal', cat: 'moving', kind: 'old', tpl: '이동 방향 뒤집기 %1', params: 1 },
        // 생김새
        { type: 'change_scale_percent', cat: 'looks', kind: 'new', tpl: '크기를 %1 % 만큼 바꾸기 (곱하기) %2', params: 2, def: [N10, null] },
        { type: 'change_to_nth_shape', cat: 'looks', kind: 'old', tpl: '%1 모양으로 바꾸기 %2', params: 2 },
        { type: 'set_effect', cat: 'looks', kind: 'old', tpl: '%1 효과를 %2 (으)로 정하기 %3', params: 3, def: [null, N10, null] },
        { type: 'set_entity_effect', cat: 'looks', kind: 'old', tpl: '%1 효과를 %2 (으)로 정하기 %3', params: 3, def: [null, N10, null] },
        { type: 'set_effect_amount', cat: 'looks', kind: 'old', tpl: '%1 효과를 %2 만큼 바꾸기 %3', params: 3, def: [null, N10, null] },
        { type: 'set_scale_percent', cat: 'looks', kind: 'old', tpl: '크기를 %1 % 로 정하기 %2', params: 2, def: [() => ({ type: 'number', params: ['100'] }), null] },
        // 붓
        { type: 'change_opacity', cat: 'brush', kind: 'old', tpl: '붓의 불투명도를 %1 만큼 바꾸기 %2', params: 2, def: [N10, null] },
        { type: 'set_opacity', cat: 'brush', kind: 'old', tpl: '붓의 불투명도를 %1 (으)로 정하기 %2', params: 2, def: [() => ({ type: 'number', params: ['50'] }), null] },
        // 소리
        { type: 'sound_something', cat: 'sound', kind: 'old', tpl: '%1 재생하기 %2', params: 2 },
        { type: 'sound_something_second', cat: 'sound', kind: 'old', tpl: '%1 %2 초 재생하기 %3', params: 3, def: [null, () => ({ type: 'number', params: ['1'] }), null] },
        { type: 'sound_something_wait', cat: 'sound', kind: 'old', tpl: '%1 재생하고 기다리기 %2', params: 2 },
        { type: 'sound_something_second_wait', cat: 'sound', kind: 'old', tpl: '%1 %2 초 재생하고 기다리기 %3', params: 3, def: [null, () => ({ type: 'number', params: ['1'] }), null] },
        // 판단
        { type: 'boolean_comparison', cat: 'judgement', kind: 'old', tpl: '%1 %2 %3', params: 3, def: [N10, null, N10] },
        { type: 'boolean_equal', cat: 'judgement', kind: 'old', tpl: '%1 %2 %3', params: 3, def: [N10, null, N10] },
        { type: 'boolean_bigger', cat: 'judgement', kind: 'old', tpl: '%1 %2 %3', params: 3, def: [N10, null, N10] },
        { type: 'boolean_smaller', cat: 'judgement', kind: 'old', tpl: '%1 %2 %3', params: 3, def: [N10, null, N10] },
        { type: 'boolean_and', cat: 'judgement', kind: 'old', tpl: '%1 %2 %3', params: 3, def: [() => ({ type: 'True' }), null, () => ({ type: 'True' })] },
        { type: 'boolean_or', cat: 'judgement', kind: 'old', tpl: '%1 %2 %3', params: 3, def: [() => ({ type: 'True' }), null, () => ({ type: 'False' })] },
        // 계산
        { type: 'calc_plus', cat: 'calc', kind: 'new', tpl: '%1 %2 %3', params: 3, def: [N10, null, N10] },
        { type: 'calc_minus', cat: 'calc', kind: 'new', tpl: '%1 %2 %3', params: 3, def: [N10, null, N10] },
        { type: 'calc_times', cat: 'calc', kind: 'new', tpl: '%1 %2 %3', params: 3, def: [N10, null, N10] },
        { type: 'calc_divide', cat: 'calc', kind: 'new', tpl: '%1 %2 %3', params: 3, def: [N10, null, N10] },
        { type: 'calc_mod', cat: 'calc', kind: 'new', tpl: '%1 %2 %3 %4', params: 4, def: [N10, null, () => ({ type: 'number', params: ['3'] }), null] },
        { type: 'calc_share', cat: 'calc', kind: 'new', tpl: '%1 %2 %3 %4', params: 4, def: [N10, null, () => ({ type: 'number', params: ['3'] }), null] },
        { type: 'get_x_coordinate', cat: 'calc', kind: 'old', tpl: '%1', params: 1 },
        { type: 'get_y_coordinate', cat: 'calc', kind: 'old', tpl: '%1', params: 1 },
        { type: 'get_angle', cat: 'calc', kind: 'old', tpl: '%1', params: 1 },
        { type: 'get_rotation_direction', cat: 'calc', kind: 'old', tpl: '%1', params: 1 },
        { type: 'reset_project_timer', cat: 'calc', kind: 'old', tpl: '%1', params: 1 },
        // '초시계 값'이라고 적혀 있지만 실제로는 '대답'(묻고 기다리기의 답)을 돌려준다: 하는 일대로 이름을 붙인다
        { type: 'timer_variable', cat: 'calc', kind: 'old', tpl: '%1', params: 2, texts: { 0: '대답', 1: '' } },
    ];
    const HIDDEN_WARN_ON_PLACE = {
        ai_repeat_until_reach:
            "'기다리지 않고 계속 반복하기'는 반복마다 프레임을 기다리지 않아요. 안에서 빠져나오는 블록이 없으면 끝없이 돌아 브라우저 탭이 멈춰요.",
        hidden_loop: "'실행하지 않기' 안의 블록은 실행되지 않아요.",
    };
    // 숨은 블록: 그 분류 색의 채도를 낮춘 색 / 옛 블록: 그 분류 색을 어둡게 한 색
    const CATEGORY_REF = {
        flow: 'repeat_basic',
        moving: 'move_direction',
        looks: 'change_effect_amount',
        brush: 'brush_stamp',
        sound: 'sound_something_with_block',
        judgement: 'boolean_basic_operator',
        calc: 'calc_basic',
    };
    const DARKEN = 0.72;
    const DESATURATE = 0.4;
    const placeWarned = {};

    // 마우스를 올리면 보이는 설명 (블록 도움말에도 들어감)
    const HIDDEN_TIPS = {
        ai_repeat_until_reach:
            '반복할 때마다 다음 프레임을 기다리지 않고 바로 다시 실행합니다.\n' +
            "안에서 '반복 중단하기'를 실행해야 끝납니다. 끝나지 않으면 브라우저 탭이 멈춥니다(정지 버튼도 듣지 않음).",
        hidden_loop: '안에 넣은 블록을 실행하지 않고 지나갑니다. 코드를 잠시 꺼 둘 때 씁니다.',
        hidden: '아무 일도 하지 않습니다. 글자 칸에 설명을 적어 두는 메모 블록입니다.',
        stop_run: '정지 버튼을 누른 것처럼 작품 실행을 멈춥니다.',
        change_scale_percent: '지금 크기에 비율을 곱해 크기를 바꿉니다.\n10이면 지금 크기의 1.1배가 됩니다(100 → 110 → 121).',
        calc_plus: '두 수를 더한 값입니다.\n보이는 계산 블록과 달리 소수 오차를 정리하지 않습니다(0.1 + 0.2 = 0.30000000000000004).',
        calc_minus: '첫 수에서 둘째 수를 뺀 값입니다.\n보이는 계산 블록과 달리 소수 오차를 정리하지 않습니다.',
        calc_times: '두 수를 곱한 값입니다.\n보이는 계산 블록과 달리 소수 오차를 정리하지 않습니다.',
        calc_divide: '첫 수를 둘째 수로 나눈 값입니다.\n보이는 계산 블록과 달리 소수 오차를 정리하지 않습니다.',
        calc_mod: '첫 수를 둘째 수로 나눈 나머지입니다. 부호는 첫 수를 따릅니다(-7 / 3 의 나머지 = -1).',
        calc_share: '첫 수를 둘째 수로 나눈 몫입니다. 소수점 아래는 내립니다(-7 / 3 의 몫 = -3).',
        rotate_by_angle: '옛 블록: 오브젝트의 방향을 입력한 각도만큼 돌립니다.',
        rotate_by_angle_dropdown: '옛 블록: 오브젝트의 방향을 고른 각도만큼 돌립니다.',
        rotate_direction: '옛 블록: 이동 방향을 입력한 각도만큼 돌립니다.',
        see_angle: '옛 블록: 이동 방향을 입력한 각도로 정합니다.',
        see_angle_direction: '옛 블록: 오브젝트의 방향을 입력한 각도로 정합니다.',
        see_direction: '옛 블록: 고른 오브젝트 쪽을 바라봅니다.',
        flip_arrow_horizontal: '옛 블록: 이동 방향을 좌우로 뒤집습니다.',
        change_to_nth_shape: '옛 블록: 고른 모양으로 바꿉니다.',
        set_effect: '옛 블록: 고른 효과를 입력한 값으로 정합니다.',
        set_entity_effect: '옛 블록: 고른 효과를 입력한 값으로 정합니다.',
        set_effect_amount: '옛 블록: 고른 효과를 입력한 값만큼 바꿉니다.',
        set_scale_percent: '옛 블록: 크기를 입력한 % 로 정합니다.',
        change_opacity: '옛 블록: 붓의 불투명도를 입력한 값만큼 바꿉니다.',
        set_opacity: '옛 블록: 붓의 불투명도를 입력한 값으로 정합니다.',
        sound_something: '옛 블록: 고른 소리를 재생합니다.',
        sound_something_second: '옛 블록: 고른 소리를 입력한 초 동안 재생합니다.',
        sound_something_wait: '옛 블록: 고른 소리를 재생하고 끝날 때까지 기다립니다.',
        sound_something_second_wait: '옛 블록: 고른 소리를 입력한 초 동안 재생하고 기다립니다.',
        boolean_comparison: '옛 블록: 두 값을 고른 기호로 비교합니다.',
        boolean_equal: '옛 블록: 두 값이 같은지 비교합니다.',
        boolean_bigger: '옛 블록: 왼쪽 값이 더 큰지 비교합니다.',
        boolean_smaller: '옛 블록: 왼쪽 값이 더 작은지 비교합니다.',
        boolean_and: '옛 블록: 두 판단이 모두 참이면 참입니다.',
        boolean_or: '옛 블록: 두 판단 중 하나라도 참이면 참입니다.',
        get_x_coordinate: '옛 블록: 이 오브젝트의 x 좌표입니다.',
        get_y_coordinate: '옛 블록: 이 오브젝트의 y 좌표입니다.',
        get_angle: '옛 블록: 이 오브젝트의 방향 값입니다.',
        get_rotation_direction: '옛 블록: 이 오브젝트의 이동 방향 값입니다.',
        reset_project_timer: '옛 블록: 초시계를 0으로 되돌립니다.',
        timer_variable:
            "옛 블록: 엔트리 안의 이름은 '초시계 값'이지만, 실제로는 '대답'(묻고 기다리기에 입력한 답)을 돌려줍니다.",
    };
    const HEADING_TIPS = {
        new: "엔트리에 들어 있지만 블록 메뉴에 없던 블록입니다 (Entry Free Blocks).\n확장이 없는 편집기에서는 글자 없이 보이지만 실행은 똑같이 됩니다.\n엔트리파이선으로는 바꿀 수 없습니다.",
        old: '지금 블록 메뉴의 블록과 같은 일을 하는 예전 블록입니다 (Entry Free Blocks).\n색은 이 확장이 표시한 것이며 작품에는 저장되지 않습니다.',
    };

    function desaturate(hex, f) {
        const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
        if (!m) {
            return null;
        }
        const n = parseInt(m[1], 16);
        const rgb = [16, 8, 0].map((sh) => ((n >> sh) & 255) / 255);
        const max = Math.max(...rgb);
        const min = Math.min(...rgb);
        const l = (max + min) / 2;
        // 밝기는 그대로 두고 회색(같은 밝기) 쪽으로 당긴다
        return '#' + rgb.map((c) => Math.round((l + (c - l) * f) * 255).toString(16).padStart(2, '0')).join('');
    }

    function darken(hex, f) {
        const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
        if (!m) {
            return null;
        }
        const n = parseInt(m[1], 16);
        return '#' + [16, 8, 0].map((sh) => Math.round(((n >> sh) & 255) * f).toString(16).padStart(2, '0')).join('');
    }

    function checkHiddenVersion() {
        const bm = blockMenu();
        if (!bm || typeof bm.addCategoryData !== 'function' || typeof bm.align !== 'function') {
            return '블록 메뉴 메서드 없음';
        }
        if (!Array.isArray(bm._categoryData)) {
            return '분류 데이터 없음';
        }
        if (typeof window.Entry.do !== 'function') {
            return 'Entry.do 없음';
        }
        return '';
    }

    function headingType(cat, kind) {
        return 'efb_head_' + kind + '_' + cat;
    }

    function defineHeading(cat, kind) {
        const type = headingType(cat, kind);
        window.Entry.block[type] = {
            color: 'transparent',
            skeleton: 'basic_text',
            template: '%1',
            isNotFor: [],
            isFor: ['category_' + cat],
            params: [
                {
                    type: 'Text',
                    text: kind === 'new' ? '숨은 블록' : '옛 블록 (지금 블록과 같은 일)',
                    color: '#333',
                    align: 'center',
                    fontSize: 14,
                },
            ],
            def: { type },
            class: 'efb_hidden',
        };
        return type;
    }

    function buildDef(spec) {
        const def = { type: spec.type };
        if (spec.def) {
            def.params = spec.def.map((d) => (typeof d === 'function' ? d() : d));
        }
        return def;
    }

    function installHidden() {
        const E = window.Entry;
        const bm = blockMenu();
        const cats = new Set(bm._categoryData.map((c) => c.category));
        const added = [];
        const heads = {};
        for (const spec of HIDDEN_BLOCKS) {
            const schema = E.block[spec.type];
            if (!schema || !cats.has(spec.cat) || !Array.isArray(schema.params) || schema.params.length !== spec.params) {
                continue; // 엔트리가 바뀐 블록은 건너뛴다
            }
            schema.template = spec.tpl;
            // 옛 블록의 아이콘 그림(block_icon/*_03.png)은 사이트에 없어 깨져 보인다: 지금 아이콘으로 바꾼다
            schema.params.forEach((param) => {
                if (param && param.type === 'Indicator' && (!param.img || /_0\d\.png$/.test(param.img))) {
                    param.img = 'block_icon/' + spec.cat + '_icon.svg';
                    param.size = 11;
                }
            });
            if (spec.texts) {
                Object.keys(spec.texts).forEach((i) => {
                    if (schema.params[i] && schema.params[i].type === 'Text') {
                        schema.params[i].text = spec.texts[i];
                    }
                });
            }
            const ref = E.block[CATEGORY_REF[spec.cat]];
            const shade = spec.kind === 'old' ? (hex) => darken(hex, DARKEN) : (hex) => desaturate(hex, DESATURATE);
            const color = shade(ref && ref.color);
            if (color) {
                schema.color = color;
                schema.outerLine = shade(ref.outerLine) || darken(color, 0.8);
                schema.params.forEach((param) => {
                    if (param && param.type === 'Text') {
                        param.color = '#ffffff'; // 엔트리 블록처럼 흰 글자
                    } else if (param && param.type === 'Indicator') {
                        delete param.color; // 회색 원 대신 블록 색에 맞춘 기본 원
                    }
                });
            }
            if (window.Lang && Lang.Helper && HIDDEN_TIPS[spec.type]) {
                Lang.Helper[spec.type] = HIDDEN_TIPS[spec.type];
            }
            schema.def = buildDef(spec);
            schema.isFor = ['category_' + spec.cat];
            const key = spec.cat + '/' + spec.kind;
            if (!heads[key]) {
                heads[key] = defineHeading(spec.cat, spec.kind);
                addToCategory(bm, spec.cat, heads[key]);
            }
            addToCategory(bm, spec.cat, spec.type);
            added.push(spec.type);
        }
        bm.align();
        api.hiddenBlocks = added.length;

        // 엔트리가 블록 메뉴를 (다시) 만들 때 겹친 블록이 생기면 지운다
        const menuTypes = new Set(added.concat(Object.keys(heads).map((k) => heads[k])));
        const dedupe = () => {
            try {
                dedupeMenu(blockMenu(), menuTypes);
            } catch (e) {
                /* 정리만 실패: 무시 */
            }
        };
        dedupe();
        try {
            if (bm.categoryDoneEvent && bm.categoryDoneEvent.attach) {
                bm.categoryDoneEvent.attach(bm, dedupe);
            }
        } catch (e) {
            /* 없으면 시간차 정리만 */
        }
        [500, 2000, 6000].forEach((t) => setTimeout(dedupe, t));

        installTips(Object.assign({}, HIDDEN_TIPS, ...Object.keys(heads).map((k) => ({ [heads[k]]: HEADING_TIPS[k.split('/')[1]] }))));

        // 놓을 때 알려 줄 블록 (블록 메뉴에서 꺼내거나 끼울 때)
        const origDo = E.do;
        E.do = function () {
            const result = origDo.apply(this, arguments);
            try {
                const sm = E.stateManager;
                if (!(sm && (sm.isRestore || sm._isRedoing))) {
                    for (let i = 1; i < arguments.length; i++) {
                        const b = arguments[i];
                        const type = b && b.type;
                        if (type && HIDDEN_WARN_ON_PLACE[type] && !placeWarned[type] && b instanceof E.Block) {
                            placeWarned[type] = true;
                            warn(HIDDEN_WARN_ON_PLACE[type]);
                        }
                    }
                }
            } catch (e) {
                /* 알림만 실패: 무시 */
            }
            return result;
        };

        // 엔트리파이선으로 바꾸면 숨은 블록이 든 줄이 말없이 사라진다 (측정):
        // 숨은 블록이 있으면 바꾸지 않고 알린다.
        const hiddenTypes = new Set(added);
        const WS = E.Workspace.prototype;
        const origSetMode = WS.setMode;
        WS.setMode = function (mode) {
            try {
                const target = mode && typeof mode === 'object' ? mode.boardType : mode;
                if (api.hidden && Number(target) === E.Workspace.MODE_VIMBOARD && this.mode !== E.Workspace.MODE_VIMBOARD) {
                    const found = findHiddenBlocks(hiddenTypes);
                    if (found) {
                        warn('숨은 블록 ' + found + '개는 엔트리파이선으로 바꿀 수 없어서, 바꾸면 그 블록이 든 줄이 지워집니다. ' +
                            '숨은 블록을 빼고 다시 바꿔 주세요.');
                        return false;
                    }
                }
            } catch (e) {
                failSafe('hidden', e);
            }
            return origSetMode.apply(this, arguments);
        };
    }

    // 엔트리는 블록 메뉴의 분류를 한 틱에 하나씩 만든다. 아직 만들지 않은 분류에 addCategoryData 를 쓰면
    // 블록이 지금 하나, 분류를 만들 때 또 하나 생긴다: 그런 분류는 목록에만 넣는다.
    function addToCategory(bm, cat, type) {
        const built = Array.isArray(bm._categories) && bm._categories.indexOf(cat) !== -1;
        if (built) {
            bm.addCategoryData(cat, type);
            return;
        }
        const data = bm._categoryData.find((c) => c.category === cat);
        if (data && data.blocks.indexOf(type) === -1) {
            data.blocks.push(type);
        }
    }

    function dedupeMenu(bm, types) {
        if (!bm || !bm.code || !bm._threadsMap) {
            return;
        }
        let removed = 0;
        bm.code.getThreads().slice().forEach((thread) => {
            const first = thread.getFirstBlock && thread.getFirstBlock();
            if (first && types.has(first.type) && bm._threadsMap[first.type] && bm._threadsMap[first.type] !== thread) {
                thread.destroy(false);
                removed++;
            }
        });
        if (removed) {
            bm.align();
        }
    }

    function installTips(tips) {
        const E = window.Entry;
        let box = null;
        let timer = null;
        let current = null;
        const hide = () => {
            clearTimeout(timer);
            timer = null;
            current = null;
            if (box) {
                box.style.display = 'none';
            }
        };
        const show = (text, x, y) => {
            if (!box) {
                box = document.createElement('div');
                box.className = 'efb-tip';
                Object.assign(box.style, {
                    position: 'fixed',
                    zIndex: '100000',
                    maxWidth: '300px',
                    padding: '8px 10px',
                    background: 'rgba(30, 30, 30, 0.94)',
                    color: '#fff',
                    fontSize: '12px',
                    lineHeight: '1.5',
                    borderRadius: '6px',
                    pointerEvents: 'none',
                    whiteSpace: 'pre-line',
                    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.3)',
                    fontFamily: 'inherit',
                });
                document.body.appendChild(box);
            }
            box.textContent = text;
            box.style.display = 'block';
            const r = box.getBoundingClientRect();
            let left = x + 14;
            let top = y + 18;
            if (left + r.width > window.innerWidth - 4) {
                left = window.innerWidth - r.width - 4;
            }
            if (top + r.height > window.innerHeight - 4) {
                top = y - r.height - 10;
            }
            box.style.left = left + 'px';
            box.style.top = top + 'px';
        };
        // 블록 그림(g.block = view.svgGroup) -> 블록. code.findById 는 블록 메뉴에서 맞지 않을 때가 있어
        // (측정) 블록 메뉴와 보드의 블록 목록에서 직접 짝을 만든다. 모르는 그림을 만나면 다시 만든다.
        let viewMap = new WeakMap();
        let builtAt = 0;
        const rebuild = () => {
            viewMap = new WeakMap();
            builtAt = Date.now();
            const ws = E.getMainWS && E.getMainWS();
            [ws && ws.blockMenu && ws.blockMenu.code, ws && ws.board && ws.board.code].forEach((code) => {
                if (code && code.getBlockList) {
                    code.getBlockList().forEach((b) => {
                        if (b && b.view && b.view.svgGroup) {
                            viewMap.set(b.view.svgGroup, b);
                        }
                    });
                }
            });
        };
        const blockOf = (g) => {
            let b = viewMap.get(g);
            if (!b && Date.now() - builtAt > 300) {
                rebuild();
                b = viewMap.get(g);
            }
            return b;
        };
        // 마우스 아래의 블록 그림에서 위로 올라가며 설명이 있는 블록을 찾는다
        const blockUnder = (node) => {
            if (!node || !node.closest) {
                return null;
            }
            for (let g = node.closest('g.block'); g; g = g.parentNode && g.parentNode.closest ? g.parentNode.closest('g.block') : null) {
                const block = blockOf(g);
                if (block && tips[block.type]) {
                    return block;
                }
            }
            return null;
        };
        // 엔트리는 블록 메뉴를 자주 다시 그려서(하드웨어 연결 확인 등) 마우스가 가만히 있어도 블록 밖으로 나갔다가
        // 곧바로 다시 들어온 것처럼 이벤트가 온다(측정). 블록 밖 이벤트는 잠깐 기다렸다가 숨긴다.
        let hideTimer = null;
        const cancelHide = () => {
            clearTimeout(hideTimer);
            hideTimer = null;
        };
        document.addEventListener(
            'mouseover',
            (e) => {
                if (!api.hidden || e.buttons) {
                    cancelHide();
                    hide();
                    return;
                }
                let block = null;
                try {
                    block = blockUnder(e.target);
                } catch (err) {
                    block = null;
                }
                if (!block) {
                    if (current && !hideTimer) {
                        hideTimer = setTimeout(() => {
                            hideTimer = null;
                            hide();
                        }, 150);
                    }
                    return;
                }
                cancelHide();
                if (block === current) {
                    return;
                }
                hide();
                current = block;
                const x = e.clientX;
                const y = e.clientY;
                timer = setTimeout(() => {
                    if (current === block) {
                        show(tips[block.type], x, y);
                    }
                }, 350);
            },
            true
        );
        document.addEventListener(
            'mousedown',
            () => {
                cancelHide();
                hide();
            },
            true
        );
        document.addEventListener('wheel', hide, { capture: true, passive: true });
    }

    function findHiddenBlocks(types) {
        const E = window.Entry;
        const codes = [];
        (E.container && E.container.getAllObjects ? E.container.getAllObjects() : []).forEach((o) => {
            if (o && o.script && o.script.getBlockList) codes.push(o.script);
        });
        const fns = (E.variableContainer && E.variableContainer.functions_) || {};
        Object.keys(fns).forEach((k) => {
            const c = fns[k] && fns[k].content;
            if (c && c.getBlockList) codes.push(c);
        });
        let found = 0;
        codes.forEach((code) => {
            code.getBlockList().forEach((b) => {
                if (b && types.has(b.type)) found++;
            });
        });
        return found;
    }

    // ================================================================ 시작

    function ready() {
        const E = window.Entry;
        return !!(
            E &&
            E.Board &&
            E.BlockView &&
            E.Block &&
            E.FieldBlock &&
            E.block &&
            E.getMainWS &&
            E.getMainWS() &&
            E.getMainWS().blockMenu
        );
    }

    function start() {
        const reasons = [];
        const slotReason = checkSlotVersion();
        if (slotReason) {
            reasons.push('값 칸: ' + slotReason);
        } else {
            installSlotPatches();
            api.slots = true;
        }
        const hwReason = checkHardwareVersion();
        if (hwReason) {
            reasons.push('하드웨어: ' + hwReason);
        } else {
            api.hardware = true;
            try {
                installHardware();
            } catch (e) {
                failSafe('hardware', e);
            }
        }
        const hiddenReason = checkHiddenVersion();
        if (hiddenReason) {
            reasons.push('숨은 블록: ' + hiddenReason);
        } else {
            try {
                installHidden();
                api.hidden = true;
            } catch (e) {
                failSafe('hidden', e);
            }
        }
        api.reason = reasons.join(' / ');
        if (reasons.length) {
            console.warn('[' + TITLE + '] 엔트리가 바뀌어 일부 기능을 끕니다:', api.reason);
            warn('엔트리가 업데이트되어 이 확장의 일부 기능을 껐어요. 확장 업데이트를 기다려 주세요.');
        } else {
            console.info('[' + TITLE + '] 켜짐 (v' + VERSION + ')');
        }
    }

    // 편집기(Entry)가 준비될 때까지 가볍게 확인한다.
    const waitTimer = setInterval(() => {
        if (ready()) {
            clearInterval(waitTimer);
            try {
                start();
            } catch (e) {
                console.warn('[' + TITLE + '] 시작하지 못했습니다.', e);
            }
        }
    }, 1000);
})();
