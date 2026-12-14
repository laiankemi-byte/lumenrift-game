//=============================================================================
// LumenNet.js  联机客户端
// 登录 / 异世界传送 / 12 个角色（AI 与真人共座）/ 房主开局 / 同图遇见
//=============================================================================
/*:
 * @plugindesc 联机：注册登录、传送、12 座房间、同步
 * @author Lumenrift
 *
 * @param ApiBase
 * @desc 服务器地址，例如 https://xxx.onrender.com
 * @default https://lumenrift-server.onrender.com
 *
 * @help
 * 启动游戏先出现登录框，注册后登录即进入传送。
 */
(function() {
    var params = PluginManager.parameters('LumenNet');
    var API = String(params['ApiBase'] || 'https://lumenrift-server.onrender.com');
    var WSURL = API.replace(/^http/, 'ws');
    var TOKEN = localStorage.getItem('lumen_token') || '';
    var ws = null, mySeat = -1, myBook = '', roomId = 0, isHost = false, roomStarted = false;
    var remote = {};      // seat -> NetChar
    var roster = [];

    function post(path, body) {
        return fetch(API + path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        }).then(function(r) { return r.json(); });
    }

    // ---------- 输入框里别让 MV 吞掉退格等按键 ----------
    (function() {
        if (!window.Input || !Input._shouldPreventDefault) return;
        var orig = Input._shouldPreventDefault;
        Input._shouldPreventDefault = function(keyCode) {
            var ae = document.activeElement;
            if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) {
                if (keyCode === 8 || keyCode === 46 || keyCode === 13 || keyCode === 9 || keyCode === 37 || keyCode === 39) return false;
            }
            return orig.call(this, keyCode);
        };
    })();

    // ---------- 登录（只做指引，不写别的） ----------
    function overlay() {
        if (document.getElementById('lumen-login')) return;
        var d = document.createElement('div');
        d.id = 'lumen-login';
        d.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;background:#0b0d12;' +
            'z-index:99999;display:flex;align-items:center;justify-content:center;color:#e8e8ef;font:16px/1.8 "Microsoft YaHei",sans-serif';
        d.innerHTML =
            '<div style="width:320px;text-align:center">' +
            '<div style="font-size:24px;letter-spacing:4px;margin-bottom:6px">LUMENRIFT</div>' +
            '<div style="color:#8a8fa3;font-size:13px;margin-bottom:22px">先注册一个名字，再登录</div>' +
            '<input id="ln-user" placeholder="名字" style="width:100%;margin:6px 0;padding:10px;background:#151821;border:1px solid #2a2f3d;color:#e8e8ef;border-radius:4px">' +
            '<input id="ln-pass" type="password" placeholder="密码" style="width:100%;margin:6px 0;padding:10px;background:#151821;border:1px solid #2a2f3d;color:#e8e8ef;border-radius:4px">' +
            '<div style="display:flex;gap:8px;margin-top:16px">' +
            '<button id="ln-reg" style="flex:1;padding:9px;background:#232838;color:#dfe3ff;border:1px solid #353c50;border-radius:4px">注册</button>' +
            '<button id="ln-login" style="flex:1;padding:9px;background:#3b4a8f;color:#fff;border:0;border-radius:4px">登录</button></div>' +
            '<div id="ln-msg" style="color:#ff8a8a;margin-top:10px;height:20px;font-size:13px"></div></div>';
        document.body.appendChild(d);
        var msg = d.querySelector('#ln-msg');
        var userEl = d.querySelector('#ln-user');
        var passEl = d.querySelector('#ln-pass');
        function val(id) { return document.getElementById(id).value; }
        function check() {
            var u = String(val('ln-user') || '').trim();
            var p = String(val('ln-pass') || '');
            if (!/^[\u4e00-\u9fa5A-Za-z0-9_]{2,16}$/.test(u)) { msg.textContent = '名字要 2–16 个字，只能用中文、字母、数字、下划线'; return null; }
            if (p.length < 6) { msg.textContent = '密码至少 6 位'; return null; }
            return { username: u, password: p };
        }
        d.querySelector('#ln-login').onclick = function() {
            msg.textContent = '';
            var data = check();
            if (!data) return;
            post('/api/login', data)
                .then(function(r) {
                    if (r.token) { TOKEN = r.token; localStorage.setItem('lumen_token', TOKEN); d.remove(); teleport(); enterWorld(); }
                    else msg.textContent = r.error || '登录失败';
                }).catch(function() { msg.textContent = '连不上服务器'; });
        };
        d.querySelector('#ln-reg').onclick = function() {
            msg.textContent = '';
            var data = check();
            if (!data) return;
            post('/api/register', data)
                .then(function(r) {
                    msg.style.color = r.ok ? '#8fe38f' : '#ff8a8a';
                    msg.textContent = r.ok ? '注册好了，点登录' : (r.error || '注册失败');
                }).catch(function() { msg.textContent = '连不上服务器'; });
        };
        [userEl, passEl].forEach(function(el) {
            el.addEventListener('keydown', function(e) {
                if (e.key === 'Enter') { e.preventDefault(); d.querySelector('#ln-login').click(); }
            });
        });
    }

    // ---------- 异世界传送 ----------
    function teleport() {
        if (document.getElementById('lumen-tp')) return;
        var d = document.createElement('div');
        d.id = 'lumen-tp';
        d.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;background:#0b0d12;z-index:99998;' +
            'display:flex;align-items:center;justify-content:center;color:#c9cee6;font:16px/2 "Microsoft YaHei",sans-serif;text-align:center';
        d.innerHTML = '<div><div id="tp-main" style="font-size:18px;letter-spacing:2px">正在传送……</div>' +
            '<div id="tp-sub" style="color:#6f7690;font-size:13px">寻找灯火最亮的地方</div></div>';
        document.body.appendChild(d);
        connect(function() {
            var main = document.getElementById('tp-main');
            if (main) main.textContent = '到了';
            setTimeout(function() { if (d.parentNode) d.remove(); }, 900);
        });
    }

    // ---------- 角色 ----------
    function NetChar(seat, name, book) {
        Game_CharacterBase.call(this);
        this.initialize(0);
        this.characterName = 'Actor' + (Math.floor(seat / 8) + 1);
        this.characterIndex = seat % 8;
        this._netSeat = seat;
        this._netName = name;
        this._netBook = book;
    }
    NetChar.prototype = Object.create(Game_CharacterBase.prototype);
    NetChar.prototype.constructor = NetChar;
    NetChar.prototype.update = function() { this.updateMove(); };

    function addRemote(seat, name, book, mapId, x, y) {
        if (seat === mySeat) return;
        if (mapId !== $gameMap.mapId()) { removeRemote(seat); return; }
        var c = remote[seat];
        if (!c) {
            c = new NetChar(seat, name, book);
            remote[seat] = c;
            if (SceneManager._scene instanceof Scene_Map) addSprite(c);
        }
        c.locate(x, y);
    }

    function removeRemote(seat) {
        var c = remote[seat];
        if (!c) return;
        var sp = SceneManager._scene && SceneManager._scene._spriteset;
        if (sp) {
            sp._characterSprites = sp._characterSprites.filter(function(s) { return s._character !== c; });
            sp.children.slice().forEach(function(ch) {
                if (ch instanceof Sprite_Character && ch._character === c) sp.removeChild(ch);
            });
        }
        delete remote[seat];
    }

    function addSprite(ch) {
        var sp = SceneManager._scene._spriteset;
        if (!sp) return;
        var s = new Sprite_Character(ch);
        sp._characterSprites.push(s);
        sp.addChild(s);
    }

    function clearRemote() { Object.keys(remote).forEach(function(k) { removeRemote(Number(k)); }); }

    // ---------- WebSocket ----------
    function connect(ready) {
        if (!TOKEN || ws) return;
        var welcomed = false;
        ws = new WebSocket(WSURL + '/?token=' + encodeURIComponent(TOKEN));
        setTimeout(function() { if (!welcomed && ws) { try { ws.close(); } catch (e) {} } }, 10000);
        ws.onopen = function() {
            if (ready) ready();
        };
        ws.onmessage = function(e) {
            var m;
            try { m = JSON.parse(e.data); } catch (err) { return; }
            if (m.t === 'welcome') {
                welcomed = true;
                roomId = m.roomId; isHost = m.host; roomStarted = m.started;
                mySeat = m.you.seat; myBook = m.you.book; roster = m.roster || [];
                receiveBook(m.you);
                arrive(m.you);
            } else if (m.t === 'started') {
                roomStarted = true;
                roster = m.roster || roster;
                var me = roster.filter(function(s) { return s.seat === mySeat; })[0];
                if (me) arrive(me);
            } else if (m.t === 'pos') {
                if (m.mapId === $gameMap.mapId()) addRemote(m.seat, '', '', m.mapId, m.x, m.y);
            } else if (m.t === 'join') {
                if (m.seat !== mySeat && m.mapId === $gameMap.mapId()) addRemote(m.seat, m.name, m.book, m.mapId, m.x, m.y);
                if (isHost) $gameMessage.add('有新的旅人抵达');
            } else if (m.t === 'leave') {
                removeRemote(m.seat);
            } else if (m.t === 'teleport') {
                if (m.mapId !== $gameMap.mapId()) {
                    $gamePlayer.reserveTransfer(m.mapId, m.x, m.y, 2, 0);
                } else {
                    $gamePlayer.locate(m.x, m.y);
                }
            } else if (m.t === 'roster') {
                roster = m.roster || roster;
                var mine = roster.filter(function(s) { return s.seat === mySeat; })[0];
                isHost = !!(mine && m.hostId && mine.userId === m.hostId);
            } else if (m.t === 'died') {
                if (m.seat === mySeat) { loseBook(); showDeathUI(); }
            } else if (m.t === 'battleStart') {
                openBattleUI(m);
            } else if (m.t === 'choose') {
                updateBattleAsk(m);
            } else if (m.t === 'battleRound') {
                battleRoundLog(m);
            } else if (m.t === 'battleEnd') {
                closeBattleUI(m);
            }
        };
        ws.onclose = function() {
            ws = null;
            if (!welcomed) {
                TOKEN = null;
                localStorage.removeItem('lumen_token');
                var tp = document.getElementById('lumen-tp');
                if (tp && tp.parentNode) tp.remove();
                overlay();
                return;
            }
            setTimeout(function() { connect(null); }, 3000);
        };
    }

    function arrive(me) {
        var tp = document.getElementById('lumen-tp');
        if (tp && tp.parentNode) tp.remove();
        if (!me || !me.mapId) return;
        if ($gamePlayer.mapId && $gamePlayer.mapId() === me.mapId) {
            $gamePlayer.locate(me.x, me.y);
        } else {
            $gamePlayer.reserveTransfer(me.mapId, me.x, me.y, 2, 0);
        }
        var r = roster || [];
        for (var i = 0; i < r.length; i++) {
            var s = r[i];
            if (s.mapId) addRemote(s.seat, s.name, s.book, s.mapId, s.x, s.y);
        }
    }

    // 收到自己的魔法书：背包里一本，note 记玩家ID与固有魔法
    function receiveBook(you) {
        if (!you || !you.bookIndex) return;
        var id = 11 + you.bookIndex;               // 魔法书道具 id 12..23
        var item = $dataItems[id];
        if (!item) return;
        item.note = '玩家ID：' + (you.userId || '') + '\n固有魔法：' + ((you.skills || []).join('、') || '无');
        if (!$gameParty.hasItem(item)) $gameParty.gainItem(item, 1);
    }

    function loseBook() {
        for (var i = 12; i <= 23; i++) {
            var it = $dataItems[i];
            if (it && $gameParty.hasItem(it)) $gameParty.loseItem(it, $gameParty.numItems(it));
        }
    }

    function sendPos(force) {
        if (!ws || ws.readyState !== 1) return;
        var p = $gamePlayer;
        if (!force && p._lnx === p.x && p._lny === p.y) return;
        p._lnx = p.x; p._lny = p.y;
        ws.send(JSON.stringify({ t: 'move', x: p.x, y: p.y, dir: p.direction() }));
    }

    // ---------- 战斗界面（HTML 遮罩，只做选择和日志） ----------
    var battleState = null;

    function ensureBattleUI() {
        var d = document.getElementById('lumen-battle');
        if (d) return d;
        d = document.createElement('div');
        d.id = 'lumen-battle';
        d.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.72);' +
            'z-index:99997;display:none;align-items:center;justify-content:center;color:#e8e8ef;' +
            'font:14px/1.7 "Microsoft YaHei",sans-serif';
        d.innerHTML =
            '<div style="width:560px;background:#12151d;border:1px solid #2a2f3d;border-radius:6px;padding:18px 22px">' +
            '<div id="lb-foe" style="color:#ffb3b3"></div>' +
            '<div id="lb-me" style="color:#b3d9ff"></div>' +
            '<div id="lb-log" style="height:110px;overflow:auto;color:#9aa0b5;margin:10px 0;font-size:13px"></div>' +
            '<div id="lb-btns" style="display:flex;gap:8px;flex-wrap:wrap"></div>' +
            '</div>';
        document.body.appendChild(d);
        return d;
    }

    function openBattleUI(m) {
        battleState = m;
        var d = ensureBattleUI();
        d.style.display = 'flex';
        document.getElementById('lb-log').innerHTML = '';
        document.getElementById('lb-foe').textContent = '对方：' + m.foe.name + '（' + m.foe.book + '）HP ' + m.foe.hp + ' coin ' + m.foe.coins;
        document.getElementById('lb-me').textContent = '你：HP ' + m.you.hp + ' coin ' + m.you.coins + ' 炁 ' + m.you.qi;
        renderBattleButtons(m.skills || []);
    }

    function renderBattleButtons(skills) {
        var box = document.getElementById('lb-btns');
        box.innerHTML = '';
        function btn(label, fn) {
            var b = document.createElement('button');
            b.textContent = label;
            b.style.cssText = 'padding:7px 14px;background:#232838;color:#dfe3ff;border:1px solid #353c50;border-radius:4px;cursor:pointer';
            b.onclick = fn;
            box.appendChild(b);
        }
        btn('攻击', function() { sendChoice({ kind: 'attack' }); });
        btn('化解', function() { sendChoice({ kind: 'defend' }); });
        (skills || []).forEach(function(sk) {
            btn(sk.name + '（炁' + sk.qi + '）', function() { sendChoice({ kind: 'skill', skillId: sk.id }); });
        });
    }

    function sendChoice(choice) {
        if (!ws || ws.readyState !== 1 || !battleState) return;
        ws.send(JSON.stringify({ t: 'choice', round: battleState.round, choice: choice }));
        var box = document.getElementById('lb-btns');
        if (box) box.innerHTML = '<span style="color:#6f7690">已选择，等待结算……</span>';
    }

    function updateBattleAsk(m) {
        battleState = m;
        var d = ensureBattleUI();
        d.style.display = 'flex';
        document.getElementById('lb-foe').textContent = '对方：' + m.foe.name + '（' + m.foe.book + '）HP ' + m.foe.hp + ' coin ' + m.foe.coins;
        document.getElementById('lb-me').textContent = '你：HP ' + m.you.hp + ' coin ' + m.you.coins + ' 炁 ' + m.you.qi;
        renderBattleButtons(m.skills || []);
    }

    function battleRoundLog(m) {
        var logEl = document.getElementById('lb-log');
        if (logEl) {
            var line = '第 ' + m.round + ' 回合：你 ' + m.actA + ' / 对方 ' + m.actB;
            var ev = (m.events || []).map(function(e) {
                return '座' + e.seat + (e.dmg ? (' 受到 ' + e.dmg + '（' + e.res + '，HP ' + e.hp + '）') : '');
            }).join('；');
            logEl.innerHTML += '<div>' + line + '</div><div style="color:#c9cee6">' + ev + '</div>';
            logEl.scrollTop = logEl.scrollHeight;
        }
    }

    // ---------- 淘汰：观战 / 重新开始 ----------
    function showDeathUI() {
        var d = document.getElementById('lumen-dead');
        if (d) return;
        d = document.createElement('div');
        d.id = 'lumen-dead';
        d.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.86);z-index:99998;' +
            'display:flex;align-items:center;justify-content:center;color:#e8e8ef;font:14px/1.9 "Microsoft YaHei",sans-serif';
        var rows = (roster || []).map(function(s) {
            return '<div>' + s.name + '（' + (s.book || '无书') + '）' +
                (s.alive ? ' HP ' + s.hp + ' coin ' + s.coins : ' 已淘汰') + '</div>';
        }).join('');
        d.innerHTML = '<div style="width:360px;background:#12151d;border:1px solid #2a2f3d;border-radius:6px;padding:20px">' +
            '<div style="font-size:18px;margin-bottom:8px">你被淘汰了</div>' +
            '<div style="color:#8a8fa3;font-size:13px;margin-bottom:8px">魔法书已消失，剩下的 coin 留在原地</div>' +
            '<div style="max-height:160px;overflow:auto;font-size:12px;color:#9aa0b5;margin-bottom:12px">' + rows + '</div>' +
            '<div style="display:flex;gap:8px">' +
            '<button id="ld-watch" style="flex:1;padding:8px;background:#232838;color:#dfe3ff;border:1px solid #353c50;border-radius:4px">观战</button>' +
            '<button id="ld-again" style="flex:1;padding:8px;background:#3b4a8f;color:#fff;border:0;border-radius:4px">重新开始</button></div></div>';
        document.body.appendChild(d);
        d.querySelector('#ld-watch').onclick = function() { d.style.display = 'none'; };
        d.querySelector('#ld-again').onclick = function() {
            d.remove();
            if (ws) { try { ws.close(); } catch (e) {} }
            ws = null;
            setTimeout(function() { connect(null); }, 800);
        };
    }

    function closeBattleUI(m) {
        var d = document.getElementById('lumen-battle');
        if (d) d.style.display = 'none';
        battleState = null;
        if (m && m.dead && m.dead.indexOf(mySeat) >= 0) { loseBook(); showDeathUI(); }
        else showToast(m && m.winner === mySeat ? '战斗胜利' : '战斗结束');
    }

    function showToast(text) {
        var t = document.createElement('div');
        t.style.cssText = 'position:fixed;left:50%;top:14%;transform:translateX(-50%);background:rgba(0,0,0,.78);' +
            'color:#e8e8ef;padding:8px 18px;border-radius:4px;z-index:99999;font:14px "Microsoft YaHei",sans-serif';
        t.textContent = text;
        document.body.appendChild(t);
        setTimeout(function() { if (t.parentNode) t.parentNode.removeChild(t); }, 1800);
    }

    function sendStart() {
        if (ws && ws.readyState === 1 && isHost && !roomStarted) ws.send(JSON.stringify({ t: 'start' }));
    }

    // ---------- 钩子 ----------
    function enterWorld() {
        DataManager.setupNewGame();
        SceneManager.goto(Scene_Map);
    }

    var _Scene_Title_start = Scene_Title.prototype.start;
    Scene_Title.prototype.start = function() {
        _Scene_Title_start.call(this);
        if (TOKEN) { teleport(); enterWorld(); }
    };

    var _Scene_Boot_start = Scene_Boot.prototype.start;
    Scene_Boot.prototype.start = function() {
        _Scene_Boot_start.call(this);
        if (!TOKEN) overlay();
    };

    var _Scene_Map_onMapLoaded = Scene_Map.prototype.onMapLoaded;
    Scene_Map.prototype.onMapLoaded = function() {
        _Scene_Map_onMapLoaded.call(this);
        clearRemote();
        if (TOKEN) connect(function() {});
        sendPos(true);
        if (roomStarted) { /* 已在图里 */ }
    };

    var _Game_Player_update = Game_Player.prototype.update;
    Game_Player.prototype.update = function(sceneActive) {
        _Game_Player_update.call(this, sceneActive);
        if (this._lnTimer === undefined) this._lnTimer = 0;
        if (++this._lnTimer >= 8) { this._lnTimer = 0; sendPos(false); }
    };

    // 房主按 Enter 开局（在地图上、未开局时）
    var _Scene_Map_update = Scene_Map.prototype.update;
    Scene_Map.prototype.update = function() {
        _Scene_Map_update.call(this);
        if (isHost && !roomStarted && !$gameMessage.isBusy() && Input.isTriggered('ok')) sendStart();
    };

    // MV 的 Bitmap.drawText 在 align 为 undefined 时会抛 CanvasTextAlign（新版 Chrome 更严格），补个默认值
    (function() {
        if (!window.Bitmap || !Bitmap.prototype.drawText) return;
        var orig = Bitmap.prototype.drawText;
        Bitmap.prototype.drawText = function(text, x, y, maxWidth, lineHeight, align) {
            return orig.call(this, text, x, y, maxWidth, lineHeight, align || 'left');
        };
    })();

    // ---------- 背包：只留书，不要分类栏 ----------
    Scene_Item.prototype.create = function() {
        Scene_MenuBase.prototype.create.call(this);
        this.createHelpWindow();
        this._itemWindow = new Window_ItemList(0, this._helpWindow.height, Graphics.boxWidth, Graphics.boxHeight - this._helpWindow.height);
        this._itemWindow.setHelpWindow(this._helpWindow);
        this._itemWindow.setHandler('ok', this.onItemOk.bind(this));
        this._itemWindow.setHandler('cancel', this.popScene.bind(this));
        this.addWindow(this._itemWindow);
        this.createActorWindow();
        this._itemWindow.activate();
        this._itemWindow.select(0);
    };
    var _Scene_Item_onItemOk = Scene_Item.prototype.onItemOk;
    Scene_Item.prototype.onItemOk = function() {
        var item = this.item();
        if (item && item.id >= 12 && item.id <= 23) {
            var owner = '无主';
            if (item.note && item.note.indexOf('玩家ID') >= 0) {
                owner = item.note.split('\n')[0].replace('玩家ID：', '持有者：');
            }
            $gameMessage.add(item.name);
            $gameMessage.add(owner);
            $gameMessage.add(item.description);
            this._itemWindow.activate();
            return;
        }
        _Scene_Item_onItemOk.call(this);
    };

    // ---------- 单人 / 背包 10 格 / 只开背包 ----------
    Game_Party.prototype.maxItems = function() { return 10; };
    Scene_Map.prototype.callMenu = function() { SceneManager.push(Scene_Item); };
    var _SceneManager_push = SceneManager.push;
    SceneManager.push = function(sc) {
        if (sc && sc.name === 'Scene_Menu') return _SceneManager_push.call(this, Scene_Item);
        var lock = ['Scene_Save', 'Scene_Load', 'Scene_Options', 'Scene_GameEnd'];
        if (sc && lock.indexOf(sc.name) >= 0) return;
        _SceneManager_push.call(this, sc);
    };

    // ---------- 手机触控：屏幕方向键 ----------
    (function() {
        var touch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
        if (!touch) return;
        var d = document.createElement('div');
        d.style.cssText = 'position:fixed;left:0;bottom:0;right:0;height:170px;z-index:99996;pointer-events:none';
        function mk(dir, label, css) {
            var b = document.createElement('div');
            b.textContent = label;
            b.style.cssText = 'position:absolute;width:56px;height:56px;line-height:56px;text-align:center;' +
                'background:rgba(30,34,46,.7);color:#cfd4ff;border:1px solid #3a4156;border-radius:8px;' +
                'pointer-events:auto;user-select:none;font-size:20px;' + css;
            b.addEventListener('touchstart', function(e) { e.preventDefault(); window.__lumenDir = dir; });
            b.addEventListener('touchend', function(e) { e.preventDefault(); window.__lumenDir = 0; });
            d.appendChild(b);
        }
        mk(4, '←', 'left:18px;bottom:22px');
        mk(6, '→', 'left:146px;bottom:22px');
        mk(8, '↑', 'left:82px;bottom:88px');
        mk(2, '↓', 'left:82px;bottom:-44px');
        document.body.appendChild(d);
        var dir4 = Input.dir4, dir8 = Input.dir8;
        Input.dir4 = function() { return window.__lumenDir || dir4.call(this); };
        Input.dir8 = function() { return window.__lumenDir || dir8.call(this); };
    })();

    window.LumenNet = { connect: connect, sendPos: sendPos, start: sendStart };
})();
